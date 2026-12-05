// @ts-check
// State management for offscreen document

import { logWarn } from '../utils/logging.js';

/**
 * State manager for offscreen document
 * Encapsulates all global state variables to improve testability and maintainability
 */
class OffscreenState {
  constructor() {
    this.lastUsedVoiceId = null;
    this.ttsWorker = null;
    this.ttsWorkerInitPromise = null;
    this.workerInactivityTimeout = null;
    this.processingRunId = null;
    this.workerRequests = new Set();
  }

  getProcessingRunId() {
    return this.processingRunId;
  }

  setProcessingRunId(processingRunId) {
    this.processingRunId = processingRunId;
  }

  registerWorkerRequest(onCancel) {
    this.workerRequests.add(onCancel);
    return () => this.workerRequests.delete(onCancel);
  }

  hasActiveWorkerRequests() {
    return this.workerRequests.size > 0;
  }

  // Voice management
  getLastUsedVoiceId() {
    return this.lastUsedVoiceId;
  }

  setLastUsedVoiceId(voiceId) {
    this.lastUsedVoiceId = voiceId;
  }

  // Worker management
  getTTSWorker() {
    return this.ttsWorker;
  }

  setTTSWorker(worker) {
    this.ttsWorker = worker;
  }

  getTTSWorkerInitPromise() {
    return this.ttsWorkerInitPromise;
  }

  setTTSWorkerInitPromise(promise) {
    this.ttsWorkerInitPromise = promise;
  }

  clearTTSWorkerInitPromise() {
    this.ttsWorkerInitPromise = null;
  }

  setWorkerInactivityTimeout(timeout) {
    this.workerInactivityTimeout = timeout;
  }

  clearWorkerInactivityTimeout() {
    if (this.workerInactivityTimeout) {
      clearTimeout(this.workerInactivityTimeout);
      this.workerInactivityTimeout = null;
    }
  }

  /** Retire only the captured worker, retaining the active processing owner. */
  retireTTSWorker(expectedWorker = this.ttsWorker, error = new Error('TTS Worker restarted')) {
    if (expectedWorker !== this.ttsWorker) return false;
    this.ttsWorker = null;
    this.clearTTSWorkerInitPromise();
    this.clearWorkerInactivityTimeout();
    const requests = [...this.workerRequests];
    this.workerRequests.clear();
    for (const cancel of requests) {
      try { cancel(error); } catch (failure) {
        logWarn('[ClipAIble Offscreen] Failed to release a worker request', { error: failure.message });
      }
    }
    if (expectedWorker) {
      try { expectedWorker.terminate(); } catch (failure) {
        logWarn('[ClipAIble Offscreen] Failed to retire a worker', { error: failure.message });
      }
    }
    return true;
  }

  /**
   * Cleanup all TTS resources to prevent memory leaks
   * Should be called when offscreen document is closing or when switching voices
   */
  cleanupTTSResources() {
    this.processingRunId = null;
    this.retireTTSWorker(this.ttsWorker, new Error('TTS processing cancelled'));
    this.lastUsedVoiceId = null;
  }

  /**
   * Reset all state to initial values
   * Useful for testing or complete reset
   */
  reset() {
    this.cleanupTTSResources();
  }
}

// Export singleton instance
export const state = new OffscreenState();



























