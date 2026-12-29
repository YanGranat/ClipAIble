import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ ai: vi.fn(), cancel: vi.fn(), progress: vi.fn() }));
vi.mock('../../scripts/api/index.js', () => ({ callAI: mocks.ai, getProviderFromModel: () => 'openai' }));
vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn() }));
vi.mock('../../scripts/translation/index.js', () => ({ detectLanguageByCharacters: () => 'en' }));
vi.mock('../../scripts/utils/ui-language.js', () => ({ getUILanguageCached: async () => 'en' }));
vi.mock('../../scripts/utils/pipeline-helpers.js', () => ({
  getAIRequestOptions: data => ({ provider: data.provider, processingRunId: data.processingRunId }),
  getProcessingCallbacks: () => ({ updateState: vi.fn(), updateProgress: mocks.progress, checkCancellation: mocks.cancel })
}));
import { getSelectorsFromAI, processWithExtractMode } from '../../scripts/processing/modes.js';
import { splitHtmlIntoChunks } from '../../scripts/extraction/html-utils.js';
import { CONFIG } from '../../scripts/utils/config.js';

const data = { url: 'https://example.org/measurements', title: 'Independent measurements', apiKey: 'synthetic-key', model: 'custom/text-engine', provider: 'openai', processingRunId: 'synthetic-run' };
const shared = [
  { type: 'heading', level: 2, text: 'Measurements' },
  { type: 'paragraph', text: 'The first observation describes the measured response.' },
  { type: 'paragraph', text: 'The second observation records <strong>independent</strong> controls.' },
  { type: 'paragraph', text: 'The method includes the following steps.' },
  { type: 'list', ordered: false, items: ['Record the sample.', 'Compare the control.'] }
];
function sharedHtml() {
  return '<h2>Measurements</h2><p>' + shared[1].text + '</p><p>' + shared[2].text + '</p><p>' + shared[3].text + '</p><ul><li>Record the sample.</li><li>Compare the control.</li></ul>';
}
function input() {
  const tail = 'The final observation includes all recorded values. '.repeat(90).trim();
  const html = '<div>' + ' '.repeat(CONFIG.CHUNK_SIZE - CONFIG.CHUNK_OVERLAP) + '</div><article>' + sharedHtml() + '<p>' + tail + '</p></article>';
  const chunks = splitHtmlIntoChunks(html);
  expect(chunks).toHaveLength(2);
  expect(chunks.join('')).toBe(html);
  return { html, tail };
}
beforeEach(() => { vi.clearAllMocks(); mocks.ai.mockReset(); mocks.cancel.mockReset(); });

