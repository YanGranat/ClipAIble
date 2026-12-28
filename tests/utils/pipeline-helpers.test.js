// Tests for pipeline helper utilities

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  checkCancellation,
  updateProgress,
  finalizeProcessing,
  handleProcessingResult,
  handleProcessingError,
  handleTranslation,
  handleAbstractGeneration,
  detectEffectiveLanguage
} from '../../scripts/utils/pipeline-helpers.js';

// Mock dependencies
vi.mock('../../scripts/utils/logging.js', () => ({
  log: vi.fn(),
  logError: vi.fn(),
  logWarn: vi.fn()
}));

vi.mock('../../scripts/state/processing.js', () => {
  const mockUpdateState = vi.fn();
  const mockGetProcessingState = vi.fn(() => ({
    result: { title: 'Test' },
    progress: 50
  }));
  const mockIsCancelled = vi.fn(() => false);
  const mockCompleteProcessing = vi.fn();
  const mockSetError = vi.fn();
  
  return {
    isCancelled: () => mockIsCancelled(),
    getProcessingSignal: () => ({ aborted: mockIsCancelled(), reason: mockIsCancelled() ? new DOMException('Cancelled', 'AbortError') : undefined }),
    isCurrentProcessingRun: () => !mockIsCancelled(),
    getScopedUpdateState: (_runId, updater = mockUpdateState) => updater,
    updateState: mockUpdateState,
    getProcessingState: mockGetProcessingState,
    completeProcessing: mockCompleteProcessing,
    setError: mockSetError,
    PROCESSING_STAGES: {
      STARTING: { id: 'starting' },
      ANALYZING: { id: 'analyzing' },
      EXTRACTING: { id: 'extracting' },
      TRANSLATING: { id: 'translating' },
      GENERATING: { id: 'generating' },
      COMPLETE: { id: 'complete' }
    },
    // Export mocks for use in tests
    __mocks: {
      mockUpdateState,
      mockGetProcessingState,
      mockIsCancelled,
      mockCompleteProcessing,
      mockSetError
    }
  };
});

vi.mock('../../scripts/locales.js', async importOriginal => {
  const actual = await importOriginal();
  return {
    ...actual,
    getUILanguage: vi.fn(() => Promise.resolve('en')),
    tSync: vi.fn((key, language, params) => {
      const translations = {
        statusCancelled: 'Cancelled',
        statusDone: 'Done!',
        statusTranslatingContent: 'Translating content...',
        statusAnalyzingImages: 'Analyzing images...',
        statusTranslatingText: 'Translating text...',
        stageGeneratingAbstract: 'Generating abstract...',
        errorTranslationFailed: 'Translation failed',
        errorAuthFailed: 'Authentication failed'
      };
      return translations[key] || actual.tSync(key, language, params);
    })
  };
});

vi.mock('../../scripts/background/popup-connection.js', () => ({
  isPopupOpen: vi.fn(() => true) // Default: skip completion notifications in unit tests
}));

vi.mock('../../scripts/background/notifications.js', () => ({
  createNotification: vi.fn(async () => {})
}));

vi.mock('../../scripts/stats/index.js', () => ({
  recordSave: vi.fn(() => Promise.resolve())
}));

vi.mock('../../scripts/utils/error-handler.js', () => ({
  handleError: vi.fn(async (error, options) => ({
    message: error.message,
    userMessage: error.message,
    code: 'test_error',
    userCode: 'test_error'
  }))
}));

vi.mock('../../scripts/translation/index.js', () => ({
  detectContentLanguage: vi.fn(async (content, apiKey, model) => 'ru')
}));

