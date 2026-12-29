import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logDebug: vi.fn(), logError: vi.fn(), logWarn: vi.fn() }));
vi.mock('../../scripts/utils/config.js', () => ({ CONFIG: {
  VIDEO_SUBTITLES_TIMEOUT: 60000, VIDEO_SUBTITLES_CHECK_INTERVAL: 200,
  VIDEO_SUBTITLES_WAIT_INTERVAL: 100, VIDEO_SUBTITLES_RETRY_DELAY_1: 100, VIDEO_SUBTITLES_RETRY_DELAY_2: 100
} }));
import { extractYouTubeSubtitles } from '../../scripts/extraction/video-subtitles.js';

describe('YouTube player response ownership', () => {
  let dom, pageFetch, messages;
  const player = videoId => ({ videoDetails: { videoId }, captions: { playerCaptionsTracklistRenderer: {
    captionTracks: [{ languageCode: 'en', baseUrl: `https://www.youtube.com/api/timedtext?v=${videoId}&source=cached` }]
  } } });
  const transcript = JSON.stringify({ events: [{ tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: 'Current transcript' }] }] });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    dom = new JSDOM('<title>Sample video</title><body></body>', { url: 'https://www.youtube.com/watch?v=current-video' });
    Object.defineProperty(dom.window.document, 'readyState', { value: 'complete' });
    dom.window.yt = { config_: { INNERTUBE_API_KEY: 'example-public-player-key' } };
    messages = [];
    dom.window.document.addEventListener('ClipAIbleSubtitleMessage', event => messages.push(event.detail));
    pageFetch = vi.fn(async url => String(url).includes('source=cached')
      ? { ok: true, text: async () => transcript }
      : { ok: false, status: 503, text: async () => '' });
    vi.stubGlobal('chrome', {
      runtime: { id: 'test-extension-id', onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
      tabs: { sendMessage: vi.fn(async () => ({ success: true })) },
      storage: { local: { get: vi.fn(async () => ({})), remove: vi.fn(async () => {}) } },
      scripting: { executeScript: vi.fn(async options => {
        if (options.func.name !== 'extractYouTubeSubtitlesInlined') return [{ result: null }];
        const invoke = new Function('window', 'document', 'navigator', 'fetch', 'CustomEvent', 'chrome', 'args',
          `return (${options.func.toString()})(...args);`);
        return [{ result: await invoke(dom.window, dom.window.document, dom.window.navigator, pageFetch, dom.window.CustomEvent, undefined, options.args) }];
      }) }
    });
  });
  afterEach(() => {
    vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); dom.window.close();
  });
  async function settle(targetLanguage, sourceLanguage) {
    let settled = false;
    const result = extractYouTubeSubtitles(7, targetLanguage, sourceLanguage).then(value => { settled = true; return { value }; }, error => { settled = true; return { error }; });
    await vi.advanceTimersByTimeAsync(10000);
    expect(settled).toBe(true);
    return result;
  }

  it('rejects stale cached captions instead of exporting the preceding video', async () => {
    dom.window.ytInitialPlayerResponse = player('previous-video');
    expect((await settle()).error).toBeInstanceOf(Error);
    expect(pageFetch.mock.calls.some(([url]) => String(url).includes('v=previous-video'))).toBe(false);
    expect(messages.some(message => message.result)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('preserves a matching player transcript and timing', async () => {
    dom.window.ytInitialPlayerResponse = player('current-video');
    expect((await settle()).value).toMatchObject({ subtitles: [{ start: 1, duration: 2, text: 'Current transcript' }] });
    expect(pageFetch.mock.calls.some(([url]) => String(url).includes('v=current-video&source=cached'))).toBe(true);
  });

  it('returns captions without broadcasting page diagnostics or language preferences', async () => {
    const broadcast = vi.spyOn(dom.window, 'postMessage');
    dom.window.ytInitialPlayerResponse = player('current-video');
    pageFetch.mockRejectedValueOnce(new Error('Private diagnostic from the player'));
    const { value } = await settle('fr', 'de');
    expect(value.subtitles[0].text).toBe('Current transcript');
    expect(messages).toEqual([{
      type: 'ClipAIbleYouTubeSubtitles', action: 'youtubeSubtitlesResult',
      requestId: expect.any(String), result: expect.objectContaining({ subtitles: value.subtitles })
    }]);
    expect(console.log).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('keeps page exceptions out of the failure message and browser console', async () => {
    Object.defineProperty(dom.window.document, 'title', { get: () => { throw new Error('Private title'); } });
    const { error } = await settle();
    expect(error.message).not.toContain('Private title');
    expect(messages).toEqual([{
      type: 'ClipAIbleYouTubeSubtitles', action: 'youtubeSubtitlesResult',
      requestId: expect.any(String), error: expect.stringMatching(/No subtitles found/)
    }]);
    expect(console.error).not.toHaveBeenCalled();
    expect(console.log).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, false, 'ja-asr'],
    ['fr', false, 'fr-manual'],
    [undefined, true, 'fr-manual']
  ])('selects the requested or best supported caption track (%s, second ASR=%s)', async (language, secondAutomaticTrack, expected) => {
    const response = player('current-video');
    const captions = response.captions.playerCaptionsTracklistRenderer.captionTracks;
    const track = (languageCode, name, kind) => ({ languageCode, kind, baseUrl: `https://www.youtube.com/api/timedtext?v=current-video&source=cached&track=${name}` });
    captions.splice(0, captions.length, track('fr', 'fr-manual'), track('ja', 'ja-asr', 'asr'));
    if (secondAutomaticTrack) captions.push(track('en', 'en-asr', 'asr'));
    dom.window.ytInitialPlayerResponse = response;

    expect((await settle(language)).value?.subtitles).toEqual([{ start: 1, duration: 2, text: 'Current transcript' }]);
    const captionRequest = pageFetch.mock.calls.find(([url]) => String(url).includes('source=cached'))?.[0];
    expect(new URL(captionRequest).searchParams.get('track')).toBe(expected);
  });

  const track = (languageCode, name, kind) => ({ languageCode, kind, baseUrl: `https://www.youtube.com/api/timedtext?v=current-video&source=cached&track=${name}` });
  const requestedTrack = () => new URL(pageFetch.mock.calls.find(([url]) => String(url).includes('source=cached'))[0]).searchParams.get('track');

  it.each([
    ['a localized title does not replace the spoken language with a translation', [track('ru', 'ru-manual'), track('en', 'en-manual')], [{ audioTrackId: 'en.4' }], 0, 'ru', 'en-manual'],
    ['an automatic dub does not replace the original recording', [track('en-US', 'en-dub', 'asr'), track('de-DE', 'de-original', 'asr')],
      [{ audioTrackId: 'en-US.10' }, { audioTrackId: 'de-DE.4' }], 0, 'en', 'de-original'],
    ['a requested language still comes first', [track('ru', 'ru-manual'), track('en', 'en-manual')], [{ audioTrackId: 'en.4' }], 0, 'en', 'ru-manual', 'ru']
  ])('%s', async (_name, tracks, audioTracks, defaultAudioTrackIndex, titleLanguage, expected, target = 'auto') => {
    const response = player('current-video');
    Object.assign(response.captions.playerCaptionsTracklistRenderer, { captionTracks: tracks, audioTracks, defaultAudioTrackIndex });
    dom.window.ytInitialPlayerResponse = response;
    const { value } = await settle(target, titleLanguage);
    expect(requestedTrack()).toBe(expected);
    expect(value.metadata.language).toBe(tracks.find(item => item.baseUrl.endsWith(expected)).languageCode);
  });

  it('takes the title, channel and date from the player instead of the previous page content', async () => {
    dom.window.document.body.innerHTML = '<h1 class="ytd-watch-metadata"><yt-formatted-string>Previous video</yt-formatted-string></h1>';
    const response = player('current-video');
    Object.assign(response.videoDetails, { title: 'Current video', author: 'Sample channel' });
    response.microformat = { playerMicroformatRenderer: { publishDate: '2021-04-11T07:00:00-07:00' } };
    dom.window.ytInitialPlayerResponse = response;
    expect((await settle()).value.metadata).toMatchObject({ title: 'Current video', author: 'Sample channel', publishDate: expect.stringContaining('2021-04-11') });
  });

  it('joins caption segments as published and drops doubled styled lines', async () => {
    dom.window.ytInitialPlayerResponse = player('current-video');
    const event = (tStartMs, ...text) => ({ tStartMs, dDurationMs: 1000, segs: text.map(utf8 => ({ utf8 })) });
    pageFetch.mockImplementation(async url => String(url).includes('source=cached')
      ? { ok: true, text: async () => JSON.stringify({ events: [event(0, 'ド', 'ローン'), event(1000, 'we', ' are', ' here'),
        event(2000, '\u200BRed light.\u200B'), event(2000, 'Red light.'), event(3000, 'Red light.')] }) }
      : { ok: false, status: 503, text: async () => '' });
    expect((await settle()).value.subtitles.map(row => row.text)).toEqual(['ドローン', 'we are here', 'Red light.', 'Red light.']);
  });

  it('waits for the current player response after a navigation', async () => {
    dom.window.ytInitialPlayerResponse = player('previous-video');
    setTimeout(() => { dom.window.ytInitialPlayerResponse = player('current-video'); }, 200);
    expect((await settle()).value?.subtitles[0].text).toBe('Current transcript');
    expect(pageFetch.mock.calls.some(([url]) => String(url).includes('v=previous-video'))).toBe(false);
  });

  it('does not publish an old request after the tab changes video during fetch', async () => {
    dom.window.ytInitialPlayerResponse = player('current-video');
    pageFetch.mockImplementation(async url => {
      if (!String(url).includes('source=cached')) return { ok: false, status: 503 };
      dom.reconfigure({ url: 'https://www.youtube.com/watch?v=replacement-video' });
      return { ok: true, text: async () => transcript };
    });
    expect((await settle()).error).toBeInstanceOf(Error);
    expect(messages.some(message => message.result)).toBe(false);
  });
});
