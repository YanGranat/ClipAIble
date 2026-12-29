import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { generateExtractAutomaticallyInlined } from '../../scripts/extraction/extractor/builder.js';
import { getBestSrcsetUrl, extractBestImageUrl } from '../../scripts/extraction/extractor/images.js';
import { parseDateToISO } from '../../scripts/extraction/extractor/metadata.js';

const pages = [];
let source;
beforeAll(async () => { source = await generateExtractAutomaticallyInlined(); });
afterEach(() => { pages.splice(0).forEach(page => page.window.close()); });

/** Automatic extraction of a whole page, the way the popup runs it. */
async function extract(html, url = 'https://example.test/report') {
  const page = new JSDOM(`<!doctype html>${html}`, { url, runScripts: 'outside-only' });
  pages.push(page);
  page.window.console.log = () => {};
  page.window.eval(source.replace('export async function', 'async function') + '\nwindow.extract = extractAutomaticallyInlined;');
  const result = await page.window.extract(page.window.location.href, false, null);
  const node = page.window.document.createElement('div');
  node.innerHTML = result.content.map(item => item.type === 'list' ? item.items.map(value => value.html).join(' ')
    : item.type === 'table' ? item.rows.flat().join(' ') : item.html || item.text || '').join(' ');
  return { ...result, types: result.content.map(item => item.type), plain: node.textContent.replace(/\s+/g, ' ').trim() };
}

const sentences = [
  'The first observation establishes the initial water level and records the uncertainty of the measuring scale.',
  'The second observation describes the change in level after the channel was opened for the summer trial.',
  'The third observation compares both banks of the river and explains the remaining difference between them.',
  'The fourth observation was made at night, when the wind had dropped and the surface of the water was calm.',
  'The closing observation records the final reading after the channel was closed for the rest of the season.'
];
const paragraphs = sentences.map(text => `<p>${text}</p>`).join('');

describe('Pages laid out with tables', () => {
  it('reads an essay set in one cell with line breaks as prose, not as a data table', async () => {
    const result = await extract(`<title>Field report</title><body><table border="0"><tr><td><img src="/menu.gif" usemap="#menu">
      <map name="menu"><area href="/a.html"><area href="/b.html"><area href="/c.html"></map></td><td><img src="/spacer.gif" width="26" height="1"></td>
      <td><a href="/index.html"><img src="/banner.gif"></a><br><br><table width="435"><tr><td><font face="verdana">${sentences.join('<br><br>')}</font></td></tr></table></td></tr></table>`);
    expect(result.types).not.toContain('table');
    expect(result.types).not.toContain('image');
    for (const sentence of sentences) expect(result.plain).toContain(sentence);
  });

  it('keeps a data table whose cells contain long descriptions', async () => {
    const row = name => `<tr><td>${name}</td><td>${sentences.slice(0, 3).join(' ')}</td></tr>`;
    const result = await extract(`<title>Field report</title><main><h1>Field report</h1>${paragraphs}<table>${row('North')}${row('South')}${row('West')}</table></main>`);
    expect(result.types.filter(type => type === 'table')).toHaveLength(1);
  });

  it('keeps the messages of a discussion page laid out with tables', async () => {
    const message = (name, text) => `<tr><td><table border="0"><tr><td><img src="/s.gif" width="0"></td><td><span class="comhead">${name}</span><div class="comment"><div class="commtext">${name} writes a short opening line.<p>${text}</div></div></td></tr></table></td></tr>`;
    const result = await extract(`<title>Channel gate | Discussions</title><center><table border="0" cellpadding="0"><tr><td><a href="/">Discussions</a></td></tr><tr><td><table><tr><td><a href="/gate">Channel gate opened</a></td></tr></table>
      <table class="comment-tree">${sentences.map((text, index) => message('reader' + index, text)).join('')}</table></td></tr></table></center>`);
    for (const sentence of sentences) expect(result.plain).toContain(sentence);
    const post = await extract(`<title>Field report</title><div class="post"><h1>Field report</h1>${paragraphs}</div><div class="comments">${sentences.map(text => `<div class="comment"><p>Reply: ${text}</p></div>`).join('')}</div>`);
    expect(post.plain).toContain(sentences[0]);
    expect(post.plain).not.toContain('Reply:');
  });
});

