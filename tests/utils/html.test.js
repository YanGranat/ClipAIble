// Unit tests for scripts/utils/html.js

import { describe, it, expect } from 'vitest';
import {
  escapeHtml,
  escapeAttr,
  sanitizeHtml,
  sanitizeMarkdownHtml,
  stripHtml,
  decodeHtmlEntities,
  htmlToMarkdown,
  adjustColorBrightness,
  cleanTitle,
  cleanTitleFromServiceTokens,
  cleanTitleForFilename
} from '../../scripts/utils/html.js';

describe('escapeHtml', () => {
  it('should escape HTML special characters', () => {
    expect(escapeHtml('<div>Hello & "World"</div>')).toBe('&lt;div&gt;Hello &amp; &quot;World&quot;&lt;/div&gt;');
    expect(escapeHtml("It's a test")).toBe('It&#039;s a test');
  });

  it('should return empty string for null/undefined', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml('')).toBe('');
  });
});

describe('escapeAttr', () => {
  it('should escape attribute value characters', () => {
    expect(escapeAttr('Hello "World"')).toBe('Hello &quot;World&quot;');
    expect(escapeAttr("It's a test")).toBe('It&#039;s a test');
    expect(escapeAttr('<div>')).toBe('&lt;div&gt;');
  });

  it('should return empty string for null/undefined', () => {
    expect(escapeAttr(null)).toBe('');
    expect(escapeAttr(undefined)).toBe('');
  });
});

describe('sanitizeHtml', () => {
  it('should remove script tags', () => {
    const html = '<p>Hello</p><script>alert("xss")</script><p>World</p>';
    expect(sanitizeHtml(html)).not.toContain('<script>');
    expect(sanitizeHtml(html)).not.toContain('alert');
  });

  it('should remove style tags', () => {
    const html = '<p>Hello</p><style>body { color: red; }</style><p>World</p>';
    expect(sanitizeHtml(html)).not.toContain('<style>');
  });

  it('should remove event handlers', () => {
    const html = '<p onclick="alert(\'xss\')">Hello</p>';
    expect(sanitizeHtml(html)).not.toContain('onclick');
  });

  it('should remove javascript: links', () => {
    const html = '<a href="javascript:alert(\'xss\')">Click</a>';
    const result = sanitizeHtml(html);
    expect(result).not.toContain('javascript:');
  });

  it('should preserve allowed inline tags', () => {
    const html = '<strong>Bold</strong> <em>Italic</em> <a href="https://example.com">Link</a>';
    const result = sanitizeHtml(html);
    expect(result).toContain('<strong>');
    expect(result).toContain('<em>');
    expect(result).toContain('<a');
  });

  it('retains short chart swatches without carrying unrelated layout rules', () => {
    const mark = '<span style="display:inline-block; width:2em; height:0px; border-top:2px dashed blue; margin-left:400px">&nbsp;</span>';
    const rendered = sanitizeHtml('Trend ' + mark);
    expect(rendered).toContain('width: 2em; height: 0; border-top: 2px dashed blue');
    expect(rendered).not.toContain('margin-left');
    expect(sanitizeHtml(mark.replace('2em', '200em'))).not.toContain('border-top');
  });

  it('should add target="_blank" to external links', () => {
    const html = '<a href="https://example.com">Link</a>';
    const result = sanitizeHtml(html, 'https://other.com');
    expect(result).toContain('target="_blank"');
    expect(result).toContain('rel="noopener noreferrer"');
  });

  it('should preserve absolute references until document targets are known', () => {
    const html = '<a href="https://example.com/page#anchor">Link</a>';
    const result = sanitizeHtml(html, 'https://example.com/page');
    expect(result).toContain('href="https://example.com/page#anchor"');
    expect(sanitizeHtml('<a href="#anchor">Local</a>')).toContain('href="#anchor"');
  });
});

