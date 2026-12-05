import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { JSDOM } from 'jsdom';
import { isExcluded } from '../../scripts/extraction/extractor/filters.js';
import { CONSTANTS, NAVIGATION_PATTERNS } from '../../scripts/extraction/extractor/constants.js';

const documents = [];
const constants = { ...CONSTANTS, NAV_PATTERNS_CONTAINS: NAVIGATION_PATTERNS.contains };
let serialized;
beforeAll(() => {
  const builder = new URL('../../scripts/extraction/extractor/builder.js', import.meta.url).href;
  serialized = execFileSync(process.execPath, ['--input-type=module', '-e', `import {generateExtractAutomaticallyInlined} from ${JSON.stringify(builder)}; process.stdout.write(await generateExtractAutomaticallyInlined());`], { encoding: 'utf8' });
});
afterEach(() => { for (const dom of documents.splice(0)) dom.window.close(); vi.unstubAllGlobals(); });

function page(content) {
  const dom = new JSDOM('<!doctype html><article><h1>Field observations</h1>' + content + '</article>', { url: 'https://example.test/observations', runScripts: 'outside-only' });
  documents.push(dom);
  vi.stubGlobal('document', dom.window.document);
  expect(dom.window.document.compatMode).toBe('CSS1Compat');
  return dom;
}
function advertisingFrame() {
  return '<iframe title="Advertisement" src="https://imasdk.googleapis.com/js/core/bridge.html"></iframe>';
}

describe('Advertising frame ownership', () => {
  it('excludes a dedicated advertising SDK frame without relying on the title alone', () => {
    const dom = page(advertisingFrame());
    expect(isExcluded(dom.window, dom.window.document.querySelector('iframe'), constants)).toBe(true);
    expect(isExcluded(dom.window, dom.window.document.querySelector('article'), constants)).toBe(false);
  });

  it.each([
    '<h2>Advertisement</h2><p>An advertisement can change attention without changing the measured result.</p>',
    '<section class="AdvertisementResearch"><h2>Advertisement</h2><p>The report distinguishes advertising from its effects.</p></section>',
    '<div><span class="label">Advertisement</span></div>'
  ])('retains authored headings/prose and labels outside an advertising frame: %s', html => {
    const dom = page(html);
    for (const element of dom.window.document.querySelectorAll('h2,p,span')) expect(isExcluded(dom.window, element, constants)).toBe(false);
  });

  it('preserves literal code even when it demonstrates classed ad-label markup', () => {
    const dom = page('<pre><code>&lt;iframe title="Advertisement" src="https://imasdk.googleapis.com/js/core/bridge.html"&gt;&lt;/iframe&gt;</code></pre><p>The example describes the markup without displaying an advertising control.</p>');
    for (const element of dom.window.document.querySelectorAll('pre,code,span,p')) expect(isExcluded(dom.window, element, constants)).toBe(false);
  });

  it.each([
    'https://example.test/advertisement-history',
    'https://imasdk.googleapis.com.example.test/frame',
    'https://example.test/frame?next=https://imasdk.googleapis.com/',
    'https://example.test/frame#imasdk.googleapis.com'
  ])('retains independent embedded content despite an advertising title or URL spelling: %s', src => {
    const dom = page(`<iframe title="Advertisement" src="${src}"></iframe>`);
    expect(isExcluded(dom.window, dom.window.document.querySelector('iframe'), constants)).toBe(false);
  });

  it.each([false, true])('runs the actual serialized extractor with automatic=%s and preserves body order without control labels', async automatic => {
    const first = 'The first observation establishes the baseline for this independent field report. The observers recorded the direction of each response before comparing their notes. A second reader checked the annotations against the original measurements. Each account retained its context and the conditions under which the result was obtained. The team separated the field notes from the presentation controls displayed alongside the account. This introductory discussion provides the reader with enough information to interpret the following comparison without relying on the surrounding interface.';
    const last = 'The final observation completes the account of the measured field response.';
    const dom = page(`<p>${first}</p>${advertisingFrame()}<h2>Advertisement</h2><p>An advertisement can change attention without changing the measured result.</p><pre><code>const label = "Advertisement";</code></pre><p>${last}</p>`);
    const before = dom.window.document.body.innerHTML;
    dom.window.console.log = () => {};
    dom.window.eval(serialized.replace('export async function', 'async function') + '\nwindow.extract = extractAutomaticallyInlined;');
    const result = automatic
      ? await dom.window.extract(dom.window.location.href, false)
      : await dom.window.extract(dom.window.location.href, false, { content: 'article', title: 'h1' });
    const paragraphs = result.content.filter(item => item.type === 'paragraph').map(item => (item.html ?? item.text).replace(/<[^>]*>/g, '').trim());
    expect(paragraphs).toEqual([first, 'An advertisement can change attention without changing the measured result.', last]);
    expect(result.content.filter(item => item.type === 'heading' && item.text === 'Advertisement')).toHaveLength(1);
    expect(JSON.stringify(result.content)).toContain('const label');
    expect(dom.window.document.body.innerHTML).toBe(before);
  });

  it.each([false, true])('does not interpret CSS utility arguments as region names with automatic=%s', async automatic => {
    const first = 'The opening describes how observers classified each result. Every record preserved its measurement and the conditions under which the measurement was recorded. The comparison uses a separate reading from the same instrument. Each follow-up reading adds an independent check of the observed response. The recorded temperature and the location of the sensor are available for every observation. The following section compares the readings from separately calibrated sensors under the same conditions.';
    const last = 'The closing observation records the same measurement again.';
    const dom = page('<div id="reading" class="[--spacing:var(--banner-ad-size)]">' +
      '<p class="max-w-[var(--sidebar-gap)]">' + first + '</p>' +
      '<div class="advertisement"><p>Unrelated campaign offer.</p></div>' +
      '<div class="max-w-[var(--player-gap)]">' + last + '</div></div>');
    dom.window.console.log = () => {};
    const run = dom.window.eval(serialized.replace('export async function', 'async function') + '\nextractAutomaticallyInlined;');
    const result = await run(dom.window.location.href, false, automatic ? null : { content: '#reading', title: 'h1' });
    const prose = result.content.filter(item => item.type === 'paragraph').map(item => item.text);
    expect(prose).toEqual([first, last]);
  });

  it('retains the article inside a reading landmark that also owns an interface hook', async () => {
    const text = 'This observation belongs to the article and is visible during normal reading.';
    const dom = page('<p>' + text + '</p><div class="modal"><p>Layout modal label.</p></div>' +
      '<dialog open><p>Native dialog label.</p></dialog>');
    const document = dom.window.document;
    document.title = 'Field observations';
    const article = document.querySelector('article');
    const main = document.createElement('main');
    main.className = 'js-modal-enhancement reading-page';
    article.before(main);
    main.append(article);
    // The headline also belongs to the page when its article body is laid out separately.
    main.before(article.querySelector('h1'));
    dom.window.console.log = () => {};
    const run = dom.window.eval(serialized.replace('export async function', 'async function') + '\nextractAutomaticallyInlined;');
    const result = await run(dom.window.location.href, false, { content: 'article', title: 'h1' });
    expect(result.content.filter(item => item.type === 'paragraph').map(item => item.text)).toEqual([text]);
  });
});
const readingProse = [
  'The morning survey recorded the first reading before the workshop opened. Two people independently checked the instrument calibration.',
  'The afternoon measurement followed the same route under similar conditions. The team captured a second set of notes from the location.',
  'The final inspection compared the readings and checked the paper records. A third person reviewed the recorded measurements.',
  'The report includes a separate account of the sample preparation and the measures taken to keep the observations consistent.'
];

