import { afterEach, describe, expect, it, vi } from 'vitest';
import { initState } from '../../popup/core/state.js';
import { UI_LOCALES, formatMessage } from '../../scripts/locales.js';
import { isRunFromOtherPage } from '../../scripts/state/processing-messages.js';
import { setElementGroupDisplay } from '../../popup/utils/dom-helpers.js';

afterEach(() => vi.unstubAllGlobals());

const source = { sourceUrl: 'https://a.test/one', sourceTitle: 'Article A' };
const runs = {
  complete: { isProcessing: false, status: 'Done!', statusTranslationKey: 'statusDone', outputFormat: 'pdf', ...source },
  cancelled: { isProcessing: false, isCancelled: true, ...source },
  failed: { isProcessing: false, error: 'No', errorTranslationKey: 'errorNetwork', ...source },
  running: { isProcessing: true, currentStage: 'analyzing', statusTranslationKey: 'stageAnalyzing', progress: 3, ...source }
};
async function present(run, tab) {
  const setStatus = vi.fn();
  const state = initState({
    elements: { savePdfBtn: { style: {} } }, stateRefs: {}, setStatus, setProgress: vi.fn(), stopTimerDisplay: vi.fn(), startTimerDisplay: vi.fn(),
    checkSummaryStatus: vi.fn(), logWarn: vi.fn(), getActiveTab: async () => tab, getExportReadiness: async () => null,
    t: async (key, language, params) => formatMessage(key, language || 'en', params)
  });
  await state.updateUIFromState(run);
  return { kind: setStatus.mock.lastCall[0], text: setStatus.mock.lastCall[1], translation: setStatus.mock.lastCall[3] };
}

describe('a run belongs to the page it was started from', () => {
  it.each([[{ url: 'https://a.test/one' }, false], [{ url: 'https://a.test/one#part' }, false],
    [{ url: 'https://a.test/two' }, true], [{ url: 'https://a.test/one#/next' }, true], [null, false]])('%o is another page: %s', (tab, other) => {
    expect(isRunFromOtherPage(source, tab)).toBe(other);
    expect(isRunFromOtherPage({}, tab)).toBe(false);
  });

  it('shows every outcome on its own page', async () => {
    const tab = { url: source.sourceUrl };
    expect(await present(runs.complete, tab)).toMatchObject({ kind: 'ready', text: 'Saved: PDF' });
    expect((await present(runs.cancelled, tab)).text).toBe('Cancelled');
    expect((await present(runs.failed, tab)).text).toBe(UI_LOCALES.en.errorNetwork);
    expect((await present(runs.running, tab)).text).toBe(UI_LOCALES.en.stageAnalyzing);
  });

  it('never presents a finished run as the state of another page and names the ones it must show', async () => {
    const tab = { url: 'https://b.test/' };
    expect((await present(runs.complete, tab)).text).toBe('Ready to save');
    expect((await present(runs.cancelled, tab)).text).toBe('Ready to save');
    expect((await present(runs.failed, tab)).text).toBe('Article A\n' + UI_LOCALES.en.errorNetwork);
    expect(await present(runs.running, tab)).toMatchObject({ text: 'Article A\n' + UI_LOCALES.en.stageAnalyzing,
      translation: { key: 'stageAnalyzing', source: 'Article A' } });
  });
});

it.each(Object.keys(UI_LOCALES))('separates "can be saved" from "is saved" in %s', language => {
  const { ready, notificationReady } = UI_LOCALES[language];
  const saved = notificationReady.split('{format}')[0].replace(/[\s:：]/g, '').toLowerCase();
  expect(saved.length).toBeGreaterThan(1);
  expect(ready.toLowerCase().startsWith(saved)).toBe(false);
  expect(UI_LOCALES[language].notificationReadyWithImageFailures.startsWith(notificationReady.split('{format}')[0])).toBe(true);
});

it('leaves the layout of a visible settings group to the stylesheet', () => {
  const classes = new Set(['setting-item', 'hidden']);
  const group = { style: {}, classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) } };
  const field = { closest: () => group };
  setElementGroupDisplay('field', true, { field });
  expect(classes.has('hidden')).toBe(false);
  expect(group.style).toEqual({});
  setElementGroupDisplay('field', false, { field });
  expect(classes.has('hidden')).toBe(true);
});
