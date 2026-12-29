import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { handleExtractContentOnly } from '../../scripts/message-handlers/complex.js';
import { generateSummary, generateKeyTheses } from '../../scripts/translation/index.js';
import { extractYouTubeSubtitles } from '../../scripts/extraction/video-subtitles.js';
import { createNotification } from '../../scripts/background/notifications.js';
import { isPopupOpen } from '../../scripts/background/popup-connection.js';
import { UI_LOCALES } from '../../scripts/locales.js';

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logError: vi.fn(), logWarn: vi.fn(), logDebug: vi.fn() }));
vi.mock('../../scripts/translation/index.js', () => ({ generateSummary: vi.fn(), generateKeyTheses: vi.fn() }));
vi.mock('../../scripts/extraction/video-subtitles.js', () => ({ extractYouTubeSubtitles: vi.fn() }));
vi.mock('../../scripts/background/popup-connection.js', () => ({ isPopupOpen: vi.fn(() => false) }));
vi.mock('../../scripts/background/notifications.js', () => ({ createNotification: vi.fn(async () => {}) }));

let stored;
const video = 'https://www.youtube.com/watch?v=sample-video';
beforeEach(() => {
  stored = { ui_language: 'en' };
  chrome.storage.local.get.mockReset().mockImplementation(async keys => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map(key => [key, stored[key]])));
  chrome.storage.local.set.mockReset().mockImplementation(async values => { Object.assign(stored, values); });
  chrome.tabs.get = vi.fn(async id => ({ id, url: video }));
  createNotification.mockClear(); generateSummary.mockReset(); generateKeyTheses.mockReset(); extractYouTubeSubtitles.mockReset();
  isPopupOpen.mockReturnValue(false);
});
afterEach(() => vi.clearAllMocks());

async function run(prefix, data = {}) {
  const article = async () => ({ title: 'Article A', content: [{ type: 'paragraph', text: 'Text' }] });
  const respond = vi.fn();
  const stop = vi.fn(async () => {});
  handleExtractContentOnly({ data: { url: 'https://a.test/one', title: 'Article A', html: '<p>Text</p>', apiKey: 'k', model: 'gpt-6.2-sol', provider: 'openai', mode: 'selector', tabId: 7,
    [prefix === 'summary' ? 'autoGenerateSummary' : 'autoGenerateKeyTheses']: true, ...data } }, {}, respond, article, article, article, vi.fn(), stop);
  await vi.waitFor(() => expect(stop).toHaveBeenCalled());
  return respond;
}

for (const [prefix, generate] of [['summary', generateSummary], ['key_theses', generateKeyTheses]]) {
  it(`${prefix}: a failure is announced with its article when the popup is closed`, async () => {
    generate.mockRejectedValue(Object.assign(new Error('402'), { translationKey: 'errorApiQuotaExceeded' }));
    await run(prefix);
    expect(stored[`${prefix}_error_translation`]).toEqual({ key: 'errorApiQuotaExceeded', params: {} });
    expect(createNotification).toHaveBeenCalledExactlyOnceWith(UI_LOCALES.en.errorApiQuotaExceeded + '\nArticle A');
  });

  it(`${prefix}: an open popup shows the failure itself`, async () => {
    isPopupOpen.mockReturnValue(true);
    generate.mockRejectedValue(new Error('No'));
    await run(prefix);
    expect(createNotification).not.toHaveBeenCalled();
  });

  it(`${prefix}: captions are read by the background task that owns the generation`, async () => {
    generate.mockResolvedValue({ summary: 'S', keyTheses: 'S' });
    extractYouTubeSubtitles.mockResolvedValue({ subtitles: [{ text: 'Caption' }], metadata: { title: 'Clip' } });
    const respond = await run(prefix, { url: video, title: 'Tab', html: '' });
    expect(respond).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ success: true, extracting: true }));
    expect(generate.mock.calls[0][0]).toMatchObject({ title: 'Clip', contentItems: [{ type: 'paragraph', text: 'Caption' }] });
    expect(stored).toMatchObject({ [`${prefix}_text`]: 'S', [`${prefix}_article_title`]: 'Clip' });
  });

  it.each([
    ['errorSourcePageChanged', () => chrome.tabs.get.mockResolvedValueOnce({ id: 7, url: video + '&t=1s' }).mockResolvedValueOnce({ id: 7, url: 'https://www.youtube.com/watch?v=other' })],
    ['errorTabClosedDuringProcessing', () => chrome.tabs.get.mockRejectedValue(new Error('No tab with id: 7.'))],
    ['errorNoSubtitles', () => extractYouTubeSubtitles.mockRejectedValue(new Error('all methods failed'))]
  ])(`${prefix}: reports %s instead of generating from the wrong source`, async (key, arrange) => {
    extractYouTubeSubtitles.mockResolvedValue({ subtitles: [{ text: 'Caption' }], metadata: {} });
    arrange();
    await run(prefix, { url: video, title: 'Clip', html: '' });
    expect(stored[`${prefix}_error_translation`]?.key).toBe(key);
    expect(generate).not.toHaveBeenCalled();
  });
}
