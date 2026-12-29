import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { collectAnnotationTargets } from '../../scripts/extraction/extractor/annotations.js';
import { generateExtractAutomaticallyInlined } from '../../scripts/extraction/extractor/builder.js';
import { findReplicatedCarouselSlides } from '../../scripts/extraction/extractor/reading-context.js';
import { isPublisherLinkAction } from '../../scripts/extraction/extractor/dom-utils.js';
import { projectArticleHtml, trimHtmlForAnalysis } from '../../scripts/extraction/html-utils.js';

const pages = [];
let source;
beforeAll(async () => { source = await generateExtractAutomaticallyInlined(); });
afterEach(() => { pages.splice(0).forEach(page => page.window.close()); });
async function extract(body, selectors = {}, prepare = () => {}) {
  const page = new JSDOM(`<!doctype html><title>Field report</title>${body}`, { url: 'https://example.test/report', runScripts: 'outside-only' });
  pages.push(page);
  page.window.console.log = () => {};
  prepare(page.window.document);
  page.window.eval(source.replace('export async function', 'async function') + '\nwindow.extract = extractAutomaticallyInlined;');
  const before = page.window.document.documentElement.outerHTML;
  const result = await page.window.extract(page.window.location.href, false,
    selectors === null ? null : { content: 'article', title: 'h1', ...selectors });
  expect(result.error).toBeUndefined();
  expect(page.window.document.documentElement.outerHTML).toBe(before);
  const node = page.window.document.createElement('div');
  node.innerHTML = result.content.map(item => item.type === 'list'
    ? item.items.map(value => typeof value === 'string' ? value : value.html || value.text || '').join(' ')
    : item.html || item.text || item.caption || '').join(' ');
  return { ...result, plain: node.textContent.replace(/\s+/g, ' ').trim() };
}
describe('Reading ownership', () => {
  const draftPage = `<article>
    <h1>Field report<span contenteditable="true">Draft title</span></h1>
    <p>The public introduction <span role="textbox"><strong>Draft phrase</strong></span> remains available.</p>
    <div contenteditable><p>Draft comment</p><img alt="Draft artwork" width="600" height="300" src="/draft.png"></div>
    <div contenteditable="plaintext-only"><ul><li>Draft list</li></ul></div>
    <div role="SEARCHBOX"><span>Draft query</span></div>
    <p contenteditable="false">Published note.</p>
    <p role="textbox" aria-readonly="true">Read-only example.</p>
    <p role="textbox" aria-disabled="true">Archived passage.</p>
    <p role="textbox" readonly>Static excerpt.</p>
    <p role="searchbox" disabled>Archived query.</p>
    <p>The public conclusion.</p>
  </article>`;

  it('omits drafts and their image references before asking for article text or selectors', () => {
    const projected = projectArticleHtml(draftPage, 'https://example.test/report');
    expect(projected.images.size).toBe(0);
    for (const html of [projected.html, trimHtmlForAnalysis(draftPage)]) {
      expect(html).not.toMatch(/draft/i);
      for (const text of ['Field report', 'public introduction', 'remains available', 'Published note',
        'Read-only example', 'Archived passage', 'Static excerpt', 'Archived query', 'public conclusion']) expect(html).toContain(text);
    }
  });

  it.each([null, {}, { content: 'article p,article li,article img', heroImage: 'article img' }])(
    'excludes editable fields without altering the live article (%#)', async selectors => {
      const result = await extract(draftPage, selectors);
      expect(JSON.stringify(result)).not.toMatch(/draft/i);
      expect(result.title).toBe('Field report');
      for (const text of ['public introduction', 'remains available', 'Published note', 'Read-only example',
        'Archived passage', 'Static excerpt', 'Archived query', 'public conclusion']) expect(result.plain).toContain(text);
    });

  it.each([null, {}])('protects editable descendants in literal blocks, tables, and metadata (%#)', async selectors => {
    const result = await extract('<article><h1>Field report</h1><time pubdate contenteditable>2030-02-14</time>' +
      '<div role="textbox"><a rel="author" href="/author">Draft writer</a></div>' +
      '<p>The following example has an adjustable value.</p>' +
      '<pre><code>let count = <span contenteditable="true">Draft number</span>0;</code></pre>' +
      '<table><tr><td class="code"><div class="line"><code>public<span role="textbox">Draft token</span> line</code></div></td></tr></table>' +
      '<table><tr><th>Observations</th></tr><tr><td>Published cell<span contenteditable>Draft cell</span></td></tr></table>' +
      '<p>End of the field report.</p></article>', selectors);
    expect(JSON.stringify(result)).not.toMatch(/draft|2030/i);
    expect(result.content.find(item => item.type === 'table')?.rows).toEqual([['Published cell']]);
    for (const text of ['let count = 0;', 'public line', 'End of the field report']) {
      expect(result.plain).toContain(text);
    }
  });

  it('skips dynamically inserted player descriptions without dropping surrounding text and artwork', async () => {
    const r = await extract('<article><h1>Field report</h1><h2>From the field</h2>' +
      '<div role="application" aria-label="Video player"><video></video><div role="slider"></div><p>Player description</p></div>' +
      '<p>The field equipment was moved to the second site.</p><div role="application" aria-label="Measurements">' +
      '<p>Independent observation.</p><figure><img src="/data.jpg" width="640" height="320"></figure></div></article>');
    expect(r.plain).not.toContain('Player description');
    expect(r.plain).toContain('From the field');
    expect(r.plain).toContain('Independent observation');
    expect(r.content.some(item => item.src?.endsWith('/data.jpg'))).toBe(true);
  });

  it('discards injected ad controls without dropping the annotated article word or a source link', async () => {
    const r = await extract('<article><h1>Field report</h1><p>Read the <a href="#" class="google-anno" data-google-interstitial="false"><span>survey</span></a> ' +
      '<a href="/original">report</a>.<span class="google-anno-sc" role="link" data-google-interstitial="false" aria-label="Shop now"><svg></svg>Shop now</span></p>' +
      '<p>Compare the samples. (Use our <a href="/deals">discount code</a> to save money.)</p>' +
      '<p>The term <a href="/terms">discount code</a> occurs in the paper.</p></article>');
    expect(r.plain).toContain('Read the survey report.');
    expect(r.plain).toContain('Compare the samples.');
    expect(r.plain).toContain('discount code occurs in the paper.');
    expect(r.plain).not.toMatch(/Shop now|save money/);
    expect(r.content[0].html).toContain('/original');
    expect(r.content[0].html).not.toContain('href="#"');
  });

  it('keeps the actual watch link on its matching poster title, never an unrelated action', async () => {
    for (const slug of ['clip12345', 'other5678']) {
      const r = await extract('<article><h1>Field report</h1><p>Recording of the event.</p><div class="video">' +
        '<div><div title="An expedition"><span class="video-title">An expedition</span><img src="/media/clip12345/large.png" alt="An expedition" width="860" height="500"></div></div>' +
        '<a href="/watch/' + slug + '">Play</a></div></article>', { exclude: ['.video > a'] });
      expect(r.plain).toContain('An expedition');
      expect(r.content.some(x => x.html?.includes('/watch/'))).toBe(slug === 'clip12345');
    }
  });

  it('recognizes an interactive contents list even if the toggle has a label', async () => {
    const r = await extract('<article><h1>Field report</h1><section><div class="table-of-content"><div>Table of Contents</div>' +
      '<button><span>Toggle navigation</span></button><ul><li><a href="#north">North!</a></li><li><a href="#south">South</a></li></ul></div>' +
      '<div id="north"><h2>North</h2></div><p>Notes from the morning.</p></section><section><div id="south"><h2>South</h2></div><p>Evening observations.</p></section></article>', { content: 'section' });
    expect(r.plain).not.toMatch(/Table of Contents|Toggle navigation|North!/);
    expect(r.plain).toContain('Evening observations.');
  });

  it('keeps a caption with each photo instead of listing gallery alt text separately', async () => {
    const row = i => '<li><img width="710" height="500" src="/view-' + i + '.jpg" alt="View ' + i + '"><div class="credit">Photo ' + i + '</div></li>';
    const html = '<article><h1>Field report</h1><p>Site views.</p><ul>' + row(1) + row(2) + '</ul></article>';
    const r = await extract(html);
    expect(r.content.map(x => x.type)).toEqual(['paragraph','image','image']);
    expect(r.content.slice(1).map(x => x.caption)).toEqual(['Photo 1','Photo 2']);
    const normal = await extract(html.replace('Photo 1</div>', 'Photo 1</div>Notes from the field.'));
    expect(normal.plain).toContain('Notes from the field.');
  });

  it('keeps quote text and attribution without a separate quotation mark or a share link', async () => {
    const r = await extract('<article><h1>Field report</h1><blockquote class="pullquote"><p><a href="/share" aria-label="Share on social media">A remarkable observation from the first visit.</a></p><span>“</span><cite>Research team</cite></blockquote></article>');
    expect(r.plain).toContain('A remarkable observation');
    expect(r.plain).toContain('Research team');
    expect(r.plain).not.toContain('“');
    expect(r.content[0].html).not.toContain('/share');
  });

  it('retains narrative links while omitting a separate promotional call to action', async () => {
    const r = await extract('<article><h1>Field report</h1><h2>Sample<br>summary</h2>' +
      '<p>The <a href="/manual">manual</a> provides the details. <strong>For a limited time get <a href="/promo/">a discount</a>.</strong></p>' +
      '<p>Check out my course <a href="/course">here</a> or subscribe to my newsletter <a href="/news">here</a>.</p>' +
      '<p>I declined to buy my book online or subscribe to my newsletter. <a href="/reason">Reason</a> <a href="/source">Source</a></p>' +
      '<p>The survey is complete.<br><br>Want more data? Browse <a href="/tag/info">stories</a> and <a href="/archive">the archive</a>.</p></article>');
    expect(r.plain).toContain('Sample summary');
    expect(r.plain).toContain('manual');
    expect(r.plain).toContain('I declined');
    expect(r.plain).toContain('The survey is complete.');
    expect(r.plain).not.toMatch(/discount|Check out my course|Want more/);
  });

  it('retains a visible photo inside a layout widget and a public poster for a temporary video', async () => {
    const r = await extract('<article><h1>Field report</h1><div class="widget"><figure class="cover"><img width="750" height="480" src="/cover.jpg"><figcaption>Site</figcaption></figure></div>' +
      '<section><p>Notes from the expedition.</p><video src="blob:https://example.test/temporary" poster="/frame.jpg"></video></section></article>', {content:'section', heroImage:'.cover'});
    expect(r.content.filter(item => item.type === 'image').map(item => item.src)).toEqual(['https://example.test/cover.jpg','https://example.test/frame.jpg']);
  });

  it('reads highlighted code tables as lines, preserving punctuation and spaces between tokens', async () => {
    const r = await extract('<article><h1>Field report</h1><p>Repeat the following command.</p>' +
      '<table><tr><td class="gutter">1 2</td><td class="code"><div class="line"><code>show</code> <code>path</code><code>/file</code></div>' +
      '<div class="line"><code>&nbsp;&nbsp;go</code><code>:80</code></div></td></tr></table></article>');
    expect(r.content.map(item => item.type)).toEqual(['paragraph', 'code']);
    expect(r.content[1].text).toBe('show path/file\n  go:80');
  });

  it('preserves an original quoted passage when a broad exclusion matches all pull quotes', async () => {
    const original = 'This observation only occurs inside the quoted passage.';
    const repeated = 'This other passage occurs in the introduction as well.';
    const r = await extract('<article><h1>Field report</h1><p>' + repeated + '</p>' +
      '<blockquote class="pull-quote"><p>' + original + '</p></blockquote>' +
      '<blockquote class="pull-quote"><p>' + repeated + '</p></blockquote></article>', { exclude: ['blockquote.pull-quote'] });
    expect(r.plain.split(original)).toHaveLength(2);
    expect(r.plain.split(repeated)).toHaveLength(2);
  });

  it('keeps a separately wrapped caption in one place, including its credit', async () => {
    const r = await extract('<article><h1>Field report</h1><p>Data from the field.</p><div><figure><img width="540" height="380" src="/field.jpg"></figure>' +
      '<figcaption><div>Field observations.</div><div>Photo by the team.</div></figcaption></div></article>');
    expect(r.plain.split('Field observations.')).toHaveLength(2);
    expect(r.plain.split('Photo by the team.')).toHaveLength(2);
  });

  it('only removes a renamed cover crop when its credit appears on the full photograph', async () => {
    for (const credit of ['Field office', 'Another contributor']) {
      const r = await extract('<article><h1>Field report</h1><figure class="cover"><img src="/map-featured-700x300.jpg" width="700" height="300"></figure>' +
        '<section><p>' + credit + '</p><p>The map follows.</p><figure><img src="/map-950x750.jpg" width="950" height="750">' +
        '<figcaption>The full map.<div>Field office</div></figcaption></figure></section></article>', { content: 'section', heroImage: '.cover' });
      expect(r.content.filter(x => x.type === 'image')).toHaveLength(credit === 'Field office' ? 1 : 2);
      expect(r.plain.split(credit)).toHaveLength(2);
    }
  });

  it('keeps a captioned photograph showing a logo and excludes a labelled display ad', async () => {
    const r = await extract('<article><h1>Field report</h1><p>Signs in the field.</p>' +
      '<div><p>Advertisement</p><figure><a href="/offer"><img width="560" height="440" src="/book.jpg"></a></figure></div>' +
      '<figure><img class="block-image-ads" width="860" height="620" src="/sign-logo-detail.jpg" alt="A blue mark on a sign"><figcaption>Mark on the north side.</figcaption></figure></article>');
    expect(r.content.filter(x => x.type === 'image').map(x => x.src)).toEqual(['https://example.test/sign-logo-detail.jpg']);
  });

  it('keeps quoted drop caps and inline flex labels together with the following prose', async () => {
    const r = await extract('<article><h1>Field report</h1><p><span class="dropcap" style="float:left;display:block">“A</span>fter the first test,” she said.</p>' +
      '<p>See <a href="/report" style="display:inline-flex"><span style="display:block">the report</span></a>.</p></article>');
    expect(r.plain).toContain('“After the first test,” she said.');
    expect(r.content.filter(item => item.type === 'paragraph')).toHaveLength(2);
    expect(r.content.map(item => item.html).join('')).not.toMatch(/<br\b/);
  });

  it('separates block photo credits and removes linked promotional figures without a caption', async () => {
    const r = await extract('<article><h1>Field report</h1><p>Observed from the north.</p>' +
      '<figure><img src="/site.jpg" width="720" height="480"><figcaption>Field site<div>Survey team</div></figcaption></figure>' +
      '<figure class="promo"><a href="/offer"><img src="/offer.jpg" width="720" height="200"></a></figure></article>');
    const images = r.content.filter(item => item.type === 'image');
    expect(images).toHaveLength(1);
    expect(images[0].caption).toMatch(/Field site(?:<br\s*\/?>|\s)+.*Survey team/s);
  });

  it('preserves following sections after a stray quote in an attribute name', () => {
    const input = '<header class="masthead" "=""><span title="A > B">Menu</span></header>' +
      '<main><article><p>Visible text.</p><div hidden>Private block</div></article></main>';
    const analysis = trimHtmlForAnalysis(input);
    expect(trimHtmlForAnalysis('<header "=""></header><main><p>Preserved.</p></main>')).toContain('Preserved.');
    expect(analysis).toContain('<main><article><p>Visible text.</p>');
    expect(analysis).not.toContain('Private block');
  });

  it('removes inline accessibility hints without splitting the sentence or link', async () => {
    const r = await extract('<article><h1>Field report</h1><p>Read the <a href="/detail">notes' +
      '<span class="hint">External link</span></a>, then check the results.</p></article>', { exclude: ['.hint'] });
    expect(r.content).toHaveLength(1);
    expect(r.plain).toBe('Read the notes, then check the results.');
    expect(r.content[0].html).toContain('</a>, then');
  });

  it('renders a nested standfirst once and prefers a verified visible byline', async () => {
    const html = '<meta name="author" content="Editorial Desk"><article><h1>Field report' +
      '<span class="summary">Evidence from the first site.</span></h1><a class="post-author-name">Reese Parker</a>' +
      '<div class="prose"><p>Surveyors completed the first round of measurements.</p></div></article>';
    const r = await extract(html, { subtitle: 'h1 .summary', content: '.prose', author: 'Reese Parker' });
    expect(r.title).toBe('Field report');
    expect(r.author).toBe('Reese Parker');
    expect(r.content.filter(item => item.type === 'subtitle')).toHaveLength(1);
    expect((await extract(html, { author: 'Someone Else' })).author).toBe('Editorial Desk');
  });

  it('retains unique quotations while suppressing repeated pull quotes and attribution', async () => {
    const line = 'A reliable result requires more than a single measurement.';
    const r = await extract('<article><h1>Field report</h1><p>She said, “' + line + '”</p>' +
      '<aside class="pullquote"><p>' + line + '</p><cite>Speaker</cite></aside>' +
      '<p class="pull-quote">The second expedition also documented the weather conditions.</p>' +
      '<p>These are the final notes.</p></article>');
    expect(r.plain.split(line)).toHaveLength(2);
    expect(r.plain).not.toContain('Speaker');
    expect(r.plain).toContain('second expedition');
  });

  it('keeps zoomable illustrations with optional alternatives while leaving controls behind', async () => {
    const r = await extract('<article><h1>Field report</h1><p>A map of the area follows.</p>' +
      '<figure><button class="lightbox-trigger" aria-label="Enlarge"><img src="/plan.jpg" width="680" height="320" alt=""></button><figcaption>Site plan</figcaption></figure>' +
      '<div class="image--has-modal" role="button" data-media-modal-trigger="viewer"><figure><picture><img width="680" height="320" src="/survey.jpg"></picture></figure></div>' +
      '<button><img src="/share.png" width="300" height="200">Share</button>' +
      '<div role="dialog"><figure><img width="680" height="320" src="/overlay.jpg"></figure></div></article>');
    expect(r.content.filter(i => i.type === 'image').map(i => i.src)).toEqual(['https://example.test/plan.jpg','https://example.test/survey.jpg']);
    expect(r.plain.split('Site plan')).toHaveLength(2);
  });

  it('drops only a repeated decorative cover, retaining distinct in-body occurrences', async () => {
    const figure = '<figure><img width="850" height="540" src="/a.png?w=850" alt="A survey"><figcaption>Original view</figcaption></figure>';
    const r = await extract('<article><h1>Field report</h1><figure class="cover"><img width="1000" height="650" src="/a.png?w=1000" alt="A survey"></figure>' +
      '<section><p>Before the work.</p>' + figure + '<p>After the work.</p>' + figure + '</section></article>',
      { content: 'section', heroImage: '.cover' });
    expect(r.content.filter(i => i.type === 'image')).toHaveLength(2);
    expect(r.content[0].type).toBe('paragraph');
  });

  it('keeps surrounding words and mathematical images in the same paragraph and list item', async () => {
    const expression = '<img class="formula" source="x_1" alt="x_1" src="/x.svg">';
    const r = await extract('<article><h1>Field report</h1><p>The input ' + expression +
      ', and the result.</p><ul><li>Set ' + expression + ' first.</li></ul></article>');
    expect(r.content.map(c => c.type)).toEqual(['paragraph','list']);
    expect(r.content[0].html).toContain('<span class="math-tex">$x_1$</span>,');
    expect(r.content[1].items[0].html).toContain('$x_1$');
  });

  it('keeps code examples embedded inside an ordered step in position', async () => {
    const r = await extract('<article><h1>Field report</h1><ol><li>Start.<code-sample></code-sample>Finish.</li></ol></article>',
      {}, doc => {
        const root = doc.querySelector('code-sample').attachShadow({ mode: 'open' });
        root.innerHTML = '<button>Copy</button><pre><code>if (x &lt; 2) return;</code></pre>';
        root.querySelector('pre').getBoundingClientRect = () => ({ width: 200, height: 60 });
      });
    const html = r.content.find(i => i.type === 'list').items[0].html;
    expect(html).toMatch(/Start\.[\s\S]*<pre><code>if \(x &lt; 2\) return;<\/code><\/pre>[\s\S]*Finish\./);
    expect(html).not.toContain('Copy');
  });

  it('omits press contacts after an explicit end marker and retains the following bibliography', async () => {
    const r = await extract('<article><h1>Field report</h1><p>The final report has been published.</p>' +
      '<p>-end-</p><p>Press contacts</p><p><a href="mailto:desk@example.org">desk@example.org</a></p>' +
      '<section><h2>References</h2><p>Annual review of field measurements.</p></section></article>');
    expect(r.plain).not.toMatch(/contacts|desk@|-end-/);
    expect(r.plain).toContain('Annual review');
  });

  it('preserves a declared article body inside a publishing widget', async () => {
    const result = await extract(
      '<div class="widget"><div><h1>Field report</h1><div itemprop="articleBody">' +
      '<p>The first observation establishes the initial water level and records the uncertainty of the scale.</p>' +
      '<p>The second observation describes the change in level after the channel was opened for the trial.</p>' +
      '<p>The concluding observation records the final reading after the channel was closed for the night.</p>' +
      '<p>After recording the final reading, the team checked it against a second scale attached to the opposite bank. ' +
      'The two instruments were calibrated against the same reference at the beginning of the study.</p>' +
      '</div><div class="widget"><p>Browse unrelated products from the publisher.</p></div></div></div>',
      null
    );
    expect(result.plain).toContain('The first observation establishes');
    expect(result.plain).toContain('The two instruments were calibrated');
    expect(result.plain).not.toContain('Browse unrelated products');
  });

  it('preserves the page article inside a publishing widget with auxiliary siblings', async () => {
    const result = await extract('<div class="widget"><div><nav><a href="/news">Browse recent posts</a></nav>' +
      '<article><h1>Field report</h1><div class="widget widget-content"><section><p>The first recorded observation establishes the initial water level and the uncertainty of the measuring scale.</p>' +
      '<p>The second measurement describes the rise in water after the channel was opened for the test.</p>' +
      '<p>The final observation records the water level after the channel was closed.</p></section></div>' +
      '<div class="widget"><p>See the publisher’s latest offers at participating stores.</p></div></article>' +
      '<aside><p>Other reports selected by the publisher are available on our home page.</p></aside></div></div>', null);
    expect(result.plain).toBe('The first recorded observation establishes the initial water level and the uncertainty of the measuring scale. The second measurement describes the rise in water after the channel was opened for the test. The final observation records the water level after the channel was closed.');
  });

  it('keeps a standalone reading flow containing a subscription invitation', async () => {
    const result = await extract(
      '<div id="content"><h1>Field report</h1><div id="article">' +
      '<p>The first observation establishes the initial water level and records the uncertainty of the scale.</p>' +
      '<p>The second observation describes the change in level after the channel was opened for the trial.</p>' +
      '<p>Each reading was checked against a second scale mounted at the opposite end of the channel. The two readings agreed within a single division throughout the experiment.</p>' +
      '<p>After the closing measurement, the inspectors marked the reference point and retained the calibration record so that the same conditions could be reproduced in the next trial.</p>' +
      '<p><a href="/newsletter/register">Subscribe to the newsletter</a></p>' +
      '<p>The concluding observation records the final reading after the channel was closed for the night.</p>' +
      '</div><div id="staff"><p>The inspection team provides consultancy in a separate office.</p></div></div>',
      null
    );
    expect(result.plain).toContain('The first observation establishes');
    expect(result.plain).toContain('The concluding observation records');
    expect(result.plain).not.toContain('Subscribe to the newsletter');
  });

  it('keeps chapters that follow an article used only for the heading and introduction', async () => {
    const result = await extract(
      '<main><div><article><h1>Field report</h1><p>A short overview introduces the observations.</p></article>' +
      '<section><h2>Before opening</h2><p>The first observation establishes the initial water level and records the uncertainty of the scale.</p>' +
      '<p>The second observation describes the change in level after the channel was opened for the trial.</p></section>' +
      '<section><h2>After closing</h2><p>The concluding observation records the final reading after the channel was closed for the night.</p>' +
      '<p>The rate of change was measured from the same datum and compared against earlier inspection records.</p></section></div></main>',
      null
    );
    expect(result.plain).toContain('A short overview introduces');
    expect(result.plain).toContain('Before opening');
    expect(result.plain).toContain('The rate of change was measured');
  });

  it('preserves a complete article beside independent reading sections', async () => {
    const result = await extract(
      '<main><article><h1>Field report</h1><h2>Trial conditions</h2>' +
      '<p>The first observation establishes the initial water level and records the uncertainty of the scale.</p>' +
      '<p>The concluding observation records the final reading after the channel was closed for the night.</p></article>' +
      '<section><h2>Other records</h2><p>Independent papers cover different methods and separate studies of the equipment.</p>' +
      '<p>Records covering a different subject are available separately from the report.</p></section>' +
      '<section><h2>Previous publications</h2><p>These are other independent activities outside the present trial.</p>' +
      '<p>The archive is linked separately for readers who want to follow the earlier publications.</p></section></main>',
      null
    );
    expect(result.plain).toContain('The concluding observation records');
    expect(result.plain).not.toMatch(/Other records|Previous publications/);
  });

  it('removes a complementary navigation list and preserves an authored reference box', async () => {
    const result = await extract(
      '<article><h1>Field report</h1><p>Use the <a href="#method">Reference method</a> for the correction.</p>' +
      '<aside id="method"><h2>Reference method</h2><ul><li><a href="/procedure">Calibration procedure</a></li>' +
      '<li><a href="/standards">Reporting standard</a></li></ul></aside>' +
      '<p>The observation records the final reading after the channel was closed for the night.</p>' +
      '<aside><h2>More information</h2><ul><li><a href="/updates">Updates from another team</a></li>' +
      '<li><a href="/reviews">Reviews of other equipment</a></li></ul></aside></article>',
      null
    );
    expect(result.plain).toContain('Calibration procedure');
    expect(result.plain).toContain('Reporting standard');
    expect(result.plain).not.toMatch(/Updates from another team|Reviews of other equipment/);
  });

  it('keeps a post whose taxonomy includes a navigation term', async () => {
    const result = await extract(
      '<h1>Field report</h1><div id="content"><article class="hentry type-post category-breadcrumbs">' +
      '<p>The first observation establishes the initial water level and records the uncertainty of the scale.</p>' +
      '<p>The second observation describes the change in level after the channel was opened for the trial.</p>' +
      '<p>The concluding observation records the final reading after the channel was closed for the night.</p></article>' +
      '<div class="breadcrumbs"><a href="/index">Browse all publications</a></div></div>',
      null
    );
    expect(result.plain).toContain('The first observation establishes');
    expect(result.plain).toContain('The concluding observation records');
    expect(result.plain).not.toContain('Browse all publications');
  });

  it('keeps a visible reading block used as a dialog target and excludes the dialog itself', async () => {
    const result = await extract(
      '<main><h1>Field report</h1><div class="reading-content modal__target">' +
      '<p>The first observation establishes the initial water level and records the uncertainty of the scale.</p>' +
      '<p>Each reading was checked against a second scale mounted at the opposite end of the channel. The two readings agreed within a single division throughout the experiment.</p>' +
      '<p>After the closing measurement, the inspectors marked the reference point and retained the calibration record so that the same conditions could be reproduced in the next trial.</p>' +
      '<p>The concluding observation records the final reading after the channel was closed for the night.</p></div>' +
      '<div role="dialog" class="modal__target"><p>Join the publication to receive a printed copy of future issues.</p>' +
      '<p>The offer is displayed in an independent overlay over the article.</p></div></main>',
      null
    );
    expect(result.plain).toContain('The first observation establishes');
    expect(result.plain).toContain('The concluding observation records');
    expect(result.plain).not.toContain('Join the publication');
  });

  it('omits an accessibility shortcut while its target is absent and preserves authored links', () => {
    const page = new JSDOM(`<a id="skip-to-main-content" href="#reading">Skip to main content</a>
      <article><a class="skip-link" href="#reading">Skip to main content</a></article>
      <a class="skip-link" href="https://example.test/guide#reading">Skip to main content</a>`,
    { url: 'https://example.test/report' });
    pages.push(page);
    expect(Array.from(page.window.document.querySelectorAll('a'), isPublisherLinkAction)).toEqual([true, false, false]);
  });

  it('identifies accessibility shortcuts before cloning ranges from the source body', async () => {
    const result = await extract(`<a class="skip-link" href="#reading">Skip to main content</a>
      <main id="reading"></main><p>One measured outcome remains part of the report.</p>`,
    { articleContainer: 'body', content: 'body' }, doc => {
      // Browsers may order a detached clone before or after its connected target.
      const prototype = doc.defaultView.Node.prototype;
      const compare = prototype.compareDocumentPosition;
      prototype.compareDocumentPosition = function (other) {
        if (!this.isConnected && other.isConnected) {
          return this.DOCUMENT_POSITION_DISCONNECTED | this.DOCUMENT_POSITION_PRECEDING;
        }
        return compare.call(this, other);
      };
    });
    expect(result.plain).toContain('One measured outcome remains part of the report');
    expect(result.plain).not.toContain('Skip to main content');
  });

  it.each([false, true])('drops recommendations with separate picture and title links and keeps an authored collection (%s)', async separateHeading => {
    const cards = (key, label) => [1, 2, 3].map(index => `<div class="book-card-container"><div class="book-card">
      <div><p>Catalogue</p><a href="/${key}-${index}"><p>${label} ${index}</p></a></div>
      <a href="/${key}-${index}"><img src="/${key}-${index}.jpg" alt="Overview" width="300" height="240"></a>
      </div></div>`).join('');
    const recommendations = cards('recommendation', 'Publisher suggestion');
    const heading = '<h2>More on this topic</h2>';
    const group = separateHeading ? `<div>${heading}</div><div>${recommendations}</div>` : heading + recommendations;
    const result = await extract(`<article><h1>Field report</h1><p>The archived notes describe an observation in the valley.</p>
      <section><h2>Publications discussed in this report</h2>${cards('reading', 'Authored source')}</section>
      <section>${group}</section></article>`);
    expect(result.plain).toContain('Authored source 1');
    expect(result.plain).toContain('Authored source 3');
    expect(result.plain).not.toMatch(/More on this topic|Publisher suggestion/);
    expect(result.content.filter(item => item.type === 'image')).toHaveLength(3);
  });

  it('omits standalone shortcuts and publisher edit controls while keeping editorial links', async () => {
    const result = await extract('<a class="access-skip-link" href="#reading">Jump directly to the report body</a>' +
      '<main id="reading"><article><h1>Field report</h1>' +
      '<p>The editors explain how to <a href="https://example.test/project/edit/handbook">edit the field handbook</a> before measurements are submitted. This editorial link is part of the article.</p>' +
      '<p>The inspection team visited all five stations before sunrise and recorded the readings using the reference gauge. The following section reproduces the instructions without removing their original context.</p>' +
      '<p>Within the report, <a href="#reading">skip to main content</a> is the example that illustrates a keyboard shortcut. It remains part of the discussion about navigation.</p>' +
      '<p class="edit-link"><a href="https://example.test/project/edit/report">Edit this publication</a></p>' +
      '<p>The final observations include the second series of measurements and an explicit comparison against the first reference reading.</p></article></main>', null);
    expect(result.plain).toContain('edit the field handbook');
    expect(result.plain).toContain('example that illustrates a keyboard shortcut');
    expect(result.plain).not.toMatch(/Jump directly to the report body|Edit this publication/);
  });

  it('keeps genuine carousel captions and removes equivalent hidden slide copies', async () => {
    const slide = (path, caption) => `<figure><img src="/${path}" width="640" height="480"><figcaption>${caption}</figcaption></figure>`;
    const north = slide('chart.png', 'The northern station shows the original measurements.');
    const south = slide('south.png', 'The southern station recorded a second series.');
    const repeated = slide('chart.png', 'The same source chart with an independent note about sample order.');
    const result = await extract(`<article><h1>Field report</h1><p>The equipment was calibrated before the comparison.</p>
      <div aria-roledescription="carousel"><div>
        <div aria-hidden="true" class="carousel-clone">${south}</div>
        <div id="north" role="tabpanel">${north}</div>
        <div id="south" role="tabpanel" aria-hidden="true">${south}</div>
        <div aria-hidden="true" class="carousel-clone">${north}</div>
        <div id="repeated" role="tabpanel">${repeated}</div>
      </div></div><p>The article then returns to the first instrument.</p>
      ${slide('chart.png', 'The first instrument is shown again with a later measurement.')}</article>`);
    expect(result.content.filter(item => item.type === 'image').map(item => item.caption)).toEqual([
      'The northern station shows the original measurements.', 'The southern station recorded a second series.',
      'The same source chart with an independent note about sample order.', 'The first instrument is shown again with a later measurement.'
    ]);
  }, 15000);

  it('distinguishes lazy and responsive slide sources that share a placeholder', () => {
    const picture = (lazy, source) => `<figure><picture><source media="(min-width: 640px)" srcset="/${source}.png">
      <img src="/blank.png" data-src="/${lazy}.png"></picture><figcaption>The monitored field.</figcaption></figure>`;
    const page = new JSDOM(`<div aria-roledescription="carousel"><div>
      <div id="first" role="tabpanel">${picture('original', 'desktop')}</div>
      <div id="second" role="tabpanel">${picture('second', 'alternate')}</div>
      <div class="slide-clone" aria-hidden="true">${picture('original', 'desktop')}</div>
      <div class="different-lazy" aria-hidden="true">${picture('different', 'desktop')}</div>
      <div class="different-responsive" aria-hidden="true">${picture('original', 'different')}</div>
      </div></div>`);
    pages.push(page);
    expect(findReplicatedCarouselSlides(page.window.document.body).map(slide => slide.className)).toEqual(['slide-clone']);
  });

  it('removes a publisher ranking rail and retains an authored ranking with illustrations', async () => {
    const cards = topic => Array.from({ length: 3 }, (_, index) =>
      `<li><a href="/${topic}/${index}"><img src="/${topic}-${index}.png" width="200" height="100">${topic} resource ${index + 1}</a></li>`).join('');
    const result = await extract(`<article><h1>Field report</h1><div>
      <section itemprop="articleBody"><p>The field team introduced two sets of findings with independent control observations.</p>
      <p>See <a href="#ranked-methods">method rankings</a> for how we selected measurements.</p>
      <aside><ol class="rank-list" id="ranked-methods">${cards('Study')}</ol></aside></section>
      <aside><ol class="ranklist">${cards('Trending')}</ol></aside>
      <aside id="citation"><p>The supplementary reference explains the article's equipment tolerances.</p></aside>
      </div><p>See <a href="#citation">additional evidence</a>.</p></article>`);
    expect(result.plain).toContain('Study resource 1');
    expect(result.plain).toContain('Study resource 3');
    expect(result.plain).not.toContain('Trending resource');
    expect(result.plain).toContain('supplementary reference explains');
  });

  it.each([null, {}])('keeps index destinations with reading content while omitting the index itself (%j)', async selectors => {
    const result = await extract('<article><h1>Field report</h1>' +
      '<div class="toc"><h2>Jump to a part</h2><ul><li><a href="#method">Methods</a></li>' +
      '<li><a href="#sources">Sources</a></li></ul></div>' +
      '<p>The opening paragraph describes the independent equipment calibration and the regional conditions.</p>' +
      '<div class="toc-section" id="introduction"><p>The opening observations were a record of steady winds measured north of the observatory.</p>' +
      '<p>These early observations are the basis for the later measurements made at the calibration stations.</p></div>' +
      '<div class="toc-section" id="method"><h2>Methods</h2><p>The researchers recorded measurements at five stations.</p>' +
      '<table><tr><th>Station</th><th>Observation</th></tr><tr><td>West</td><td>Clear</td></tr></table></div>' +
      '<div class="toc-section" id="sources"><h2>Sources</h2><ol><li>The station records.</li><li>The measurement notebook.</li></ol></div>' +
      '<div class="toc-panel" id="promotion"><p>The archive delivers a separate series of research updates from across the region weekly.</p>' +
      '<p>Explore the new publication and complete the registration form to receive an introductory edition.</p></div>' +
      '<p>The independent observations confirm that the reference and test measurements agree.</p></article>', selectors);
    expect(result.plain).toContain('opening observations were a record of steady winds');
    expect(result.plain).toContain('recorded measurements at five stations');
    expect(result.plain).toContain('The measurement notebook');
    expect(result.plain).not.toContain('Jump to a part');
    expect(result.plain).not.toContain('The archive delivers a separate series');
    expect(result.content.find(item => item.type === 'table')).toMatchObject({ rows: [['West', 'Clear']] });
  });

  it.each([null, { content: 'main' }])('keeps a reading landmark whose layout includes a contents panel (%j)', async selectors => {
    const result = await extract('<main class="publication-with-TOC"><h1>Field report</h1>' +
      '<nav class="toc" aria-label="Contents"><h2>Index navigation</h2><ul>' +
      '<li><a href="#setup">Set-up</a></li><li><a href="#results">Results</a></li></ul></nav>' +
      '<div><p>The calibrated instruments recorded measurements on every visit to the monitoring site.</p>' +
      '<h2 id="setup">Set-up</h2><p>The researchers checked the sensors before taking their first observation.</p>' +
      '<pre>recordWind(index);</pre><h2 id="results">Results</h2>' +
      '<p>The analysis includes the full set of subsequent measurements collected over the next month. The comparison data was copied to a separate log so the research team could reproduce the different methods.</p>' +
      '<p>The station teams were able to review the calibration notes before every visit. Additional photographs show the surroundings and define exactly which positions were used in the course of the trial.</p>' +
      '<p>The findings include occasional variation in local weather alongside a separate note on daily temperature. The last observations were signed and checked against the measurement charts before publication.</p></div></main>', selectors);
    expect(result.plain).toContain('recorded measurements on every visit');
    expect(result.plain).toContain('the full set of subsequent measurements');
    expect(result.plain).not.toContain('Index navigation');
    expect(result.content.some(element => element.type === 'code')).toBe(true);
  });

  it.each([null, {}])('excludes an interactive funding section and preserves authored funding information (%j)', async selectors => {
    const result = await extract('<article><h1>Field report</h1>' +
      '<p>The field team recorded donations for equipment alongside neighboring stations over the entire year.</p>' +
      '<section><h2>Funding sources</h2><p>The local observatory donated funding after an independent review.</p>' +
      '<button>Donate now</button></section>' +
      '<section><div class="cta-content"><p>Support the next issue of our publication.</p></div>' +
      '<div><p>Choose a contribution amount.</p><button aria-label="Small contribution">€5 per month</button>' +
      '<button aria-label="Large contribution">€15 per month</button>' +
      '<input type="number" aria-label="Contribution amount"><button>Donate today</button></div></section>' +
      '<p>The final observation confirmed that each station remained within the accepted range.</p></article>', selectors);
    expect(result.plain).toContain('The local observatory donated funding');
    expect(result.plain).toContain('final observation confirmed');
    expect(result.plain).not.toMatch(/Support the next issue|Choose a contribution amount/);
  });

  it.each([null, {}])('drops illustrated article cards and publisher actions while retaining reading sections (%j)', async selectors => {
    const card = number => `<a href="/updates/${number}"><div class="group/card"><img src="/updates/preview-${number}.png" width="640" height="420"><p>Separate report ${number}</p></div></a>`;
    const result = await extract('<article><h1>Field report</h1>' +
      '<p>The field team recorded wind changes over the entire year using the calibrated reference equipment.</p>' +
      '<section id="applications" class="next-steps"><h2>Applications</h2><p>The authors describe the next steps for independently verifying the result against the <a href="/records">original measurement records</a>.</p>' +
      '<a class="btn" href="/resources">Download the measurement records</a></section>' +
      '<p>Review the <a href="#applications">Applications</a> for follow-up data.</p>' +
      '<div><header><h2>Elsewhere in the archive</h2><a href="/updates">Browse updates</a></header><div class="cards">' + card(1) + card(2) + '</div></div>' +
      '<section class="account-cta"><h2>Tell us what you think</h2><p>Get in touch with the publisher.</p><a class="primary-btn" href="/contact">Send feedback</a></section>' +
      '<p>The final observation confirmed that each station remained within the accepted range.</p></article>', selectors);
    expect(result.plain).toContain('independently verifying the result');
    expect(result.plain).toContain('original measurement records');
    expect(result.plain).toContain('final observation confirmed');
    expect(result.plain).not.toMatch(/Elsewhere in the archive|Separate report|Browse updates|Tell us what you think|Send feedback/);
    expect(result.content.some(item => item.type === 'image')).toBe(false);
  });

  it.each([null, {}])('keeps illustrated results and instructions that belong to the article (%j)', async selectors => {
    const cards = ['north', 'south'].map(direction =>
      '<a class="card" href="/survey/' + direction + '"><img src="/' + direction +
      '.png" alt="' + direction + ' chart" width="640" height="420"><h3>' + direction +
      ' station</h3><p>Verified readings are included in the public dataset.</p></a>').join('');
    const result = await extract('<article><h1>Field report</h1>' +
      '<p>The monitoring team checked the instruments before observing changes in air temperature.</p>' +
      '<section><header><h2>Study outcomes</h2></header><div class="cards">' + cards + '</div></section>' +
      '<section class="next-steps"><h2>Practical next steps</h2>' +
      '<p>Repeat the exercise at two nearby reference sites and preserve the original measurements.</p>' +
      '<a class="button" href="/survey/procedure">Download the procedure</a></section>' +
      '<p>The last reading was signed off after a second review of the calibration records.</p></article>', selectors);
    expect(result.plain).toContain('Study outcomes');
    expect(result.plain).toContain('Verified readings are included in the public dataset.');
    expect(result.plain).toContain('Repeat the exercise at two nearby reference sites');
    expect(result.content.filter(item => item.type === 'image').map(item => item.alt)).toEqual(['north chart', 'south chart']);
  });

  it.each([null, {}])('keeps authored side material while dropping independently linked article previews (%j)', async selectors => {
    const opening = 'The station recorded the temperature every hour and verified the sensors. '.repeat(5).trim();
    const result = await extract('<article><div class="kicker"><a rel="tag" href="/topics/outdoors">Site topic navigation</a></div>' +
      '<h1>Field report</h1><p>' + opening + '</p>' +
      '<aside><div><a href="/preview"><img src="/card.jpg" alt="Preview" width="640" height="480"></a></div>' +
      '<a href="/preview"><h3>Story preview</h3></a><button type="button">Save for later</button></aside>' +
      '<aside><h3><a href="/analysis">Authored analysis</a></h3><a href="/analysis"><img src="/authored.jpg" width="640" height="480"></a>' +
      '<p>The measurements were compared against the calibrated reference observations.</p></aside>' +
      '<p>Read the <a href="/original-study">original study</a> for the entire procedure. The final readings were consistent.</p>' +
      '<section><img src="/next.jpg" width="640" height="480"><div><h2>Next article</h2><div>Next story preview</div></div>' +
      '<a href="/next" aria-label="Read next story"></a></section></article>', selectors);
    expect(result.plain).toContain('calibrated reference observations');
    expect(result.plain).toContain('original study');
    expect(result.plain).not.toMatch(/Site topic navigation|Story preview|Next article|Next story preview/);
    expect(result.content.filter(item => item.type === 'image').map(item => item.src)).toEqual(['https://example.test/authored.jpg']);
  });

  it('keeps a chapter sequence and a linked headline note as reading content', async () => {
    const result = await extract('<article><div class="kicker"><a href="/chapters/start">Earlier chapters</a></div><h1>Field report</h1>' +
      '<p>The report continues the account of experiments begun in the earlier chapters.</p>' +
      '<p><a href="/topics/recording">The field recording topic</a> is important to the methods.</p>' +
      '<section><img src="/chapter.jpg" width="640" height="480"><h2>Next article</h2>' +
      '<a href="/chapters/next" rel="next">The next chapter of the serialized report</a></section></article>', null);
    expect(result.plain).toContain('The field recording topic');
    expect(result.plain).toContain('The next chapter of the serialized report');
  });

  it.each([null, {}])('drops research-site controls while keeping scholarly references and acknowledgments (%j)', async selectors => {
    const result = await extract('<article><h1>Field report</h1>' +
      '<p>The field team measured quarter-hour changes repeatedly over the complete observation window.</p>' +
      '<p>For instructions on writing a citation, read <a href="/citation-format">the documentation for researchers</a>.</p>' +
      '<section role="doc-bibliography"><h2>Bibliography</h2><p>Wren, A. The independent survey.</p></section>' +
      '<section><h2>Academic Tools</h2><blockquote><table><tr><td><img src="/tool.png"></td>' +
      '<td><a href="/citation">How to cite this entry</a>.</td></tr><tr><td><img src="/tool.png"></td>' +
      '<td><a href="/reading-copy">Preview the PDF version of this entry</a>.</td></tr></table></blockquote></section>' +
      '<section><h2>Acknowledgments</h2><p>The field work received funding from the Observatory. See its ' +
      '<a href="/donations/">fundraising history</a> for context.</p></section>' +
      '<div><a href="/donations/">This research library needs your support.<br>Please help keep it free.</a></div></article>', selectors);
    expect(result.plain).toContain('the documentation for researchers');
    expect(result.plain).toContain('Wren, A. The independent survey.');
    expect(result.plain).toContain('fundraising history');
    expect(result.plain).not.toMatch(/Academic Tools|Preview the PDF version|library needs your support/);
  });

  it('drops a standalone legacy application panel and keeps the linked funding example in the article', async () => {
    const result = await extract('<article><h1>Field report</h1>' +
      '<table border="0"><tr><td bgcolor="#ffcc80">Work on a field project? Get funded by ' +
      '<a href="https://grants.example.test/apply.html">the external fund</a>.</td></tr></table>' +
      '<p>The field team measured quarter-hour changes repeatedly and compared them against an independent sample.</p>' +
      '<p>The authors give an example of how to <a href="https://grants.example.test/apply.html">apply for funding</a> in the body.</p>' +
      '<table><thead><tr><th>Grant</th><th>Amount</th></tr></thead><tbody><tr><td>Field support</td><td>20</td></tr></tbody></table></article>', null);
    expect(result.plain).toContain('apply for funding');
    expect(result.plain).not.toContain('Get funded by');
    expect(result.content.filter(item => item.type === 'table')).toHaveLength(1);
  });

  it.each([null, {}])('keeps related references listed in the document contents through a nested heading anchor (%j)', async selectors => {
    const result = await extract('<article><h1>Field report</h1><div id="toc"><ul>' +
      '<li><a href="#protocol">Protocol</a></li><li><a href="#connections">Related Entries</a></li></ul></div>' +
      '<h2 id="protocol">Protocol</h2><p>The team measured each observation and kept detailed records explaining the method.</p>' +
      '<div id="related-entries"><h2><a id="connections">Related Entries</a></h2>' +
      '<p><a href="/field-technique">Field technique</a> | <a href="/sampling">Reference sampling</a></p></div></article>', selectors);
    expect(result.content.find(item => item.type === 'heading' && item.text === 'Related Entries')).toMatchObject({ id: 'connections' });
    expect(result.plain).toContain('Field technique');
    expect(result.plain).toContain('Reference sampling');
  });

  it.each([null, {}])('omits a declared navigation-only contents block while keeping its sections and prose annotations (%j)', async selectors => {
    const result = await extract('<article><h1>Field report</h1>' +
      '<div class="contents"><h2>Contents</h2><h3>Reference sections</h3><ul>' +
      '<li><a href="#protocol">Protocol</a></li><li><a href="#result">Result</a></li></ul></div>' +
      '<section class="contents"><h2>Independent references</h2><ul><li><a href="#protocol">Protocol</a> includes the full setup.</li>' +
      '<li><a href="#result">Result</a></li></ul></section>' +
      '<h2><a id="protocol">Protocol</a></h2><p>The team measured observations at predefined intervals.</p>' +
      '<h2 id="result">Result</h2><p>The result was consistent with the separate test.</p></article>', selectors);
    expect(result.plain).not.toMatch(/Contents|Reference sections/);
    expect(result.plain).toContain('includes the full setup');
    expect(result.content.find(item => item.type === 'heading' && item.text === 'Protocol')).toMatchObject({ id:'protocol' });
    expect(result.content.find(item => item.type === 'heading' && item.text === 'Result')).toMatchObject({ id:'result' });
  });


  it.each([null, {}])('removes single linked suggestions while retaining authored links and referenced notes (%j)', async selectors => {
    const opening = 'The station recorded the temperature every hour and verified the sensors. '.repeat(5).trim();
    const result = await extract('<article><h1>Field report</h1><p>' + opening + '</p>' +
      '<div class="reading-suggestions"><div>Further updates</div><a href="/other"><div>Unrelated update</div>' +
      '<img src="/thumbnail.jpg" alt="Preview"></a></div>' +
      '<div class="suggested-reading"><div>Read also</div><a href="/plain-card">A plain recommended link</a></div>' +
      '<p>Compare the <a href="/original-study">validated results from a separate test</a>.</p>' +
      '<p>See the <a href="#annotated-note">note on calibration</a>.</p>' +
      '<div class="reading-suggestions" id="annotated-note"><p>Calibration note</p><a href="/protocol">' +
      '<img src="/protocol.png" alt="Protocol diagram">Calibrated protocol</a></div></article>', selectors);
    expect(result.plain).toContain('validated results from a separate test');
    expect(result.plain).toContain('Calibration note');
    expect(result.plain).not.toMatch(/Further updates|Unrelated update|A plain recommended link/);
  });

  it('preserves a visible description associated with the headline outside the article body', async () => {
    const description = 'This report explains how independent calibration and measurement preserve the validity of the readings.';
    const opening = 'The station checked the instrument before logging the independent measurements. '.repeat(5).trim();
    const result = await extract('<main><div><div><h1>Field report</h1><p>' + description +
      '</p></div><article><p>' + opening + '</p><p>The team verified the results.</p></article></div></main>', null, doc => {
      const tag = doc.createElement('meta');
      tag.name = 'description';
      tag.content = description;
      doc.head.append(tag);
    });
    expect(result.content.filter(item => item.isStandfirst)).toHaveLength(1);
    expect(result.plain).toContain(description);
    expect(result.plain).toContain(opening);
  });

  it.each([null, { content: '.reading' }])('retains prose in a document with comments enabled (%j)', async selectors => {
    const opening = 'The instrument recorded each sample independently during the session. '.repeat(9).trim();
    const closing = 'The recording was consistent with the measured calibration.';
    const result = await extract('<div class="reading comment-enabled"><h1>Field report</h1><p>' + opening +
      '</p><div class="comments"><p>The reader discussion is separate from the report.</p></div><p>' +
      closing + '</p></div>', selectors);
    expect(result.plain).toBe(opening + ' ' + closing);
  });

  it('retains authored tables with sticky headers and figures that open a lightbox', async () => {
    const result = await extract(`<article><h1>Field report</h1><p>The report compares two measurement stations.</p>
      <table class="supports-sticky-header"><thead><tr><th>Station</th><th>Value</th></tr></thead>
      <tbody><tr><td>North station</td><td>892</td></tr></tbody></table>
      <figure><img class="lightbox-image" src="/site-plan.png" width="720" height="480" alt="Station map">
      <figcaption>Locations of the measurement stations.</figcaption></figure>
      <nav><table class="sticky-header"><tr><th>Site sections</th><td>Products</td></tr></table></nav>
      <div role="dialog"><figure><img class="lightbox-image" src="/duplicate.png" width="720" height="480"
      alt="Station map"><figcaption>Dialog duplicate.</figcaption></figure></div></article>`);
    expect(result.content.filter(item => item.type === 'table').map(item => item.rows)).toEqual([[['North station', '892']]]);
    expect(result.content.filter(item => item.type === 'image').map(item => item.caption)).toEqual(['Locations of the measurement stations.']);
    expect(result.plain).not.toMatch(/Site sections|Dialog duplicate/);
  });

  it('excludes abbreviated navigation controls inside a table header and keeps its title and data', async () => {
    const result = await extract(`<article><h1>Field report</h1><table><thead>
      <tr><th colspan="2"><div class="navbar"><ul>
      <li><a href="/settings"><abbr title="View properties">V</abbr></a></li>
      <li><a href="/action"><abbr title="Change display">C</abbr></a></li>
      </ul></div><div>Station reference values</div></th></tr>
      <tr><th>Station</th><th>Value</th></tr></thead>
      <tbody><tr><td><a href="/station/a"><abbr title="Station A">A</abbr></a></td><td>892</td></tr></tbody></table></article>`);
    const table = result.content.find(item => item.type === 'table');
    expect(JSON.stringify(table)).toContain('Station reference values');
    expect(JSON.stringify(table)).toContain('/station/a');
    expect(JSON.stringify(table)).not.toMatch(/\/settings|\/action/);
  });

  it('retains a localized label when it introduces authored text, while dropping an adjacent link-only panel', async () => {
    const label = '\u0427\u0438\u0442\u0430\u0439\u0442\u0435 \u0442\u0430\u043a\u043e\u0436';
    const result = await extract(`<article><h1>Field report</h1><p>Article introduction and supporting information.</p>
      <p><strong>${label}</strong><br><a href="/other-a">Suggested article A</a><br><a href="/other-b">Suggested article B</a></p>
      <p><strong>${label}</strong><br>The independent survey makes this claim testable.</p></article>`);
    expect(result.plain).toContain('The independent survey');
    expect(result.plain).not.toContain('Suggested article');
  });

  it('removes a standalone promotion and keeps an authored discussion with links', async () => {
    const result = await extract(`<article><h1>Field report</h1><p>The author introduces the findings.</p>
      <div class="inline-promo"><h3>Explore our service</h3><div class="inline-promo__content"><p>Browse the available plans.</p>
      <a class="inline-promo__action btn" href="/plans">Plans and pricing</a></div></div>
      <div class="vacancy-analysis" id="discussion"><h3>Vacancy analysis</h3>
      <p>The survey records an increase in vacant premises.</p>
      <a class="btn" href="/dataset">Download data</a></div><p>See the <a href="#discussion">analysis</a>.</p></article>`);
    expect(result.plain).toContain('The survey records an increase');
    expect(result.plain).not.toMatch(/Explore our service|Plans and pricing/);
  });

  it('preserves an inline illustrated emoji as text without excluding an author illustration', async () => {
    const result = await extract(`<article><h1>Field report</h1><p>Check complete <img class="emoji" width="72"
      height="72" src="/icon.svg" alt="&#x1f600;"> and record the result.</p>
      <figure><img class="emoji" width="640" height="420" src="/examples.png" alt="Diagram of emoji alignment"></figure></article>`);
    expect(result.plain).toContain('Check complete \u{1f600} and record the result.');
    expect(result.content.filter(item => item.type === 'image').map(item => item.src)).toEqual(['https://example.test/examples.png']);
  });

  it('drops publisher actions for the same page and keeps contact and license links in prose', async () => {
    const source = encodeURIComponent('https://example.test/report?campaign=share');
    const share = 'mailto:?subject=Field%20report&amp;body=' + source;
    const reuse = 'https://distribution.test/publisher?url=' + source;
    const result = await extract('<article><h1>Field report</h1><p>The recorder kept one copy of the findings. ' +
      '<a href="mailto:records@example.test">Contact the records desk</a> for older copies. ' +
      '<a rel="license" href="' + reuse + '">Terms for redistributing the report</a> apply.</p>' +
      '<div><a href="' + share + '">Email this page</a></div>' +
      '<div><a data-link-name="article-syndication" href="' + reuse + '">Publisher distribution action</a></div>' +
      '<p>The final copy omits the operator controls.</p></article>');
    expect(result.plain).toContain('Contact the records desk');
    expect(result.plain).toContain('Terms for redistributing the report');
    expect(result.plain).not.toMatch(/Email this page|Publisher distribution action/);
  });

  it.each([null, {}])('keeps prose and figures around a search widget without exporting its preview results (%j)', async selectors => {
    const opening = 'The reference instrument was calibrated at the beginning of each trial. ' +
      'An independent technician checked the instrument and recorded all values before moving to the next station. '.repeat(4);
    const ending = 'The final result was independently verified at each station.';
    const rows = ['North', 'East', 'West'].map((station, index) =>
      '<li><a href="/station/' + index + '">Preview result ' + station + '</a>' +
      '<ul><li><button aria-pressed="false"><img src="/thumbnail.png" alt=""></button></li></ul></li>').join('');
    const result = await extract('<article><h1>Field report</h1><p>' + opening + '</p><section>' +
      '<h2>Station reference</h2><input type="search"><ul>' + rows +
      '<li><button>Load more results</button></li><li aria-hidden="true"></li></ul>' +
      '<figure><img src="/figure.png" width="720" height="380" alt="Sensor layout">' +
      '<figcaption>Observed locations of the sensors.</figcaption></figure>' +
      '<ul><li>Use the same sensor for each trial.</li><li>Record the reading in the log.</li></ul>' +
      '</section><section><h2>References</h2><ul>' + rows + '</ul></section><p>' + ending + '</p></article>', selectors);
    expect(result.plain).toContain(opening.trim());
    expect(result.plain).toContain(ending);
    expect(result.plain).toContain('Use the same sensor for each trial.');
    expect(result.content.some(item => item.type === 'image' && item.src.endsWith('/figure.png'))).toBe(true);
    expect(result.plain.match(/Preview result North/g)).toHaveLength(1);
    expect(result.plain).not.toContain('Load more results');
  });

  it('retains visible shadow code between surrounding prose without reading component controls', async () => {
    const html = '<article><h1>Field report</h1><p>Opening explanation.</p>' +
      '<code-sample id="sample"></code-sample><code-sample hidden></code-sample>' +
      '<p>The closing explanation follows the example.</p></article>';
    const result = await extract(html, {}, doc => {
      const [shown, hidden] = doc.querySelectorAll('code-sample');
      shown.attachShadow({ mode: 'open' }).innerHTML =
        '<button>Copy example</button><pre class="language-html"><code>&lt;output&gt;1&lt;/output&gt;</code></pre>' +
        '<pre style="display:none"><code>Hidden code.</code></pre>';
      hidden.attachShadow({ mode: 'open' }).innerHTML = '<pre><code>Hidden template.</code></pre>';
      for (const pre of shown.shadowRoot.querySelectorAll('pre')) {
        pre.getBoundingClientRect = () => ({ width: 160, height: 35 });
      }
    });
    expect(result.content.map(item => item.type)).toEqual(['paragraph', 'code', 'paragraph']);
    expect(result.content[1]).toMatchObject({ id: 'sample', text: '<output>1</output>', language: 'html', format: 'text' });
    expect(JSON.stringify(result.content)).not.toMatch(/Copy example|Hidden code|Hidden template/);
  });

  it.each([null, {}])('projects slot assignments once and excludes unrendered light templates (%j)', async selectors => {
    const opening = 'The recorded sensor values establish a measured baseline at every station. An independent recording of each trial follows the calibration procedure and prevents unrelated measurements from getting into the comparison. After each reading, the evaluation team moves independently to the next sample and checks the selected range. The same process continues between the calibration and analysis steps.';
    const html = '<article><h1>Field report</h1><p>' + opening + '</p>' +
      '<code-example><pre><code>UNRENDERED_SOURCE</code></pre></code-example>' +
      '<p>Before the sample. <slot-example><span slot="literal"><code>const sample = detector.read(23);</code></span>' +
      '<span slot="unassigned">UNASSIGNED_TEXT</span></slot-example> After the sample.</p>' +
      '<slot-example><code slot="literal">detector.reset();</code>' +
      '<p slot="note">An independent note applies after reset.</p></slot-example></article>';
    const result = await extract(html, selectors, doc => {
      const open = (host, markup) => {
        const root = host.attachShadow({ mode: 'open' });
        root.innerHTML = markup;
        for (const pre of root.querySelectorAll('pre')) pre.getBoundingClientRect = () => ({ width: 155, height: 35 });
      };
      open(doc.querySelector('code-example'), '<pre class="language-js"><code>detector.initialize(31);</code></pre>');
      for (const host of doc.querySelectorAll('slot-example')) {
        open(host, '<pre class="language-js"><code><slot name="literal">FALLBACK_TEXT</slot></code></pre><slot name="note"></slot>');
      }
    });
    expect(result.content.map(({ type, text }) => [type, text])).toEqual([
      ['paragraph', opening], ['code', 'detector.initialize(31);'],
      ['paragraph', 'Before the sample.'], ['code', 'const sample = detector.read(23);'],
      ['paragraph', 'After the sample.'], ['code', 'detector.reset();'], ['paragraph', 'An independent note applies after reset.']
    ]);
    expect(JSON.stringify(result.content)).not.toMatch(/UNRENDERED_SOURCE|UNASSIGNED_TEXT|FALLBACK_TEXT/);
  });

  it('retains a textual disclosure and body links without duplicating the page headline and profile icons', async () => {
    const result = await extract('<article><p>Independent editorial disclosure precedes the report.</p>' +
      '<h1 id="publication" class="report-page-title"><report-heading><span slot="headline">Field report</span>' +
      '<span slot="control">Hidden authoring control</span></report-heading></h1>' +
      '<div><a rel="me" href="/profiles/social" aria-label="Contributor account">' +
      '<img src="/profile-marker.png" width="120" height="120" alt="Profile graphic"></a></div>' +
      '<p>A contributor provided details in <a rel="me" href="/profiles/details">the author profile</a>.</p>' +
      '<h2 id="section">Field report</h2><p>' +
      'Supporting evidence is independently recorded from the calibrated instrument before the next measurement. '.repeat(6) +
      '</p></article>', null, doc => {
      doc.querySelector('report-heading').attachShadow({ mode: 'open' }).innerHTML =
        '<slot name="headline"></slot><div hidden><slot name="control"></slot></div>';
    });
    expect(result.title).toBe('Field report');
    expect(result.titleFragmentIds).toEqual(['publication']);
    expect(result.content.filter(item => item.type === 'heading').map(({ level, text }) => [level, text])).toEqual([[2, 'Field report']]);
    expect(result.plain).toContain('Independent editorial disclosure precedes the report.');
    expect(result.plain).toContain('A contributor provided details in the author profile.');
    expect(JSON.stringify(result.content)).not.toMatch(/Profile graphic|profile-marker\.png|\/profiles\/social|Hidden authoring control/);
  });

  it('chooses a titled reading landmark instead of the secondary articles inside it', async () => {
    const prose = 'During the first trial, the recorder collected observations from several independent stations.';
    const closing = 'The final check established that the stations agreed within the stated uncertainty.';
    const teaser = label => '<article><a href="/topics">Topics</a><h3>' + label + '</h3><div>' +
      'A preview describes a separate study and gives enough background to fill a card. '.repeat(8) +
      '</div><a href="/work/' + label.toLowerCase() + '">Continue reading</a></article>';
    const body = '<main><h1>Field report</h1><section><p>' + prose + '</p></section><section><p>' +
      closing + '</p></section><section><h2>More reports</h2><div>' + teaser('Signal') + teaser('Weather') + '</div></section></main>';
    const result = await extract(body, null);
    expect(result.plain).toBe(prose + ' ' + closing);
  });

  it('preserves article prose in compound layout labels without admitting adjacent interface regions', async () => {
    const intro = 'The station follows several independent protocols to establish the calibration.';
    const result = await extract('<main><header class="layout__header"><h1>Field report</h1><section><p>' + intro +
      '</p></section></header><article><div id="non-sidebar-content"><p>The sampling took place before sunrise.</p>' +
      '<aside class="sidebar"><p>Open the discussion panel.</p></aside><header class="banner"><p>Sign up for updates.</p></header>' +
      '<p>The comparison establishes the new baseline.</p></div></article></main>', { content: 'main' });
    expect(result.plain).toContain(intro);
    expect(result.plain).toContain('The sampling took place before sunrise.');
    expect(result.plain).toContain('The comparison establishes the new baseline.');
    expect(result.plain).not.toContain('discussion panel');
  });

  it.each([null, { content: 'main' }])('keeps authored fragments and tables while removing controls that return to the document start (%j)', async selectors => {
    const introduction = 'The report documents each station and explains how the readings can be independently verified. ';
    const html = '<body id="document-start"><main><h1>Field report</h1><p>' + introduction.repeat(5) +
      '<a class="button" href="#document-start">the beginning of the original report</a> contains a short summary.</p>' +
      '<div><a class="button" href="#top">Read the calibration notes</a></div>' +
      '<h2 id="top">Calibration notes</h2><p>The table gives the recorded output after the instrument was calibrated.</p>' +
      '<aside><table><caption>District readings</caption><tr><th>Region</th><th>Total</th></tr>' +
      '<tr><td>Central</td><td>42</td></tr></table></aside>' +
      '<div><a class="button" href="#document-start"><svg aria-hidden="true"></svg>Page start control</a></div>' +
      '<div><a class="btn" href="#">Return to start control</a></div></main></body>';
    const result = await extract(html, selectors);
    const table = result.content.find(item => item.type === 'table');
    expect(table).toMatchObject({ headers: ['Region', 'Total'], rows: [['Central', '42']] });
    expect(result.plain).toContain('District readings');
    expect(result.plain).toContain('the beginning of the original report');
    expect(result.plain).toContain('Read the calibration notes');
    expect(result.plain).not.toMatch(/Page start control|Return to start control/);
  });

  it('keeps document-owned linked articles that carry separately authored prose', async () => {
    const result = await extract('<main><h1>Field report</h1><p>The group recorded the observations in two linked notes.</p><section>' +
      '<article><h2><a href="/work/a">Observations</a></h2><p>The first intersection exceeded the threshold in the repeat measurement.</p>' +
      '<p>The additional instrument independently confirmed that the distance was within tolerance.</p></article>' +
      '<article><h2><a href="/work/b">Follow-up</a></h2><p>The second intersection was within tolerance during the afternoon test.</p>' +
      '<p>The instrument was then returned to storage before the temperature fell again.</p></article></section></main>', { content: 'main' });
    expect(result.plain).toContain('first intersection');
    expect(result.plain).toContain('second intersection');
  });

  it('preserves compact linked sections when their headings are intra-document destinations', async () => {
    const result = await extract('<main><h1>Field report</h1><p>Read <a href="#east">the eastern brief</a> and ' +
      '<a href="#west">the western brief</a> for corresponding results.</p><section><h2>Briefs</h2>' +
      '<article><h3 id="east"><a href="/work/east">The eastern brief</a></h3><p>The first sample confirmed the result.</p></article>' +
      '<article><h3 id="west"><a href="/work/west">The western brief</a></h3><p>The second sample established the boundary.</p></article>' +
      '</section></main>', { content: 'main' });
    expect(result.plain).toContain('The first sample confirmed the result.');
    expect(result.plain).toContain('The second sample established the boundary.');
    expect(result.content.some(item => item.id === 'east')).toBe(true);
  });

  it('keeps short authored units in a selected body while respecting actual UI owners', async () => {
    const result = await extract('<h1>Field report</h1><nav><p>Publisher navigation.</p></nav><h2>2035</h2><div>Q7</div><aside><p>An authored summary remains available.</p></aside><div data-module="ad"><p>A promoted result must stay out.</p></div>', { content: 'body' });
    expect(result.plain).toBe('2035 Q7 An authored summary remains available.');
  });

  it('keeps protected ancestors separate from identically named excluded descendants in cloned fragments', async () => {
    const result = await extract('<div class="panel"><article><h1>Field report</h1><div>Before <strong>the first boundary <span class="panel">Excluded inline promotion.</span><p>A complete nested observation.</p> after the boundary.</strong></div><p>The closing observation remains.</p></article></div>', { articleContainer: 'article', exclude: ['.panel'] });
    expect(result.plain).toContain('Before the first boundary');
    expect(result.plain).toContain('A complete nested observation.');
    expect(result.plain).toContain('after the boundary.');
    expect(result.plain).toContain('The closing observation remains.');
    expect(result.plain).not.toContain('Excluded inline');
  });
  it('preserves direct flow text, definition groups, editorial followups, and actual visibility', async () => {
    const result = await extract('<article><h1>Field report</h1>Opening statement.<section>Section introduction.<h2><em>Station details</em></h2>Section conclusion.</section><dl><dt id="scale">Scale</dt><dt>Calibration scale</dt><dd>The first definition.</dd><dd>The second definition.</dd></dl><aside class="corrections"><p>A correction retains the uncertainty interval.</p></aside><section class="further-reading"><h2>Further reading</h2><p>A supporting account remains available.</p></section><div style="display:none"><p>A hidden draft must stay out.</p></div><div style="visibility:hidden"><p style="visibility:visible">A visible descendant remains readable.</p></div><p aria-hidden="true">A visible annotation remains readable.</p>Closing statement.</article>');
    for (const value of ['Opening statement.', 'Section introduction.', 'Station details', 'Section conclusion.', 'Scale', 'Calibration scale', 'The first definition.', 'The second definition.', 'A correction retains the uncertainty interval.', 'Further reading', 'A supporting account remains available.', 'A visible descendant remains readable.', 'A visible annotation remains readable.', 'Closing statement.']) {
      expect(result.plain).toContain(value);
    }
    expect(result.plain).not.toContain('hidden draft');
    expect(result.content.some(item => item.id === 'scale')).toBe(true);
  });
  it('retains numeric links, powers, literal references and numeric headings', async () => {
    const result = await extract('<article><h1>Field results in <a href="#year">2025</a></h1><h2>2025</h2><h2>Response x<sup><a href="#power">2</a></sup></h2><h2>Literal <code><a role="doc-noteref" href="#year">2025</a></code> sample</h2><p id="year">The year is an independently linked measurement.</p><p id="power">The exponent is an independently linked definition.</p></article>');
    expect(result.title).toBe('Field results in 2025');
    expect(result.content.filter(item => item.type === 'heading').map(item => item.text)).toEqual(['2025', 'Response x2', 'Literal 2025 sample']);
  });
  it('omits positively identified title note markers', async () => {
    const result = await extract('<article><h1>Field observations<sup id="ref"><a href="#note" role="doc-noteref">1</a></sup></h1><p>The complete observation remains readable.</p><ol><li id="note" role="doc-footnote">An instrument definition.<a href="#ref" role="doc-backlink">Back</a></li></ol></article>');
    expect(result.title).toBe('Field observations');
    expect(result.plain).toContain('instrument definition');
  });
  it('preserves the article inside an application form with a separate subscription footer', async () => {
    const result = await extract('<form><article><h1>Field report</h1><h2>Survey</h2><p>The first observation establishes the baseline.</p><p>The final observation closes the record.</p></article><footer><input type="email"><button>Subscribe</button></footer></form>');
    expect(result.plain).toBe('Survey The first observation establishes the baseline. The final observation closes the record.');
  });
  it('preserves short figure text and captions in order', async () => {
    const result = await extract('<article><h1>Field report</h1><figure>Measured station.<img src="/chart.png" width="640" height="480"><p>8 m</p><figcaption>Q7</figcaption></figure></article>');
    expect(result.content.map(item => item.type)).toEqual(['paragraph', 'image', 'paragraph', 'paragraph']);
    expect(result.plain).toBe('Measured station. 8 m Q7');
  });
  it('preserves independent equal text and image occurrences', async () => {
    const result = await extract('<article><h1>Field report</h1><div>The same observation is intentionally repeated.</div><p>An intervening observation establishes a new reading position.</p><div>The same observation is intentionally repeated.</div><figure><img src="/chart.png" width="640" height="480"><figcaption>Earlier measurement.</figcaption></figure><figure><img src="/chart.png" width="640" height="480"><figcaption>Later measurement.</figcaption></figure></article>');
    expect(result.plain.match(/same observation/g)).toHaveLength(2);
    expect(result.content.filter(item => item.type === 'image').map(item => item.caption)).toEqual(['Earlier measurement.', 'Later measurement.']);
  });
  it('reads presentation tables as flow without consuming their media', async () => {
    const result = await extract('<article><h1>Field report</h1><table role="presentation"><tr><td><h2>Measurements</h2><p>The first observation remains before its image.</p><img src="/chart.png" width="640" height="480"><ul><li>First measurement</li><li>Second measurement</li></ul><p>The final observation remains after its image.</p></td></tr></table></article>');
    expect(result.content.map(item => item.type)).toEqual(['heading', 'paragraph', 'image', 'list', 'paragraph']);
    expect(result.content[3].items).toMatchObject([{ html: 'First measurement' }, { html: 'Second measurement' }]);
  });

  it('reads borderless legacy prose wrappers as flow while keeping authored tables', async () => {
    const segments = ['The first observation establishes the reference point for the measurements reported in this notebook.',
      'The second observation records a change in the behaviour after the instrument reaches its operating temperature.',
      'The final observation gives readers enough context to interpret the result and repeat the work on another day.'];
    const result = await extract(`<main><h1>Field report</h1><table border="0" cellspacing="0"><tr><td><img src="/spacer.gif" width="1" height="1"></td><td><table border="0" cellpadding="0"><tr><td><p>${segments.join('<br><br>')}</p></td></tr></table></td></tr></table><table><caption>Comparison</caption><tr><th>Location</th><th>Result</th></tr><tr><td>North</td><td>Verified</td></tr></table><table border="0"><tr><td>Standalone compact data.</td></tr></table></main>`, { content: 'main' });
    expect(result.content.filter(item => item.type === 'table')).toHaveLength(2);
    const prose = result.content.filter(item => item.type === 'paragraph').map(item => item.html || item.text).join(' ');
    for (const segment of segments) expect(prose).toContain(segment);
  });

  it('retains selected prose inside a table outside the reading roots', async () => {
    const html = '<h1>Field report</h1><table><tr><td><p>Navigation.</p></td><td><p id="report">The first observation.<br>The final observation.</p></td></tr></table>';
    const result = await extract(html, { content: '#report' });
    expect(result.content.map(item => item.type)).toEqual(['paragraph']);
    expect(result.content[0].html).toContain('The first observation.<br>The final observation.');
    expect(result.plain).not.toContain('Navigation.');
  });

  it('keeps reading links while dropping standalone comment controls', async () => {
    const result = await extract('<article><h1>Field report</h1><p>See <a href="#notes">the notes</a> for details.</p><a href="#" class="open-comments-panel">Join the discussion</a><section id="notes"><h2>Notes</h2><p>The sample was sealed.</p></section></article>');
    expect(result.plain).toContain('See the notes for details.');
    expect(result.plain).toContain('The sample was sealed.');
    expect(result.plain).not.toContain('Join the discussion');
  });

  it('retains actual references and caption credits but not section editing or asset download controls', async () => {
    const result = await extract('<article><h1>Field report</h1><div><h2>Measurements</h2>' +
      '<span class="mw-editsection">[<a href="/edit?section=2">edit</a>]</span></div>' +
      '<p>See the <a href="/edit?section=2">revision notes</a> for the updated baseline.</p>' +
      '<figure><img src="/chart.png" width="640" height="480"><figcaption>Photograph by the observatory. ' +
      '<a download href="/notes.csv">Data notes</a><div class="image-download"><a href="/media/download">Download image</a></div></figcaption></figure></article>');
    const serialized = JSON.stringify(result.content);
    expect(serialized).not.toContain('[<a');
    expect(serialized).not.toContain('Download image');
    expect(serialized).toContain('revision notes');
    expect(serialized).toContain('Photograph by the observatory.');
    expect(serialized).toContain('Data notes');
  });

  it('keeps a titled aside linked from another selected reading root', async () => {
    const html = '<main><h1>Field report</h1><section class="contents"><a href="#method">Calibration method</a></section>' +
      '<div class="body"><p>The first observation.</p><aside id="method" class="sidebar"><h3>Calibration method</h3>' +
      '<p>The instrument was sealed after calibration.</p></aside><aside class="sidebar" id="other"><h3>Updates</h3>' +
      '<p>Publisher announcements and updates.</p></aside></div></main>';
    const result = await extract(html, { articleContainer: 'main', content: '.contents, .body' });
    expect(result.plain).toContain('The instrument was sealed after calibration.');
    expect(result.plain).not.toContain('Publisher announcements and updates.');
  });

  it('uses a selected contents list as evidence without exporting it as article prose', async () => {
    const html = '<a href="#other">Updates</a><main><h1>Field report</h1><div id="contents"><h2>Contents</h2>' +
      '<a href="#method">Calibration method</a></div><div id="story"><p>The first observation.</p>' +
      '<aside id="method" class="sidebar"><h3>Calibration method</h3><p>The instrument was sealed after calibration.</p>' +
      '<ul><li>Measure the reference first.</li></ul></aside>' +
      '<aside id="other" class="sidebar"><h3>Updates</h3><p>Publisher announcements and updates.</p></aside></div></main>';
    const result = await extract(html, { articleContainer: 'main', content: '#story', toc: '#contents' });
    expect(result.plain).toContain('The instrument was sealed after calibration.');
    expect(result.plain).toContain('Measure the reference first.');
    expect(result.content.find(item => item.type === 'heading' && item.text === 'Calibration method')?.id).toBe('method');
    expect(result.plain).not.toContain('Publisher announcements and updates.');
    expect(result.plain).not.toContain('Contents');
  });

  it('drops a newsletter banner owned by a sign-up panel while retaining editorial figures', async () => {
    const result = await extract('<article><h1>Field report</h1><figure><img src="/measuring.png" width="640" height="480" alt="Test apparatus"><figcaption>Measuring apparatus</figcaption></figure>' +
      '<p>Measurements were taken at regular intervals.</p><div><figure><img src="/promo.png" width="640" height="480" alt="A promotional banner for the bulletin"></figure>' +
      '<p><a href="/newsletters/lab">Sign up for the bulletin</a> for weekly updates.</p></div></article>');
    const sources = result.content.filter(item => item.type === 'image').map(item => item.src);
    expect(sources).toEqual(['https://example.test/measuring.png']);
    expect(result.plain).not.toContain('weekly updates');
  });

  it('drops a banner in the neighboring sign-up block and keeps a captioned editorial image', async () => {
    const html = '<article><h1>Field report</h1><p>Measurements were taken at regular intervals.</p>' +
      '<div><div><figure><img src="/promo.png" width="640" height="480" alt="A promotional banner for the bulletin"></figure></div></div>' +
      '<div><div><p><a href="/newsletters/lab">Sign up for the bulletin</a> for weekly updates.</p></div></div>' +
      '<div><figure><img src="/measuring.png" width="640" height="480" alt="A promotional banner at the site"><figcaption>An exhibit documented in the report.</figcaption></figure></div></article>';
    const result = await extract(html);
    expect(result.content.filter(item => item.type === 'image').map(item => item.src)).toEqual(['https://example.test/measuring.png']);
    expect(result.plain).not.toContain('weekly updates');
  });

  it('excludes an independent off-site signup panel and retains anchored or quoted invitations', async () => {
    const signup = '<h2>Stay informed</h2><p>Subscribe to our newsletter to receive new posts.</p>' +
      '<div><a href="https://forms.example.net/enroll">Join our newsletter</a></div>';
    const result = await extract('<article><h1>Field report</h1><p>An article with a documented <a href="#signage">example</a>.</p>' +
      '<div>' + signup + '</div>' +
      '<section><h2 id="signage">Recorded invitation</h2><p>Subscribe to our newsletter on the printed card.</p>' +
      '<div><a href="https://forms.example.net/sample">Join our newsletter</a></div></section>' +
      '<blockquote><p>Subscribe to our newsletter was the opening line of the exhibit.</p></blockquote>' +
      '<p>The concluding observation remains available.</p></article>');
    expect(result.plain).not.toMatch(/Stay informed|receive new posts/);
    expect(result.plain).toContain('Recorded invitation');
    expect(result.plain).toContain('opening line of the exhibit');
    expect(result.plain).toContain('The concluding observation');
  });

  it('separates header taxonomy and live counters from dated fields and authored body references', async () => {
    const html = '<article><div><a href="/search?topic=harbor">[ Harbor ]</a></div><h1>Field report</h1>' +
      '<div data-view-counter-url="/catalog/counter"><div><time datetime="2024-05-04">May 4, 2024</time></div>' +
      '<span data-view-count>5,555 <span class="sr-only">Views</span></span></div>' +
      '<p>The report cites <a href="/search?topic=harbor">[ Harbor ]</a> as a reference and describes <span data-view-count>42 views</span> in a recorded sample.</p>' +
      '<p>Date and count units are part of the independent experiment.</p></article>';
    const result = await extract(html);
    expect(result.plain).not.toMatch(/5,555|^\[ Harbor \]/);
    expect(result.plain).toContain('The report cites [ Harbor ] as a reference');
    expect(result.plain).toContain('42 views');
    expect([result.plain, result.publishDate].join(' ')).toMatch(/May 4, 2024|2024-05-04|2024-05-03T/);
  });

  it.each([null, {}])('excludes leading category lists but keeps reading-owned category links in %j', async selectors => {
    const opening = 'The first measurement in the report is taken at a fixed distance from the east edge.';
    const result = await extract('<article><header><h1>Field report</h1></header>' +
      '<ul><li><time datetime="2024-05-04">May 4, 2024</time></li>' +
      '<li><a rel="category tag" href="/topics/sensors">Sensor topics</a>, ' +
      '<a rel="category" href="/topics/devices">Device topics</a></li></ul>' +
      '<p>' + opening + '</p><ul><li><a rel="category" href="/topics/instruments">Instruments in this study</a></li></ul>' +
      '<p>' + 'The closing explanation relates the original measurements to the observed interval. '.repeat(6) + '</p></article>', selectors);
    expect(result.plain).not.toMatch(/Sensor topics|Device topics/);
    expect(result.plain).toContain(opening);
    expect(result.plain).toContain('Instruments in this study');
    expect([result.plain, result.publishDate].join(' ')).toMatch(/May 4, 2024|2024-05-04|2024-05-03T/);
  });

  it('omits the source headline after masthead metadata while keeping later headings and links', async () => {
    const url = 'https://www.google.com/preferences/source?q=example.test';
    const result = await extract('<article><p><a href="/reports">Field reports</a></p><h1>Field report</h1>' +
      '<div data-preferred-source><a href="' + url + '">Follow this publisher</a></div><p>The first observation.</p>' +
      '<section><h1>Field report</h1><p><a href="' + url + '">Background link</a> is an editorial link.</p></section></article>');
    expect(result.title).toBe('Field report');
    expect(result.content.filter(item => item.type === 'heading').map(item => item.text)).toEqual(['Field report']);
    expect(result.plain).toContain('Background link');
    expect(result.plain).not.toContain('Follow this publisher');
  });

  it('excludes overlaid recommendation cards while preserving authored links and illustrations', async () => {
    const card = (label, slug, useHeading) => `<div><div><img src="/${slug}.png" width="400" height="300" alt="${label}"></div>` +
      `<a href="/articles/${slug}" aria-label="Open"></a><div>` +
      (useHeading ? `<h3><a href="/articles/${slug}">${label}</a></h3>` : `<a class="title" href="/articles/${slug}">${label}</a>`) +
      '<a href="/authors/editor">Editor</a><time>June 1, 2029</time></div></div>';
    const first = card('Satellite update', 'space', true);
    const second = card('Research update', 'study', false);
    const result = await extract('<article><h1>Field report</h1><p>The instrument measured both components across three days.</p>' +
      '<figure><img src="/instrument.png" width="640" height="480"><figcaption>Actual instrument.</figcaption></figure>' +
      '<section><p>Related articles</p><div><div>' + first + second + '</div></div>' +
      '<div><svg width="16" height="16"><path d="M3 2L6 5"></path></svg></div></section>' +
      '<div><div><p>What we’re reading</p></div><div><div class="swiper"><a href="/latest/one">A separate report</a>' +
      '<a href="/latest/two">A different report</a></div></div></div>' +
      '<h2 id="citations">Further reading</h2><p>The details appear in the <a href="/source">original report</a>.</p>' +
      '<p>See <a href="#citations">the citations</a> for a complete description.</p></article>');
    expect(result.plain).not.toMatch(/Satellite update|Research update|Related articles|June 1|What we’re reading|A separate report/);
    expect(result.plain).toContain('original report');
    expect(result.content.filter(item => item.type === 'image').map(item => item.src)).toEqual(['https://example.test/instrument.png']);
  });

  it('omits linked teasers in a recommendation aside while retaining prose and an authored illustration', async () => {
    const result = await extract('<article><h1>Field report</h1><p>The baseline observations are described in this paragraph with the initial measurements.</p>' +
      '<aside data-nosnippet><div><div>Latest in research</div><div>' +
      '<a href="/updates/one"><picture><img src="/teaser-1.png" width="450" height="290" alt=""></picture><span>Another study</span></a>' +
      '<a href="/updates/two"><img src="/teaser-2.png" width="480" height="300" alt=""><span>Research in a different area</span></a>' +
      '</div></div></aside><aside data-nosnippet><h2>Read more</h2><p>The supplementary material records the missing measurements at the hillside station.</p>' +
      '<figure><a href="/figures/overview"><img src="/overview.png" width="640" height="480" alt="Site overview"></a>' +
      '<figcaption>Recorded test conditions.</figcaption></figure></aside>' +
      '<p>The final readings preserve the order of the original article and summarize the result.</p></article>');
    expect(result.plain).not.toMatch(/Another study|Research in a different area|Latest in research/);
    expect(result.plain).toContain('The supplementary material records');
    expect(result.content.filter(item => item.type === 'image').map(item => item.src)).toEqual(['https://example.test/overview.png']);
  });

  it('removes a short introduction owned by a subscription form and keeps nearby article prose', async () => {
    const result = await extract('<article><h1>Field report</h1><p>The preceding measurement remains available.</p>' +
      '<div><section><h3>Follow the project</h3><p>Sign up to receive news and articles from our editors.</p></section>' +
      '<section><form><input type="email"><button type="submit">Subscribe</button></form><span>No spam.</span></section></div>' +
      '<p>The next paragraph gives the observed values for both instruments.</p></article>');
    expect(result.plain).toBe('The preceding measurement remains available. The next paragraph gives the observed values for both instruments.');
  });

  it('omits a newsletter pitch, a non-print preview and citation controls around real reading content', async () => {
    const result = await extract('<article><h1>Field report</h1><p>The measured change was small on the first day.</p>' +
      '<div><div><h3>Sign up for our newsletters</h3><p>Subscribe and get updates from our weekly newsletters.</p></div>' +
      '<form><div><input type="email"><button>Subscribe now</button></div></form></div>' +
      '<figure><div data-print-layout="hide"><a href="/different-topic"><img src="/teaser.png" width="480" height="300">' +
      '<div>Follow-up on another project</div><span>Read more</span></a></div></figure>' +
      '<div data-print-layout="hide"><p>The second instrument gave a different result in the same test.</p></div>' +
      '<p><small>Export citation and abstract</small><a class="btn" href="/export/bib">BibTeX</a>' +
      '<a class="btn" href="/export/ris">RIS</a></p>' +
      '<p>See the <a href="/export/bib">BibTeX record</a> for the previous dataset.</p></article>');
    expect(result.plain).toBe('The measured change was small on the first day. The second instrument gave a different result in the same test. See the BibTeX record for the previous dataset.');
    expect(result.content.some(item => item.type === 'image')).toBe(false);
  });

  it('attaches the structured image caption and credited link once without exporting gallery controls', async () => {
    const result = await extract('<article><h1>Field report</h1><div>' +
      '<div itemtype="https://schema.org/ImageObject" itemscope><div><picture><img src="/site.png" alt="The survey site" width="640" height="480"></picture></div>' +
      '<div><div><div itemprop="caption">The survey site.</div><div itemprop="creditText"><a href="/photographer">Photo Archive</a></div></div></div></div>' +
      '<div><div>View 1 Image</div><button aria-label="View full-screen"></button></div></div>' +
      '<p>The instrument recorded the same reading at both observation sites.</p></article>');
    expect(result.content.filter(item => item.type === 'image')).toEqual([
      expect.objectContaining({ caption: expect.stringMatching(/The survey site.*<a href="https:\/\/example\.test\/photographer">Photo Archive/) })
    ]);
    expect(result.content.filter(item => item.type !== 'image').map(item => item.text).join(' ')).toBe(
      'The instrument recorded the same reading at both observation sites.');
  });

  it('omits a video ad overlay and its share toolbar without removing article text', async () => {
    const source = encodeURIComponent('https://example.test/report');
    const result = await extract('<article><h1>Field report</h1><p>The first measurement records the steady phase.</p>' +
      '<section><div class="media-ui-ad"><span>Advertisement countdown</span><button>Visit storefront</button></div></section>' +
      `<div><p>Share</p><a href="https://social.example/share?url=${source}">Share a link</a>` +
      `<a href="https://updates.example/submit?url=${source}" aria-label="Share on Updates">Updates</a></div>` +
      '<p>The article explains why the presentation included an advertisement between panels.</p></article>');
    expect(result.plain).toBe('The first measurement records the steady phase. The article explains why the presentation included an advertisement between panels.');
  });

  it('keeps a subscription backdrop out of the export without discarding the next unlabelled figure', async () => {
    const result = await extract('<article><h1>Field report</h1><p>The preceding measurement remains available.</p>' +
      '<div><div><section><h3>Follow the project</h3><p>Sign up to receive news and articles from our editors.</p></section>' +
      '<section><form><input type="email"><button type="submit">Subscribe</button></form></section></div>' +
      '<div style="position:absolute;z-index:-1"><img src="/backdrop.png" width="640" height="400" alt=""></div></div>' +
      '<figure><img src="/observatory.png" width="640" height="400" alt=""><figcaption>Recorded scene.</figcaption></figure>' +
      '<p>The next paragraph gives the observed values for both instruments.</p></article>');
    expect(result.plain).not.toMatch(/Follow the project|Sign up/);
    expect(result.content.filter(item => item.type === 'image').map(item => item.src)).toEqual(['https://example.test/observatory.png']);
  });

  it('moves an unprefixed masthead byline link and drops a separate leading category link', async () => {
    const result = await extract('<meta name="author" content="Avery Morgan"><article><header>' +
      '<a href="/category/fieldwork">Fieldwork</a><h1>Field report</h1><div><a href="/authors/avery">Avery Morgan</a></div></header>' +
      '<p>The second experiment used the <a href="/category/fieldwork">Fieldwork</a> dataset.</p>' +
      '<p><a href="/authors/avery">Avery Morgan</a> conducted the interviews.</p></article>');
    expect(result.authorUrl).toBe('https://example.test/authors/avery');
    expect(result.plain.match(/Fieldwork/g)).toHaveLength(1);
    expect(result.plain.match(/Avery Morgan/g)).toHaveLength(1);
    expect(result.plain).toContain('conducted the interviews');
  });

  it('keeps one document title when a standalone reading-time label precedes it', async () => {
    const result = await extract('<article><div><p>4 min read</p><h1 id="report">Field report</h1></div>' +
      '<p>The researchers compared the two instruments after calibrating them at the start of each visit.</p>' +
      '<p>The suggested sign said 4 min read before the following sentence of the study.</p>' +
      '<p><a href="#report">Report title</a> is a local reference.</p>' +
      '<section><h2>Field report</h2><p>Here is a later authored section with the same heading text.</p></section></article>', null);
    expect(result.titleFragmentIds).toEqual(['report']);
    expect(result.content.filter(item => item.type === 'heading').map(item => [item.level,item.text])).toEqual([[2,'Field report']]);
    expect(result.content.some(item => item.text === '4 min read')).toBe(false);
    expect(result.plain).toContain('The suggested sign said 4 min read');
  });

  it('skips a reading-time widget beside a wrapped headline', async () => {
    const result = await extract('<main><div><div><h1>Field report</h1></div>' +
      '<p>Reading time: 3 minutes</p></div><section><p>The team used a calibrated monitor to record its observations.</p>' +
      '<p>The label read “Reading time: 3 minutes” during the reading comprehension experiment.</p>' +
      '<p>Each participant read the same passage in a quiet room and answered questions about the sequence of events. The observers recorded the answers and the time spent on the passage separately.</p>' +
      '<p>A second group completed the exercise on a different day using the same instructions. The team compared the records only after both groups had completed the exercise.</p>' +
      '<p>The report includes the original scoring criteria and a description of how incomplete responses were recorded.</p></section></main>', null);
    expect(result.content.filter(item => item.text === 'Reading time: 3 minutes')).toHaveLength(0);
    expect(result.plain).toContain('during the reading comprehension experiment');
  });

  it('omits dynamic article-age labels after the publication date is established', async () => {
    const age = 'This article is more than 2 years old';
    const result = await extract('<meta property="article:published_time" content="2024-05-04"><main><div>' +
      `<div><span>${age}</span></div><h1>Field report</h1><div>${age}</div></div>` +
      `<p>The quoted label “${age}” reflects a design decision discussed in the report.</p>` +
      '<p>The editors interviewed readers about how they use publication dates when following references. Some began with the latest report, while others looked for the first recorded observation.</p>' +
      '<p>The study kept publication dates separate from the dates of field visits. This distinction helped the editors compare reports about the same event that were released years apart.</p>' +
      '<p>The report records how each interview was conducted and how the editors checked the original publication records.</p></main>', null);
    expect(result.content.filter(item => item.type === 'heading')).toHaveLength(0);
    expect(result.plain.split(age)).toHaveLength(2);
    expect(result.publishDate).toBe('2024-05-04');
  });

  it('keeps a publication abstract beside its full article in automatic extraction', async () => {
    const summary = 'This investigation compared changes in flow across three stations with independent instrument calibration.';
    const text = 'The study recorded the original readings and repeated the measurements during a new series of field visits.';
    const result = await extract('<main><h1>Field report</h1><div class="article-content">' +
      `<section class="article-abstract"><h2>Abstract</h2><p>${summary}</p></section>` +
      '<div class="record full-text article-text"><h2>Methods</h2>' + Array.from({length:5}, (_, i) => `<p>${i + 1}. ${text}</p>`).join('') +
      '</div></div><aside><div class="article-abstract"><h2>Another report</h2><p>' + text + '</p></div></aside></main>', null);
    expect(result.plain).toContain(summary);
    expect(result.plain.indexOf(summary)).toBeLessThan(result.plain.indexOf(text));
    expect(result.plain).not.toContain('Another report');
  });

  it.each([true,false])('omits the headline when a visible lead precedes it (%s)', async (matchesPageTitle) => {
    const result = await extract('<article><p>These initial measurements motivated the long-term follow-up of both observation sites.</p>' +
      '<header><h1 id="published-title">Field report</h1></header>' +
      '<p>The team reports the corrected observations together with the original instrument measurements.</p>' +
      '<section><h1 id="comparison">Field report</h1><p>The later section compares the two datasets.</p></section></article>', null,
    document => { if (!matchesPageTitle) document.title = 'Study of independent measurements'; });
    expect(result.titleFragmentIds).toEqual(['published-title']);
    expect(result.content.filter(item => item.type === 'heading').map(item => item.id)).toEqual(['comparison']);
    expect(result.plain).toContain('These initial measurements');
  });

  it('omits header-only repetitions of the emitted author and date', async () => {
    const result = await extract('<meta name="author" content="Avery Morgan">' +
      '<meta property="article:published_time" content="2024-05-04">' +
      '<article><div class="articleHeader-shell"><div><p>May 4, 2024</p>' +
      '<h1><span>Field report</span></h1><p class="deck">The observed contrast between the sites.</p>' +
      '<p>By <a href="/authors/avery">Avery Morgan</a></p></div></div><figure><img src="/survey.png" alt="Site measurements" width="640" height="480">' +
      '<figcaption>May 4, 2024</figcaption></figure>' +
      '<p>The team recalibrated the instrument on May 4, 2024 before repeating the field measurement.</p>' +
      '<p>By Avery Morgan and the other members, the reading was verified during the final visit.</p></article>', null);
    expect(result.title).toBe('Field report');
    expect(result.author).toBe('Avery Morgan');
    expect(result.authorUrl).toBe('https://example.test/authors/avery');
    expect(result.publishDate).toBe('2024-05-04');
    expect(result.content.some(item => ['May 4, 2024','By Avery Morgan','Field report'].includes(item.text))).toBe(false);
    expect(result.content.some(item => item.type === 'image' && item.caption.includes('May 4, 2024'))).toBe(true);
    expect(result.plain).toContain('The observed contrast between the sites.');
    expect(result.plain).toContain('By Avery Morgan and the other members');
  });

  it('omits a standalone source-preference action and its logo while retaining an authored reference', async () => {
    const url = 'https://www.google.com/preferences/source?q=example.test';
    const result = await extract('<article><h1>Field report</h1><div><a href="' + url + '">' +
      '<img src="/service-mark.png" width="48" height="48" alt="Service mark">' +
      '<span><span>Add us on Google</span><span>Add our publication</span></span></a></div>' +
      '<p>The experiment used a <a href="' + url + '">source preference page</a> as a control.</p>' +
      '<figure><img src="/diagram.png" width="620" height="380" alt="Equipment diagram">' +
      '<figcaption>Position of the measuring instruments.</figcaption></figure></article>');
    expect(result.plain).not.toMatch(/Add us on Google|service-mark/);
    expect(result.plain).toContain('source preference page');
    expect(result.content.filter(item => item.type === 'image').map(item => item.src)).toEqual(['https://example.test/diagram.png']);
  });

  it('uses the page headline at any heading level and preserves its local link', async () => {
    const result = await extract('<main><h3 id="report-title">Field report</h3><p>' +
      'The survey team compared the readings against the independent instrument baseline. '.repeat(8) +
      '<a href="#report-title">Back to the report title</a></p><h2>Methods</h2>' +
      '<p>The measurements were entered into the lab records after the last group completed the trial.</p>' +
      '<aside class="related"><h1>Give to the publisher</h1></aside></main>', null);
    expect(result.title).toBe('Field report');
    expect(result.titleFragmentIds).toEqual(['report-title']);
    expect(result.content.filter(item => item.type === 'heading').map(item => item.text)).toEqual(['Methods']);
  });

  it('keeps episode notes in a sidebar layout while excluding the player control', async () => {
    const paragraphs = ['The opening segment explains how the sensors were mounted and the measurements were checked.',
      'A second segment compares the observations with an independent instrument borrowed from the observatory.',
      'The final segment explains why the sensors were installed on separate supports during the trial.'];
    const result = await extract('<article><h2>Field report</h2><div role="slider" aria-valuenow="0">Playback position 0:00</div>' +
      '<div class="editorial-content-and-sidebar"><div class="episode-notes">' +
      paragraphs.map(text => `<p>${text}</p>`).join('') +
      '</div><aside class="sidebar"><p>Other episodes from the publisher.</p></aside></div></article>', null);
    expect(result.content.filter(item => item.type === 'paragraph').map(item => item.text)).toEqual(paragraphs);
  });

  it('excludes enrollment panels and linked reader avatars while conserving an authored subscription discussion', async () => {
    const result = await extract('<article><h1>Field report</h1><p>The observations explain how publishers count subscriptions.</p>' +
      '<p>The baseline is compared with the results from every other participating publication.</p>' +
      '<section id="study"><h2>How subscriptions were recorded</h2><p>We counted readers who accepted the terms of use.</p></section>' +
      '<div class="article-end-cta"><h4>Subscribe to the field bulletin</h4><div>Weekly notes about our work</div>' +
      '<form><div><input type="email"><button>Subscribe</button></div></form><a href="/terms">Terms of Use</a></div>' +
      '<div class="columnSignup"><p>Join our community of survey readers</p><button>Sign up for our daily newsletter</button>' +
      '<form><input type="email"><button>Subscribe</button></form></div>' +
      '<div class="reading-facepile"><a href="/profile/first"><img src="/first.png" alt="First reader"></a>' +
      '<a href="/profile/second"><img src="/second.png" alt="Second reader"></a><a>57 Likes</a></div>' +
      '<p>The example screenshot in the report labels a counter as 57 Likes.</p></article>', null);
    expect(result.plain).not.toMatch(/Weekly notes about our work|Join our community|Terms of Use|First reader|Second reader/);
    expect(result.plain).toContain('We counted readers who accepted the terms of use.');
    expect(result.plain.match(/57 Likes/g)).toHaveLength(1);
    expect(result.content.some(item => item.type === 'image')).toBe(false);
  });

  it.each(['linked', 'placeholder'])('omits the images and labels of a %s related-topic card group', async (kind) => {
    const cards = ['Research methods', 'Other surveys'].map((label, index) =>
      `<a class="topic-card" href="${kind === 'linked' ? `/topics/${index}` : '#'}"><figure><img src="/topic-${index}.png" alt=""></figure>` +
      `<p>${label}</p></a>`).join('');
    const result = await extract('<article><h1>Field report</h1><p>The survey records the observations from the calibrated instrument.</p>' +
      '<figure><img src="/authored-map.png" alt="Locations of the observers"><figcaption>The mapped survey area.</figcaption></figure>' +
      '<p>The conclusions describe how the survey benefited from the two additional observation locations.</p>' +
      '<div class="topic-cards"><div><div><div>Keep exploring</div><h2>Discover related topics</h2></div></div>' +
      `<div class="card-group">${cards}</div></div></article>`, null);
    expect(result.content.filter(item => item.type === 'image').map(item => item.src)).toEqual(['https://example.test/authored-map.png']);
    expect(result.plain).not.toMatch(/Keep exploring|Discover related topics|Other surveys/i);
    expect(result.plain).toContain('The conclusions describe');
  });

  it('keeps related-topic figures linked to sections of the same article', async () => {
    const result = await extract('<article><h1>Field report</h1>' +
      '<p>The conclusions cover two independently measured sites with different conditions.</p>' +
      '<div><div><h2>Related topics</h2></div><div class="cards">' +
      '<a class="topic-card" href="#wetland"><img src="/wetland.png" alt=""><p>Wetland</p></a>' +
      '<a class="topic-card" href="#woodland"><img src="/woodland.png" alt=""><p>Woodland</p></a></div></div>' +
      '<h2 id="wetland">Wetland</h2><p>The wetland station operated through the whole winter.</p>' +
      '<h2 id="woodland">Woodland</h2><p>The woodland station sampled the upper levels of the canopy.</p></article>', null);
    expect(result.content.filter(item => item.type === 'image').map(item => item.src)).toEqual([
      'https://example.test/wetland.png', 'https://example.test/woodland.png'
    ]);
    expect(result.plain).toContain('sampled the upper levels of the canopy');
  });

  it('keeps an illustrated comparison with captions and interactive placeholder links', async () => {
    const figures = ['Water level', 'Soil temperature'].map((label, index) =>
      `<a class="card" href="#"><p>${label}</p><figure><img src="/chart-${index}.png" alt="">` +
      `<figcaption>${label} recorded daily at the two stations.</figcaption></figure></a>`).join('');
    const result = await extract('<article><h1>Field report</h1>' +
      '<p>The survey compares the readings from two independent instruments.</p>' +
      '<div><div><h2>Related topics</h2></div><div class="cards">' + figures + '</div></div>' +
      '<p>The two measurements were taken at the same time.</p></article>', null);
    expect(result.content.filter(item => item.type === 'image').map(item => item.src)).toEqual([
      'https://example.test/chart-0.png', 'https://example.test/chart-1.png'
    ]);
    expect(result.plain).toContain('recorded daily at the two stations');
  });

  it.each([true, false])('uses independent prose outside a linked story collection when available (%s)', async (hasBody) => {
    const stories = ['Earlier studies', 'Research notes', 'Lab news'].map((label, index) =>
      `<div><a href="/other/${index}"><h3>${label}</h3></a><p>A brief introduction to the material on this separate page, with a short preview for the reader.</p></div>`).join('');
    const authored = ['during the morning visit', 'at the downstream station', 'on their return to the coast', 'after leaving the field']
      .map(place => `<p>The researchers independently calibrated their instruments ${place} and compared the results with the original measurements for this study.</p>`).join('');
    const result = await extract('<h1>Field report</h1>' + (hasBody ? `<div>${authored}</div>` : '') +
      `<section><h2>From the archive</h2><article><div>${stories}</div></article></section>`, null);
    if (hasBody) {
      expect(result.plain).toContain('after leaving the field');
      expect(result.plain).not.toContain('A brief introduction');
    } else {
      expect(result.plain).toContain('A brief introduction');
    }
  });

  it('keeps links inline when a hidden browser announcement has a block layout', async () => {
    const result = await extract('<article><h1>Field report</h1><p>See <a href="/methods">the method' +
      '<span class="screen-reader-text" style="display: block; position: absolute">(opens a new tab)</span>' +
      '</a>, which uses a calibrated instrument.</p></article>');
    const text = result.content.find(item => item.type === 'paragraph').html;
    expect(text).toContain('the method</a>, which');
    expect(text).not.toContain('<br');
  });
  it('follows authored note portals without exporting adjacent account controls', async () => {
    const result = await extract('<article><h1>Field report</h1><p>An observation<button popovertarget="measurement-note" aria-label="Footnote"><span></span></button> retains its note.</p><p>A <button popovertarget="term">calibrated</button> instrument was used.</p></article><div id="measurement-note" popover hidden><p>The instrument was calibrated independently.</p><blockquote>Calibration retained the uncertainty bound.</blockquote></div><div id="term" popover><p>A scale comparison defines this term.</p></div><div id="account" popover><form><input name="email"><button>Sign in</button></form></div>');
    expect(result.plain).toContain('calibrated instrument');
    expect(result.plain).toContain('The instrument was calibrated independently.');
    expect(result.plain).toContain('Calibration retained the uncertainty bound.');
    expect(result.plain).toContain('A scale comparison defines this term.');
    expect(JSON.stringify(result.content)).not.toContain('Sign in');
    expect(result.content.some(item => item.id === 'measurement-note')).toBe(true);
  });

  it.each(['aria-describedby', 'aria-controls'])('excludes interface text reached through %s', async attribute => {
    const result = await extract(`<article><h1>Field report</h1>
      <p>The recorded value remained stable <button ${attribute}="panel-tip">Options</button>during the second trial.</p>
      </article><div role="tooltip" hidden><p id="panel-tip">Choose the order of the displayed items.</p></div>`);
    expect(result.plain).toBe('The recorded value remained stable during the second trial.');
    expect(result.content.some(item => item.id === 'panel-tip')).toBe(false);
  });

  it.each([
    ['aria-describedby="note"', '<p id="note" role="doc-footnote" hidden>'],
    ['aria-controls="note" data-citation', '<p id="note" hidden>'],
    ['aria-controls="note"', '<p id="note" popover hidden>'],
    ['popovertarget="note"', '<p id="note" popover hidden>']
  ])('keeps authored annotation dependencies for %s', async (reference, target) => {
    const result = await extract(`<article><h1>Field report</h1>
      <p>A recorded value <button ${reference}>Analysis note</button> remains available.</p></article>
      ${target}The independent calibration preceded the second trial.</p>`);
    expect(result.plain).toContain('The independent calibration preceded the second trial.');
    expect(result.content.filter(item => item.id === 'note')).toHaveLength(1);
    expect(result.content.some(item => item.html?.includes('href="#note"'))).toBe(true);
  });
  it('preserves a closed annotation, its nested citation, and distinct visibility exclusions', async () => {
    const result = await extract(`<style>
      [popover]:not([data-ready]) { visibility:hidden; display:none; }
      .visible { visibility:visible; }
      .concealed { visibility:hidden; }
    </style><article><h1>Field report</h1><p>Observation <button popovertarget="detail" aria-label="Note"></button>
      <button popovertarget="actions">Options</button><button popovertarget="detail" aria-label="Note"></button>.</p>
      <div popover id="detail"><p>Supporting data <em>from the instrument</em>.
      <button popovertarget="citation">Full citation</button><span hidden>Hidden draft.</span>
      <span style="display:none">Alternate draft.</span><span style="visibility:hidden">Inline draft.</span>
      <span class="visible">Confirmed reading.<span class="concealed">Concealed label.</span></span></p>
      <div popover id="citation"><p>Independent survey, 2030.</p></div></div>
      <div popover id="actions" role="menu"><ul><li>Change the report.</li></ul></div></article>`);
    expect(result.plain).toContain('Supporting data from the instrument. Full citation');
    expect(result.plain).toContain('Confirmed reading.');
    expect(result.plain).toContain('Independent survey, 2030.');
    expect(result.plain).not.toMatch(/draft|Concealed label|Change the report/);
    expect(result.content.filter(item => item.id === 'detail')).toHaveLength(1);
    expect(result.content.filter(item => item.id === 'citation')).toHaveLength(1);
  });
  it('keeps punctuation with linked words when an inline icon ends a disclosed paragraph', async () => {
    const result = await extract('<article><h1>Field report</h1><p>Observation <button popovertarget="detail">Note</button>.</p></article><div id="detail" popover>See a <a href="/sample">sample entry<svg aria-hidden="true" class="note-icon"><path d="M0 0L3 2"/></svg></a>.</div>');
    expect(result.content.filter(item => item.type === 'paragraph').map(item => item.html)).toContain('See a <a href="https://example.test/sample">sample entry</a>.');
    expect(result.content.some(item => item.text === '.')).toBe(false);
  });
  it('recovers a referenced annotation that general reading filters did not export', async () => {
    const result = await extract('<article><h1>Field report</h1><p>Measurement<a href="#offset" role="doc-noteref">1</a>.</p><aside class="sidebar" id="offset"><p>The offset was measured separately.</p></aside></article>');
    expect(result.plain).toContain('The offset was measured separately.');
    expect(result.content.filter(item => item.id === 'offset')).toHaveLength(1);
  });
  it('checks reading visibility only for eligible annotation sources and keeps nested notes', () => {
    const page = new JSDOM(`<!doctype html><p id="reading">
      ${Array.from({ length: 80 }, (_, index) => `<a href="/report/${index}">Related report</a>`).join('')}
      <a id="hidden-reference" role="doc-noteref" href="#note">Hidden reference</a>
      <a id="visible-reference" role="doc-noteref" href="#note">Observed detail</a>
      <a id="duplicate-reference" role="doc-noteref" href="#note">Repeated reference</a>
      <a id="known-reference" role="doc-noteref" href="#known">Already present</a>
      <a id="excluded-reference" class="omit" role="doc-noteref" href="#excluded-source">Excluded reference</a>
      <a id="excluded-target-reference" role="doc-noteref" href="#excluded-target">Excluded target</a>
    </p><div id="note" popover><p>The original observation includes
      <a role="doc-noteref" href="#detail">an independent measurement</a>.</p></div>
    <p id="detail">Supporting measurement.</p><p id="known">A previously emitted note.</p>
    <p id="excluded-source">Unreferenced material.</p><p id="excluded-target" class="omit">Excluded material.</p>`,
    { url: 'https://example.test/report' });
    pages.push(page);
    const checked = [];
    const dependencies = collectAnnotationTargets([page.window.document.getElementById('reading')], new Set(['known']), ['.omit'], reference => {
      checked.push(reference.id);
      return reference.id !== 'hidden-reference';
    });
    expect(checked).toEqual(['hidden-reference', 'visible-reference']);
    expect(dependencies.map(({ target, label }) => [target.id, label])).toEqual([
      ['note', 'Observed detail'], ['detail', 'an independent measurement']
    ]);
    expect(dependencies[1].clone.textContent).toBe('Supporting measurement.');
  });
  it('links repeated citation popups to one matching bibliography paragraph', async () => {
    const entry = 'Survey Group. <a href="https://example.test/method">Coastal measurements.</a>';
    const result = await extract(`<article><h1>Field report</h1><p>The field comparison <button data-citation popovertarget="cite-one">Survey Group</button>
      also draws on <button data-citation popovertarget="cite-two">the same methods</button>.</p><p>Related note<button popovertarget="repeat">Note</button>.</p><h2>References</h2><p id="survey">${entry}</p></article>
      <div popover id="cite-one"><p>${entry}</p></div><div popover id="cite-two"><p>${entry}</p></div><div popover id="repeat"><p>${entry}</p></div>`);
    expect(result.plain.match(/Coastal measurements/g)).toHaveLength(2);
    expect(result.content.filter(item => item.id === 'repeat')).toHaveLength(1);
    const paragraph = result.content.find(item => item.html?.includes('field comparison'));
    expect(paragraph.html.match(/href="#survey"/g)).toHaveLength(2);
  });
  it('retains source table spacing and muted values while dropping standalone input labels', async () => {
    const result = await extract(`<style>table{color:rgb(0,0,0)}.lighter{color:rgb(100,101,102)}.date{margin-inline-start:8px}</style>
      <article><h1>Field report</h1><div><span id="mode">Choose a view</span><button aria-labelledby="mode">Options</button></div>
      <table><tbody><tr><th><b>Station A</b><span class="date">May 2030</span></th><td class="lighter">18</td></tr>
      <tr><th>Station B</th><td>22</td></tr></tbody></table></article>`);
    expect(result.plain).not.toContain('Choose a view');
    const table = result.content.find(item => item.type === 'table');
    expect(table.rows[0][0]).toMatch(/<\/b>\s+<span/);
    expect(table.layoutRows[0].cells[1].muted).toBe(true);
    expect(table.layoutRows[1].cells[1].muted).toBeUndefined();
  });
  it('preserves CSS text boundaries while excluding labels owned only by controls', async () => {
    const result = await extract('<style>.row{display:flex;gap:1em}.date{display:block}</style><article><h1>Field report</h1><h2 class="row">Survey results<span>2025</span></h2><p><span>Station A</span><span class="date">June 2025</span></p><div id="mode-label">Choose a view</div><div role="radiogroup" aria-labelledby="mode-label"><button>Overview</button></div><p>The closing observation remains readable.</p></article>');
    expect(result.plain).toContain('Survey results 2025');
    expect(result.plain).toContain('Station A June 2025');
    expect(result.plain).not.toContain('Choose a view');
  });
  it('keeps ordinary prose after an image separate from actual caption ownership', async () => {
    const result = await extract('<article><h1>Field report</h1><img src="/chart.png" width="640" height="480"><p>The next paragraph begins an independently authored argument.</p><img src="/second.png" width="640" height="480"><p class="image-caption">Measured response at the station.</p></article>');
    expect(result.content.filter(item => item.type === 'image').map(item => item.caption)).toEqual(['', 'Measured response at the station.']);
    expect(result.content.filter(item => item.type === 'paragraph').map(item => item.text)).toEqual(['The next paragraph begins an independently authored argument.']);
  });
  it('honors nested exclusions within owned image captions', async () => {
    const result = await extract('<article><h1>Field report</h1><figure><img src="/chart.png" width="640" height="480"><figcaption>Measured response.<span class="omit">An unrelated promotion.</span></figcaption></figure></article>', { exclude: ['.omit'] });
    expect(result.content.find(item => item.type === 'image').caption).toBe('Measured response.');
  });
  it('follows a semantic note outside the reading root without discarding numeric source links', async () => {
    const result = await extract('<article><h1>Field report</h1><p>An observation<sup><a href="#note" role="doc-noteref">1</a></sup> and the <a href="#unavailable">2025</a> record remain readable.</p></article><ol><li id="note" role="doc-footnote">The calibration is described in this independent note.</li></ol>');
    expect(result.plain).toContain('2025');
    expect(result.plain).toContain('The calibration is described in this independent note.');
  });
  it('preserves literal heading syntax and sibling prose around an individually translated term', async () => {
    const result = await extract('<article><h1>Field report</h1><h2>C#</h2><h2>Comparing x &lt; y &gt; z</h2><h2>Notation [left | right]</h2><p>Leading prose <span data-original-text="original term">translated term</span> trailing prose.</p></article>');
    expect(result.content.filter(item => item.type === 'heading').map(item => item.text)).toEqual(['C#', 'Comparing x < y > z', 'Notation [left | right]']);
    expect(result.plain).toContain('Leading prose original term trailing prose.');
  });
});