describe('Body discovery', () => {
  it('recovers a page whose header is never closed', async () => {
    const result = await extract(`<title>Archive: The lecture</title><div id="frame"><div id="header"><div>Lecture 1972</div><div id="content">${paragraphs}</div></div></div>`);
    for (const sentence of sentences) expect(result.plain).toContain(sentence);
  });

  it('still drops a real header beside the reading text', async () => {
    const result = await extract(`<title>Field report</title><div id="page"><div id="header"><p>${'Welcome to the site of the river society, open to every visitor. '.repeat(2)}</p></div><div id="content"><h1>Field report</h1>${paragraphs}</div></div>`);
    expect(result.plain).toContain(sentences[0]);
    expect(result.plain).not.toContain('Welcome to the site');
  });

  it('joins a headline article with the separate article that holds its text', async () => {
    const result = await extract(`<title>Field report</title><main><div><article class="lead"><h1>Field report</h1></article></div>
      <div><article class="body">${sentences.map(text => `<div class="text">${text}</div>`).join('')}<div><a href="/topic/rivers">Rivers</a></div></article></div></main>`);
    for (const sentence of sentences) expect(result.plain).toContain(sentence);
  });

  it('reads a manual page written straight into the body below its section links', async () => {
    const section = (name, text) => `<h2><a id="${name}" href="#${name}"></a>${name} <a href="#top"><span>top</span></a></h2><pre>${text.repeat(6)}</pre>`;
    const result = await extract(`<title>open(2) - manual page</title><h1>open(2) — manual page</h1><table class="sec-table"><tr><td><p class="section-dir">${
      ['NAME', 'LIBRARY', 'SYNOPSIS', 'DESCRIPTION', 'RETURN VALUE', 'ERRORS', 'VERSIONS', 'STANDARDS', 'HISTORY', 'NOTES', 'BUGS', 'SEE ALSO', 'COLOPHON'].map(name => `<a href="#${name}">${name}</a>`).join(' | ')}</p></td></tr></table>${
      section('NAME', sentences[0])}${section('SYNOPSIS', sentences[1])}${section('DESCRIPTION', sentences[2])}<hr><div class="footer"><table><tr><td>
      <p>HTML rendering created by <a href="/author">the maintainer</a>, author of <a href="/book">The Interface</a>.</p>
      <p>For details of in-depth system programming training courses that I teach, look <a href="/training">here</a>.</p>
      <p>Hosting by <a href="https://host.example/">Example Hosting</a>.</p></td></tr></table></div>`);
    for (const sentence of sentences.slice(0, 3)) expect(result.plain).toContain(sentence);
  });

  it('exports a plain-text book whose license mentions a newsletter', async () => {
    const result = await extract(`<body><pre>${sentences.join('\n\n').repeat(20)}\n\nThis site tells how to help produce new books and how to subscribe to our email newsletter.</pre>`, 'https://example.test/book.txt');
    expect(result.plain).toContain(sentences[0]);
  });
});

