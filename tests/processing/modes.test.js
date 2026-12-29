// Tests for processing modes module

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PROMPTS } from '../../scripts/settings/prompt-catalog.js';
import { 
  getSelectorsFromAI, 
  processWithSelectorMode,
  processWithExtractMode,
  processWithoutAI,
  extractContentWithSelectors
} from '../../scripts/processing/modes.js';

const extractionProgress = vi.hoisted(() => vi.fn(async () => {}));

// Mock dependencies
vi.mock('../../scripts/utils/logging.js', () => ({
  log: vi.fn(),
  logError: vi.fn(),
  logWarn: vi.fn(),
  logDebug: vi.fn()
}));

vi.mock('../../scripts/utils/config.js', () => ({
  CONFIG: {
    RETRY_MAX_ATTEMPTS: 3,
    RETRY_DELAYS: [1000, 2000, 4000],
    RETRYABLE_STATUS_CODES: [429, 500, 502, 503, 504],
    CHUNK_SIZE: 50000,
    CHUNK_OVERLAP: 3000,
    MAX_HTML_FOR_ANALYSIS: 480000,
    EXTRACTION_AUTOMATIC_TIMEOUT: 30000,
    LOG_LEVEL: 1
  }
}));

vi.mock('../../scripts/state/processing.js', () => ({
  PROCESSING_STAGES: {
    ANALYZING: { id: 'analyzing', name: 'Analyzing' },
    EXTRACTING: { id: 'extracting', name: 'Extracting' }
  },
  updateState: vi.fn()
}));

vi.mock('../../scripts/api/index.js', () => ({
  callAI: vi.fn(),
  getProviderFromModel: vi.fn((model) => {
    if (String(model || '').includes('claude')) return 'claude';
    if (String(model || '').includes('gemini')) return 'gemini';
    if (String(model || '').includes('grok')) return 'grok';
    if (String(model || '').includes('deepseek')) return 'deepseek';
    return 'openai';
  })
}));

vi.mock('../../scripts/utils/retry.js', () => ({
  callWithRetry: vi.fn(async (fn) => await fn())
}));

vi.mock('../../scripts/extraction/prompts.js', () => ({
  buildSelectorUserPrompt: vi.fn((html, url, title) => `User prompt: ${url}`),
  buildChunkSystemPrompt: vi.fn((index, total) => `Chunk system prompt ${index}/${total}`),
  buildChunkUserPrompt: vi.fn((chunk, url, title, index, total) => `Chunk user prompt ${index}/${total}`)
}));

vi.mock('../../scripts/extraction/html-utils.js', async (importOriginal) => ({
  ...await importOriginal(),
  splitHtmlIntoChunks: vi.fn((html, size, overlap) => [html]),
  trimHtmlForAnalysis: vi.fn((html, maxSize) => html.substring(0, Math.min(html.length, maxSize)))
}));

vi.mock('../../scripts/utils/html.js', async original => ({
  ...(await original()),
  cleanTitleFromServiceTokens: vi.fn((title, original) => title)
}));

vi.mock('../../scripts/translation/index.js', () => ({
  detectLocalLanguage: vi.fn(async (text) => {
    if (/[а-яё]/i.test(text)) return 'ru';
    if (/[一-龠]/.test(text)) return 'zh';
    return 'en';
  })
}));

vi.mock('../../scripts/extraction/automatic.js', () => ({
  extractAutomaticallyInlined: vi.fn(() => ({
    title: 'Test Title',
    author: 'Test Author',
    content: [
      { type: 'heading', text: 'Heading 1', level: 1 },
      { type: 'paragraph', text: 'Paragraph text' }
    ],
    publishDate: '2024-01-01',
    detectedLanguage: 'en'
  }))
}));