function publicationLayout(className, placement, extra = '') {
  const dom = page('');
  const { document, HTMLElement } = dom.window;
  document.title = 'Field observations';
  const article = document.querySelector('article');
  const content = readingProse.map(text => '<p>' + text + '</p>').join('');
  const main = document.createElement('main');
  article.before(main);
  main.append(article);
  if (placement === 'article') {
    article.className = className;
    main.prepend(article.querySelector('h1'));
    article.insertAdjacentHTML('beforeend', content + extra);
  } else if (placement === 'landmark wrapper') {
    const region = document.createElement('div');
    region.className = className;
    article.before(region);
    region.append(article);
    article.insertAdjacentHTML('beforeend', content + extra);
  } else {
    article.insertAdjacentHTML('beforeend', '<div class="' + className + '">' + content + '</div>' + extra);
  }
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, top: 0, left: 0, right: 700, bottom: 500, width: 700, height: 500, toJSON() {}
  });
  dom.window.console.log = () => {};
  return dom;
}

async function readPublicationBlocks(dom, selection = null) {
  const extract = dom.window.eval(serialized.replace('export async function', 'async function') + '\nextractAutomaticallyInlined;');
  const result = await extract(dom.window.location.href, false, selection);
  return result.content;
}

async function readPublication(dom, selection = null) {
  return (await readPublicationBlocks(dom, selection)).filter(block => block.type === 'paragraph').map(block => block.text);
}