describe('Text beside icons and hidden labels', () => {
  it('keeps words, lists and headings whose class merely mentions an icon', async () => {
    const result = await extract(`<title>Field report</title><main><article><h1>Field report</h1>${paragraphs}<p>Open the <a class="icon-link" href="/settings">settings page</a> first.</p>
      <p>We use any number of <a class="link-live has-icon" href="/wiki/Aids">measuring aids</a> here.</p>
      <p class="with-icon">Every station needs a stable mount.</p><ul class="icon-list"><li>Check the battery.</li><li>Clean the sensor.</li></ul><h2 class="icon-heading">Calibration</h2><p>${sentences[0]}</p>
      <div class="tools"><span class="icon-share">Share</span> <span class="icon-print">Print</span></div><p>Tap <i class="icon">home</i> to return.</p></article></main>`);
    for (const text of ['Open the settings page first.', 'any number of measuring aids here', 'Every station needs a stable mount.', 'Check the battery.', 'Calibration']) expect(result.plain).toContain(text);
    for (const text of ['Share', 'Print', 'home']) expect(result.plain).not.toContain(text);
  });

  it('drops headings clipped away for screen readers and keeps the label of the notes', async () => {
    const clipped = 'style="position:absolute;width:1px;height:1px;overflow:hidden"';
    const result = await extract(`<title>Field report</title><main><article><h1>Field report</h1><h2 ${clipped}>Article actions</h2>${paragraphs}
      <section data-footnotes><h2 ${clipped}>Footnotes</h2><ol><li>A note about the scale.</li></ol></section></article></main>`);
    expect(result.plain).not.toContain('Article actions');
    expect(result.plain).toContain('Footnotes');
  });

  it('includes closed accordion sections whose headings are exported', async () => {
    const section = (id, label, open) => `<h2><button aria-expanded="${open}" aria-controls="${id}">${label}</button></h2><div id="${id}" style="display:${open ? 'block' : 'none'}"><p>Answer to ${label}</p></div>`;
    const result = await extract(`<title>Questions</title><main><h1>Questions</h1>${paragraphs}${section('a', 'What to bring', true)}${section('b', 'How to reschedule', false)}</main>
      <button aria-expanded="false" aria-controls="menu">Menu</button><div id="menu" style="display:none"><p>Site sections</p></div>`);
    expect(result.plain).toContain('Answer to How to reschedule');
    expect(result.plain).not.toContain('Site sections');
  });

  it('omits code lines that the page hides from the reader', async () => {
    const result = await extract(`<title>Field report</title><main><h1>Field report</h1>${paragraphs}<pre><code><span style="display:none">#![allow(unused)]\n</span>// hello, world\n</code></pre></main>`);
    expect(result.content.find(item => item.type === 'code').text).toBe('// hello, world\n');
  });

  it('leaves the notices and sister-project boxes of a wiki out of the article', async () => {
    const result = await extract(`<title>Greenhouse - Wiki</title><main><h1>Greenhouse</h1><div class="mw-parser-output"><div class="side-box sistersitebox">Look up greenhouse in Wiktionary</div>${paragraphs}
      <table class="ambox"><tr><td>This section needs expansion.</td></tr></table></div></main>`);
    expect(result.plain).toContain(sentences[0]);
    expect(result.plain).not.toMatch(/Wiktionary|needs expansion/);
  });
});

describe('Title, author and date', () => {
  it.each([['Tea', 'Tea - Wikipedia'], ['コーヒー', 'コーヒー - Wikipedia'], ['茶', '茶 - 维基百科']])('uses the short headline %s once', async (headline, title) => {
    const result = await extract(`<title>${title}</title><main><h1>${headline}</h1><div>${paragraphs}</div></main>`);
    expect(result.title).toBe(headline);
    expect(result.content.filter(item => item.text === headline)).toEqual([]);
  });

  it('prints the headline once when breadcrumbs, a date and a byline stand above it', async () => {
    const result = await extract(`<title>Field report</title><main><ul><li><a href="/">Home</a></li><li><a href="/water">Water</a></li></ul><p>26.12.2026</p><div>By the river desk</div><h1>Field report</h1>${paragraphs}</main>`);
    expect(result.content.filter(item => item.type === 'heading')).toEqual([]);
    expect(result.plain).not.toContain('Home');
  });

  it('does not present a staff number as the author', async () => {
    const result = await extract(`<title>Field report</title><meta name="author" content="105092"><main><h1>Field report</h1>${paragraphs}</main>`);
    expect(result.author).toBe('');
  });

  it.each([
    ['12.05.2024', '', '2024-05-12'], ['12/05/2024', 'en-GB', '2024-05-12'], ['12/05/2024', 'en-US', '2024-12-05'], ['27/05/2024', 'en-US', '2024-05-27'],
    ['2024年5月12日', 'ja', '2024-05-12'], ['2024. 5. 12.', 'ko', '2024-05-12'], ['Issue 7', 'en', null], ['Updated 3', 'en', null], ['12 May 2024', 'en', '2024-05-12']
  ])('reads %s on a page in "%s" as %s', (text, language, expected) => {
    expect(parseDateToISO(text, language)).toBe(expected);
  });
});