vi.mock('../../scripts/locales.js', () => ({
  getUILanguage: vi.fn(async () => 'en'),
  tSync: vi.fn((key, lang) => {
    const translations = {
      'errorNoHtmlContent': 'No HTML content',
      'errorTtsNoApiKey': 'No API key',
      'errorNoTabId': 'No tab ID',
      'errorTabIdRequired': 'Tab ID required',
      'errorHtmlTooLarge': 'HTML too large',
      'errorSelectorAnalysisFailed': 'Selector analysis failed: {error}',
      'errorAiEmptySelectors': 'AI returned empty selectors',
      'errorContentExtractionFailed': 'Content extraction failed: {error}',
      'errorNoContentExtracted': 'No content extracted',
      'errorContentEmpty': 'Content is empty',
      'errorExtractionTimeout': 'Extraction timeout after {seconds} seconds',
      'errorTabClosedDuringProcessing': 'Tab closed during processing',
      'errorExtractionEmptyResults': 'Extraction returned empty results',
      'errorExtractionError': 'Extraction error: {error}',
      'errorExtractionNoResult': 'Extraction returned no result',
      'errorExtractModeNoContent': 'Extract mode returned no content',
      'errorInvalidBaseUrl': 'Invalid base URL',
      'errorInvalidSelectors': 'Invalid selectors',
      'errorInvalidSelectorsExclude': 'Invalid selectors exclude',
      'errorScriptExecutionFailed': 'Script execution failed: {error}',
      'errorScriptError': 'Script error: {error}',
      'errorScriptEmptyResults': 'Script returned empty results',
      'errorScriptNoResult': 'Script returned no result',
      'statusExtractingContent': 'Extracting content',
      'statusUsingCachedSelectors': 'Using cached selectors',
      'stageAnalyzing': 'Analyzing',
      'statusExtractingFromPage': 'Extracting from page',
      'statusProcessingComplete': 'Processing complete',
      'statusProcessingChunk': 'Processing chunk {current}/{total}',
      'statusAnalyzingPage': 'Analyzing page'
    };
    return translations[key] || key;
  })
}));

vi.mock('../../scripts/utils/ui-language.js', () => ({ getUILanguageCached: vi.fn(async () => 'en') }));
vi.mock('../../scripts/utils/pipeline-helpers.js', () => ({
  getAIRequestOptions: data => ({ provider: data.provider, checkCancelled: data.checkCancelled, promptOverrides: data.promptOverrides }),
  checkCancellation: vi.fn(async () => {}),
  updateProgress: vi.fn(async () => {}),
  getProcessingCallbacks: () => ({
    updateState: vi.fn(),
    updateProgress: extractionProgress,
    checkCancellation: vi.fn(async () => {})
  })
}));

vi.mock('../../scripts/cache/selectors.js', () => ({
  getCachedSelectors: vi.fn(async () => null),
  cacheSelectors: vi.fn(async () => {}),
  markCacheSuccess: vi.fn(async () => {}),
  invalidateCache: vi.fn(async () => {})
}));

// Mock Chrome APIs
global.chrome = {
  storage: {
    local: {
      get: vi.fn(async () => ({}))
    }
  },
  scripting: {
    executeScript: vi.fn(() => Promise.resolve([]))
  },
  tabs: {
    get: vi.fn(() => Promise.resolve({ url: '', id: 0 }))
  },
  runtime: {
    lastError: null
  }
};

