// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { readZipEntries } from '../helpers/zip-entries.js';
import { generateEpub } from '../../scripts/generation/epub.js';
import { generateFb2 } from '../../scripts/generation/fb2.js';
import { generateMarkdown } from '../../scripts/generation/markdown.js';
import { buildHtmlForPdf } from '../../scripts/generation/html-builder.js';
import { preparePdfLayout } from '../../scripts/generation/pdf-layout.js';
import { serializeXmlInline } from '../../scripts/generation/xml.js';
import { adjustColorBrightness, htmlToMarkdown, sanitizeHtml } from '../../scripts/utils/html.js';
import { cleanLatexFormula } from '../../scripts/extraction/extractor/text-utils.js';
import { handleCode, handleList } from '../../scripts/extraction/extractor/parse.js';
import { serializeReadingHtml } from '../../scripts/extraction/extractor/inline-content.js';

vi.mock('../../scripts/api/blob-download.js', () => ({ downloadBlob: vi.fn(async () => 1) }));

const read = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(Buffer.from(reader.result));
  reader.onerror = reject;
  reader.readAsArrayBuffer(blob);
});
const unzip = archive => Object.fromEntries(Object.entries(readZipEntries(archive)).map(([name, data]) => [name, data.toString('utf8')]));
const base = { title: 'Field guide', language: 'en', sourceUrl: 'https://example.org/guide' };
const epub = async (content, extra = {}) => unzip(await read(await generateEpub({ ...base, content, ...extra })));
const fb2 = async (content, extra = {}) => (await read(await generateFb2({ ...base, content, ...extra }))).toString();
const markdown = (content, extra = {}) => generateMarkdown({ ...base, content, ...extra });

beforeEach(() => {
  chrome.storage.local.get.mockResolvedValue({ ui_language: 'en' });
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
});

const steps = { type: 'list', ordered: true, items: [
  { html: '<p>Install it.</p><pre><code class="language-bash">apt install tool\ntool --version</code></pre>' },
  { html: '<h3>Configure</h3><p>Open the settings.</p>' },
  { html: 'Compare:<table><tbody><tr><th>Port</th><th>Use</th></tr><tr><td>80</td><td>web</td></tr></tbody></table>' }
] };
const quote = { type: 'quote', html: '<p>First.</p><p>Second <em>one</em>.</p><ul><li>Item</li></ul>' };

describe('blocks inside list items and quotations', () => {
  it('keeps them as blocks in EPUB', async () => {
    const xhtml = (await epub([steps, quote]))['OEBPS/content.xhtml'];
    expect(xhtml).not.toMatch(/&lt;(?:h3|p|table|tr|td)\b/);
    expect(xhtml).toContain('<li><h3>Configure</h3><p>Open the settings.</p></li>');
    expect(xhtml).toContain('<tr><td>80</td><td>web</td></tr>');
    expect(xhtml).toContain('<blockquote><p>First.</p><p>Second <em>one</em>.</p><ul><li>Item</li></ul></blockquote>');
  });

  it('writes each of them as an FB2 paragraph', async () => {
    const xml = await fb2([steps, quote]);
    expect(xml).not.toMatch(/&lt;(?:h3|p|pre|table|tr|td)\b/);
    const lines = [...xml.matchAll(/<p>(.*?)<\/p>/g)].map(match => match[1]);
    expect(lines).toEqual(expect.arrayContaining(['1. Install it.', '<code>apt install tool</code>', '<code>tool --version</code>',
      '2. <strong>Configure</strong>', 'Open the settings.', '3. Compare:', 'Port | Use', '80 | web', 'First.', 'Second <emphasis>one</emphasis>.', '• Item']));
  });

  it('keeps commands and table cells apart in Markdown', async () => {
    const output = await markdown([steps]);
    expect(output).toContain('1. Install it.\n\n   ```bash\n   apt install tool\n   tool --version\n   ```');
    expect(output).toContain('   | Port | Use |\n   |---|---|\n   | 80 | web |');
  });

  it('keeps the paragraphs of a quotation in the PDF document', () => {
    const html = buildHtmlForPdf([quote], 'Field guide', '', '', '', '', 'en', false);
    expect(html).toContain('<p>First.</p><p>Second <em>one</em>.</p><ul><li>Item</li></ul></blockquote>');
  });

  it('pauses inline formatting around a block, because XHTML allows no block inside it', () => {
    expect(serializeXmlInline('<li><span class="q" id="n">See<ul><li>one</li></ul>then</span></li>', 'xhtml', true))
      .toBe('<li><span class="q" id="n">See</span><ul><li>one</li></ul><span class="q">then</span></li>');
    expect(serializeXmlInline('<li><a href="https://example.org/"><h3>Card</h3></a></li>', 'xhtml', true))
      .toBe('<li><h3><a href="https://example.org/">Card</a></h3></li>');
  });
});