describe('Publication body with compound interface labels', () => {
  it.each([
    ['content has-share-toolbar', 'body'],
    ['report-content js-toc-content', 'body'],
    ['publication byline-editor-jones', 'article'],
    ['publication--with-sidebar', 'landmark wrapper'],
    ['subscribe-article-content', 'body']
  ])('reads dominant publication prose in %s (%s) while excluding independent panels', async (name, placement) => {
    const controls = '<aside class="sidebar"><p>Secondary sidebar notes must stay out of the report.</p></aside>' +
      '<nav id="toc"><a href="#section">Publisher navigation</a></nav>' +
      '<div class="share-toolbar"><button>Share on the publisher website</button></div>' +
      '<div class="newsletter"><form><label>Mailing list <input type="email"></label><button>Subscribe</button></form></div>';
    const dom = publicationLayout(name, placement, controls);
    expect(await readPublication(dom)).toEqual(readingProse);
  });

  it('preserves the same body when explicitly selected inside its landmark', async () => {
    const dom = publicationLayout('report-content js-toc-content', 'body');
    expect(await readPublication(dom, { content: '.report-content', title: 'h1' })).toEqual(readingProse);
  });

  it('keeps a small compound-named sharing panel outside article prose', () => {
    const dom = publicationLayout('content', 'body', '<div class="related-share-content">' +
      '<p>A public link to the sharing area is shown next to the reading material, outside the publication.</p></div>');
    const region = dom.window.document.querySelector('.related-share-content');
    const root = dom.window.document.querySelector('article');
    expect(isExcluded(dom.window, region, constants, [root])).toBe(true);
    expect(isExcluded(dom.window, region.firstElementChild, constants, [root])).toBe(true);
  });

  it.each(['modal', 'hidden subsection', 'clipped wrapper', 'interactive access panel'])('does not admit prose in an inaccessible %s', gate => {
    const dom = publicationLayout('subscribe-article-content', 'body');
    const { document } = dom.window;
    const region = document.querySelector('.subscribe-article-content');
    const article = region.closest('article');
    if (gate === 'modal') {
      article.insertAdjacentHTML('afterend', '<div class="paywall-modal"><button>Subscribe to continue</button></div>');
    } else if (gate === 'hidden subsection') {
      region.lastElementChild.setAttribute('hidden', '');
    } else if (gate === 'clipped wrapper') {
      region.style.overflowY = 'hidden';
      Object.defineProperty(region, 'getBoundingClientRect', { value: () => ({ width: 700, height: 220, top: 0, bottom: 220 }) });
    } else {
      region.insertAdjacentHTML('beforeend', '<form><button>Buy access</button></form>');
    }
    expect(isExcluded(dom.window, region, constants, [article])).toBe(true);
    expect(isExcluded(dom.window, region.firstElementChild, constants, [article])).toBe(true);
  });
});
const localizedAppeals = [
  '<section id="campaign"><h2>Support public reporting</h2><p>独立報道のため、 読者の協力をお願いします。</p>' +
    '<div><a href="https://example.test/civicrm/contribute/transact?reset=1&amp;id=12">前往捐款</a></div></section>',
  '<section id="campaign"><p>Warto wspierać badania.</p><p>Zachęcamy do wspierania naszej redakcji.</p>' +
    '<div><a href="/wspieraj-darowizne/">Przekaż darowiznę</a></div></section>'
];

describe('Compact publisher donation panels', () => {
  it.each(localizedAppeals)('omits a localized compact solicitation with a donation action', async appeal => {
    const dom = publicationLayout('reading', 'body', appeal);
    expect(await readPublication(dom)).toEqual(readingProse);
  });

  it('preserves a donation example explicitly referenced by the publication index', async () => {
    const dom = publicationLayout('reading', 'body',
      '<nav role="doc-toc"><a href="#campaign">Support public reporting</a></nav>' + localizedAppeals[0]);
    const prose = await readPublication(dom);
    expect(prose).toContain('独立報道のため、 読者の協力をお願いします。');
    expect(prose.slice(0, readingProse.length)).toEqual(readingProse);
  });

  it('preserves the same reading-section labels when their link has a different purpose', async () => {
    const dom = publicationLayout('reading', 'body',
      localizedAppeals[0].replace('/civicrm/contribute/transact', '/references/reading'));
    expect(await readPublication(dom)).toContain('独立報道のため、 読者の協力をお願いします。');
  });
});

describe('Captioned photo widgets in article prose', () => {
  const widget = (name, photo, caption) => '<div class="' + name + '">' + photo +
    '<div class="media-caption"><p>' + caption + '</p></div></div>';
  const photo = '<div><picture><source srcset="/report.webp"><img src="/report.jpg" width="780" height="500" alt="The field team"></picture></div>';
  const caption = 'The field team checks the survey markers on the river bank.';
  const readingImage = widget('media-widget', photo, caption);

  it('keeps a photo and the associated caption inside a plain wrapper', async () => {
    const blocks = await readPublicationBlocks(publicationLayout('reading', 'body', readingImage));
    expect(blocks.filter(block => block.type === 'image')).toEqual([
      expect.objectContaining({ src: expect.stringMatching(/\/report\.(?:webp|jpg)$/), caption: '<p>' + caption + '</p>' }),
    ]);
    expect(blocks.filter(block => block.type === 'paragraph').map(block => block.text)).toEqual(readingProse);
  });

  it('keeps identical media shapes out when they are ads, linked cards or hidden widgets', async () => {
    const linkedCard = widget('media-widget', '<a href="/more-stories">' + photo + '</a>', 'Discover a related publication');
    const advertisement = widget('advertisement media-widget', photo, 'Sponsored placement');
    const hidden = widget('media-widget', photo, 'Image in an unavailable section').replace('<div class="media-widget">', '<div class="media-widget" hidden>');
    const blocks = await readPublicationBlocks(publicationLayout('reading', 'body', linkedCard + advertisement + hidden));
    expect(blocks.map(block => block.type)).not.toContain('image');
    expect(blocks.filter(block => block.type === 'paragraph').map(block => block.text)).toEqual(readingProse);
  });
});
