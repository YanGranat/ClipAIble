import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectContentLanguage, detectLocalContentLanguage } from '../../scripts/translation/detection.js';
import { translateContent } from '../../scripts/translation/text.js';
import { detectEffectiveLanguage } from '../../scripts/utils/processing/pipeline-helpers.js';

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn() }));
vi.mock('../../scripts/utils/encryption.js', () => ({ decryptApiKey: async key => key, getDecryptedKeyCached: async key => key }));
vi.mock('../../scripts/locales.js', async original => ({ ...(await original()), getUILanguage: async () => 'en' }));

const originalI18n = chrome.i18n;
const options = { provider: 'openai' };
const polish = 'Naukowcy zmierzyli zawartość węgla w glebie i odkryli, że w ciągu dwudziestu lat spadła o prawie jedną trzecią.';
const russian = 'Учёные измерили содержание углерода в почве и обнаружили, что за двадцать лет оно снизилось почти на треть.';
const english = 'Researchers measured the carbon content of the soil and found that it had fallen by almost a third.';

/** Answers with the results that Chrome 159 returns for these samples. */
const classify = text => {
  const count = pattern => (text.match(pattern) || []).length;
  const scores = [['pl', count(/[ąćęłńóśźż]/g) ? count(/[a-ząćęłńóśźż]/gi) : 0], ['ru', count(/[а-яё]/gi)]];
  scores.push(['en', scores[0][1] ? 0 : count(/[a-z]/gi)]);
  const total = scores.reduce((sum, [, score]) => sum + score, 0) || 1;
  scores.sort((left, right) => right[1] - left[1]);
  return { isReliable: text.length > 30, languages: scores.filter(([, score]) => score).map(([language, score]) => ({ language, percentage: Math.round(score / total * 100) })) };
};
const reply = content => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }));

beforeEach(() => { chrome.i18n = { ...originalI18n, detectLanguage: vi.fn(async text => classify(text)) }; });
afterEach(() => { chrome.i18n = originalI18n; vi.unstubAllGlobals(); });

describe('source language', () => {
  it('names a language outside the character fallback for an Automatic document', async () => {
    const result = { content: [{ type: 'paragraph', text: polish.repeat(3) }] };
    await expect(detectEffectiveLanguage({ mode: 'automatic', language: 'auto' }, result, vi.fn())).resolves.toBe('pl');
    expect(result.detectedLanguage).toBe('pl');
  });

  it('classifies captions from more than their first lines and keeps an empty transcript unknown', async () => {
    const captions = [...Array(10).fill({ text: 'OK' }), ...Array(60).fill({ text: polish })];
    await expect(detectLocalContentLanguage(captions)).resolves.toBe('pl');
    await expect(detectLocalContentLanguage([{ text: '' }])).resolves.toBe('unknown');
  });

  it('does not pay a provider for a language that Chrome recognizes', async () => {
    vi.stubGlobal('fetch', vi.fn());
    await expect(detectContentLanguage([{ text: polish }], 'synthetic-key', 'gpt-example', options)).resolves.toBe('pl');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('sends a short sample when Chrome is unsure', async () => {
    chrome.i18n.detectLanguage.mockResolvedValue({ isReliable: false, languages: [] });
    vi.stubGlobal('fetch', vi.fn(async () => reply('pl')));
    await expect(detectContentLanguage([{ text: polish.repeat(300) }], 'synthetic-key', 'gpt-example', options)).resolves.toBe('pl');
    expect(JSON.parse(fetch.mock.calls[0][1].body).messages.at(-1).content.length).toBeLessThan(5200);
  });
});

describe('document already in the target language', () => {
  it('makes no paid request', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const input = { title: 'Почва теряет углерод', author: 'Анна Смирнова', content: [{ type: 'heading', text: 'Методы' }, { type: 'paragraph', text: russian }] };
    await expect(translateContent(input, 'ru', 'synthetic-key', 'gpt-example', undefined, options)).resolves.toEqual(input);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('translates only a foreign passage', async () => {
    const seen = [];
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => { seen.push(JSON.parse(init.body).messages[1].content); return reply('Перевод цитаты'); }));
    const content = [...Array(12).fill(0).map(() => ({ type: 'paragraph', text: russian })), { type: 'quote', text: english }];
    const result = await translateContent({ title: 'Почва', content }, 'ru', 'synthetic-key', 'gpt-example', undefined, options);
    expect(seen).toEqual([english]);
    expect(result.content.at(-1).text).toBe('Перевод цитаты');
    expect(result.content[0].text).toBe(russian);
  });

  it.each([['another language', 'en'], ['Chinese, which covers two scripts', 'zh']])('still translates a document into %s', async (_name, target) => {
    vi.stubGlobal('fetch', vi.fn(async () => reply('Translated')));
    const result = await translateContent({ content: [{ type: 'paragraph', text: russian }] }, target, 'synthetic-key', 'gpt-example', undefined, options);
    expect(result.content[0].text).toBe('Translated');
  });

  it('still translates everything when Chrome is unsure about the document', async () => {
    chrome.i18n.detectLanguage.mockResolvedValue({ isReliable: false, languages: [{ language: 'ru', percentage: 100 }] });
    vi.stubGlobal('fetch', vi.fn(async () => reply('Готово')));
    await translateContent({ title: 'Почва', content: [{ type: 'paragraph', text: russian }] }, 'ru', 'synthetic-key', 'gpt-example', undefined, options);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