describe('Image addresses', () => {
  it('keeps commas inside srcset addresses', () => {
    expect(getBestSrcsetUrl('https://cdn.test/w_424,c_limit/one.png 424w, https://cdn.test/w_1456,c_limit/one.png 1456w')).toBe('https://cdn.test/w_1456,c_limit/one.png');
    expect(getBestSrcsetUrl('one.png, two.png 2x')).toBe('two.png');
    expect(getBestSrcsetUrl('one.png 1x,two.png 2x')).toBe('two.png');
  });

  it('uses the shown image while the lazy address is still a template', () => {
    const page = new JSDOM('<img src="/two_300x.png" data-src="/two_{width}x.png">', { url: 'https://example.test/' });
    pages.push(page);
    expect(extractBestImageUrl(page.window.document.querySelector('img'))).toBe('https://example.test/two_300x.png');
  });
});

describe('article edges', () => {
  const prose = sentences.map(line => '<p>' + line + '</p>').join('');
  it('uses a printed title and byline corroborated by the document title once', async () => {
    const result = await extract('<title>Library: The Northern Stream (Volume 5)</title><body><p><strong>The Northern Stream</strong><br>by<br>Alex Rivers</p>' + prose);
    expect(result).toMatchObject({ title: 'The Northern Stream', author: 'Alex Rivers' });
    expect(result.plain).not.toContain('The Northern Stream');
    for (const line of sentences) expect(result.plain).toContain(line);
  });
  it('keeps a reading suggestion even when it has its own byline', async () => {
    const result = await extract('<title>Field observations</title><body><p><b>The Northern Stream</b><br>by<br>Alex Rivers</p>' + prose);
    expect(result.plain).toContain('The Northern Stream');
  });
  it('drops a repeated byline with a press address but preserves a cited contact inside the article', async () => {
    const contact = '<p><strong>By Alex Rivers<br>Press contact:<br>Research Group<br><a href="mailto:desk@example.org">desk@example.org</a></strong></p>';
    const result = await extract('<meta name="author" content="Alex Rivers"><article><h1>Field readings</h1>' + contact + prose + contact + '</article>');
    expect(result.plain.match(/Press contact:/g)).toHaveLength(1);
    expect(result.plain).toContain(sentences.at(-1));
  });
  it('does not replace site navigation with a row of pictures', async () => {
    const result = await extract('<p><a href="/"><img src="/home.png" alt="Site"></a><a href="/books/"><img src="/books.png" alt="Books"></a></p><hr><h1>Field readings</h1>' + prose);
    expect(result.types).not.toContain('image');
  });
  it('keeps only alternative renditions belonging to the same picture', async () => {
    const result = await extract('<article><h1>Observations</h1>' + prose + '<figure><img src="/small.png" data-full-src="/full.png" srcset="/medium.png 700w, /full.png 1000w" alt="Water levels"></figure></article>');
    expect(result.content.find(item => item.type === 'image')).toMatchObject({
      src: 'https://example.test/full.png', imageAlternatives: ['https://example.test/small.png', 'https://example.test/medium.png']
    });
  });
});

it('excludes a detached section directory and backlinks without touching the reading text', async () => {
  const links = Array.from({ length: 6 }, (_, i) => '<a href="#s' + i + '">Entry ' + i + '</a>').join(' | ');
  const document = '<article><h1>Observations</h1><table><tr><td>' + links + '</td></tr></table>' +
    sentences.map((line, i) => '<h2 id="s' + i + '">Stage ' + i + ' <a href="#top">top</a></h2><p>' + line + '</p>').join('') +
    '<hr><p>Backlinks: ' + links + '</p><hr></article>';
  const result = await extract(document);
  expect(result.plain).not.toMatch(/Backlinks|Entry 0|Stage 0 top/);
  for (const line of sentences) expect(result.plain).toContain(line);
});

it('keeps an actual transcription credit after a separator', async () => {
  const result = await extract('<article><h1>Observations</h1><p>' + sentences.join(' ') + '</p><hr><p>Transcribed by<br>Alex Rivers</p></article>');
  expect(result.plain).toContain('Alex Rivers');
});
