import { afterEach, expect, it, vi } from 'vitest';
import { translateContent, translateText } from '../../scripts/translation/text.js';

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn() }));
vi.mock('../../scripts/utils/encryption.js', () => ({ decryptApiKey: async key => key, getDecryptedKeyCached: async key => key }));
vi.mock('../../scripts/locales.js', async original => ({ ...(await original()), getUILanguage: async () => 'en' }));
vi.mock('../../scripts/state/processing.js', () => ({ isCancelled: () => false, PROCESSING_STAGES: { TRANSLATING: { id: 'translating' } }, updateState: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); });

const options = { provider: 'openai' };
const reply = (content, finish_reason = 'stop') => new Response(JSON.stringify({ choices: [{ finish_reason, message: { content } }] }));
const translate = text => translateText(text, 'Japanese', 'synthetic-key', 'gpt-example', options);
const report = '<a href="https://shop.example/item?id=1">the first report</a>';
const history = '<a href="https://reference.example/articles/Light#History">the history section</a>';

it('keeps each destination with its own words when the target language reorders links', async () => {
  let prompt;
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    prompt = JSON.parse(init.body).messages[1].content;
    return reply('<a href="#2">歴史の節</a>の前に<a href="#1">最初の報告書</a>を読む');
  }));
  const result = await translate(`Read ${report} before ${history}`);
  expect(prompt).toBe('Read <a href="#1">the first report</a> before <a href="#2">the history section</a>');
  expect(result).toBe('<a href="https://reference.example/articles/Light#History">歴史の節</a>の前に<a href="https://shop.example/item?id=1">最初の報告書</a>を読む');
});

it('keeps destinations when the translation adds or splits markup', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => reply('<a href="#1">報告書</a>の<em>前</em>に<a href="#2">歴史</a>の<a href="#2">節</a>')));
  expect(await translate(`Read ${report} before ${history}`)).toBe(
    '<a href="https://shop.example/item?id=1">報告書</a>の<em>前</em>に<a href="https://reference.example/articles/Light#History">歴史</a>の<a href="https://reference.example/articles/Light#History">節</a>');
});

it('keeps a moved footnote marker with its own note and one copy of its anchor', async () => {
  const source = 'Water<sup id="ref-1"><a href="#note-1">[1]</a></sup> and light<sup id="ref-2"><a href="#note-2">[2]</a></sup>';
  vi.stubGlobal('fetch', vi.fn(async () => reply('光<sup id="3"><a href="#4">[2]</a></sup>と水<sup id="1"><a href="#2">[1]</a></sup><sup id="1"></sup>')));
  expect(await translate(source)).toBe('光<sup id="ref-2"><a href="#note-2">[2]</a></sup>と水<sup id="ref-1"><a href="#note-1">[1]</a></sup><sup></sup>');
});

it('never publishes a destination that is absent from the source', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => reply('<a href="#1">報告書</a> <a href="https://attacker.example/login">ここ</a> <a href="#7">次</a>')));
  expect(await translate(report)).toBe('<a href="https://shop.example/item?id=1">報告書</a> <a>ここ</a> <a>次</a>');
});

it.each(['<p>[NO_TRANSLATION_NEEDED]</p>', '[NO_TRANSLATION_NEEDED].', '"[NO_TRANSLATION_NEEDED]"'])('keeps the source when the unchanged marker is decorated: %s', async marker => {
  vi.stubGlobal('fetch', vi.fn(async () => reply(marker)));
  expect(await translate('<b>GitHub</b>')).toBe('<b>GitHub</b>');
});

it('splits a batch that exceeds the model output limit instead of failing the document', async () => {
  const sizes = [];
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    const body = JSON.parse(init.body), content = body.messages[1].content;
    if (!body.response_format) { sizes.push(1); return reply('訳 ' + content); }
    const fields = JSON.parse(content.slice(content.indexOf('\n') + 1));
    sizes.push(fields.length);
    return fields.length > 2 ? reply('{"translations":{"0":"', 'length') : reply(JSON.stringify({ translations: fields.map(field => '訳 ' + field) }));
  }));
  const content = ['One', 'Two', 'Three', 'Four'].map(text => ({ type: 'paragraph', text }));
  const result = await translateContent({ content }, 'ja', 'synthetic-key', 'gpt-example', undefined, options);
  expect(result.content.map(item => item.text)).toEqual(['訳 One', '訳 Two', '訳 Three', '訳 Four']);
  expect(sizes).toEqual([4, 2, 2]);
});