it('keeps the lines of a poem or an address in FB2 and Markdown', async () => {
  const content = [{ type: 'paragraph', id: 'verse', html: 'Roses are red,<br><em>Violets are blue,<br>Sugar</em> is sweet.' },
    { type: 'paragraph', html: '<a href="#verse">The verse</a>' }];
  const xml = await fb2(content);
  expect(xml).toMatch(/<p id="verse">Roses are red,<\/p>\s*<p><emphasis>Violets are blue,<\/emphasis><\/p>\s*<p><emphasis>Sugar<\/emphasis> is sweet\.<\/p>/);
  expect(await markdown(content)).toContain('Roses are red,  \n*Violets are blue,  \nSugar* is sweet.');
});

describe('EPUB in a reading application', () => {
  const content = [{ type: 'heading', level: 2, text: 'One' }, { type: 'code', text: 'a b' }, { type: 'heading', level: 2, text: 'Two' }, { type: 'paragraph', text: 'End.' }];

  it('uses only allowed style properties and leaves page colors to the application', async () => {
    const css = (await epub(content))['OEBPS/style.css'];
    expect(css).not.toMatch(/(?:^|[\s;])(?:direction|unicode-bidi)\s*:/);
    expect(css).not.toMatch(/background(?:-color)?:\s*#/);
    expect(css).not.toMatch(/body\s*\{[^}]*[^-]color:/);
    expect(css).toMatch(/pre\s*\{[^}]*white-space:\s*pre-wrap/);
  });

  it('keeps code left to right in a right-to-left book', async () => {
    const xhtml = (await epub([...content, { type: 'paragraph', html: 'Run <code>a --b</code>.' }], { language: 'ar' }))['OEBPS/content.xhtml'];
    expect(xhtml).toContain('<pre dir="ltr">');
    expect(xhtml).toContain('<code dir="ltr">a --b</code>');
  });

  it('lists the headings in the application menu when the printed contents page is off', async () => {
    const files = await epub(content, { generateToc: false });
    for (const name of ['OEBPS/nav.xhtml', 'OEBPS/toc.ncx']) { expect(files[name]).toContain('One'); expect(files[name]).toContain('Two'); }
  });

  it('shares the page width between the columns of a table that cannot fit', async () => {
    const wide = { type: 'table', cellFormat: 'text', hasHeaders: true, rows: [Array(14).fill('Measurement'), Array(14).fill('value')] };
    const narrow = { type: 'table', cellFormat: 'text', hasHeaders: true, rows: [['Port', 'Use'], ['80', 'web']] };
    const xhtml = (await epub([wide, narrow]))['OEBPS/content.xhtml'];
    expect(xhtml.match(/class="table-wide"/g)).toHaveLength(1);
    const widths = [...xhtml.matchAll(/<col style="width:([\d.]+)%"\/>/g)].map(match => Number(match[1]));
    expect(widths).toHaveLength(14);
    expect(Math.abs(widths.reduce((sum, width) => sum + width, 0) - 100)).toBeLessThan(1);
  });
});

describe('Markdown text', () => {
  it('writes only the targets that a link in the document opens', async () => {
    const output = await markdown([
      { type: 'heading', level: 2, id: 'scope', text: 'Scope' },
      { type: 'paragraph', id: 'mw1', html: 'A <span id="mw2">claim</span><sup id="ref-1"><a href="#note-1">1</a></sup>, see <a href="#scope">scope</a>.' },
      { type: 'heading', level: 2, id: 'unused', text: 'Unused' },
      { type: 'list', ordered: true, items: [{ id: 'note-1', html: 'Note. <a href="#ref-1">Back</a>' }, { id: 'note-2', html: 'Other.' }] }
    ]);
    expect([...output.matchAll(/<a id="([^"]+)">/g)].map(match => match[1])).toEqual(['scope', 'ref-1', 'note-1']);
    for (const link of ['[1](#note-1)', '[scope](#scope)', '[Back](#ref-1)']) expect(output).toContain(link);
  });

  it('shows titles and headings with the characters the author typed', async () => {
    const output = await markdown([{ type: 'heading', level: 2, format: 'text', text: 'The <template> tag and __init__' }, { type: 'paragraph', text: 'Text.' }, { type: 'heading', level: 4, format: 'text', text: '2. Next' }],
      { title: 'Learning C#', generateToc: true });
    expect(output).toMatch(/^# Learning C#\n/);
    expect(output).toContain('\n## The &lt;template> tag and \\_\\_init\\_\\_\n');
    expect(output).toContain('- The &lt;template> tag and \\_\\_init\\_\\_\n  - 2\\. Next\n');
  });

  it('keeps TeX readable for a formula renderer', () => {
    expect(htmlToMarkdown('Here <span class="math-tex">$\\frac{Q_{k}}{\\sqrt{d_{k}}} &lt; 1$</span>, and 5*3.')).toBe('Here $\\frac{Q_{k}}{\\sqrt{d_{k}}} \\lt  1$, and 5\\*3.');
  });

  it('separates a reading from its characters', () => {
    expect(htmlToMarkdown('<ruby>漢字<rt>かんじ</rt></ruby>と<ruby>東京<rp>(</rp><rt>とうきょう</rt><rp>)</rp></ruby>')).toBe('漢字（かんじ）と東京（とうきょう）');
  });
});

it('keeps a captioned photograph whose description mentions a divider or a placeholder address', () => {
  const html = buildHtmlForPdf([
    { type: 'image', src: 'https://example.org/room.jpg', alt: 'A walnut room divider', caption: 'It costs 400 euros.' },
    { type: 'image', src: 'https://example.org/placeholder-text-in-forms.png', alt: 'Form', caption: 'A form.' },
    { type: 'image', src: 'https://example.org/line.png', alt: 'divider' }
  ], 'Field guide', '', '', '', '', 'en', false);
  expect(html).toContain('room.jpg');
  expect(html).toContain('It costs 400 euros.');
  expect(html).toContain('placeholder-text-in-forms.png');
  expect(html).not.toContain('line.png');
});

it('writes links that readers accept', () => {
  const href = value => sanitizeHtml(`<a href="${value}">x</a>`).match(/href="([^"]*)"/)[1];
  expect(href('https://example.org/a b?x=1|2&amp;y={z}')).toBe('https://example.org/a%20b?x=1%7C2&amp;y=%7Bz%7D');
  expect(href('https://example.org/100%')).toBe('https://example.org/100%25');
  expect(href('mailto:')).toBe('#');
  expect(href('https://example.org/ready%20path')).toBe('https://example.org/ready%20path');
});

it('separates quotation shades from a black page', () => {
  expect(adjustColorBrightness('#000000', 10)).not.toBe('#000000');
  expect(adjustColorBrightness('#303030', 10)).toBe('#353535');
});

describe('source notation', () => {
  const element = html => new JSDOM(`<body>${html}</body>`).window.document.body.firstElementChild;

  it('removes only braces that enclose the whole formula', () => {
    expect(cleanLatexFormula('{\\displaystyle {\\vec {F}}=m{\\vec {a}}}')).toBe('{\\vec {F}}=m{\\vec {a}}');
    expect(cleanLatexFormula('{\\displaystyle x^{2}}')).toBe('x^{2}');
  });

  it('reads the authored formula of native Wikipedia MathML', () => {
    const math = (body, tex, display = 'inline') => `<math xmlns="http://www.w3.org/1998/Math/MathML" class="mwe-math-element" display="${display}" id="mw1" data-mw='${JSON.stringify({ name: 'math', body: { extsrc: tex } })}'>${body}</math>`;
    const fraction = '<mrow data-mjx-texclass="ORD"><mstyle displaystyle="true" scriptlevel="0"><mi>v</mi><mo>=</mo><mfrac><mrow><mi>d</mi><mi>s</mi></mrow><mrow><mi>d</mi><mi>t</mi></mrow></mfrac></mstyle></mrow>';
    vi.stubGlobal('Node', window.Node);
    expect(serializeReadingHtml(element(`<p>so ${math(fraction, 'v=\\frac{ds}{dt}')}, at ${math('<msub id="mw2"><mi>t</mi><mn>0</mn></msub>', 't_0')}.</p>`)))
      .toBe('so <span class="math-tex">$v=\\frac{ds}{dt}$</span>, at <span class="math">t<sub>0</sub></span>.');
    expect(serializeReadingHtml(element(`<p>so <math xmlns="http://www.w3.org/1998/Math/MathML"><munder><mi>lim</mi><mi>t</mi></munder><mfrac><mrow><mi>d</mi><mi>s</mi></mrow><mi>t</mi></mfrac></math>.</p>`)))
      .toBe('so lim_t(ds)/t.');
    vi.unstubAllGlobals();
  });

  it('labels the return link that Wikipedia draws only with a style sheet', () => {
    vi.stubGlobal('Node', window.Node);
    expect(serializeReadingHtml(element('<li><span class="mw-cite-backlink"><a href="#cite_ref-1" aria-label="Jump up"></a></span> Source.</li>')))
      .toMatch(/<a href="#cite_ref-1"[^>]*>↑<\/a><\/span> Source\./);
    vi.unstubAllGlobals();
  });

  it('keeps the first number of a list and the language of a code block', () => {
    expect(handleList(element('<ol start="7"><li>Seven</li></ol>'))).toMatchObject({ ordered: true, start: 7 });
    expect(handleList(element('<ol><li>One</li></ol>'))).not.toHaveProperty('start');
    expect(handleCode(element('<pre><code class="language-python">x = 1</code></pre>'))).toMatchObject({ language: 'python' });
  });
});

describe('pictures on the printed page', () => {
  async function prepare({ page, ink, coverage = 0.2, width = 600, height = 300, mode = 'single' }) {
    const dom = new JSDOM(`<!doctype html><body style="background-color:${page}"><article class="article"><div class="article-content"><figure class="article-image"><img src="data:image/png;base64,AA=="></figure></div></article>`, { runScripts: 'outside-only' });
    const win = dom.window, image = win.document.querySelector('img');
    win.matchMedia = () => ({ matches: true });
    for (const [name, value] of Object.entries({ naturalWidth: width, naturalHeight: height })) Object.defineProperty(image, name, { value });
    win.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {}, getImageData: (_x, _y, columns, rows) => ({
      data: Uint8ClampedArray.from({ length: columns * rows * 4 }, (_, index) => index / 4 < columns * rows * coverage ? [...ink, 255][index % 4] : 0) }) });
    await win.eval(`(${preparePdfLayout.toString()})(8.27, '${mode}', 11.69, 5, 200)`);
    const style = { background: image.style.background, maxHeight: image.style.maxHeight };
    win.close();
    return style;
  }

  it('gives black lines without a background a light sheet on a dark page', async () => {
    expect((await prepare({ page: '#303030', ink: [0, 0, 0] })).background).toMatch(/#fff|255, 255, 255/);
    expect((await prepare({ page: '#303030', ink: [255, 255, 255] })).background).toBe('');
    expect((await prepare({ page: '#ffffff', ink: [0, 0, 0] })).background).toBe('');
    expect((await prepare({ page: '#ffffff', ink: [255, 255, 255] })).background).toMatch(/#222|34, 34, 34/);
    expect((await prepare({ page: '#303030', ink: [0, 0, 0], coverage: 0.9 })).background).toBe('');
  });

  it('lets only a long strip exceed the usual picture height', async () => {
    expect((await prepare({ page: '#ffffff', ink: [0, 0, 0], width: 800, height: 4000 })).maxHeight).toBe('none');
    expect(parseFloat((await prepare({ page: '#ffffff', ink: [0, 0, 0], width: 800, height: 4000, mode: 'multi' })).maxHeight)).toBeGreaterThan(900);
    expect((await prepare({ page: '#ffffff', ink: [0, 0, 0], width: 800, height: 1600 })).maxHeight).toBe('');
  });
});
