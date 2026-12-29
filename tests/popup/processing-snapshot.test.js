// @vitest-environment jsdom
import { getExportSelectionIssue } from '../../scripts/processing/export-credentials.js';
import { preparePopupRequest } from '../../scripts/message-handlers/popup-request.js';
import { readFileSync } from 'node:fs';
import { beforeEach, expect, it, vi } from 'vitest';
import { initProcessing } from '../../popup/core/processing.js';
import { readExportOptions } from '../../popup/core/export-readiness.js';
import { initializeDOMElements } from '../../popup/utils/init-helpers.js';
import { tSync } from '../../scripts/locales.js';

const page = { sourceHtmlLength: 59, html: '<article><p>Independent survey observations.</p></article>', url: 'https://example.test/survey', title: 'Survey' };
const runId = 'df1b9f52-8b6b-4dc0-80b4-0fefb7b69265';
let elements, processing, releasePage, decryptApiKey, showToast;
beforeEach(() => {
  vi.resetAllMocks();
  releasePage = null;
  document.documentElement.innerHTML = readFileSync('popup/popup.html', 'utf8');
  elements = {}; initializeDOMElements(elements);
  elements.modeSelect.value = 'automatic';
  elements.mainFormatSelect.value = 'audio';
  elements.languageSelect.value = 'auto';
  elements.apiProviderSelect.value = 'openai';
  elements.modelSelect.replaceChildren(new Option('Example model', 'example-model'));
  elements.modelSelect.dataset.provider = 'openai';
  elements.apiKey.value = 'synthetic-openai-key'; elements.apiKey.dataset.provider = 'openai';
  elements.audioProvider.value = 'openai';
  elements.audioVoice.replaceChildren(new Option('Example narrator', 'coral'));
  elements.audioVoice.dataset.provider = 'openai';
  elements.audioSpeed.value = '1.25';
  elements.openaiInstructions.value = 'Read calmly.';
  elements.useCache.checked = true;
  chrome.storage.local.get.mockResolvedValue({ openai_api_key: 'synthetic-saved-speech-key' });
  chrome.tabs.query = vi.fn(async () => [{ id: 8, url: page.url, title: page.title }]);
  chrome.scripting.executeScript.mockImplementation(() => new Promise(resolve => { releasePage = resolve; }));
  chrome.runtime.sendMessage.mockResolvedValue({ started: true, processingRunId: runId });
  const noop = vi.fn();
  decryptApiKey = vi.fn(async value => value);
  showToast = vi.fn();
  processing = initProcessing({ elements, t: async key => key, log: noop, logError: noop, logWarn: noop,
    showToast, setStatus: noop, setProgress: noop, stopTimerDisplay: noop,
    sendRequest: async message => chrome.runtime.sendMessage(await preparePopupRequest(message, decryptApiKey)),
    getProviderFromModel: () => 'openai',
    startStatePolling: noop, checkProcessingState: async () => {}, stateRefs: {} });
});

async function beginCapture() {
  const operation = processing.handleSavePdf();
  await vi.waitFor(() => expect(releasePage).toBeTypeOf('function'), { timeout: 2000 });
  return { operation, finish: () => releasePage([{ result: page }]) };
}
const packet = () => chrome.runtime.sendMessage.mock.calls.find(([request]) => request.action === 'processArticle')?.[0].data;

it('captures one audio configuration before page acquisition yields', async () => {
  const { operation, finish } = await beginCapture();
  elements.audioProvider.value = 'elevenlabs';
  elements.audioVoice.replaceChildren(new Option('Other narrator', 'other-narrator'));
  elements.audioVoice.dataset.provider = 'elevenlabs';
  elements.audioSpeed.value = '0.8';
  elements.openaiInstructions.value = 'A later draft.';
  elements.useCache.checked = false;
  finish(); await operation;
  expect(packet()).toMatchObject({ audioProvider: 'openai', audioVoice: 'coral', audioSpeed: 1.25,
    openaiInstructions: 'Read calmly.', useCache: true });
});

it('keeps model, workspace, region and voice from the same Qwen configuration', async () => {
  elements.audioProvider.value = 'qwen';
  elements.qwenApiKey.value = 'synthetic-qwen-key';
  elements.qwenModel.replaceChildren(new Option('First model', 'qwen-audio-3.1-tts-flash'));
  elements.qwenWorkspaceId.value = 'workspace-a'; elements.qwenRegion.value = 'singapore';
  elements.audioVoice.replaceChildren(new Option('First narrator', 'narrator-a'));
  elements.audioVoice.dataset.provider = 'qwen';
  const { operation, finish } = await beginCapture();
  elements.qwenModel.replaceChildren(new Option('Second model', 'qwen-audio-3.1-tts-plus'));
  elements.qwenWorkspaceId.value = 'workspace-b'; elements.qwenRegion.value = 'beijing';
  elements.audioVoice.replaceChildren(new Option('Second narrator', 'narrator-b'));
  finish(); await operation;
  expect(packet()).toMatchObject({ audioProvider: 'qwen', audioVoice: 'narrator-a', qwenModel: 'qwen-audio-3.1-tts-flash',
    qwenWorkspaceId: 'workspace-a', qwenRegion: 'singapore' });
});