describe('sanitizeMarkdownHtml', () => {
  it('should remove script tags', () => {
    const html = '<h1>Title</h1><script>alert("xss")</script><p>Content</p>';
    expect(sanitizeMarkdownHtml(html)).not.toContain('<script>');
  });

  it('should preserve block tags for markdown', () => {
    const html = '<h1>Title</h1><p>Paragraph</p><pre><code>code</code></pre>';
    const result = sanitizeMarkdownHtml(html);
    expect(result).toContain('<h1>');
    expect(result).toContain('<p>');
    expect(result).toContain('<pre>');
    expect(result).toContain('<code>');
  });

  it('should remove dangerous tags', () => {
    const html = '<iframe src="evil.com"></iframe><p>Safe</p>';
    expect(sanitizeMarkdownHtml(html)).not.toContain('<iframe>');
    expect(sanitizeMarkdownHtml(html)).toContain('<p>');
  });

  it('should escape non-allowed tags', () => {
    const html = '<div>Not allowed</div><p>Allowed</p>';
    const result = sanitizeMarkdownHtml(html);
    expect(result).not.toContain('<div>');
    expect(result).toContain('<p>');
  });
});

describe('stripHtml', () => {
  it('should remove all HTML tags', () => {
    expect(stripHtml('<p>Hello <strong>World</strong></p>')).toBe('Hello World');
    expect(stripHtml('<div><span>Text</span></div>')).toBe('Text');
  });

  it('should decode HTML entities', () => {
    expect(stripHtml('Hello&nbsp;World')).toBe('Hello World');
    expect(stripHtml('&lt;div&gt;')).toBe('<div>');
  });

  it('should trim whitespace', () => {
    expect(stripHtml('  <p>Text</p>  ')).toBe('Text');
  });
});

describe('decodeHtmlEntities', () => {
  it('should decode named entities', () => {
    expect(decodeHtmlEntities('&lt;div&gt;')).toBe('<div>');
    expect(decodeHtmlEntities('&nbsp;')).toBe(' ');
    expect(decodeHtmlEntities('&amp;')).toBe('&');
    expect(decodeHtmlEntities('&quot;')).toBe('"');
  });

  it('should decode numeric entities', () => {
    expect(decodeHtmlEntities('&#65;')).toBe('A');
    expect(decodeHtmlEntities('&#x41;')).toBe('A');
  });

  it('should decode exactly one entity layer', () => {
    expect(decodeHtmlEntities('&amp;nbsp;')).toBe('&nbsp;');
    expect(decodeHtmlEntities('&amp;amp;')).toBe('&amp;');
  });

  it('should handle empty/null input', () => {
    expect(decodeHtmlEntities('')).toBe('');
    expect(decodeHtmlEntities(null)).toBe('');
    expect(decodeHtmlEntities(undefined)).toBe('');
  });
});

describe('htmlToMarkdown', () => {
  it('should convert links to markdown', () => {
    expect(htmlToMarkdown('<a href="https://example.com">Link</a>')).toBe('[Link](https://example.com)');
  });

  it('should convert bold to markdown', () => {
    expect(htmlToMarkdown('<strong>Bold</strong>')).toBe('**Bold**');
    expect(htmlToMarkdown('<b>Bold</b>')).toBe('**Bold**');
  });

  it('should convert italic to markdown', () => {
    expect(htmlToMarkdown('<em>Italic</em>')).toBe('*Italic*');
    expect(htmlToMarkdown('<i>Italic</i>')).toBe('*Italic*');
  });

  it('should convert code to markdown', () => {
    expect(htmlToMarkdown('<code>code</code>')).toBe('`code`');
  });

  it('should convert line breaks', () => {
    expect(htmlToMarkdown('Line1<br>Line2')).toBe('Line1\nLine2');
  });

  it('should preserve adjoining text without adding spaces', () => {
    expect(htmlToMarkdown('<strong>word</strong>next')).toBe('**word**next');
    expect(htmlToMarkdown('<strong>Speed.</strong>in tissues')).toBe('<strong>Speed.</strong>in tissues');
  });
});

