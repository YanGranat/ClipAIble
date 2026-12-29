import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { generateMarkdown } from '../../scripts/generation/markdown.js';
vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logDebug: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }));
beforeEach(() => {
  vi.stubGlobal('chrome', { ...chrome, downloads: { download: vi.fn(async () => 1) } });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:synthetic');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const line = (str, style = {}) => ({ text: str, items: [{ str, x: 10, width: 180, ...style }] });
const generate = lines => generateMarkdown({ title: 'Sample', language: 'en', content: [{ type: 'paragraph', text: lines.map(l => l.text).join(' '), lines }] });

it.each([
  [{ isBold: true }, '**'], [{ isItalic: true }, '*'], [{ isUnderlined: true }, '__']
])('emits each of four consecutive formatted lines once: %s', async (style, marker) => {
  const texts = ['First measured record.', 'Second measured record.', 'Third measured record.', 'Fourth measured record.'];
  const output = await generate(texts.map(text => line(text, style)));
  expect(output).toContain(texts.map(text => marker + text + marker).join(' '));
  for (const text of texts) expect(output.split(text)).toHaveLength(2);
});

it('preserves alternating styles, literal punctuation and intentionally repeated lines', async () => {
  const output = await generate([line('Rate [1] + index_a', { isBold: true }), line('Second record', { isItalic: true }),
    line('Third record', { isUnderlined: true }), line('Repeated record', { isBold: true }), line('Repeated record', { isBold: true })]);
  expect(output).toContain('**Rate \\[1\\] + index\\_a** *Second record* __Third record__ **Repeated record** **Repeated record**');
  expect(output.split('Repeated record')).toHaveLength(3);
});

it.each(['paragraph', 'heading'])('exports current %s text when retained geometry describes earlier text', async type => {
  const content = [{ type, level: 2, text: 'Translated reading', html: '<b>Translated reading</b>',
    lines: [line('Original reading', { isBold: true })] }];
  const before = structuredClone(content);
  const output = await generateMarkdown({ title: 'Sample', content, language: 'en' });
  expect(output).toContain('Translated reading');
  expect(output).not.toContain('Original reading');
  expect(content).toEqual(before);
});

it('does not restore old fragments after the current paragraph text is cleared', async () => {
  const output = await generateMarkdown({ title: 'Sample', language: 'en', content: [
    { type: 'paragraph', text: '', lines: [line('Original reading', { isBold: true })] }
  ] });
  expect(output).not.toContain('Original reading');
});

it.each(['paragraph', 'heading'])('exports right-to-left %s in logical order', async type => {
  const text = '\u0631\u0642\u0645 12.34 \u0645\u0631\u0629';
  const items = [
    { str: '\u0629', dir: 'rtl', x: 30, width: 5, isBold: true },
    { str: '\u0631', dir: 'rtl', x: 35, width: 5, isBold: true },
    { str: '\u0645', dir: 'rtl', x: 40, width: 5, isBold: true },
    { str: '12.34', dir: 'ltr', x: 50, width: 25 },
    { str: '\u0631\u0642\u0645', dir: 'rtl', x: 80, width: 18, isBold: true }
  ];
  const output = await generateMarkdown({ title: 'Observations', language: 'ar',
    content: [{ type, text, lines: [{ text, items }] }] });
  expect(output).toContain(type === 'heading' ? '## ' + text : '\n' + text);
});

it('emits the title once when an initial body H1 matches after a hero image', async () => {
  const content = [
    { type: 'image', src: 'https://example.com/figure.png', alt: 'Diagram' },
    { type: 'heading', level: 1, html: '<em>Measured&nbsp; RECORDS</em>' },
    { type: 'paragraph', text: 'The first complete paragraph.' },
    { type: 'heading', level: 1, text: 'Measured records' },
    { type: 'heading', level: 2, text: 'Measured records' }
  ];
  const before = structuredClone(content);
  const output = await generateMarkdown({ title: 'Measured records', content, language: 'en', generateToc: true });
  expect(output.match(/^# /gm)).toHaveLength(2);
  expect(output).toContain('## Measured records');
  expect(output).toContain('The first complete paragraph.');
  expect(output.match(/^\s*- Measured records$/gm)).toHaveLength(2);
  expect(content).toEqual(before);
});

it.each([
  [{ type: 'paragraph', text: 'Measured records' }, { type: 'heading', level: 1, text: 'Measured records' }],
  [{ type: 'heading', level: 2, text: 'Measured records' }],
  [{ type: 'heading', level: 1, text: 'Other records' }]
])('preserves body headings that are not an initial matching H1', async (...content) => {
  const output = await generateMarkdown({ title: 'Measured records', content, language: 'en' });
  const expectedLevel = content.at(-1).level;
  expect(output).toContain(`${'#'.repeat(expectedLevel)} ${content.at(-1).text}`);
  expect(output.match(/^# /gm)).toHaveLength(expectedLevel === 1 ? 2 : 1);
});

it('preserves rich inline spaces through paragraph, list, quote and table export', async () => {
  const content = [
    { type: 'paragraph', html: 'Before <em>highlight! </em>After <a href="https://example.org/reference">reference </a>tail.' },
    { type: 'list', ordered: false, items: [{ html: 'prefix<strong>unit. </strong>end' }] },
    { type: 'quote', html: 'Start<strong> punctuation.</strong>next' },
    { type: 'table', cellFormat: 'html', hasHeaders: false, rows: [['Cell <em>value </em>continues']] }
  ];
  const before = structuredClone(content);
  const output = await generateMarkdown({ title: 'Measurements', language: 'en', content });
  expect(output).toContain('Before *highlight!* After [reference ](https://example.org/reference)tail.');
  expect(output).toContain('- prefix**unit.** end');
  expect(output).toContain('> Start <strong>punctuation.</strong>next');
  expect(output).toContain('Cell *value* continues');
  expect(content).toEqual(before);
});

it('exports the inline-reference and list-note identities that links in the document open', async () => {
  const content = [
    { type: 'paragraph', id: 'memo-intro', html: 'Text<sup id="memo-ref"><a href="#memo-note">1</a></sup> after.' },
    { type: 'list', ordered: true, items: [{ id: 'memo-note', html: 'Note <a href="#memo-ref">Back</a>' }] },
    { type: 'paragraph', id: 'plain-target', format: 'text', text: 'A literal <tag>.' }
  ];
  const before = structuredClone(content);
  const output = await generateMarkdown({ title: 'References', language: 'en', content });
  for (const id of ['memo-ref', 'memo-note']) expect(output.split(`id="${id}"`)).toHaveLength(2);
  for (const id of ['memo-intro', 'plain-target']) expect(output).not.toContain(`id="${id}"`);
  expect(output).toContain('[1](#memo-note)');
  expect(output).toContain('[Back](#memo-ref)');
  expect(output).toContain('A literal \\<tag\\>.');
  expect(content).toEqual(before);
});

it('preserves rich script positions while keeping plain and code markup literal', async () => {
  const content = [
    { type: 'paragraph', html: '2<sup>N</sup> and H<sub>2</sub>O.' },
    { type: 'list', items: [{ html: 'x<sub>i</sub><sup>2</sup>' }] },
    { type: 'table', cellFormat: 'html', hasHeaders: false, rows: [['a<sup>b</sup>']] },
    { type: 'paragraph', format: 'text', text: 'Literal <sup>N</sup>.' },
    { type: 'code', text: '<sub>i</sub>', language: 'html' }
  ];
  const original = structuredClone(content);
  const output = await generateMarkdown({ title: 'Script positions', language: 'en', content });
  expect(output).toContain('2<sup>N</sup> and H<sub>2</sub>O.');
  expect(output).toContain('- x<sub>i</sub><sup>2</sup>');
  expect(output).toContain('a<sup>b</sup>');
  expect(output).toContain('Literal \\<sup\\>N\\</sup\\>.');
  expect(output).toContain('```html\n<sub>i</sub>\n```');
  expect(content).toEqual(original);
});

it.each(['code', 'paragraph'])('preserves exact fenced code whitespace in a %s item', async type => {
  const code = 'let sample = gather();\n\n\n\n    record(sample);\n\n';
  const fence = '```';
  const fenced = `${fence}js\n${code}\n${fence}`;
  const item = type === 'code' ? { type, language: 'js', text: code } : { type, text: fenced };
  const content = [
    { type: 'paragraph', text: 'First observation.' },
    item,
    { type: 'heading', level: 2, text: 'Final observations', id: 'closing' }
  ];
  const output = await generateMarkdown({ title: 'Measurements', content, language: 'en' });
  expect(output).toBe(`# Measurements\n\nFirst observation.\n\n${fenced}\n\n## Final observations\n`);
});

it.each([
  [false, [['A', 'B'], ['C', 'D']], '|  |  |\n|---|---|\n| A | B |\n| C | D |'],
  [false, [['A'], ['B', 'C', 'D'], []], '|  |  |  |\n|---|---|---|\n| A |  |  |\n| B | C | D |\n|  |  |  |'],
  [true, [['Header'], ['A', 'B']], '| Header |  |\n|------|---|\n| A | B |']
])('preserves all table cells with hasHeaders=%s', async (hasHeaders, rows, expected) => {
  const content = [{ type: 'table', cellFormat: 'text', hasHeaders, rows }];
  const original = structuredClone(content);
  const output = await generateMarkdown({ title: 'Table data', language: 'en', content });
  expect(output).toContain(expected);
  expect(content).toEqual(original);
});
