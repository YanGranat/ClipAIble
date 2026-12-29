import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { processPdfDocument } from '../../scripts/processing/pdf.js';
import { extractPdfContent } from '../../scripts/extraction/pdf.js';
import { callAIWithImageAndHistory } from '../../scripts/api/index.js';
import { getPdfMetadata, renderAllPdfPages, readRenderedPdfPage } from '../../scripts/api/pdf-offscreen.js';
import { requestPdfFileSelectionViaMessage } from '../../scripts/api/pdf-selection.js';
import { LIMITS } from '../../scripts/offscreen/pdf/constants.js';
import { tSync } from '../../scripts/locales.js';
import { removePdfOperation } from '../../scripts/api/pdf-operation-storage.js';

const progressState = vi.hoisted(() => ({ update: vi.fn() }));

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), criticalLog: vi.fn() }));
vi.mock('../../scripts/locales.js', async importOriginal => ({ ...(await importOriginal()), getUILanguage: async () => 'en' }));
vi.mock('../../scripts/utils/ui-language.js', () => ({ getUILanguageCached: async () => 'en' }));
vi.mock('../../scripts/utils/pipeline-helpers.js', () => ({
  checkCancellation: vi.fn(), updateProgress: vi.fn(),
  getAIRequestOptions: data => ({ provider: data.provider, checkCancelled: data.checkCancelled }),
  getProcessingCallbacks: data => ({ updateState: progressState.update, updateProgress: vi.fn(async () => {}), checkCancellation: async () => { await data.checkCancelled?.(); } })
}));
vi.mock('../../scripts/state/processing.js', () => ({ PROCESSING_STAGES: { EXTRACTING: { id: 'extracting' } }, updateState: vi.fn() }));
vi.mock('../../scripts/extraction/pdf.js', () => ({ extractPdfContent: vi.fn() }));
vi.mock('../../scripts/api/index.js', () => ({ callAIWithImageAndHistory: vi.fn() }));
vi.mock('../../scripts/utils/retry.js', () => ({ callWithRetry: operation => operation() }));
vi.mock('../../scripts/api/pdf-offscreen.js', () => ({ extractPdfViaOffscreen: vi.fn(), getPdfMetadata: vi.fn(), renderAllPdfPages: vi.fn(), readRenderedPdfPage: vi.fn() }));
vi.mock('../../scripts/api/pdf-operation-storage.js', () => ({ removePdfOperation: vi.fn(async () => {}) }));
vi.mock('../../scripts/api/pdf-selection.js', () => ({ requestPdfFileSelectionViaMessage: vi.fn() }));
vi.mock('../../scripts/api/pdf-storage.js', () => ({ getPdfData: vi.fn(), savePdfData: vi.fn(async () => {}), removePdfData: vi.fn(), validatePdfData: vi.fn() }));
vi.mock('../../scripts/offscreen/pdf/constants.js', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, LIMITS: { ...actual.LIMITS, MAX_FILE_SIZE: 64 } };
});

const image = { imageData: 'data:image/png;base64,c2FtcGxl', width: 595, height: 842 };
const pdfBytes = new TextEncoder().encode('%PDF-1.4\nsample').buffer;
const input = { tabId: 1, mode: 'selector', apiKey: 'sample-key', model: 'sample-model', provider: 'openrouter', processingRunId: 'd6ebd07b-048e-48fd-8d04-d15032dd7615' };
const response = text => ({ result: { text, mergeWithPrevious: 'paragraph', metadata: {} }, assistantMessage: text, userMessage: { role: 'user', content: [{ type: 'text', text: 'Sample page' }] } });
beforeEach(() => {
  vi.clearAllMocks();
  requestPdfFileSelectionViaMessage.mockResolvedValue(pdfBytes);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(pdfBytes)));
  getPdfMetadata.mockResolvedValue({ numPages: 2, metadata: { title: 'Moon Landing' } });
  renderAllPdfPages.mockResolvedValue({ operationId: 'sample-operation', pages: [{ pageNum: 1, ref: 'sample-operation:1', ...image }, { pageNum: 2, ref: 'sample-operation:2', ...image }] });
  readRenderedPdfPage.mockResolvedValue(image.imageData);
  callAIWithImageAndHistory.mockImplementation(async () => response('## Section\n\nSample paragraph.'));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