describe('adjustColorBrightness', () => {
  it('should brighten color', () => {
    const result = adjustColorBrightness('#000000', 50);
    expect(result).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('should darken color', () => {
    const result = adjustColorBrightness('#ffffff', -50);
    expect(result).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('should clamp values to 0-255', () => {
    const bright = adjustColorBrightness('#ffffff', 100);
    expect(bright).toBe('#ffffff');
    
    const dark = adjustColorBrightness('#000000', -100);
    expect(dark).toBe('#000000');
  });
});

describe('cleanTitle', () => {
  it('should remove invisible characters', () => {
    expect(cleanTitle('Title\u00AD')).toBe('Title');
    expect(cleanTitle('Title\uFEFF')).toBe('Title');
  });

  it.each([
    '\u0627\u0646\u062F\u0627\u0632\u0647\u200C\u06AF\u06CC\u0631\u06CC',
    '\u0E15\u0E31\u0E27\u0E2D\u0E22\u0E48\u0E32\u0E07\u200B\u0E17\u0E14\u0E2A\u0E2D\u0E1A',
    '\u{1F469}\u200D\u{1F4BB} Field notes'
  ])('preserves authored joins and break opportunities in titles: %s', title => {
    expect(cleanTitle(title)).toBe(title);
    expect(cleanTitleFromServiceTokens('  ' + title + ' ###')).toBe(title);
  });

  it('should keep authored dashes', () => {
    expect(cleanTitle('Title \u2014 part\u2013one')).toBe('Title \u2014 part\u2013one');
  });

  it('should collapse whitespace', () => {
    expect(cleanTitle('Title   with    spaces')).toBe('Title with spaces');
  });

  it('should trim whitespace', () => {
    expect(cleanTitle('  Title  ')).toBe('Title');
  });

  it('should handle empty/null input', () => {
    expect(cleanTitle('')).toBe('');
    expect(cleanTitle(null)).toBe('');
    expect(cleanTitle(undefined)).toBe('');
  });
});

describe('cleanTitleFromServiceTokens', () => {
  it('should remove budget tokens', () => {
    expect(cleanTitleFromServiceTokens('Title budgettoken_budget')).toBe('Title');
    expect(cleanTitleFromServiceTokens('Title budget199985')).toBe('Title');
    // Note: "budgettoken" alone doesn't match the pattern, only "budgettoken_budget" or "budgettoken_budget123"
    expect(cleanTitleFromServiceTokens('budgettoken_budget Title')).toBe('Title');
  });

  it('should remove hash symbols', () => {
    expect(cleanTitleFromServiceTokens('Title ###')).toBe('Title');
  });

  it('should replace underscores with spaces', () => {
    expect(cleanTitleFromServiceTokens('Title_with_underscores')).toBe('Title with underscores');
  });

  it('should remove leading/trailing separators', () => {
    expect(cleanTitleFromServiceTokens('___Title___')).toBe('Title');
    expect(cleanTitleFromServiceTokens('---Title---')).toBe('Title');
  });

  it('should use fallback if cleaned is empty', () => {
    // "budgettoken" alone doesn't match patterns, so it's not removed
    // Use a string that will be completely removed
    expect(cleanTitleFromServiceTokens('budgettoken_budget', 'Fallback')).toBe('Fallback');
    expect(cleanTitleFromServiceTokens('', 'Fallback')).toBe('Fallback');
  });

  it('should return original if no fallback and cleaned is empty', () => {
    // "budgettoken" alone doesn't match patterns, so original is returned
    // Use a string that will be completely removed
    expect(cleanTitleFromServiceTokens('budgettoken_budget')).toBe('budgettoken_budget');
  });
});

describe('cleanTitleForFilename', () => {
  it('should remove invalid filename characters', () => {
    // There are 9 invalid chars: < > : " / \ | ? *
    expect(cleanTitleForFilename('Title<>:"/\\|?*')).toBe('Title---------');
  });

  it('should use default if cleaned is empty', () => {
    expect(cleanTitleForFilename('', 'default')).toBe('default');
    // This test verifies that empty string uses default
    // For non-empty strings that don't match patterns, original is returned
    expect(cleanTitleForFilename('', 'default')).toBe('default');
  });

  it('should handle service tokens', () => {
    // "budgettoken" alone doesn't match patterns
    expect(cleanTitleForFilename('Title budgettoken_budget', 'default')).toBe('Title');
  });

  it('should preserve valid characters', () => {
    expect(cleanTitleForFilename('Valid Title 123')).toBe('Valid Title 123');
  });

  it('should handle Windows/Linux invalid chars', () => {
    const invalid = '<>:"/\\|?*';
    const result = cleanTitleForFilename(`Title${invalid}`, 'default');
    expect(result).not.toMatch(/[<>:"/\\|?*]/);
  });
});