describe('utils/pipeline-helpers', () => {
  let mocks;
  
  beforeEach(async () => {
    vi.clearAllMocks();
    const processingModule = await import('../../scripts/state/processing.js');
    mocks = processingModule.__mocks;
    // Reset mocks to default values
    mocks.mockIsCancelled.mockReturnValue(false);
  });

  describe('checkCancellation', () => {
    it('should not throw if not cancelled', async () => {
      mocks.mockIsCancelled.mockReturnValue(false);
      
      await expect(checkCancellation()).resolves.not.toThrow();
    });

    it('should throw if cancelled', async () => {
      mocks.mockIsCancelled.mockReturnValue(true);
      
      await expect(checkCancellation()).rejects.toThrow('Cancelled');
    });
  });

  it('finishes clipboard operations without recording a saved file', async () => {
    const { recordSave } = await import('../../scripts/stats/index.js');
    const stop = vi.fn();
    await finalizeProcessing({ outputFormat: 'markdown', copy: 'obsidian', processingRunId: 'copy-run' }, stop);
    expect(mocks.mockCompleteProcessing).toHaveBeenCalledWith(stop, 'copy-run', 'copiedToClipboard');
    expect(recordSave).not.toHaveBeenCalled();
  });

  describe('updateProgress', () => {
    it('should update progress with localized status', async () => {
      const { PROCESSING_STAGES } = await import('../../scripts/state/processing.js');
      
      await updateProgress(PROCESSING_STAGES.GENERATING, 'statusGeneratingMarkdown', 65);
      
      expect(mocks.mockUpdateState).toHaveBeenCalledWith(
        expect.objectContaining({
          stage: 'generating',
          progress: 65
        }),
        undefined
      );
    });

    it('should support replacements in status', async () => {
      const { PROCESSING_STAGES } = await import('../../scripts/state/processing.js');
      
      await updateProgress(PROCESSING_STAGES.GENERATING, 'statusGeneratingMarkdown', 65, {
        replacements: ['Markdown']
      });
      
      expect(mocks.mockUpdateState).toHaveBeenCalled();
    });
  });

  describe('finalizeProcessing', () => {
    it('should record stats and complete processing', async () => {
      const { recordSave } = await import('../../scripts/stats/index.js');
      
      const stopKeepAlive = vi.fn();
      mocks.mockGetProcessingState.mockReturnValueOnce({ startTime: Date.now() - 1000 });
      
      await finalizeProcessing(
        { title: 'Test', url: 'https://example.com', outputFormat: 'pdf' },
        stopKeepAlive
      );
      
      expect(recordSave).toHaveBeenCalled();
      expect(mocks.mockCompleteProcessing).toHaveBeenCalledWith(stopKeepAlive, undefined);
      expect(recordSave).toHaveBeenCalledWith(expect.objectContaining({ processingTime: expect.any(Number) }));
      expect(recordSave.mock.calls[0][0].processingTime).toBeGreaterThanOrEqual(1000);
    });

    it('should handle missing processingStartTime', async () => {
      const { recordSave } = await import('../../scripts/stats/index.js');
      
      const stopKeepAlive = vi.fn();
      mocks.mockGetProcessingState.mockReturnValueOnce({ startTime: null });
      
      await finalizeProcessing(
        { title: 'Test', url: 'https://example.com', outputFormat: 'pdf' },
        stopKeepAlive
      );
      
      expect(recordSave).toHaveBeenCalled();
    });

    it('marks the download complete while statistics storage is pending', async () => {
      const { recordSave } = await import('../../scripts/stats/index.js');
      let releaseStatistics;
      recordSave.mockImplementationOnce(() => new Promise(resolve => { releaseStatistics = resolve; }));
      const stopKeepAlive = vi.fn();
      const completion = finalizeProcessing({ title: 'Test', url: 'https://example.test', outputFormat: 'pdf' }, stopKeepAlive);
      try {
        await vi.waitFor(() => expect(recordSave).toHaveBeenCalledOnce());
        expect(mocks.mockCompleteProcessing).toHaveBeenCalledWith(stopKeepAlive, undefined);
      } finally {
        releaseStatistics?.();
        await completion;
      }
    });

    it('preserves an absent title for localization by the history view', async () => {
      const { recordSave } = await import('../../scripts/stats/index.js');
      await finalizeProcessing({ title: '', url: 'https://example.test', outputFormat: 'pdf' }, vi.fn());
      expect(recordSave).toHaveBeenCalledWith(expect.objectContaining({ title: '' }));
    });

    it.each([
      [2, false, false, 'Ready: PDF. Image translation failures: 2.'],
      [undefined, false, false, 'Ready: PDF'],
      [undefined, true, false, 'Ready: PDF\nThe TL;DR could not be generated.'],
      [2, true, false, 'Ready: PDF. Image translation failures: 2.\nThe TL;DR could not be generated.'],
      [2, true, true, null]
    ])('sends completion for image failure count %s, TL;DR failure %s, popup open %s', async (imageTranslationFailureCount, documentAbstractFailed, popupOpen, message) => {
      const { createNotification } = await import('../../scripts/background/notifications.js');
      const { isPopupOpen } = await import('../../scripts/background/popup-connection.js');
      isPopupOpen.mockReturnValueOnce(popupOpen);
      if (!popupOpen) isPopupOpen.mockReturnValueOnce(false);
      mocks.mockGetProcessingState.mockReturnValueOnce({ outputFormat: 'pdf', imageTranslationFailureCount, documentAbstractFailed });

      await finalizeProcessing({ title: 'Article', url: 'https://example.test', outputFormat: 'pdf' }, vi.fn());

      if (message) expect(createNotification).toHaveBeenCalledExactlyOnceWith(message);
      else expect(createNotification).not.toHaveBeenCalled();
    });
  });

  describe('handleProcessingResult', () => {
    it('should call continuePipeline and finalize', async () => {
      const continuePipeline = vi.fn().mockResolvedValue(undefined);
      const stopKeepAlive = vi.fn();
      
      await handleProcessingResult(
        { outputFormat: 'pdf', url: 'https://example.com' },
        { title: 'Test', content: [] },
        stopKeepAlive,
        continuePipeline
      );
      
      expect(continuePipeline).toHaveBeenCalled();
      // finalizeProcessing is called internally
      const { recordSave } = await import('../../scripts/stats/index.js');
      expect(recordSave).toHaveBeenCalled();
    });
  });

  describe('handleProcessingError', () => {
    it('should normalize error and set error state', async () => {
      mocks.mockIsCancelled.mockReturnValue(false);
      
      const error = new Error('Test error');
      const stopKeepAlive = vi.fn();
      
      await handleProcessingError(
        error,
        { url: 'https://example.com', outputFormat: 'pdf' },
        stopKeepAlive,
        { source: 'test', errorType: 'test_error' }
      );
      
      expect(mocks.mockSetError).toHaveBeenCalled();
    });

    it('should not set error if cancelled', async () => {
      mocks.mockIsCancelled.mockReturnValue(true);
      
      const error = new Error('Test error');
      const stopKeepAlive = vi.fn();
      
      await handleProcessingError(
        error,
        { url: 'https://example.com' },
        stopKeepAlive
      );
      
      expect(mocks.mockSetError).not.toHaveBeenCalled();
    });
  });

  describe('handleTranslation', () => {
    it('propagates a provider output-limit error before document generation', async () => {
      const error = Object.assign(new Error('Response truncated'), { code: 'AI_RESPONSE_TRUNCATED' });
      await expect(handleTranslation(
        { language: 'ru', apiKey: 'key', model: 'gpt-example' },
        { content: [{ type: 'paragraph', text: 'Original text' }] },
        vi.fn().mockRejectedValue(error), vi.fn(), () => 'en', mocks.mockUpdateState
      )).rejects.toBe(error);
    });
    it('should skip translation if language is auto', async () => {
      const { PROCESSING_STAGES } = await import('../../scripts/state/processing.js');
      
      const translateContent = vi.fn();
      const translateImages = vi.fn();
      const detectSourceLanguage = vi.fn(() => 'en');
      
      const result = await handleTranslation(
        { language: 'auto' },
        { content: [] },
        translateContent,
        translateImages,
        detectSourceLanguage,
        mocks.mockUpdateState
      );
      
      expect(translateContent).not.toHaveBeenCalled();
      expect(mocks.mockUpdateState).toHaveBeenCalledWith(
        expect.objectContaining({ currentStage: 'generating', progress: 60 })
      );
    });

    it('should translate content when language is specified', async () => {
      const translateContent = vi.fn().mockResolvedValue({ content: [], title: 'Test' });
      const translateImages = vi.fn();
      const detectSourceLanguage = vi.fn(() => 'en');
      
      const result = await handleTranslation(
        { language: 'ru', apiKey: 'key', model: 'gpt-4' },
        { content: [{ type: 'paragraph', text: 'Text' }] },
        translateContent,
        translateImages,
        detectSourceLanguage,
        mocks.mockUpdateState
      );
      
      expect(translateContent).toHaveBeenCalled();
    });

    it('should translate images if enabled', async () => {
      const translateContent = vi.fn().mockResolvedValue({ content: [], title: 'Test' });
      const translateImages = vi.fn().mockResolvedValue([{ type: 'paragraph', text: 'Text' }]);
      const detectSourceLanguage = vi.fn(() => 'en');
      
      const result = await handleTranslation(
        { 
          language: 'ru', 
          apiKey: 'key', 
          model: 'gpt-4',
          translateImages: true,
          googleApiKey: 'google-key'
        },
        { content: [{ type: 'paragraph', text: 'Text' }] },
        translateContent,
        translateImages,
        detectSourceLanguage,
        mocks.mockUpdateState
      );
      
      expect(translateImages).toHaveBeenCalled();
    });

    it.each(['pdf', 'epub', 'fb2'])('passes independent image routing into %s translation without a Google key', async outputFormat => {
      const content = [{ type: 'image', src: 'data:image/png;base64,c2FtcGxl' }];
      const images = vi.fn(async value => value), text = vi.fn(async value => value);
      await handleTranslation({ language: 'fr', outputFormat, translateImages: true, imageTranslationProvider: 'openai',
        imageApiKey: 'ENC:synthetic-image-key', apiKey: 'synthetic-article-key', provider: 'deepseek', model: 'deepseek-v4-pro' },
      { content }, text, images, () => 'en', mocks.mockUpdateState);
      expect(images).toHaveBeenCalledWith(content, 'en', 'fr', 'synthetic-article-key', undefined, 'deepseek-v4-pro', expect.any(Function),
        expect.objectContaining({ imageTranslationProvider: 'openai', imageApiKey: 'ENC:synthetic-image-key', provider: 'deepseek', outputFormat, checkCancelled: expect.any(Function) }));
      expect(text).toHaveBeenCalledOnce();
    });

    it('passes the selected Google image editor separately from the article model', async () => {
      const content = [{ type: 'image', src: 'data:image/png;base64,c2FtcGxl' }];
      const images = vi.fn(async value => value), text = vi.fn(async value => value);
      await handleTranslation({ language: 'fr', outputFormat: 'pdf', translateImages: true, imageTranslationProvider: 'gemini',
        geminiImageModel: 'gemini-nano-banana-2.1', googleApiKey: 'synthetic-google-key', apiKey: 'synthetic-article-key',
        provider: 'deepseek', model: 'deepseek-flash-no-thinking' }, { content }, text, images, () => 'en', mocks.mockUpdateState);
      expect(images).toHaveBeenCalledExactlyOnceWith(content, 'en', 'fr', 'synthetic-article-key', 'synthetic-google-key',
        'deepseek-flash-no-thinking', expect.any(Function), expect.objectContaining({ geminiImageModel: 'gemini-nano-banana-2.1' }));
    });

    it.each(['markdown', 'audio'])('keeps text translation but omits image editing in %s output', async outputFormat => {
      const images = vi.fn(), text = vi.fn(async value => value);
      await handleTranslation({ language: 'fr', outputFormat, translateImages: true, imageTranslationProvider: 'openai',
        imageApiKey: 'synthetic-image-key', apiKey: 'synthetic-article-key' },
      { content: [{ type: 'paragraph', text: 'Source' }] }, text, images, () => 'en', mocks.mockUpdateState);
      expect(images).not.toHaveBeenCalled(); expect(text).toHaveBeenCalledOnce();
    });

    it('propagates a failed translation before publishing an untranslated result', async () => {
      const error = Object.assign(new Error('Unavailable'), { status: 503 });
      const translateContent = vi.fn().mockRejectedValue(error);
      const translateImages = vi.fn();
      const detectSourceLanguage = vi.fn(() => 'en');
      
      await expect(handleTranslation(
        { language: 'ru', apiKey: 'key', model: 'gpt-4' },
        { content: [{ type: 'paragraph', text: 'Text' }] },
        translateContent,
        translateImages,
        detectSourceLanguage,
        mocks.mockUpdateState
      )).rejects.toBe(error);
    });
  });

  describe('handleAbstractGeneration', () => {
    it('should skip abstract if not enabled', async () => {
      const generateAbstract = vi.fn();
      const resultObj = { content: [] };
      
      await handleAbstractGeneration(
        { generateAbstract: false },
        resultObj,
        generateAbstract,
        mocks.mockUpdateState
      );
      
      expect(generateAbstract).not.toHaveBeenCalled();
      expect(resultObj.abstract).toBeUndefined();
    });

    it('ignores a previously enabled abstract in automatic mode even with a valid key', async () => {
      const generateAbstract = vi.fn();
      const result = { content: [{ type: 'paragraph', text: 'Article text' }] };
      await handleAbstractGeneration({ mode: 'automatic', generateAbstract: true, outputFormat: 'pdf', apiKey: 'key' },
        result, generateAbstract, mocks.mockUpdateState);
      expect(generateAbstract).not.toHaveBeenCalled();
    });

    it('should skip abstract for audio format', async () => {
      const generateAbstract = vi.fn();
      
      const result = await handleAbstractGeneration(
        { mode: 'selector', generateAbstract: true, outputFormat: 'audio', apiKey: 'key' },
        { content: [{ type: 'paragraph', text: 'Article text' }] },
        generateAbstract,
        mocks.mockUpdateState
      );
      
      expect(generateAbstract).not.toHaveBeenCalled();
    });

    it('should generate abstract when enabled', async () => {
      const generateAbstract = vi.fn().mockResolvedValue('Test abstract');
      const resultObj = { content: [{ type: 'paragraph', text: 'Text' }], title: 'Test' };
      
      await handleAbstractGeneration(
        { mode: 'selector', generateAbstract: true, apiKey: 'key', model: 'gpt-4', outputFormat: 'pdf' },
        resultObj,
        generateAbstract,
        mocks.mockUpdateState
      );
      
      expect(generateAbstract).toHaveBeenCalled();
      expect(resultObj.abstract).toBe('Test abstract');
      expect(mocks.mockUpdateState).not.toHaveBeenCalledWith({ documentAbstractFailed: true });
    });

    it.each(['provider error', 'blank response', 'empty response', 'no API key'])('preserves export and flags a missing TL;DR after %s', async (failure) => {
      const generateAbstract = vi.fn();
      if (failure === 'provider error') generateAbstract.mockRejectedValue(new Error('API error'));
      else generateAbstract.mockResolvedValue(failure === 'blank response' ? '   ' : '');
      const resultObj = { content: [{ type: 'paragraph', text: 'Text' }], title: 'Test', markdown: 'Text' };
      
      await handleAbstractGeneration(
        { mode: 'extract', generateAbstract: true, apiKey: failure === 'no API key' ? '' : 'key', model: 'gpt-4', outputFormat: 'pdf' },
        resultObj,
        generateAbstract,
        mocks.mockUpdateState
      );
      
      expect(resultObj.abstract).toBeUndefined();
      expect(mocks.mockUpdateState).toHaveBeenCalledWith({ documentAbstractFailed: true });
      expect(generateAbstract).toHaveBeenCalledTimes(failure === 'no API key' ? 0 : 1);
    });

    it('stops a cancelled export without marking the TL;DR as unavailable', async () => {
      const generateAbstract = vi.fn(async () => {
        mocks.mockIsCancelled.mockReturnValue(true);
        throw new DOMException('Cancelled', 'AbortError');
      });
      await expect(handleAbstractGeneration(
        { mode: 'selector', generateAbstract: true, apiKey: 'key', model: 'gpt-4', outputFormat: 'pdf' },
        { title: 'Test', content: [{ type: 'paragraph', text: 'Text' }] },
        generateAbstract, mocks.mockUpdateState
      )).rejects.toMatchObject({ name: 'AbortError' });
      expect(mocks.mockUpdateState).not.toHaveBeenCalledWith({ documentAbstractFailed: true });
    });
  });

  describe('detectEffectiveLanguage', () => {
    it('should use user-selected language if not auto', async () => {
      const { detectContentLanguage } = await import('../../scripts/translation/index.js');
      
      const result = await detectEffectiveLanguage(
        { language: 'ru' },
        { content: [] },
        detectContentLanguage
      );
      
      expect(result).toBe('ru');
      expect(detectContentLanguage).not.toHaveBeenCalled();
    });

    it('should use detected language from extraction if available', async () => {
      const { detectContentLanguage } = await import('../../scripts/translation/index.js');
      
      const result = await detectEffectiveLanguage(
        { language: 'auto' },
        { content: [], detectedLanguage: 'ru' },
        detectContentLanguage
      );
      
      expect(result).toBe('ru');
      expect(detectContentLanguage).not.toHaveBeenCalled();
    });

    it('should call AI detection if no detected language and API key available', async () => {
      const { detectContentLanguage } = await import('../../scripts/translation/index.js');
      detectContentLanguage.mockResolvedValue('ru');
      
      const result = await detectEffectiveLanguage(
        { language: 'auto', apiKey: 'key', model: 'gpt-4' },
        { content: [{ type: 'paragraph', text: 'Text' }] },
        detectContentLanguage
      );
      
      expect(detectContentLanguage).toHaveBeenCalled();
      expect(result).toBe('ru');
    });

    it('uses local language detection for Automatic documents even with a configured provider', async () => {
      const classifyWithProvider = vi.fn(async () => 'de');
      const extractedPdf = { content: [{ type: 'paragraph', text: 'Документ описывает исходные измерения и повторную проверку результатов.' }] };
      const result = await detectEffectiveLanguage(
        { mode: 'automatic', language: 'auto', apiKey: 'sample-configured-key', model: 'test-model' },
        extractedPdf,
        classifyWithProvider
      );
      expect(result).toBe('ru');
      expect(classifyWithProvider).not.toHaveBeenCalled();
    });

    it('should keep auto if AI detection fails', async () => {
      const { detectContentLanguage } = await import('../../scripts/translation/index.js');
      detectContentLanguage.mockRejectedValue(new Error('API error'));
      
      const result = await detectEffectiveLanguage(
        { language: 'auto', apiKey: 'key', model: 'gpt-4' },
        { content: [{ type: 'paragraph', text: 'Text' }] },
        detectContentLanguage
      );
      
      // Should fallback to 'auto' on error
      expect(result).toBe('auto');
    });

    it('should keep auto if no content or API key', async () => {
      const { detectContentLanguage } = await import('../../scripts/translation/index.js');
      
      const result = await detectEffectiveLanguage(
        { language: 'auto' },
        { content: [] },
        detectContentLanguage
      );
      
      expect(detectContentLanguage).not.toHaveBeenCalled();
      expect(result).toBe('auto');
    });
  });
});

