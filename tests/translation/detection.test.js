// Tests for translation detection module (AI detection)

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { detectContentLanguage, detectLocalLanguage, detectSourceLanguage } from '../../scripts/translation/detection.js';

// Mock dependencies
vi.mock('../../scripts/utils/logging.js', () => ({
  log: vi.fn(),
  logWarn: vi.fn(),
  logError: vi.fn(),
  logDebug: vi.fn()
}));

vi.mock('../../scripts/utils/encryption.js', () => ({
  getDecryptedKeyCached: vi.fn(async (key, provider) => key)
}));

vi.mock('../../scripts/utils/html.js', () => ({
  stripHtml: vi.fn((text) => text?.replace(/<[^>]*>/g, '') || '')
}));

// Mock fetch
global.fetch = vi.fn();

describe('translation/detection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    chrome.i18n = { ...chrome.i18n, detectLanguage: vi.fn() };
  });

  it.each(['fa-IR', 'ur'])('preserves a declared %s language when the fallback only identifies Arabic script', async declaredLanguage => {
    const sample = 'برای اندازه‌گیری نتایج، داده‌ها را با جدول مقایسه کردیم. '.repeat(12);
    chrome.i18n.detectLanguage.mockResolvedValue({ isReliable: false, languages: [{ language: 'ar', percentage: 100 }] });
    await expect(detectLocalLanguage(sample, { declaredLanguage })).resolves.toBe(declaredLanguage);
    await expect(detectLocalLanguage(sample, { declaredLanguage: 'he' })).resolves.toBe('ar');
  });

  it('keeps script information confirmed by the detected base language', async () => {
    chrome.i18n.detectLanguage.mockResolvedValue({ isReliable: true, languages: [{ language: 'zh', percentage: 100 }] });
    await expect(detectLocalLanguage('這是一篇介紹測量方法的文章。', { declaredLanguage: 'zh-Hant' })).resolves.toBe('zh-Hant');
  });

  it('recognizes Hebrew text without a browser classifier and keeps prose with a brief Hebrew citation', () => {
    const text = '\u05D9\u05D5\u05DE\u05DF \u05D4\u05DE\u05D3\u05D9\u05D3\u05D5\u05EA \u05E0\u05E9\u05DE\u05E8 \u05D1\u05DE\u05E2\u05D1\u05D3\u05D4.';
    expect(detectSourceLanguage([{ text }])).toBe('he');
    expect(detectSourceLanguage([{ text: text.repeat(4) }])).toBe('he');
    expect(detectSourceLanguage([{ text: 'The Hebrew title is printed after this note in the original edition. ' + text }])).toBe('en');
  });

  it('prefers reliably detected prose over another declared language', async () => {
    chrome.i18n.detectLanguage.mockResolvedValue({ isReliable: true, languages: [{ language: 'he', percentage: 100 }] });
    await expect(detectLocalLanguage('אפשר לבדוק את תוצאות הבדיקה.', { declaredLanguage: 'fa' })).resolves.toBe('he');
  });

  describe('detectContentLanguage', () => {
    it('should return "en" if content is empty', async () => {
      const result = await detectContentLanguage([], 'key', 'gpt-4');
      expect(result).toBe('en');
    });

    it('should use offline detection if no API key', async () => {
      const content = [
        { type: 'paragraph', text: 'Привет мир '.repeat(20) }
      ];
      
      const result = await detectContentLanguage(content, '', 'gpt-4');
      
      // Should use character-based detection (offline)
      expect(result).toBe('ru');
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('uses a reliable browser classification and normalizes legacy language tags', async () => {
      chrome.i18n.detectLanguage.mockResolvedValue({ isReliable: true, languages: [{ language: 'iw', percentage: 100 }] });
      const content = [{ type: 'paragraph', text: 'A locally detected sample.' }];
      await expect(detectContentLanguage(content, '', 'gpt-4')).resolves.toBe('he');
      expect(chrome.i18n.detectLanguage).toHaveBeenCalledWith('A locally detected sample.');
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it.each([[false, 'de'], [true, 'und']])('keeps the fallback for browser result %s, %s', async (isReliable, language) => {
      chrome.i18n.detectLanguage.mockResolvedValue({ isReliable, languages: [{ language, percentage: 100 }] });
      await expect(detectContentLanguage([{ text: 'The sample is written in English.' }], '', 'gpt-4')).resolves.toBe('en');
    });

    it('checks the asynchronous owner before any local or paid language detection', async () => {
      const owner = new AbortController();
      const reason = new DOMException('Cancelled', 'AbortError');
      const checkCancelled = async () => { await Promise.resolve(); owner.abort(reason); };
      await expect(detectContentLanguage([{ text: 'A sample.' }], '', 'gpt-4', { signal: owner.signal, checkCancelled })).rejects.toBe(reason);
      expect(chrome.i18n.detectLanguage).not.toHaveBeenCalled();
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should detect language using OpenAI API', async () => {
      const content = [
        { type: 'paragraph', text: 'This English sample uses a deliberately different mocked AI result.' }
      ];

      global.fetch.mockResolvedValueOnce(new Response(JSON.stringify({
          choices: [{
            message: {
              content: 'ru'
            }
          }]
        }), { status: 200, headers: { 'content-type': 'application/json' } }));

      const result = await detectContentLanguage(content, 'test-key', 'gpt-4');
      
      expect(result).toBe('ru');
      expect(global.fetch).toHaveBeenCalledWith(
        'https://api.openai.com/v1/chat/completions',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'Content-Type': 'application/json',
            'Authorization': 'Bearer test-key'
          })
        })
      );
    });

    it('should detect language using Claude API', async () => {
      const content = [
        { type: 'paragraph', text: 'Hello world' }
      ];

      global.fetch.mockResolvedValueOnce(new Response(JSON.stringify({
          content: [{
            type: 'text',
            text: 'de'
          }]
        }), { status: 200, headers: { 'content-type': 'application/json' } }));

      const result = await detectContentLanguage(content, 'test-key', 'claude-3-opus');
      
      expect(result).toBe('de');
      expect(global.fetch).toHaveBeenCalledWith(
        'https://api.anthropic.com/v1/messages',
        expect.any(Object)
      );
    });

    it('should detect language using Gemini API', async () => {
      const content = [
        { type: 'paragraph', text: 'Bonjour le monde' }
      ];

      global.fetch.mockResolvedValueOnce(new Response(JSON.stringify({
          candidates: [{
            content: {
              parts: [{
                text: 'fr'
              }]
            }
          }]
        }), { status: 200, headers: { 'content-type': 'application/json' } }));

      const result = await detectContentLanguage(content, 'test-key', 'gemini-pro');
      
      expect(result).toBe('fr');
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('generativelanguage.googleapis.com'),
        expect.any(Object)
      );
    });

    it('should fallback to character detection if AI returns invalid format', async () => {
      const content = [
        { type: 'paragraph', text: 'Привет мир '.repeat(20) }
      ];

      global.fetch.mockResolvedValueOnce(new Response(JSON.stringify({
          choices: [{
            message: {
              content: 'invalid-format-xyz'
            }
          }]
        }), { status: 200, headers: { 'content-type': 'application/json' } }));

      const result = await detectContentLanguage(content, 'test-key', 'gpt-4');
      
      // Should fallback to character-based detection
      expect(result).toBe('ru');
    });

    it('should fallback to character detection on API error', async () => {
      const content = [
        { type: 'paragraph', text: 'Привет мир '.repeat(20) }
      ];

      global.fetch.mockResolvedValueOnce(new Response('Unavailable', { status: 403 }));

      const result = await detectContentLanguage(content, 'test-key', 'gpt-4');
      
      // Should fallback to character-based detection
      expect(result).toBe('ru');
    });

    it('should limit sample text to 30k characters', async () => {
      const longText = 'A'.repeat(50000);
      const content = [
        { type: 'paragraph', text: longText }
      ];

      global.fetch.mockResolvedValueOnce(new Response(JSON.stringify({
          choices: [{
            message: {
              content: 'en'
            }
          }]
        }), { status: 200, headers: { 'content-type': 'application/json' } }));

      await detectContentLanguage(content, 'test-key', 'gpt-4');
      
      const fetchCall = global.fetch.mock.calls[0];
      const body = JSON.parse(fetchCall[1].body);
      const userPrompt = body.messages.find(m => m.role === 'user').content;
      
      // Should be limited to 30k chars
      expect(userPrompt.length).toBeLessThanOrEqual(30000 + 100); // Some buffer for prompt text
    });

    it('should handle GPT-5.1 models without max_tokens', async () => {
      const content = [
        { type: 'paragraph', text: 'Test' }
      ];

      global.fetch.mockResolvedValueOnce(new Response(JSON.stringify({
          choices: [{
            message: {
              content: 'en'
            }
          }]
        }), { status: 200, headers: { 'content-type': 'application/json' } }));

      await detectContentLanguage(content, 'test-key', 'gpt-5.1');
      
      const fetchCall = global.fetch.mock.calls[0];
      const body = JSON.parse(fetchCall[1].body);
      
      // GPT-5.1 should not have max_tokens
      expect(body.max_tokens).toBeUndefined();
    });

    it('should extract text from multiple content items', async () => {
      const content = [
        { type: 'paragraph', text: 'First paragraph' },
        { type: 'heading', text: 'Heading' },
        { type: 'paragraph', text: 'Second paragraph' }
      ];

      global.fetch.mockResolvedValueOnce(new Response(JSON.stringify({
          choices: [{
            message: {
              content: 'en'
            }
          }]
        }), { status: 200, headers: { 'content-type': 'application/json' } }));

      await detectContentLanguage(content, 'test-key', 'gpt-4');
      
      const fetchCall = global.fetch.mock.calls[0];
      const body = JSON.parse(fetchCall[1].body);
      const userPrompt = body.messages.find(m => m.role === 'user').content;
      
      expect(userPrompt).toContain('First paragraph');
      expect(userPrompt).toContain('Heading');
      expect(userPrompt).toContain('Second paragraph');
    });
  });
});



























