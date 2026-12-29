import { expect, it, vi } from 'vitest';
vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn() }));
vi.mock('../../scripts/state/processing.js', () => ({ isCancelled: () => false }));
vi.mock('../../scripts/locales.js', async original => ({ ...(await original()), getUILanguage: async () => 'en' }));
import { generateMarkdown } from '../../scripts/generation/markdown.js';

const write = (content, data = {}) => {
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: () => 'blob:synthetic', revokeObjectURL: () => {} }));
  chrome.downloads.download.mockResolvedValue(1);
  return generateMarkdown({ title: 'Notes', content, language: 'en', ...data }).finally(() => vi.unstubAllGlobals());
};
/** Tags that a Markdown viewer would interpret: outside code, not escaped, and not the exporter's own anchors. */
const liveTags = markdown => markdown.replace(/^(`{3,})[\s\S]*?^\1$/gm, '').replace(/(`+)[^`]+\1/g, '')
  .replace(/<a id="[^"<>]*"><\/a>/g, '').match(/(?<!\\)<(?!https:)[a-z!/][^>]*>?/gi) || [];

it('writes titles, headings, bylines and image descriptions as text', async () => {
  const markdown = await write([
    { type: 'subtitle', text: 'About &lt;select&gt;', html: 'About &lt;select&gt;' },
    { type: 'heading', level: 2, html: 'Why &lt;textarea&gt; differs', text: 'Why &lt;textarea&gt; differs', id: 'why' },
    { type: 'heading', level: 2, html: 'Second [1]', text: 'Second [1]' },
    { type: 'image', src: 'https://example.org/a.png', alt: 'A <canvas> [demo]\n# not a heading' }
  ], { title: '<dialog>: The Dialog element', author: 'Ann <script>', publishDate: '<img src=x>', generateToc: true });
  expect(liveTags(markdown)).toEqual([]);
  expect(markdown).toContain('# &lt;dialog>: The Dialog element\n');
  expect(markdown).toContain('## Why &lt;textarea> differs\n');
  expect(markdown).toContain('- Why &lt;textarea> differs\n');
  expect(markdown).toContain('**Author:** Ann &lt;script>');
  expect(markdown).toContain('![A &lt;canvas> \\[demo\\] # not a heading](<https://example.org/a.png>)');
});

it('shows raw tags in Markdown prose as text and leaves code, links and autolinks intact', async () => {
  const markdown = await write([
    { type: 'paragraph', format: 'markdown', text: 'See **bold** <img src="https://collector.example.net/a"> and `<b>` plus <https://example.org/x> and 2 < 3.' },
    { type: 'code', language: 'js\n```\n<script>', text: 'if (a < b) print("<tag>");' }
  ], { generateAbstract: true, abstract: 'Short <iframe src="https://collector.example.net"></iframe> summary with ``a ` <i>``.' });
  expect(markdown).toContain('See **bold** &lt;img src="https://collector.example.net/a"> and `<b>` plus <https://example.org/x> and 2 < 3.');
  expect(markdown).toContain('Short &lt;iframe src="https://collector.example.net">&lt;/iframe> summary with ``a ` <i>``.');
  expect(markdown).toContain('```js\nif (a < b) print("<tag>");\n```');
});

it('keeps angle brackets that belong to PDF text', async () => {
  const text = 'std::vector<int> and Map<String, List<User>> with <script>alert(1)</script> inside';
  const markdown = await write([{ type: 'paragraph', pageNum: 1, text, lines: [{ text, items: [{ str: text, x: 0, width: 300 }] }] },
    { type: 'paragraph', pageNum: 1, text, lines: [{ text }] }]);
  expect(liveTags(markdown)).toEqual([]);
  for (const line of markdown.split('\n').filter(line => line.startsWith('std'))) {
    expect(line.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\\/g, '')).toBe(text);
  }
  expect(markdown.match(/^std/gm)).toHaveLength(2);
});