describe('AI extraction chunk boundaries', () => {
  const pageUrl = 'https://reader:page-password@example.org/measurements?session=page-ticket#section';
  const sourceImage = '/figure.png?signature=asset-ticket&amp;width=900';
  const sourceLink = '/reference?access=reference-ticket';
  const projectedSource = `<html><head><meta name="csrf-token" content="meta-ticket">
    <meta property="article:published_time" content="2031-04-12">
    <script>const example = '<div class="script-ticket';</script></head><body>
    <article id="findings" class="document-body" data-state="app-ticket">
    <div hidden><div>hidden-ticket</div></div>
    <form action="/submit"><input value="field-ticket"><textarea>editor-ticket</textarea></form>
    <template><p>template-ticket</p></template><iframe srcdoc="embedded-ticket">frame-ticket</iframe>
    <p>Comparison of <a href="${sourceLink}" onclick="event-ticket">measurements</a>.</p>
    <p>See <a href="#measurements">the table</a> for details.</p>
    <picture><source srcset="data:image/png;base64,inline-ticket 1x, /figure-hd.png?signature=second-image-ticket 2x">
    <img src="${sourceImage}" alt="Sample chart"></picture>
    <h2 id="measurements" data-testid="unrelated-test-id">Measured values</h2>
    <table><tr><th>Control</th><td>42</td></tr></table></article></body></html>`;
  const absent = /(?:-ticket|page-password|event-ticket|unrelated-test-id)/;

  it('sends structural selector cues without private DOM state or page credentials', async () => {
    mocks.ai.mockResolvedValueOnce({ content: 'article.document-body', exclude: [] });
    await getSelectorsFromAI(projectedSource, pageUrl, data.title, data.apiKey, data.model);
    const prompt = mocks.ai.mock.calls[0][1];
    expect(prompt).not.toMatch(absent);
    expect(prompt).toContain('https://example.org/measurements');
    expect(prompt).toContain('<article id="findings" class="document-body">');
    expect(prompt).toContain('<h2 id="measurements">Measured values</h2>');
    expect(prompt).toContain('<a href="#measurements">the table</a>');
    expect(prompt).toContain('<meta property="article:published_time" content="2031-04-12">');
    expect(prompt).toContain('<table><tr><th>Control</th><td>42</td></tr></table>');
  });

  it('restores source URLs to local export content after masked extraction', async () => {
    mocks.ai.mockImplementationOnce(async (_system, prompt) => {
      expect(prompt).not.toMatch(absent);
      const href = /<a href="(https:\/\/clipaible\.invalid\/[^\"]+)">measurements/.exec(prompt)?.[1];
      const src = /<img src="(https:\/\/clipaible\.invalid\/[^\"]+)" alt="Sample chart"/.exec(prompt)?.[1];
      const alternate = /<source srcset="(https:\/\/clipaible\.invalid\/[^\" ]+) 1x, (https:\/\/clipaible\.invalid\/[^\" ]+) 2x/.exec(prompt);
      expect(href).toBeDefined();
      expect(src).toBeDefined();
      expect(alternate?.[1]).toBeDefined();
      expect(alternate?.[2]).toBeDefined();
      return { content: [
        { type: 'paragraph', text: `Comparison of <a href="${href}">measurements</a>.` },
        { type: 'image', src, alt: 'Sample chart' },
        { type: 'image', src: alternate[2], alt: 'High-resolution chart' }
      ] };
    });
    const result = await processWithExtractMode({ ...data, html: projectedSource, url: pageUrl });
    expect(result.content[0].html).toBe(`Comparison of <a href="${sourceLink}">measurements</a>.`);
    expect(result.content[1].src).toBe('https://example.org/figure.png?signature=asset-ticket&width=900');
    expect(result.content[2].src).toBe('https://example.org/figure-hd.png?signature=second-image-ticket');
    expect(projectedSource).toContain('field-ticket');
  });

  it('protects every request in multi-chunk extraction', async () => {
    const { html, tail } = input();
    const source = `<input value="first-field-ticket">${html}<div data-state="last-state-ticket">Last note.</div>`;
    mocks.ai.mockResolvedValueOnce({ content: shared });
    mocks.ai.mockResolvedValueOnce({ content: [...shared, { type: 'paragraph', text: tail }] });
    const result = await processWithExtractMode({ ...data, html: source, url: pageUrl });
    expect(result.content.at(-1).text).toBe(tail);
    expect(mocks.ai).toHaveBeenCalledTimes(2);
    for (const call of mocks.ai.mock.calls) expect(call[1]).not.toMatch(absent);
  });

  it('keeps title metadata once when a single-chunk response includes its source H1 after publisher metadata', async () => {
    const publication = { type: 'paragraph', text: 'Published on: April 12, 2031' };
    mocks.ai.mockResolvedValueOnce({ title: data.title, content: [publication, { type: 'heading', level: 1, text: data.title }, { type: 'paragraph', text: 'An authored observation.' }] });
    const result = await processWithExtractMode({ ...data, html: '<article><time>April 12, 2031</time><h1>Independent measurements</h1><p>An authored observation.</p></article>' });
    expect(result.title).toBe(data.title);
    expect(result.content.map(item => item.text)).toEqual([publication.text, 'An authored observation.']);
    expect(mocks.ai).toHaveBeenCalledTimes(1);
  });

  it('uses the whole original source for title ownership after merging multiple chunk responses', async () => {
    const { html, tail } = input();
    const source = html.replace('<article>', '<article><h1>Independent measurements</h1>');
    mocks.ai.mockResolvedValueOnce({ title: data.title, content: [{ type: 'paragraph', text: '7 min read' }, { type: 'heading', level: 1, text: data.title }, ...shared] });
    mocks.ai.mockResolvedValueOnce({ content: [{ type: 'paragraph', text: tail }] });
    const result = await processWithExtractMode({ ...data, html: source });
    expect(result.title).toBe(data.title);
    expect(result.content.some(item => item.type === 'heading' && item.level === 1)).toBe(false);
    expect(result.content.filter(item => item.type === 'heading' && item.text === 'Measurements')).toHaveLength(1);
    expect(result.content[0].text).toBe('7 min read');
    expect(mocks.ai).toHaveBeenCalledTimes(2);
  });

  it('sends a block at the boundary to the model once and keeps its heading and rich list', async () => {
    const { html, tail } = input();
    const first = { title: data.title, author: 'Example Author', publishDate: '2031-04-12', content: structuredClone(shared) };
    const last = { content: [{ type: 'paragraph', text: tail }] };
    const untouched = structuredClone([first, last]);
    expect(splitHtmlIntoChunks(html)[1]).not.toContain('Measurements');
    mocks.ai.mockResolvedValueOnce(first).mockResolvedValueOnce(last);
    const result = await processWithExtractMode({ ...data, html });
    expect(result.content.filter(item => item.type === 'heading' && item.text === 'Measurements')).toHaveLength(1);
    expect(result.content).toHaveLength(6);
    expect(result.content[2]).toMatchObject({ html: shared[2].text, text: 'The second observation records independent controls.' });
    expect(result.content[4].items).toEqual([{ html: 'Record the sample.' }, { html: 'Compare the control.' }]);
    expect(result.content.at(-1).text).toBe(tail);
    expect([first, last]).toEqual(untouched);
    expect(result).toMatchObject({ title: data.title, author: first.author, publishDate: first.publishDate });
    expect(mocks.ai).toHaveBeenCalledTimes(2);
    for (const call of mocks.ai.mock.calls) expect(call[5]).toEqual({ provider: 'openai', processingRunId: data.processingRunId });
  });

  it.each([[{}], [{ content: null }], [{ article: [] }]])('asks again instead of dropping a part of the article whose reply is %j', async malformed => {
    const { html, tail } = input();
    mocks.ai.mockResolvedValueOnce({ title: data.title, content: structuredClone(shared) }).mockResolvedValueOnce(malformed)
      .mockResolvedValueOnce([{ type: 'paragraph', text: tail }]);
    const result = await processWithExtractMode({ ...data, html });
    expect(result.content.at(-1).text).toBe(tail);
    expect(mocks.ai).toHaveBeenCalledTimes(3);
  });

  it('reports a part of the article that has no usable reply', async () => {
    const { html } = input();
    mocks.ai.mockResolvedValueOnce({ title: data.title, content: structuredClone(shared) }).mockResolvedValue({});
    await expect(processWithExtractMode({ ...data, html })).rejects.toBeInstanceOf(Error);
    expect(mocks.ai).toHaveBeenCalledTimes(3);
  });

  it('preserves real repeated prose away from the chunk boundary', async () => {
    const { html, tail } = input();
    const repeated = { type: 'paragraph', text: 'A repeated observation can belong to a different section.' };
    mocks.ai.mockResolvedValueOnce({ content: [repeated, ...structuredClone(shared)] });
    mocks.ai.mockResolvedValueOnce({ content: [{ type: 'paragraph', text: tail }, { ...repeated }] });
    const result = await processWithExtractMode({ ...data, html });
    expect(result.content.filter(item => item.text === repeated.text)).toHaveLength(2);
    expect(result.content.at(0).text).toBe(repeated.text);
    expect(result.content.at(-1).text).toBe(repeated.text);
  });

  it('does not publish a partial result or dispatch another chunk after cancellation', async () => {
    const { html } = input();
    const reason = new Error('Synthetic owner cancelled');
    mocks.ai.mockImplementationOnce(async () => { mocks.cancel.mockRejectedValue(reason); return { content: shared }; });
    await expect(processWithExtractMode({ ...data, html })).rejects.toBe(reason);
    expect(mocks.ai).toHaveBeenCalledTimes(1);
  });

  it('rejects cancellation after the final provider response before publishing content', async () => {
    const { html, tail } = input();
    const reason = new Error('Synthetic owner cancelled after response');
    mocks.ai.mockResolvedValueOnce({ content: shared }).mockImplementationOnce(async () => {
      mocks.cancel.mockRejectedValue(reason);
      return { content: [{ type: 'paragraph', text: tail }] };
    });
    await expect(processWithExtractMode({ ...data, html })).rejects.toBe(reason);
    expect(mocks.ai).toHaveBeenCalledTimes(2);
  });
});

it('retries an unreadable single response once and preserves its text', async () => {
  mocks.ai.mockReset().mockRejectedValueOnce(Object.assign(new Error('Incomplete JSON'), { code: 'parse_error' }))
    .mockResolvedValueOnce([{ type: 'paragraph', text: 'Current readings.' }]);
  const result = await processWithExtractMode({ ...data, html: '<p>Current readings.</p>' });
  expect(result.content[0].text).toBe('Current readings.');
  expect(mocks.ai).toHaveBeenCalledTimes(2);
});

it('always advances on a long unbroken passage with a small chunk limit', () => {
  const chunks = splitHtmlIntoChunks('<p>' + 'a'.repeat(120) + '</p>', 20, 30);
  expect(chunks.length).toBeLessThan(12);
  expect(chunks.every(chunk => chunk.length > 0 && chunk.length <= 20)).toBe(true);
});