it.each(['disabled', 'foreign owner'])('does not admit an unavailable audio voice: %s', async kind => {
  chrome.scripting.executeScript.mockResolvedValue([{ result: page }]);
  if (kind === 'disabled') elements.audioVoice.options[0].disabled = true;
  else elements.audioVoice.dataset.provider = 'elevenlabs';
  await processing.handleSavePdf();
  expect(chrome.scripting.executeScript).not.toHaveBeenCalled();
  expect(packet()).toBeUndefined();
});

it('rejects a disabled voice group during readiness and when starting an export', async () => {
  const unavailable = document.createElement('optgroup');
  unavailable.disabled = true;
  unavailable.append(elements.audioVoice.options[0]);
  elements.audioVoice.append(unavailable);
  elements.audioVoice.value = 'coral';
  expect(getExportSelectionIssue(readExportOptions(elements, () => 'openai'))).toEqual({ key: 'selectNarratorVoice' });
  await processing.handleSavePdf();
  expect(chrome.scripting.executeScript).not.toHaveBeenCalled();
  expect(packet()).toBeUndefined();
});

it('retains the clicked image-translation credential while another provider field is being restored', async () => {
  elements.mainFormatSelect.value = 'pdf';
  elements.languageSelect.value = 'en';
  elements.translateImages.checked = true;
  elements.imageTranslationProvider.value = 'openai';
  const { operation, finish } = await beginCapture();
  elements.apiKey.value = 'synthetic-other-key';
  elements.apiKey.dataset.provider = 'openrouter';
  chrome.storage.local.get.mockResolvedValue({ openai_api_key: 'synthetic-saved-key' });
  finish(); await operation;
  expect(packet()).toMatchObject({ apiKey: 'synthetic-openai-key', imageApiKey: 'synthetic-openai-key', provider: 'openai' });
});

it('preserves the clicked document settings and keys during page acquisition', async () => {
  elements.mainFormatSelect.value = 'markdown';
  elements.fontFamily.value = 'Arial';
  elements.generateToc.checked = true;
  elements.bgColor.value = '#123456';
  elements.googleTtsApiKey.value = 'synthetic-speech-key';
  const { operation, finish } = await beginCapture();
  elements.generateToc.checked = false;
  elements.bgColor.value = '#654321';
  elements.googleTtsApiKey.value = 'synthetic-later-key';
  finish(); await operation;
  expect(packet()).toMatchObject({ generateToc: true, bgColor: '#123456' });
  expect(packet()).not.toHaveProperty('googleTtsApiKey');
});

it('selects the source tab before asynchronous credential work', async () => {
  elements.modeSelect.value = 'selector';
  elements.apiKey.value = '****stored';
  elements.apiKey.dataset.encrypted = 'synthetic-ciphertext';
  let releaseKey;
  decryptApiKey.mockImplementationOnce(() => new Promise(resolve => { releaseKey = resolve; }));
  let activeTab = { id: 8, url: page.url };
  chrome.tabs.query.mockImplementation(async () => [activeTab]);
  chrome.scripting.executeScript.mockImplementation(async ({ target }) => [{ result: target.tabId === 8 ? page : {
    ...page, url: 'https://example.test/other', title: 'Other survey'
  } }]);
  const operation = processing.handleSavePdf();
  await vi.waitFor(() => expect(releaseKey).toBeTypeOf('function'));
  activeTab = { id: 9, url: 'https://example.test/other' };
  releaseKey('synthetic-key');
  await operation;
  expect(packet()).toMatchObject({ tabId: 8, url: page.url });
});

it('does not export a replacement document that arrives during the initial capture', async () => {
  const operation = processing.handleSavePdf();
  await vi.waitFor(() => expect(releasePage).toBeTypeOf('function'), { timeout: 2000 });
  releasePage([{ result: { ...page, url: 'https://example.test/other', title: 'Other survey' } }]);
  await operation;
  expect(packet()).toBeUndefined();
  expect(showToast).toHaveBeenCalledWith(tSync('errorSourcePageChanged', 'en'), 'error', { key: 'errorSourcePageChanged', params: {} });
  expect(elements.savePdfBtn.disabled).toBe(false);
});

it('reports navigation away from a local PDF before starting the export', async () => {
  elements.mainFormatSelect.value = 'markdown';
  chrome.tabs.query.mockResolvedValue([{ id: 8, url: 'file:///library/report.pdf' }]);
  chrome.tabs.get.mockResolvedValue({ id: 8, url: 'file:///library/another.pdf' });
  await processing.handleSavePdf();
  expect(packet()).toBeUndefined();
  expect(showToast).toHaveBeenCalledWith(tSync('errorSourcePageChanged', 'en'), 'error', { key: 'errorSourcePageChanged', params: {} });
});