async function settle(operation) {
  const result = operation.then(value => ({ value }), error => ({ error }));
  await vi.runAllTimersAsync();
  return result;
}

describe('PDF pipeline integrity', () => {
  it('passes the selected OCR source language independently of output translation', async () => {
    const content = [{ type: 'paragraph', text: 'Text recognized by OCR.' }];
    extractPdfContent.mockResolvedValue({ title: 'Scanned document', content });
    const url = 'https://example.org/document.pdf';
    const result = await processPdfDocument({ ...input, mode: 'ocr', ocrLanguage: 'jpn', language: 'en' }, url);
    expect(result.content).toEqual(content);
    expect(extractPdfContent).toHaveBeenCalledWith(url, pdfBytes, expect.objectContaining({
      ocr: true, ocrLanguage: 'jpn', preserveImagePages: false
    }));
    expect(callAIWithImageAndHistory).not.toHaveBeenCalled();
  });

  it.each(['selector', 'extract'])('uses visual extraction for the %s mode', async mode => {
    extractPdfContent.mockResolvedValue({ title: 'Document', content: [{ type: 'paragraph', text: 'Native text.' }] });
    await processPdfDocument({ ...input, mode }, 'https://example.org/document.pdf');
    expect(callAIWithImageAndHistory).toHaveBeenCalledTimes(2);
    expect(extractPdfContent).not.toHaveBeenCalled();
  });

  it.each([
    [{ outputFormat: 'pdf' }, true, true],
    [{ outputFormat: 'markdown' }, true, true],
    [{ outputFormat: 'epub' }, true, true],
    [{ outputFormat: 'fb2' }, true, true],
    [{ outputFormat: 'audio' }, false, false],
    [{ outputFormat: 'pdf', language: 'ja' }, true, false],
    [{ outputFormat: 'markdown', extractionOnly: true }, false, false],
  ])('uses text-layer extraction with the appropriate artwork policy for %o', async (options, preserveImagePages, preserveOriginalArtwork) => {
    extractPdfContent.mockResolvedValue({ title: 'Document', content: [{ type: 'paragraph', text: 'Native text.' }] });
    await processPdfDocument({ ...input, mode: 'automatic', ...options }, 'https://example.org/document.pdf');
    expect(extractPdfContent).toHaveBeenCalledWith('https://example.org/document.pdf', pdfBytes,
      expect.objectContaining({
        preserveImagePages, preserveOriginalFigures: preserveOriginalArtwork, preserveOriginalEquations: preserveOriginalArtwork
      }));
    expect(callAIWithImageAndHistory).not.toHaveBeenCalled();
  });
  it('reads an allowed local PDF directly without requesting a picker or viewer extraction', async () => {
    vi.stubGlobal('chrome', { ...chrome, extension: { ...chrome.extension, isAllowedFileSchemeAccess: async () => true } });
    await processPdfDocument(input, 'file:///sample.pdf');
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][0]).toBe('file:///sample.pdf');
    expect(requestPdfFileSelectionViaMessage).not.toHaveBeenCalled();
    expect(getPdfMetadata.mock.calls[0][1]).toEqual(pdfBytes);
  });

  it('asks for the exact PDF in the file picker when file access is denied', async () => {
    vi.stubGlobal('chrome', { ...chrome, extension: { ...chrome.extension, isAllowedFileSchemeAccess: async () => false } });
    await processPdfDocument(input, 'file:///sample.pdf');
    expect(fetch).not.toHaveBeenCalled();
    expect(requestPdfFileSelectionViaMessage).toHaveBeenCalledExactlyOnceWith('file:///sample.pdf', expect.objectContaining({ processingRunId: input.processingRunId }));
  });

  it('rejects a picker result when the original tab switched to another local PDF during selection', async () => {
    const url = 'file:///sample.pdf';
    vi.stubGlobal('chrome', { ...chrome, extension: { isAllowedFileSchemeAccess: async () => false } });
    chrome.tabs.get.mockResolvedValueOnce({ id: input.tabId, url }).mockResolvedValueOnce({ id: input.tabId, url: 'file:///other.pdf' });
    await expect(processPdfDocument({ ...input, url }, url)).rejects.toMatchObject({ translationKey: 'errorSourcePageChanged' });
    expect(requestPdfFileSelectionViaMessage).toHaveBeenCalledOnce();
    expect(renderAllPdfPages).not.toHaveBeenCalled();
  });

  it('discards direct bytes when the file access grant changes during the read', async () => {
    const fileAccess = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    vi.stubGlobal('chrome', { ...chrome, extension: { isAllowedFileSchemeAccess: fileAccess } });
    const selected = new TextEncoder().encode('%PDF-1.4\nSelected file.').buffer;
    requestPdfFileSelectionViaMessage.mockResolvedValueOnce(selected);
    await processPdfDocument(input, 'file:///sample.pdf');
    expect(fetch).toHaveBeenCalledOnce();
    expect(requestPdfFileSelectionViaMessage).toHaveBeenCalledOnce();
    expect(getPdfMetadata.mock.calls[0][1]).toEqual(selected);
  });

  it('does not turn an oversized allowed local PDF into a picker request', async () => {
    vi.stubGlobal('chrome', { ...chrome, extension: { ...chrome.extension, isAllowedFileSchemeAccess: async () => true } });
    fetch.mockResolvedValue(new Response(pdfBytes, { headers: { 'Content-Length': '65' } }));
    await expect(processPdfDocument(input, 'file:///sample.pdf')).rejects.toMatchObject({ translationKey: 'errorPdfTooLarge' });
    expect(requestPdfFileSelectionViaMessage).not.toHaveBeenCalled();
    expect(callAIWithImageAndHistory).not.toHaveBeenCalled();
  });

  it('retains code fences and keeps prose containing pipes outside tables', async () => {
    getPdfMetadata.mockResolvedValue({ numPages: 1, metadata: {} });
    renderAllPdfPages.mockResolvedValue({ operationId: 'sample-operation', pages: [{ pageNum: 1, ref: 'sample-operation:1' }] });
    callAIWithImageAndHistory.mockResolvedValue(response('```js\nconst pipe = "a|b|c";\n```\n\nThe values a | b | c are alternatives.\n\n| Name | Value |\n| --- | --- |\n| A | B |'));
    const result = await processPdfDocument(input, 'https://example.org/article.pdf');
    expect(result.content).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'code', language: 'js', text: 'const pipe = "a|b|c";' }),
      expect.objectContaining({ type: 'paragraph', text: 'The values a | b | c are alternatives.' }),
      expect.objectContaining({ type: 'table', headers: ['Name', 'Value'], rows: [['A', 'B']] })
    ]));
  });

  it('reflows a figure as source pixels with its caption, without moving text across a page boundary', async () => {
    const draw = vi.fn();
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 600, height: 800, close })));
    vi.stubGlobal('OffscreenCanvas', class {
      getContext() { return { drawImage: draw }; }
      async convertToBlob() { return new Blob(['crop'], { type: 'image/jpeg' }); }
    });
    callAIWithImageAndHistory
      .mockResolvedValueOnce(response('An observation continues.\n\n[Figure: 100, 200, 500, 600]'))
      .mockResolvedValueOnce({ ...response('Figure 1. Calibration.\n\nAn afterword.'), result: {
        text: 'Figure 1. Calibration.\n\nAn afterword.', mergeWithPrevious: 'direct', metadata: {}
      } });
    const result = await processPdfDocument(input, 'https://example.org/article.pdf');
    expect(draw).toHaveBeenCalledExactlyOnceWith(expect.anything(), 60, 160, 240, 320, 0, 0, 240, 320);
    expect(result.content).toMatchObject([
      { type: 'paragraph', text: 'An observation continues.' },
      { type: 'image', src: 'data:image/jpeg;base64,Y3JvcA==' },
      { type: 'paragraph', text: 'Figure 1. Calibration.' },
      { type: 'paragraph', text: 'An afterword.' }
    ]);
    expect(result.markdown).toContain('[Figure]\n\nFigure 1.');
    expect(close).toHaveBeenCalledOnce();
  });

  it('keeps empty boundary cells and does not absorb prose containing a vertical bar into the table', async () => {
    callAIWithImageAndHistory.mockResolvedValueOnce(response([
      '| Sample | Value | Review |', '| --- | --- | --- |', '| | 28 | |',
      '| A | 31 | complete \\| recheck |', 'Compare 28 | 31 before processing.',
    ].join('\n'))).mockResolvedValueOnce(response(''));
    const result = await processPdfDocument(input, 'https://example.org/article.pdf');
    expect(result.content).toMatchObject([
      { type: 'table', headers: ['Sample', 'Value', 'Review'], rows: [['', '28', ''], ['A', '31', 'complete | recheck']] },
      { type: 'paragraph', text: 'Compare 28 | 31 before processing.' },
    ]);
  });

  it('preserves a code line matching the PDF metadata title and a repeated H1 later in the body', async () => {
    callAIWithImageAndHistory.mockResolvedValueOnce(response([
      '# Moon Landing', '', 'A procedure follows.', '', '~~~sh', '# Moon Landing', 'echo step', '~~~',
      '', '# Moon Landing', '', 'The second section.',
    ].join('\n'))).mockResolvedValueOnce(response(''));
    const result = await processPdfDocument(input, 'https://example.org/article.pdf');
    expect(result.content).toMatchObject([
      { type: 'paragraph', text: 'A procedure follows.' },
      { type: 'code', text: '# Moon Landing\necho step' },
      { type: 'heading', text: 'Moon Landing', level: 1 },
      { type: 'paragraph', text: 'The second section.' },
    ]);
  });

  it('asks for a page again after one malformed reply and stops after the second', async () => {
    const malformed = Object.assign(new Error('AI response is not valid JSON'), { code: 'parse_error' });
    callAIWithImageAndHistory.mockResolvedValueOnce(response('First page.')).mockRejectedValueOnce(malformed).mockResolvedValueOnce(response('Second page.'));
    const result = await processPdfDocument(input, 'https://example.org/document.pdf');
    expect(result.content.map(item => item.text)).toEqual(['First page.', 'Second page.']);
    expect(callAIWithImageAndHistory).toHaveBeenCalledTimes(3);

    callAIWithImageAndHistory.mockReset().mockResolvedValue({ result: { markdown: 'no text field' } });
    await expect(processPdfDocument(input, 'https://example.org/document.pdf')).rejects.toThrow('page 1');
    expect(callAIWithImageAndHistory).toHaveBeenCalledTimes(2);

    const refused = Object.assign(new Error('Invalid key'), { code: 'auth_error' });
    callAIWithImageAndHistory.mockReset().mockRejectedValue(refused);
    await expect(processPdfDocument(input, 'https://example.org/document.pdf')).rejects.toThrow('Invalid key');
    expect(callAIWithImageAndHistory).toHaveBeenCalledOnce();
  });

  it('keeps list numbers, nested items and wrapped items of the transcription', async () => {
    getPdfMetadata.mockResolvedValue({ numPages: 2, metadata: { title: 'Manual' } });
    callAIWithImageAndHistory.mockResolvedValueOnce(response('1. Open the box.\n\n2. Take out the parts:\n  - the frame\n  - the wheels\n\n[Figure]\n\n3. Read the\n   leaflet.'))
      .mockResolvedValueOnce(response('4. Close the box.\n\n> A quoted line.\n\nThe harbour opened in\n2015. It closed later.'));
    const { content } = await processPdfDocument(input, 'https://example.org/manual.pdf');
    expect(content).toEqual([
      { type: 'list', ordered: true, items: ['Open the box.', { html: 'Take out the parts:<ul><li>the frame</li><li>the wheels</li></ul>' }] },
      { type: 'paragraph', text: '[Figure]' },
      { type: 'list', ordered: true, start: 3, items: ['Read the leaflet.', 'Close the box.'] },
      { type: 'quote', text: 'A quoted line.' },
      { type: 'paragraph', text: 'The harbour opened in 2015. It closed later.' }
    ]);
  });

  it('joins a word cut in two by the page break', async () => {
    callAIWithImageAndHistory.mockResolvedValueOnce(response('The learning rate is low. A long learn-'))
      .mockResolvedValueOnce({ ...response(''), result: { text: 'ing phase follows.', mergeWithPrevious: 'direct', metadata: {} } });
    const { content } = await processPdfDocument(input, 'https://example.org/document.pdf');
    expect(content.map(item => item.text)).toEqual(['The learning rate is low. A long learning phase follows.']);
  });

  it('never treats a fenced comment or later body heading as the document title', async () => {
    getPdfMetadata.mockResolvedValue({ numPages: 2, metadata: {} });
    callAIWithImageAndHistory.mockResolvedValueOnce(response('~~~sh\n# Module setup\necho start\n~~~\n\n# Configuration')).mockResolvedValueOnce(response(''));
    const result = await processPdfDocument({ ...input, title: 'Reference Manual' }, 'https://example.org/article.pdf');
    expect(result.title).toBe('Reference Manual');
    expect(result.content).toMatchObject([
      { type: 'code', text: '# Module setup\necho start' },
      { type: 'heading', text: 'Configuration', level: 1 },
    ]);
  });

  it.each([
    ['An introduction.', '| Part | Weight |\n| --- | --- |\n| Main | 32 |', ['paragraph', 'table']],
    ['| Part | Weight |\n| --- | --- |\n| Main | 32 |', 'That concludes the measurement.', ['table', 'paragraph']],
    ['The prior section ends here.', '## A new section\n\nFurther measurements.', ['paragraph', 'heading', 'paragraph']],
  ])('preserves source block boundaries despite an incorrect continuation hint', async (first, second, types) => {
    callAIWithImageAndHistory.mockResolvedValueOnce(response(first)).mockResolvedValueOnce({
      ...response(second),
      result: { text: second, mergeWithPrevious: 'direct', metadata: {} },
    });
    const result = await processPdfDocument(input, 'https://example.org/document.pdf');
    expect(result.content.map(item => item.type)).toEqual(types);
    if (types.includes('table')) expect(result.content.find(item => item.type === 'table').rows).toEqual([['Main', '32']]);
  });

  it('keeps authored code and figure captions when a reported rectangle cannot be used', async () => {
    getPdfMetadata.mockResolvedValue({ numPages: 1, metadata: {} });
    renderAllPdfPages.mockResolvedValue({ operationId: 'sample-operation', pages: [{ pageNum: 1, ref: 'sample-operation:1' }] });
    vi.stubGlobal('createImageBitmap', vi.fn());
    callAIWithImageAndHistory.mockResolvedValue(response(
      '~~~\n[Figure: 100, 100, 600, 500]\n~~~\n\n[Figure: 0, 0, 1000, 1000]\n[Caption] Figure 1. Original caption.\n\n[Figure: 100, 150, 1010, 300]'
    ));
    const result = await processPdfDocument(input, 'https://example.org/article.pdf');
    expect(createImageBitmap).not.toHaveBeenCalled();
    expect(result.content).toMatchObject([
      { type: 'code', text: '[Figure: 100, 100, 600, 500]' },
      { type: 'paragraph', text: '[Figure]' },
      { type: 'paragraph', text: 'Figure 1. Original caption.' },
      { type: 'paragraph', text: '[Figure]' }
    ]);
  });

  it('keeps a same-page caption on the original crop so it paginates with the figure', async () => {
    getPdfMetadata.mockResolvedValue({ numPages: 1, metadata: {} });
    renderAllPdfPages.mockResolvedValue({ operationId: 'sample-operation', pages: [{ pageNum: 1, ref: 'sample-operation:1' }] });
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 600, height: 800, close() {} })));
    vi.stubGlobal('OffscreenCanvas', class {
      getContext() { return { drawImage() {} }; }
      async convertToBlob() { return new Blob(['crop'], { type: 'image/jpeg' }); }
    });
    callAIWithImageAndHistory.mockResolvedValue(response(
      '[Figure: 100, 100, 600, 500]\n[Caption] Figure 1. Original caption.\n\nThe next paragraph.'
    ));
    const result = await processPdfDocument(input, 'https://example.org/article.pdf');
    expect(result.content).toMatchObject([
      { type: 'image', caption: 'Figure 1. Original caption.' },
      { type: 'paragraph', text: 'The next paragraph.' }
    ]);
    expect(result.markdown).toContain('[Figure]\n\nFigure 1. Original caption.');
  });

  it('does not bind an authored line resembling an internal figure identifier to an image', async () => {
    getPdfMetadata.mockResolvedValue({ numPages: 1, metadata: {} });
    renderAllPdfPages.mockResolvedValue({ operationId: 'sample-operation', pages: [{ pageNum: 1, ref: 'sample-operation:1' }] });
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 600, height: 800, close() {} })));
    vi.stubGlobal('OffscreenCanvas', class {
      getContext() { return { drawImage() {} }; }
      async convertToBlob() { return new Blob(['crop'], { type: 'image/jpeg' }); }
    });
    callAIWithImageAndHistory.mockResolvedValue(response(
      '[[pdf-crop:1:2]]\n\n[Figure: 100, 100, 600, 500]\n[Caption] Original diagram.'
    ));
    const result = await processPdfDocument(input, 'https://example.org/document.pdf');
    expect(result.content).toMatchObject([
      { type: 'paragraph', text: '[[pdf-crop:1:2]]' },
      { type: 'image', caption: 'Original diagram.' }
    ]);
    expect(result.markdown).toBe('[[pdf-crop:1:2]]\n\n[Figure]\n\nOriginal diagram.');
  });
  it('retains one previous text turn, consumes page references in order, and disposes the result job', async () => {
    getPdfMetadata.mockResolvedValue({ numPages: 3, metadata: { title: 'Document title' } });
    renderAllPdfPages.mockResolvedValue({ operationId: 'sample-operation', pages: [1, 2, 3].map(pageNum => ({ pageNum, ref: `sample-operation:${pageNum}` })) });
    const histories = [];
    let page = 0;
    callAIWithImageAndHistory.mockImplementation(async (_system, _user, _image, history) => {
      histories.push(structuredClone(history));
      return response(`Page ${++page} content.`);
    });
    const result = await processPdfDocument(input, 'https://example.org/article.pdf');
    expect(renderAllPdfPages).toHaveBeenCalledOnce();
    expect(readRenderedPdfPage.mock.calls.map(([ref]) => ref)).toEqual(['sample-operation:1', 'sample-operation:2', 'sample-operation:3']);
    expect(histories.map(value => value.length)).toEqual([0, 2, 2]);
    expect(histories[2][1]).toEqual({ role: 'assistant', content: 'Page 2 content.' });
    expect(histories.slice(1).every(value => typeof value[0].content === 'string' && !JSON.stringify(value).includes('data:image/'))).toBe(true);
    expect(result.markdown).toBe('Page 1 content.\n\nPage 2 content.\n\nPage 3 content.');
    expect(removePdfOperation).toHaveBeenCalledWith('sample-operation');
  });

  it('preserves an exhausted request error and never admits later pages', async () => {
    getPdfMetadata.mockResolvedValue({ numPages: 3, metadata: {} });
    renderAllPdfPages.mockResolvedValue({ operationId: 'sample-operation', pages: [1, 2, 3].map(pageNum => ({ pageNum, ref: `sample-operation:${pageNum}` })) });
    const failure = Object.assign(new Error('Service unavailable'), { status: 503, retryExhausted: true });
    callAIWithImageAndHistory.mockResolvedValueOnce(response('First page.')).mockRejectedValue(failure);
    await expect(processPdfDocument(input, 'https://example.org/article.pdf')).rejects.toBe(failure);
    expect(callAIWithImageAndHistory).toHaveBeenCalledTimes(2);
    expect(readRenderedPdfPage).toHaveBeenCalledTimes(2);
    expect(removePdfOperation).toHaveBeenCalledWith('sample-operation');
  });
  it.each(['AI_RESPONSE_REFUSED', 'AI_RESPONSE_TRUNCATED', 'AI_MODEL_UNSUPPORTED_IMAGE'].flatMap(code =>
    ['file:///sample.pdf', 'https://example.org/article.pdf'].map(url => [code, url])
  ))('preserves %s without repeating an incompatible PDF request: %s', async (code, url) => {
    vi.useFakeTimers();
    callAIWithImageAndHistory.mockRejectedValue(Object.assign(new Error('The selected model cannot complete this request.'), { code }));
    const result = await settle(processPdfDocument(input, url));
    expect(result.error).toMatchObject({ code });
    expect(callAIWithImageAndHistory).toHaveBeenCalledTimes(1);
  });

  it.each(['file:///sample.pdf', 'https://example.org/article.pdf'])('retains all Gemini answer parts and their signatures between PDF pages: %s', async url => {
    const signed = [
      { type: 'thinking', thinking: 'A page comparison.', signature: 'sample-signature' },
      { type: 'text', text: '{"text":"Sample paragraph.","metadata":{}}', thoughtSignature: 'sample-thought-signature' }
    ];
    const histories = [];
    callAIWithImageAndHistory.mockImplementation(async (_system, _user, _image, history) => {
      histories.push(structuredClone(history));
      return { ...response('Sample paragraph.'), assistantMessage: signed };
    });
    await processPdfDocument({ ...input, provider: 'gemini' }, url);
    expect(histories.map(history => history.length)).toEqual([0, 2]);
    expect(histories[1][1]).toEqual({ role: 'assistant', content: signed });
  });

  it('preserves an unrelated heading whose length resembles the document title', async () => {
    callAIWithImageAndHistory.mockResolvedValueOnce(response('# Star Systems\n\nSample paragraph.'));
    const result = await processPdfDocument(input, 'https://example.org/article.pdf');
    expect(result.title).toBe('Moon Landing');
    expect(result.content.some(item => item.type === 'heading' && item.text === 'Star Systems')).toBe(true);
  });

  it('keeps a metadata title even when it equals the tab title', async () => {
    callAIWithImageAndHistory.mockResolvedValueOnce(response('# A chapter heading\n\nSample paragraph.'));
    const result = await processPdfDocument({ ...input, title: 'Moon Landing' }, 'https://example.org/article.pdf');
    expect(result.title).toBe('Moon Landing');
    expect(result.content.some(item => item.type === 'heading' && item.text === 'A chapter heading')).toBe(true);
  });

  it.each([{}, { text: null }, { text: 7 }, '{broken json'])('rejects malformed page data instead of counting it as a blank page: %j', async malformed => {
    vi.useFakeTimers();
    callAIWithImageAndHistory.mockResolvedValue({ ...response(''), result: malformed });
    const result = await settle(processPdfDocument(input, 'file:///sample.pdf'));
    expect(result.error).toBeInstanceOf(Error);
  });

  it('retains translatable page counts and page ownership in progress updates', async () => {
    await processPdfDocument(input, 'https://example.org/article.pdf');
    const updates = progressState.update.mock.calls.map(([state]) => state).filter(state => state.statusTranslationKey);
    expect(updates).toEqual(expect.arrayContaining([
      expect.objectContaining({ progress: 10, statusTranslationKey: 'statusRenderingPdfPages', statusTranslationParams: { pages: 2, count: 2 },
        status: tSync('statusRenderingPdfPages', 'en', { pages: 2, count: 2 }) }),
      ...[1, 2].map(page => expect.objectContaining({ statusTranslationKey: 'statusProcessingPdfPage', statusTranslationParams: { page, pages: 2 },
        status: tSync('statusProcessingPdfPage', 'en', { page, pages: 2 }) }))
    ]));
    expect(updates.every(state => state.status !== state.statusTranslationKey)).toBe(true);
  });

  it.each(['file:///sample.pdf', 'https://example.org/article.pdf'])('rejects incomplete extraction after a page fails: %s', async url => {
    vi.useFakeTimers();
    renderAllPdfPages.mockRejectedValue(Object.assign(new Error('PDF render incomplete'), { translationKey: 'errorPdfIncomplete', translationParams: { pages: '2' } }));
    const result = await settle(processPdfDocument(input, url));
    expect(result.error).toMatchObject({ translationKey: 'errorPdfIncomplete', translationParams: { pages: '2' } });
  });

  it('stops before AI admission when a complete one-parse render cannot be produced', async () => {
    getPdfMetadata.mockResolvedValue({ numPages: 4, metadata: { title: 'Moon Landing' } });
    renderAllPdfPages.mockRejectedValue(Object.assign(new Error('PDF render incomplete'), { translationKey: 'errorPdfIncomplete', translationParams: { pages: '2, 4' } }));
    await expect(processPdfDocument(input, 'https://example.org/article.pdf')).rejects.toMatchObject({ translationKey: 'errorPdfIncomplete', translationParams: { pages: '2, 4' } });
    expect(renderAllPdfPages).toHaveBeenCalledOnce();
    expect(readRenderedPdfPage).not.toHaveBeenCalled();
    expect(callAIWithImageAndHistory).not.toHaveBeenCalled();
  });

  it('accepts an explicitly empty page without making repeated AI requests', async () => {
    vi.useFakeTimers();
    callAIWithImageAndHistory.mockResolvedValueOnce(response('## Section\n\nSample paragraph.')).mockResolvedValue(response(''));
    const result = await settle(processPdfDocument(input, 'https://example.org/article.pdf'));
    expect(result.error).toBeUndefined();
    expect(callAIWithImageAndHistory).toHaveBeenCalledTimes(2);
    expect(result.value.content.some(item => item.text === 'Sample paragraph.')).toBe(true);
  });

  it('keeps a matching title when it is the only transcribed content', async () => {
    callAIWithImageAndHistory.mockResolvedValueOnce(response('# Moon Landing')).mockResolvedValue(response(''));
    const result = await processPdfDocument(input, 'https://example.org/article.pdf');
    expect(result.markdown).toBe('# Moon Landing');
    expect(result.content).toEqual([{ type: 'heading', level: 1, text: 'Moon Landing' }]);
  });

  it('passes the selected provider and operation identity through capture and AI requests', async () => {
    const checkCancelled = vi.fn();
    await processPdfDocument({ ...input, checkCancelled }, 'https://example.org/article.pdf');
    expect(renderAllPdfPages.mock.calls[0][4]).toMatchObject({ processingRunId: input.processingRunId, checkCancelled });
    expect(callAIWithImageAndHistory.mock.calls[0][7]).toMatchObject({ provider: 'openrouter', checkCancelled });
  });

  it('rejects an oversized web PDF before reading its body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('%PDF-1.4\nsample', { headers: { 'Content-Length': String(LIMITS.MAX_FILE_SIZE + 1) } })));
    await expect(processPdfDocument(input, 'https://example.org/article.pdf')).rejects.toThrow(/too large/i);
  });


  it('preserves valid page content when optional metadata fields have invalid types', async () => {
    callAIWithImageAndHistory.mockResolvedValue({ ...response('Sample paragraph.'), result: { text: 'Sample paragraph.', metadata: { title: 7, author: {}, date: null } } });
    const result = await processPdfDocument(input, 'https://example.org/article.pdf');
    expect(result.title).toBe('Moon Landing');
    expect(result.content.some(item => item.text === 'Sample paragraph.')).toBe(true);
    expect(callAIWithImageAndHistory).toHaveBeenCalledTimes(2);
  });

  it('omits empty assistant turns when a blank page appears between content pages', async () => {
    getPdfMetadata.mockResolvedValue({ numPages: 3, metadata: { title: 'Moon Landing' } });
    renderAllPdfPages.mockResolvedValue({ operationId: 'sample-operation', pages: [1, 2, 3].map(pageNum => ({ pageNum, ref: `sample-operation:${pageNum}`, ...image })) });
    const historySizes = [];
    callAIWithImageAndHistory.mockImplementation(async (_system, _user, _image, history) => {
      historySizes.push(history.length);
      return response(historySizes.length === 2 ? '' : 'Sample paragraph.');
    });
    await processPdfDocument(input, 'https://example.org/article.pdf');
    expect(historySizes).toEqual([0, 2, 2]);
  });
});
