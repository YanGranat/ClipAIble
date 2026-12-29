import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { processPdfDocument } from '../../scripts/processing/pdf.js';

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn(), criticalLog: vi.fn() }));
vi.mock('../../scripts/utils/ui-language.js', () => ({ getUILanguageCached: async () => 'en' }));
vi.mock('../../scripts/utils/encryption.js', () => ({ decryptApiKey: async key => key, getDecryptedKeyCached: async key => key }));
vi.mock('../../scripts/utils/pipeline-helpers.js', () => ({
  checkCancellation: vi.fn(), updateProgress: vi.fn(), getAIRequestOptions: data => ({ provider: data.provider }),
  getProcessingCallbacks: () => ({ updateState: vi.fn(), updateProgress: vi.fn(async () => {}), checkCancellation: async () => {} })
}));
vi.mock('../../scripts/api/pdf-offscreen.js', () => ({
  extractPdfViaOffscreen: vi.fn(), getPdfMetadata: async () => ({ numPages: 3, metadata: { title: 'Field report' } }),
  renderAllPdfPages: async () => ({ operationId: 'operation', pages: [1, 2, 3].map(pageNum => ({ pageNum, ref: String(pageNum) })) }),
  readRenderedPdfPage: async ref => 'data:image/png;base64,' + Buffer.from('page ' + ref).toString('base64')
}));
vi.mock('../../scripts/api/pdf-operation-storage.js', () => ({ removePdfOperation: vi.fn(async () => {}) }));
vi.mock('../../scripts/api/pdf-selection.js', () => ({ requestPdfFileSelectionViaMessage: vi.fn() }));
vi.mock('../../scripts/api/pdf-storage.js', () => ({ getPdfData: vi.fn(), savePdfData: vi.fn(async () => {}), removePdfData: vi.fn(), validatePdfData: vi.fn() }));

/** The documented prefix check: a thinking block is valid only after the exact turns that produced it. */
const fingerprint = (system, messages) => createHash('sha256').update(JSON.stringify([system, messages])).digest('hex');
let requests;
beforeEach(() => {
  requests = [];
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    if (!String(url).includes('api.anthropic.com')) return new Response(new TextEncoder().encode('%PDF-1.4\nsample'));
    const body = JSON.parse(init.body);
    requests.push(body);
    for (const [index, message] of body.messages.entries()) {
      if (!Array.isArray(message.content)) continue;
      for (const [position, block] of message.content.entries()) {
        if (block.type === 'thinking' && block.signature !== fingerprint(body.system, body.messages.slice(0, index))) {
          return new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error',
            message: `messages.${index}.content.${position}: Invalid \`signature\` in \`thinking\` block. The block is bound to a different conversation.` } }), { status: 400 });
        }
      }
    }
    return new Response(JSON.stringify({ stop_reason: 'end_turn', content: [
      { type: 'thinking', thinking: '', signature: fingerprint(body.system, body.messages) },
      { type: 'text', text: JSON.stringify({ text: `Paragraph ${requests.length}.`, mergeWithPrevious: 'no', metadata: {} }) }
    ] }));
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

it.each(['claude-sonnet-5-5', 'claude-sonnet-5-6', 'claude-fable-5-2'])('reads every page of a PDF with %s', async model => {
  const result = await processPdfDocument({ tabId: 1, mode: 'extract', apiKey: 'synthetic-key', provider: 'claude', model, processingRunId: 'd6ebd07b-048e-48fd-8d04-d15032dd7615' }, 'https://example.org/report.pdf');
  expect(result.content.map(item => item.text).join(' ')).toMatch(/Paragraph 1.*Paragraph 2.*Paragraph 3/);
  expect(requests).toHaveLength(3);
  expect(requests[1].messages[1]).toMatchObject({ role: 'assistant', content: [{ type: 'text', text: expect.stringContaining('Paragraph 1') }] });
});
