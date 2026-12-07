// Tests for HTML builder module

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { buildHtmlForPdf, applyCustomStyles } from '../../scripts/generation/html-builder.js';
import { log, logDebug, logError, logWarn } from '../../scripts/utils/logging.js';

// Mock dependencies
vi.mock('../../scripts/utils/logging.js', () => ({
  log: vi.fn(),
  logWarn: vi.fn(),
  logError: vi.fn(),
  logDebug: vi.fn()
}));

vi.mock('../../scripts/utils/html.js', async (importOriginal) => ({
  ...await importOriginal(),
  escapeHtml: vi.fn((text) => {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }),
  escapeAttr: vi.fn((text) => {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }),
  sanitizeHtml: vi.fn((html, sourceUrl) => {
    // Simple mock: strip script tags
    return String(html || '').replace(/<script[^>]*>.*?<\/script>/gi, '');
  }),
  adjustColorBrightness: vi.fn((color, amount) => color),
  cleanTitle: vi.fn((title) => title?.trim() || ''),
  markdownToHtml: vi.fn((md) => String(md || ''))
}));

vi.mock('../../scripts/utils/config.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    PDF_LOCALIZATION: {
      en: { date: 'Date', source: 'Source', author: 'Author', contents: 'Contents', abstract: 'Abstract' },
      ru: { date: 'Дата', source: 'Источник', author: 'Автор', contents: 'Содержание', abstract: 'Аннотация' },
      auto: { date: 'Date', source: 'Source', author: 'Author', contents: 'Contents', abstract: 'Abstract' }
    }
  };
});

