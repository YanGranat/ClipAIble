import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleQuickSave } from '../../scripts/background/quicksave.js';
import { acceptPrivacyDisclosure } from '../../scripts/privacy-consent.js';
const mocks = vi.hoisted(() => ({
  state: { isProcessing: false, error: null }, error: vi.fn(), notice: vi.fn(),
  prepare: vi.fn()
}));
vi.mock('../../scripts/state/processing.js', () => ({ getProcessingState: () => mocks.state }));
vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn() }));
vi.mock('../../scripts/background/notifications.js', () => ({ createNotification: vi.fn() }));
vi.mock('../../scripts/utils/processing-helpers.js', () => ({ showQuickSaveNotification: mocks.notice,
  prepareQuickSaveProcessingData: mocks.prepare, handleQuickSaveError: mocks.error }));
beforeEach(async () => {
  mocks.state = { isProcessing: false, error: null };
  vi.clearAllMocks();
  mocks.notice.mockResolvedValue(undefined);
  mocks.error.mockResolvedValue(undefined);
  mocks.prepare.mockResolvedValue({ url: 'https://example.org/article', outputFormat: 'markdown' });
  await acceptPrivacyDisclosure();
});
afterEach(() => vi.restoreAllMocks());

describe('Quick Save admission', () => {
  it('requires consent before any source capture and gives a next action', async () => {
    await chrome.storage.local.remove('privacy_consent_version');
    const start = vi.fn();
    await handleQuickSave('markdown', start, 8);
    expect(mocks.notice).not.toHaveBeenCalled();
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
    expect(mocks.error).toHaveBeenCalledWith(
      expect.objectContaining({ translationKey: 'privacyConsentRequired' }), expect.any(Function)
    );
  });
  it('awaits and handles an asynchronous processing admission failure', async () => {
    let rejectAdmission, finished = false;
    const admission = new Promise((_, reject) => { rejectAdmission = reject; });
    admission.catch(() => {});
    const start = vi.fn(() => admission), failure = new Error('Startup unavailable');
    const result = handleQuickSave('markdown', start, 8).then(() => { finished = true; });
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
    try { expect(finished).toBe(false); }
    finally { rejectAdmission(failure); await result; }
    expect(mocks.error).toHaveBeenCalledWith(failure, expect.any(Function));
    expect(finished).toBe(true);
  });
  it('shows the starting notice only after admission and tolerates a notification failure', async () => {
    const failure = new Error('Notification unavailable');
    const start = vi.fn(async () => {
      expect(mocks.notice).not.toHaveBeenCalled();
      mocks.state.isProcessing = true;
      return true;
    });
    mocks.notice.mockRejectedValueOnce(failure);
    const clickedUrl = 'https://example.org/article';
    await handleQuickSave('markdown', start, 8, clickedUrl);
    expect(mocks.prepare).toHaveBeenCalledWith('markdown', 8, clickedUrl, {});
    expect(start).toHaveBeenCalledOnce();
    expect(mocks.notice).toHaveBeenCalledOnce();
    expect(mocks.error).not.toHaveBeenCalled();
  });
  it('reports a rejected start without repeating an existing failed-run notification', async () => {
    const start = vi.fn(async () => { mocks.state.error = 'Failure already recorded'; return false; });
    await handleQuickSave('markdown', start, 8);
    expect(mocks.error).not.toHaveBeenCalled();
    expect(mocks.notice).not.toHaveBeenCalled();
  });
  it('tells the user why a save chosen during another export did nothing', async () => {
    mocks.state.isProcessing = true;
    const start = vi.fn();
    await handleQuickSave('markdown', start, 8);
    expect(start).not.toHaveBeenCalled();
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(mocks.error).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ translationKey: 'errorProcessingNotStarted' }), expect.any(Function)
    );
  });
  it('reports an admission that lost to another task', async () => {
    await handleQuickSave('markdown', vi.fn(async () => false), 8);
    expect(mocks.error).toHaveBeenCalledWith(expect.objectContaining({ translationKey: 'errorProcessingNotStarted' }), expect.any(Function));
  });
});