describe('processing/modes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.chrome.runtime.lastError = null;
    // Reset Chrome API mocks to default behavior
    global.chrome.scripting.executeScript.mockReset();
    global.chrome.tabs.get.mockReset();
    // Set default return values
    global.chrome.scripting.executeScript.mockResolvedValue([]);
    global.chrome.tabs.get.mockResolvedValue({ url: '', id: 0 });
  });

  describe('getSelectorsFromAI', () => {
    it('should get selectors from AI successfully', async () => {
      const { callAI } = await import('../../scripts/api/index.js');
      const mockSelectors = {
        articleContainer: '.article',
        content: '.article-body',
        title: 'h1',
        author: 'Test Author',
        publishDate: '2024-01-01',
        exclude: ['.ad', '.comments']
      };
      
      callAI.mockResolvedValueOnce(mockSelectors);

      const result = await getSelectorsFromAI(
        '<html><body><article>Content</article></body></html>',
        'https://example.com',
        'Test Title',
        'test-api-key',
        'gpt-4'
      );

      expect(result).toEqual(mockSelectors);
      expect(callAI).toHaveBeenCalledWith(
        PROMPTS.selector.template,
        expect.stringContaining('https://example.com'),
        'test-api-key',
        'gpt-4',
        true,
        expect.any(Object)
      );
    });

    it('should throw error if HTML is too large', async () => {
      const largeHtml = 'x'.repeat(50 * 1024 * 1024 + 1); // > 50MB
      
      await expect(
        getSelectorsFromAI(largeHtml, 'https://example.com', 'Title', 'key', 'gpt-4')
      ).rejects.toThrow('HTML too large');
    });

    it('should handle AI API errors', async () => {
      const { callAI } = await import('../../scripts/api/index.js');
      callAI.mockRejectedValueOnce(new Error('API error'));

      await expect(
        getSelectorsFromAI('<html>Content</html>', 'https://example.com', 'Title', 'key', 'gpt-4')
      ).rejects.toThrow('API error');
    });

    it('leaves transport retries to the provider client', async () => {
      const { callWithRetry } = await import('../../scripts/utils/retry.js');
      const { callAI } = await import('../../scripts/api/index.js');
      
      const mockSelectors = { articleContainer: '.article', content: '.content' };
      callAI.mockResolvedValueOnce(mockSelectors);

      await getSelectorsFromAI('<html>Content</html>', 'https://example.com', 'Title', 'key', 'gpt-4');

      expect(callWithRetry).not.toHaveBeenCalled();
      expect(callAI).toHaveBeenCalledOnce();
    });
  });

  describe('processWithSelectorMode', () => {
    it('should process content with selector mode using cached selectors', async () => {
      const { getCachedSelectors, markCacheSuccess } = await import('../../scripts/cache/selectors.js');
      const cachedSelectors = {
        articleContainer: '.article',
        content: '.article-body',
        title: 'h1'
      };
      
      const observed = { selectors: cachedSelectors, successCount: 1, revision: Symbol() };
      getCachedSelectors.mockResolvedValueOnce(observed);

      const mockExtractResult = {
        title: 'Test Title',
        author: 'Test Author',
        content: [
          { type: 'heading', text: 'Heading', level: 1 },
          { type: 'paragraph', text: 'Content' }
        ],
        publishDate: '2024-01-01'
      };

      global.chrome.scripting.executeScript.mockResolvedValueOnce([{
        result: mockExtractResult
      }]);

      global.chrome.tabs.get.mockResolvedValueOnce({
        url: 'https://example.com',
        id: 1
      });

      const extractFromPageInlined = vi.fn();

      const result = await processWithSelectorMode({
        html: '<html>Content</html>',
        url: 'https://example.com',
        title: 'Test Title',
        apiKey: 'test-key',
        model: 'gpt-4',
        tabId: 1,
        useCache: true
      }, extractFromPageInlined);

      expect(result.title).toBe('Test Title');
      expect(result.content).toHaveLength(2);
      expect(getCachedSelectors).toHaveBeenCalledWith('https://example.com');
      expect(markCacheSuccess).toHaveBeenCalledWith('https://example.com', observed);
    });

    it('should process content with selector mode without cache', async () => {
      const { getCachedSelectors } = await import('../../scripts/cache/selectors.js');
      const { callAI } = await import('../../scripts/api/index.js');

      const mockSelectors = {
        articleContainer: '.article',
        content: '.article-body',
        title: 'h1'
      };
      callAI.mockResolvedValueOnce(mockSelectors);

      const mockExtractResult = {
        title: 'Test Title',
        content: [
          { type: 'paragraph', text: 'Content' }
        ]
      };

      global.chrome.scripting.executeScript.mockResolvedValueOnce([{
        result: mockExtractResult
      }]);

      global.chrome.tabs.get.mockResolvedValueOnce({
        url: 'https://example.com',
        id: 1
      });

      const extractFromPageInlined = vi.fn();

      const result = await processWithSelectorMode({
        html: '<html>Content</html>',
        url: 'https://example.com',
        title: 'Test Title',
        apiKey: 'test-key',
        model: 'gpt-4',
        tabId: 1,
        useCache: false
      }, extractFromPageInlined);

      expect(result.title).toBe('Test Title');
      expect(callAI).toHaveBeenCalled();
      expect(getCachedSelectors).not.toHaveBeenCalled();
    });

    it('uses a custom selector even with cache enabled and does not update the default cache', async () => {
      const { getCachedSelectors, cacheSelectors } = await import('../../scripts/cache/selectors.js');
      const { callAI } = await import('../../scripts/api/index.js');
      callAI.mockResolvedValueOnce({ articleContainer: '.article', content: '.article-body', title: 'h1' });
      chrome.scripting.executeScript.mockResolvedValueOnce([{ result: {
        title: 'An article', content: [{ type: 'paragraph', text: 'Article body.' }]
      } }]);
      chrome.tabs.get.mockResolvedValueOnce({ url: 'https://example.test/article', id: 1 });

      await processWithSelectorMode({
        html: '<html>Article body.</html>', url: 'https://example.test/article', title: 'An article',
        apiKey: 'synthetic-key', model: 'gpt-4', tabId: 1, useCache: true,
        promptOverrides: { selector: 'Find the publication scope.' }
      }, vi.fn());

      expect(callAI.mock.calls[0][0]).toBe('Find the publication scope.');
      expect(getCachedSelectors).not.toHaveBeenCalled();
      expect(cacheSelectors).not.toHaveBeenCalled();
    });

    it('should throw error if HTML is missing', async () => {
      await expect(
        processWithSelectorMode({
          html: '',
          url: 'https://example.com',
          title: 'Title',
          apiKey: 'key',
          model: 'gpt-4',
          tabId: 1
        }, vi.fn())
      ).rejects.toThrow('No HTML content');
    });

    it('should throw error if API key is missing', async () => {
      await expect(
        processWithSelectorMode({
          html: '<html>Content</html>',
          url: 'https://example.com',
          title: 'Title',
          apiKey: '',
          model: 'gpt-4',
          tabId: 1
        }, vi.fn())
      ).rejects.toThrow('No API key');
    });

    it('should throw error if tabId is missing', async () => {
      await expect(
        processWithSelectorMode({
          html: '<html>Content</html>',
          url: 'https://example.com',
          title: 'Title',
          apiKey: 'key',
          model: 'gpt-4',
          tabId: null
        }, vi.fn())
      ).rejects.toThrow('No tab ID');
    });

    it('keeps cached selectors when the page script fails independently of the selectors', async () => {
      const { getCachedSelectors, invalidateCache } = await import('../../scripts/cache/selectors.js');
      const selectors = { articleContainer: '.article', content: '.content' };
      getCachedSelectors.mockResolvedValueOnce({ selectors, successCount: 1, revision: Symbol() });
      global.chrome.tabs.get.mockResolvedValueOnce({ url: 'https://example.com', id: 1 });
      global.chrome.scripting.executeScript.mockResolvedValueOnce([{ result: { error: 'Extraction failed' } }]);

      await expect(processWithSelectorMode({
        html: '<html>Content</html>',
        url: 'https://example.com',
        title: 'Title',
        apiKey: 'key',
        model: 'gpt-4',
        tabId: 1
      }, vi.fn())).rejects.toThrow('Script error: Extraction failed');
      expect(getCachedSelectors).toHaveBeenCalledWith('https://example.com');
      expect(invalidateCache).not.toHaveBeenCalled();
    });

    it('should cache selectors after successful extraction', async () => {
      const { getCachedSelectors, cacheSelectors } = await import('../../scripts/cache/selectors.js');
      const { callAI } = await import('../../scripts/api/index.js');
      
      getCachedSelectors.mockResolvedValueOnce(null);

      const mockSelectors = { 
        articleContainer: '.article', 
        content: '.content',
        title: 'h1',
        author: '',
        publishDate: ''
      };
      callAI.mockResolvedValueOnce(mockSelectors);

      // First call for URL verification in extractContentWithSelectors
      global.chrome.tabs.get.mockResolvedValueOnce({
        url: 'https://example.com',
        id: 1
      });

      const mockExtractResult = {
        title: 'Test Title',
        content: [{ type: 'paragraph', text: 'Content' }],
        publishDate: ''
      };

      global.chrome.scripting.executeScript.mockResolvedValueOnce([{
        result: mockExtractResult
      }]);

      const extractFromPageInlined = vi.fn();

      await processWithSelectorMode({
        html: '<html>Content</html>',
        url: 'https://example.com',
        title: 'Title',
        apiKey: 'key',
        model: 'gpt-4',
        tabId: 1,
        useCache: false
      }, extractFromPageInlined);

      expect(cacheSelectors).toHaveBeenCalledWith('https://example.com', mockSelectors);
    });
  });

  describe('processWithExtractMode', () => {
    it.each([1, 2])('preserves first-chunk metadata and common filtering with %s chunks', async count => {
      const { callAI } = await import('../../scripts/api/index.js');
      const { splitHtmlIntoChunks } = await import('../../scripts/extraction/html-utils.js');
      splitHtmlIntoChunks.mockReturnValueOnce(Array.from({ length: count }, (_, index) => `<p>Part ${index}</p>`));
      const paragraph = { type: 'paragraph', text: 'A complete reading remains in the exported article.' };
      callAI.mockResolvedValueOnce({ title: 'Article', author: 'Sample Writer', detectedLanguage: 'fr', publishDate: '2025-03-04',
        content: [{ type: 'heading', text: '2' }, paragraph] });
      if (count === 2) callAI.mockResolvedValueOnce({ content: [{ type: 'paragraph', text: 'The second part remains ordered after the first.' }] });
      const result = await processWithExtractMode({ html: '<article>Article</article>', url: 'https://example.org/article', apiKey: 'synthetic-key', model: 'gpt-sample' });
      expect(result).toMatchObject({ author: 'Sample Writer', detectedLanguage: 'fr', publishDate: '2025-03-04' });
      expect(result.content[0]).toEqual({ ...paragraph, html: paragraph.text });
      expect(result.content).toHaveLength(count);
      expect(callAI).toHaveBeenCalledTimes(count);
    });
    it('should process content with extract mode (single chunk)', async () => {
      const { callAI } = await import('../../scripts/api/index.js');
      const { splitHtmlIntoChunks } = await import('../../scripts/extraction/html-utils.js');
      
      splitHtmlIntoChunks.mockReturnValueOnce(['<html>Content</html>']);

      const mockResult = {
        title: 'Test Title',
        content: [
          { type: 'heading', text: 'Heading', level: 1 },
          { type: 'paragraph', text: 'Content' }
        ],
        publishDate: '2024-01-01'
      };
      callAI.mockResolvedValueOnce(mockResult);

      const result = await processWithExtractMode({
        html: '<html>Content</html>',
        url: 'https://example.com',
        title: 'Test Title',
        apiKey: 'test-key',
        model: 'gpt-4'
      });

      expect(result.title).toBe('Test Title');
      expect(result.content).toHaveLength(2);
      expect(splitHtmlIntoChunks).toHaveBeenCalled();
    });

    it('should process content with extract mode (multiple chunks)', async () => {
      const { callAI } = await import('../../scripts/api/index.js');
      const { splitHtmlIntoChunks } = await import('../../scripts/extraction/html-utils.js');
      
      splitHtmlIntoChunks.mockReturnValueOnce([
        '<html>Chunk 1</html>',
        '<html>Chunk 2</html>'
      ]);

      const mockResult1 = {
        title: 'Test Title',
        content: [{ type: 'paragraph', text: 'Chunk 1 content' }],
        publishDate: '2024-01-01'
      };
      const mockResult2 = {
        content: [{ type: 'paragraph', text: 'Chunk 2 content' }]
      };
      
      callAI
        .mockResolvedValueOnce(mockResult1)
        .mockResolvedValueOnce(mockResult2);

      const result = await processWithExtractMode({
        html: '<html>Long content</html>',
        url: 'https://example.com',
        title: 'Test Title',
        apiKey: 'test-key',
        model: 'gpt-4'
      });

      expect(result.title).toBe('Test Title');
      expect(callAI).toHaveBeenCalledTimes(2);
      expect(result.content.map(item => item.text)).toEqual(['Chunk 1 content', 'Chunk 2 content']);
      expect(extractionProgress.mock.calls).toEqual([
        [expect.objectContaining({ id: 'analyzing' }), 'statusAnalyzingPage', 5],
        [expect.objectContaining({ id: 'extracting' }), 'statusExtractingContent', 10],
        [expect.objectContaining({ id: 'extracting' }), 'statusProcessingChunk', 10, { params: { current: 1, total: 2 } }],
        [expect.objectContaining({ id: 'extracting' }), 'statusProcessingChunk', 12, { params: { current: 2, total: 2 } }],
      ]);
    });

    it('should throw error if HTML is missing', async () => {
      await expect(
        processWithExtractMode({
          html: '',
          url: 'https://example.com',
          title: 'Title',
          apiKey: 'key',
          model: 'gpt-4'
        })
      ).rejects.toThrow('No HTML content');
    });

    it('should throw error if API key is missing', async () => {
      await expect(
        processWithExtractMode({
          html: '<html>Content</html>',
          url: 'https://example.com',
          title: 'Title',
          apiKey: '',
          model: 'gpt-4'
        })
      ).rejects.toThrow('No API key');
    });

    it('should throw error if no content extracted', async () => {
      const { callAI } = await import('../../scripts/api/index.js');
      const { splitHtmlIntoChunks } = await import('../../scripts/extraction/html-utils.js');
      
      splitHtmlIntoChunks.mockReturnValueOnce(['<html>Content</html>']);
      callAI.mockResolvedValueOnce({
        title: 'Test Title',
        content: []
      });

      await expect(
        processWithExtractMode({
          html: '<html>Content</html>',
          url: 'https://example.com',
          title: 'Title',
          apiKey: 'key',
          model: 'gpt-4'
        })
      ).rejects.toThrow();
    });
  });

  describe('processWithoutAI', () => {
    it('reads the full live tab in automatic mode without an HTML snapshot', async () => {
      const mockResult = {
        title: 'Test Title',
        author: 'Test Author',
        content: [
          { type: 'heading', text: 'Heading', level: 1 },
          { type: 'paragraph', text: 'Content' }
        ],
        publishDate: '2024-01-01',
        detectedLanguage: 'en'
      };
      
      global.chrome.scripting.executeScript.mockResolvedValueOnce([{
        result: mockResult
      }]);

      const result = await processWithoutAI({
        html: '',
        url: 'https://example.com',
        title: 'Test Title',
        tabId: 1
      });

      expect(result.title).toBe('Test Title');
      expect(result.content).toHaveLength(2);
      expect(global.chrome.scripting.executeScript).toHaveBeenCalledWith(expect.objectContaining({ world: 'ISOLATED' }));
    });

    it('should throw error if tabId is missing', async () => {
      await expect(
        processWithoutAI({
          html: '<html>Content</html>',
          url: 'https://example.com',
          title: 'Title',
          tabId: null
        })
      ).rejects.toThrow('Tab ID required');
    });

    it('should handle tab closed error', async () => {
      const error = new Error('Tab closed');
      
      // Set lastError before mocking executeScript
      global.chrome.runtime.lastError = { message: 'No tab with id 1' };
      
      // Mock executeScript to reject
      global.chrome.scripting.executeScript.mockRejectedValueOnce(error);
      
      // Mock tabs.get to fail (for error handling check)
      global.chrome.tabs.get.mockRejectedValueOnce(new Error('Tab not found'));

      await expect(
        processWithoutAI({
          html: '<html>Content</html>',
          url: 'https://example.com',
          title: 'Title',
          tabId: 1
        })
      ).rejects.toMatchObject({ message: 'Tab closed during processing', translationKey: 'errorTabClosedDuringProcessing' });
    });

    it.each([0, 16 * 1024 * 1024])('bounds extraction time for an omitted snapshot of %s characters', async sourceHtmlLength => {
      const { CONFIG } = await import('../../scripts/utils/config.js');
      
      // Use fake timers
      vi.useFakeTimers();
      
      global.chrome.scripting.executeScript.mockImplementationOnce(() => new Promise(() => {}));
      
      const promise = processWithoutAI({
        html: '',
        sourceHtmlLength,
        url: 'https://example.com',
        title: 'Title',
        tabId: 1
      });
      try {
        const rejected = vi.fn();
        const tracked = promise.catch(rejected);
        await vi.advanceTimersByTimeAsync(CONFIG.EXTRACTION_AUTOMATIC_TIMEOUT + 1000);
        expect(rejected).toHaveBeenCalledTimes(sourceHtmlLength ? 0 : 1);
        await vi.advanceTimersByTimeAsync(CONFIG.EXTRACTION_AUTOMATIC_TIMEOUT * 3);
        await tracked;
        expect(rejected).toHaveBeenCalledOnce();
      } finally {
        vi.useRealTimers();
      }
    }, 10000);

    it('should detect language from content', async () => {
      const { detectLocalLanguage } = await import('../../scripts/translation/index.js');
      
      const mockResult = {
        title: 'Заголовок',
        content: [
          { type: 'paragraph', text: 'Русский текст для определения языка' }
        ],
        publishDate: '2024-01-01'
      };
      
      global.chrome.scripting.executeScript.mockResolvedValueOnce([{
        result: mockResult
      }]);

      detectLocalLanguage.mockResolvedValueOnce('ru');

      const result = await processWithoutAI({
        html: '<html>Content</html>',
        url: 'https://example.com',
        title: 'Title',
        tabId: 1
      });

      expect(result.detectedLanguage).toBe('ru');
      expect(detectLocalLanguage).toHaveBeenCalled();
    });

    it('should throw error if extraction returns no content', async () => {
      const mockResult = {
        title: 'Test Title',
        content: []
      };
      
      global.chrome.scripting.executeScript.mockResolvedValueOnce([{
        result: mockResult
      }]);

      await expect(
        processWithoutAI({
          html: '<html>Content</html>',
          url: 'https://example.com',
          title: 'Title',
          tabId: 1
        })
      ).rejects.toThrow('no content');
    });
  });

  describe('extractContentWithSelectors', () => {
    it('should extract content with selectors successfully', async () => {
      const mockResult = {
        title: 'Test Title',
        author: 'Test Author',
        content: [
          { type: 'heading', text: 'Heading', level: 1 },
          { type: 'paragraph', text: 'Content' }
        ],
        publishDate: '2024-01-01'
      };

      // First call for URL verification
      global.chrome.tabs.get.mockResolvedValueOnce({
        url: 'https://example.com',
        id: 1
      });

      global.chrome.scripting.executeScript.mockResolvedValueOnce([{
        result: mockResult
      }]);

      const extractFromPageInlined = vi.fn();

      const result = await extractContentWithSelectors(
        1,
        { articleContainer: '.article', content: '.content' },
        'https://example.com',
        extractFromPageInlined
      );

      expect(result.title).toBe('Test Title');
      expect(result.content).toHaveLength(2);
      expect(global.chrome.scripting.executeScript).toHaveBeenCalledWith(
        expect.objectContaining({ func: extractFromPageInlined, world: 'ISOLATED' })
      );
    });

    it('should throw error if tabId is missing', async () => {
      await expect(
        extractContentWithSelectors(
          null,
          { articleContainer: '.article' },
          'https://example.com',
          vi.fn()
        )
      ).rejects.toThrow('Tab ID required');
    });

    it('should throw error if baseUrl is invalid', async () => {
      await expect(
        extractContentWithSelectors(
          1,
          { articleContainer: '.article' },
          '',
          vi.fn()
        )
      ).rejects.toThrow('Invalid base URL');
    });

    it('should throw error if selectors are invalid', async () => {
      await expect(
        extractContentWithSelectors(
          1,
          null,
          'https://example.com',
          vi.fn()
        )
      ).rejects.toThrow('Invalid selectors');
    });

    it('should throw error if selectors.exclude is not an array', async () => {
      await expect(
        extractContentWithSelectors(
          1,
          { articleContainer: '.article', exclude: 'not-an-array' },
          'https://example.com',
          vi.fn()
        )
      ).rejects.toThrow('Invalid selectors exclude');
    });

    it('should handle tab closed error', async () => {
      const error = new Error('Tab closed');
      
      // First call to tabs.get succeeds (for URL verification)
      global.chrome.tabs.get.mockResolvedValueOnce({
        url: 'https://example.com',
        id: 1
      });
      
      // Set lastError before mocking executeScript
      global.chrome.runtime.lastError = { message: 'No tab with id 1' };
      
      // Mock executeScript to reject
      global.chrome.scripting.executeScript.mockRejectedValueOnce(error);
      
      // Second call to tabs.get fails (for error handling)
      global.chrome.tabs.get.mockRejectedValueOnce(new Error('Tab not found'));

      await expect(
        extractContentWithSelectors(
          1,
          { articleContainer: '.article' },
          'https://example.com',
          vi.fn()
        )
      ).rejects.toMatchObject({ message: 'Tab closed during processing', translationKey: 'errorTabClosedDuringProcessing' });
    });

    it('should handle script execution error', async () => {
      global.chrome.tabs.get.mockResolvedValueOnce({
        url: 'https://example.com',
        id: 1
      });

      // Mock result with error property
      global.chrome.scripting.executeScript.mockResolvedValueOnce([{
        result: { error: 'Script error message' }
      }]);

      await expect(
        extractContentWithSelectors(
          1,
          { articleContainer: '.article' },
          'https://example.com',
          vi.fn()
        )
      ).rejects.toThrow('Script error: Script error message');
    });

    it('should handle empty results', async () => {
      global.chrome.tabs.get.mockResolvedValueOnce({
        url: 'https://example.com',
        id: 1
      });

      // Mock empty results array
      global.chrome.scripting.executeScript.mockResolvedValueOnce([]);

      await expect(
        extractContentWithSelectors(
          1,
          { articleContainer: '.article' },
          'https://example.com',
          vi.fn()
        )
      ).rejects.toThrow('Script returned empty results');
    });

    it('rejects navigation before injecting selectors into another page', async () => {
      
      // First call for URL verification
      global.chrome.tabs.get.mockResolvedValueOnce({
        url: 'https://different.com',
        id: 1
      });

      await expect(extractContentWithSelectors(
        1,
        { articleContainer: '.article' },
        'https://example.com',
        vi.fn()
      )).rejects.toMatchObject({ translationKey: 'errorSourcePageChanged' });
      expect(global.chrome.scripting.executeScript).not.toHaveBeenCalled();
    });

    it('rejects navigation before injecting selectors into another hash route', async () => {
      global.chrome.tabs.get.mockResolvedValueOnce({ url: 'https://example.com/#/new-report', id: 1 });
      await expect(extractContentWithSelectors(
        1,
        { articleContainer: '.article' },
        'https://example.com/#/original-report',
        vi.fn()
      )).rejects.toMatchObject({ translationKey: 'errorSourcePageChanged' });
      expect(global.chrome.scripting.executeScript).not.toHaveBeenCalled();
    });
  });
});