describe('generation/html-builder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('buildHtmlForPdf', () => {
    const baseContent = [
      { type: 'paragraph', text: 'First paragraph' },
      { type: 'paragraph', text: 'Second paragraph' }
    ];

    it('should build basic HTML structure', () => {
      const html = buildHtmlForPdf(
        baseContent,
        'Test Title',
        'Test Author',
        '<style>body { color: black; }</style>',
        'https://example.com',
        '2025-12-23',
        'en'
      );

      expect(html).toContain('<html');
      expect(html).toContain('<head>');
      expect(html).toContain('<body');
      expect(html).toContain('Test Title');
      expect(html).toContain('Test Author');
      expect(html).toContain('First paragraph');
      expect(html).toContain('Second paragraph');
    });

    it('renders the document without including its contents in diagnostics', () => {
      const title = 'Field notebook title';
      const author = 'Sample report author';
      const source = 'https://example.test/field-report?view=sample';
      const text = 'const observed = 42;';
      const html = buildHtmlForPdf([{ type: 'code', text }], title, author, '', source);

      expect(html).toContain(text);
      expect(html).toContain(title);
      const diagnostics = JSON.stringify([log, logDebug, logError, logWarn].flatMap(logger => logger.mock.calls));
      for (const value of [title, author, source, text]) expect(diagnostics).not.toContain(value);
    });

    it('should include title in header', () => {
      const html = buildHtmlForPdf(
        baseContent,
        'Article Title',
        '',
        '<style></style>',
        '',
        '',
        'en'
      );

      expect(html).toContain('<h1 class="article-title">Article Title</h1>');
    });

    it('should include metadata block', () => {
      const html = buildHtmlForPdf(
        baseContent,
        'Title',
        'Author Name',
        '<style></style>',
        'https://example.com/article',
        '2025-12-23',
        'en'
      );

      // Metadata is in article-meta div, check for author and date
      expect(html).toContain('Author Name');
      expect(html).toContain('2025-12-23');
      expect(html).toContain('https://example.com/article');
    });

    it('should handle different content types', () => {
      const content = [
        { type: 'heading', text: 'Main Heading', level: 2 },
        { type: 'paragraph', text: 'Paragraph text' },
        { type: 'quote', text: 'Quote text' },
        { type: 'code', text: 'const x = 1;', language: 'javascript' },
        { type: 'list', items: ['Item 1', 'Item 2'], ordered: false },
        { type: 'image', src: 'image.jpg', alt: 'Image alt' },
        { type: 'separator' }
      ];

      const html = buildHtmlForPdf(
        content,
        'Title',
        '',
        '<style></style>',
        '',
        '',
        'en'
      );

      expect(html).toMatch(/<h2 id="[^"]+">Main Heading<\/h2>/);
      expect(html).toContain('<p');
      expect(html).toContain('<blockquote>');
      expect(html).toContain('<pre><code');
      expect(html).toContain('<ul>');
      expect(html).toContain('<figure');
      expect(html).toContain('<hr>');
    });

    it('should generate TOC when enabled', () => {
      const content = [
        { type: 'heading', text: 'Introduction', level: 2 },
        { type: 'paragraph', text: 'Text' },
        { type: 'heading', text: 'Conclusion', level: 2 }
      ];

      const html = buildHtmlForPdf(
        content,
        'Title',
        '',
        '<style></style>',
        '',
        '',
        'en',
        true
      );

      expect(html).toContain('Contents');
      expect(html).toContain('Introduction');
      expect(html).toContain('Conclusion');
    });

    it('should include abstract when enabled', () => {
      const html = buildHtmlForPdf(
        baseContent,
        'Title',
        '',
        '<style></style>',
        '',
        '',
        'en',
        false,
        true,
        'This is an abstract text'
      );

      expect(html).toContain('TL;DR');
      expect(html).toContain('This is an abstract text');
    });

    it('should handle subtitle in header', () => {
      const content = [
        { type: 'heading', text: 'Title', level: 1 },
        { type: 'subtitle', text: 'Subtitle text', id: 'subtitle-1' },
        { type: 'paragraph', text: 'Content' }
      ];

      const html = buildHtmlForPdf(
        content,
        'Title',
        '',
        '<style></style>',
        '',
        '',
        'en'
      );

      expect(html).toContain('<p class="standfirst"');
      expect(html).toContain('Subtitle text');
      // Subtitle should not appear in content section
      const contentIndex = html.indexOf('<div class="article-content">');
      const subtitleInContent = html.substring(contentIndex).includes('Subtitle text');
      expect(subtitleInContent).toBe(false);
    });

    it('should skip first heading if it matches title', () => {
      const content = [
        { type: 'heading', text: 'Article Title', level: 1 },
        { type: 'paragraph', text: 'Content' }
      ];

      const html = buildHtmlForPdf(
        content,
        'Article Title',
        '',
        '<style></style>',
        '',
        '',
        'en'
      );

      // Title should be in header, not in content
      const headerTitleCount = (html.match(/Article Title/g) || []).length;
      expect(headerTitleCount).toBeGreaterThan(0);
    });

    it('should handle ordered and unordered lists', () => {
      const content = [
        { type: 'list', items: ['Item 1', 'Item 2'], ordered: false },
        { type: 'list', items: ['First', 'Second'], ordered: true }
      ];

      const html = buildHtmlForPdf(
        content,
        'Title',
        '',
        '<style></style>',
        '',
        '',
        'en'
      );

      expect(html).toContain('<ul>');
      expect(html).toContain('<ol>');
    });

    it('should handle table content', () => {
      const content = [
        {
          type: 'table',
          headers: ['Header 1', 'Header 2'],
          rows: [
            ['Cell 1', 'Cell 2'],
            ['Cell 3', 'Cell 4']
          ]
        }
      ];

      const html = buildHtmlForPdf(
        content,
        'Title',
        '',
        '<style></style>',
        '',
        '',
        'en'
      );

      expect(html).toContain('<table>');
      expect(html).toContain('<thead>');
      expect(html).toContain('<tbody>');
      expect(html).toContain('Header 1');
      expect(html).toContain('Cell 1');
    });

    it('should handle infobox elements', () => {
      const content = [
        { type: 'infobox_start', title: 'Info Box Title', id: 'info-1' },
        { type: 'paragraph', text: 'Info content' },
        { type: 'infobox_end' }
      ];

      const html = buildHtmlForPdf(
        content,
        'Title',
        '',
        '<style></style>',
        '',
        '',
        'en'
      );

      expect(html).toContain('<div class="infobox"');
      expect(html).toContain('Info Box Title');
      expect(html).toContain('Info content');
    });

    it('should handle images with captions', () => {
      const content = [
        {
          type: 'image',
          src: 'https://example.com/image.jpg',
          alt: 'Image description',
          caption: 'Image caption text'
        }
      ];

      const html = buildHtmlForPdf(
        content,
        'Title',
        '',
        '<style></style>',
        '',
        '',
        'en'
      );

      expect(html).toContain('<figure');
      expect(html).toContain('<img');
      expect(html).toContain('image.jpg');
      expect(html).toContain('<figcaption>');
      expect(html).toContain('Image caption text');
    });

    it('keeps graphic descriptions as alternative text and authored captions as visible text', () => {
      const content = [
        { type: 'image', isGraphic: true, src: 'https://example.test/chart.png', alt: 'East station, west station' },
        { type: 'image', isGraphic: true, src: 'https://example.test/map.png', alt: 'Shore line', caption: 'Figure 2. Location of samples.' }
      ];
      const html = buildHtmlForPdf(content, 'Measurements', '', '<style></style>', '', '', 'en');
      expect(html).toContain('alt="East station, west station"');
      expect(html).toContain('alt="Shore line"');
      expect(html.match(/<figcaption>/g)).toHaveLength(1);
      expect(html).toContain('<figcaption>Figure 2. Location of samples.</figcaption>');
    });

    it('keeps an asset address out of the visible fallback caption and retains an authored caption', () => {
      const url = 'https://example.test/assets/field-notes.png';
      const html = buildHtmlForPdf([
        { type: 'image', src: url, alt: 'https://example.test/image/resize/field-notes.png' },
        { type: 'image', src: 'https://example.test/detail.png', alt: 'Field sketch', caption: url, captionFormat: 'text' }
      ], 'Sample measurements', '', '');
      expect(html).toContain('alt="https://example.test/image/resize/field-notes.png"');
      expect(html.match(/<figcaption>/g)).toHaveLength(1);
      expect(html).toContain(`<figcaption>${url}</figcaption>`);
    });

    it('does not render an image alternative repeating the document title as a caption', () => {
      const html = buildHtmlForPdf([
        { type: 'image', src: 'https://example.test/overview.png', alt: 'Sample measurements' },
        { type: 'image', src: 'https://example.test/detail.png', alt: 'Sample measurements', caption: 'Measured values at station A.' }
      ], 'Sample measurements', '', '<style></style>');
      expect(html.match(/alt="Sample measurements"/g)).toHaveLength(2);
      expect(html.match(/<figcaption>/g)).toHaveLength(1);
      expect(html).toContain('<figcaption>Measured values at station A.</figcaption>');
    });

    it('should use localization for different languages', () => {
      const htmlEn = buildHtmlForPdf(
        baseContent,
        'Title',
        '',
        '<style></style>',
        '',
        '',
        'en',
        true,
        []
      );

      const htmlRu = buildHtmlForPdf(
        baseContent,
        'Title',
        '',
        '<style></style>',
        '',
        '',
        'ru',
        true,
        []
      );

      // TOC is only added when generateToc is true and headings exist
      expect(htmlEn).toContain('<html');
      expect(htmlRu).toContain('<html');
    });

    it('should add translate="no" attributes to paragraphs', () => {
      const html = buildHtmlForPdf(
        baseContent,
        'Title',
        '',
        '<style></style>',
        '',
        '',
        'en'
      );

      expect(html).toContain('translate="no"');
      expect(html).toContain('class="notranslate"');
      expect(html).toContain('data-translate="no"');
    });

    it('should handle empty content', () => {
      const html = buildHtmlForPdf(
        [],
        'Title',
        '',
        '<style></style>',
        '',
        '',
        'en'
      );

      expect(html).toContain('<html');
      expect(html).toContain('Title');
      expect(html).toContain('<div class="article-content">');
    });

    it('should handle missing optional parameters', () => {
      const html = buildHtmlForPdf(
        baseContent,
        'Title',
        '',
        '<style></style>'
      );

      expect(html).toContain('<html');
      expect(html).toContain('Title');
    });
  });

  describe('applyCustomStyles', () => {
    it('should apply custom colors', () => {
      const styles = applyCustomStyles(
        '<style>body { color: black; }</style>',
        {
          bgColor: '#ffffff',
          textColor: '#000000',
          headingColor: '#333333',
          linkColor: '#0066cc'
        }
      );

      expect(styles).toContain('background-color: #ffffff');
      expect(styles).toContain('color: #000000');
      expect(styles).toContain('h1, h2, h3');
      expect(styles).toContain('#333333');
      expect(styles).toContain('a {');
      expect(styles).toContain('#0066cc');
    });

    it('keeps page sizing separate from style overrides', () => {
      const baseStyles = '<style>@page { margin: 0; size: 210mm 9999mm; }</style>';
      const styles = applyCustomStyles(
        baseStyles,
        {
          bgColor: '#ffffff',
          textColor: '#000000',
          headingColor: '#333333',
          linkColor: '#0066cc'
        }
      );

      expect(styles).toContain('210mm 9999mm');
    });

    it('keeps A4 padding inside the painted page', () => {
      const baseStyles = readFileSync(new URL('../../config/pdf-styles.css', import.meta.url), 'utf8');
      const styles = applyCustomStyles(
        baseStyles,
        {
          bgColor: '#ffffff',
          textColor: '#000000',
          headingColor: '#333333',
          linkColor: '#0066cc'
        }
      );

      const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
      const { document } = dom.window;
      const sheet = document.createElement('style');
      sheet.textContent = styles;
      document.head.append(sheet);
      const printRules = [...sheet.sheet.cssRules].filter(rule => rule.conditionText === 'print')
        .flatMap(rule => [...rule.cssRules]);
      const pages = printRules.filter(rule => rule.cssText.startsWith('@page'));
      expect(['marginTop', 'marginRight', 'marginBottom', 'marginLeft'].map(name => pages.at(-1).style[name]))
        .toEqual(['0px', '0px', '0px', '0px']);
      expect(styles).not.toContain('9999mm');
      const { style: body } = printRules.find(rule => rule.selectorText === 'body' && rule.style.padding);
      expect([body.paddingTop, body.paddingRight, body.paddingBottom, body.paddingLeft]).toEqual(['5mm', '5mm', '0px', '5mm']);
      expect(printRules.find(rule => rule.selectorText === 'html[data-pdf-page-mode="multi"] body').style.getPropertyValue('box-decoration-break')).toBe('clone');
      sheet.remove();
      dom.window.close();
    });
  });
});

