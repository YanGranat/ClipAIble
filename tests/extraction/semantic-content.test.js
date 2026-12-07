import { afterEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { mergeChunkContent } from '../../scripts/extraction/html-utils.js';
import { CONSTANTS } from '../../scripts/extraction/extractor/constants.js';
import { isExcluded, isIcon } from '../../scripts/extraction/extractor/filters.js';
import { isDecorativeImage, isTrackingPixel, extractBestImageUrl, matchesMetadataImage } from '../../scripts/extraction/extractor/images.js';
import { extractStandfirst } from '../../scripts/extraction/extractor/standfirst.js';
import { findMainContent } from '../../scripts/extraction/extractor/discover.js';
import { runExtraction } from '../../scripts/extraction/extractor/index.js';
import * as loading from '../../scripts/extraction/extractor/spa.js';
import { collectCandidateElements, parseElements, handleTable } from '../../scripts/extraction/extractor/parse.js';

const windows = [];
const constants = { ...CONSTANTS, NAV_PATTERNS_CONTAINS: CONSTANTS.NAVIGATION_PATTERNS_CONTAINS, NAV_PATTERNS_STARTS_WITH: CONSTANTS.NAVIGATION_PATTERNS_STARTS_WITH };
function page(markup) {
  const dom = new JSDOM(`<article>${markup}</article>`, { url: 'https://example.test/studies/one' });
  windows.push(dom.window);
  vi.stubGlobal('document', dom.window.document);
  vi.stubGlobal('Node', dom.window.Node);
  return dom.window;
}
function extract(markup) {
  const win = page(markup);
  const state = { processedImages: new Set(), addedHeadings: new Set(), addedParagraphs: new Set(), mainTitleText: '', standfirstElement: null, standfirstText: null, debugInfo: null };
  const root = win.document.querySelector('article');
  return parseElements(win, collectCandidateElements(root, win), state, constants, win.location.href);
}
function unwrappedPage(markup, title) {
  const win = page(markup);
  const wrapper = win.document.querySelector('article');
  wrapper.replaceWith(...wrapper.childNodes);
  win.document.title = title;
  vi.stubGlobal('window', win);
  vi.spyOn(loading, 'waitForContentLoad').mockResolvedValue();
  return win;
}
afterEach(() => {
  for (const win of windows.splice(0)) win.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Semantic article content', () => {
  it('keeps authored text when a layout wrapper names several included components', async () => {
    unwrappedPage(`<main><div class="social-share-container related-links-container article-text-container"><h1>Field report</h1>
      <p>The measured water level increased steadily during the second week of the winter survey.</p>
      <p>The team returned to the three elevated gauges and verified each independent measurement.</p>
      <p>Each additional observation records a careful comparison with the baseline reference.</p>
      <p>The original map explains how all of the observers selected the final field locations.</p>
      <div class="related"><p>More unrelated stories from the publisher's archive.</p></div>
      </div></main>`, 'Field report');

    const result = await runExtraction('https://example.test/studies/one');
    const text = result.content.map(item => item.text).join(' ');
    expect(text).toContain('measured water level');
    expect(text).toContain('final field locations');
    expect(text).not.toContain('More unrelated stories');
  });

  it('recognizes linked site branding and keeps the same image in an authored figure', () => {
    const win = unwrappedPage(`<header><a href="/en/home" class="site__logo"><picture>
      <img src="/marks/current.svg" alt="Research Institute Logo" width="220" height="44"></picture></a></header>
      <article><figure><a href="/en/home"><img src="/marks/current.svg" alt="Research Institute Logo" width="220" height="44"></a>
      <figcaption>The original mark as it appeared in the annual report.</figcaption></figure></article>`, 'Annual report');
    const [branding, illustration] = win.document.querySelectorAll('img');
    expect(isDecorativeImage(win, branding, [])).toBe(true);
    expect(isDecorativeImage(win, illustration, [])).toBe(false);
  });

  it('finds independently authored chapters in a document with a different browser title', async () => {
    const letters = 'abcdefghij'.split('').map(letter => `<a href="/catalogue#${letter}">${letter.toUpperCase()}</a>`).join(' | ');
    unwrappedPage(`<table><tr><td>${'Database archive navigation controls. '.repeat(5)}${letters}</td></tr></table>
      <h1>Report on mountain streams</h1><h2>Measurements</h2>
      <p>The reference instruments measured surface water at different times after the preceding season.</p>
      <p>The morning reference observations preceded all four experimental trials performed at the site.</p>
      <h2>Conclusions</h2><p>Independent observations at the remaining stations confirm the calibration.</p>
      <p>The body specifically refers readers to the <a href="/catalogue#a">first chapter of the separate index</a> for the raw measurements.</p>
      <p>The final survey adds useful context to the previous seasonal observations recorded in the valley.</p>
      <p>${letters}</p>`, 'Historic catalogue');

    const result = await runExtraction('https://example.test/studies/one');
    const text = result.content.map(item => item.text).join(' ');
    expect(text).toContain('reference instruments');
    expect(text).toContain('final survey');
    expect(text).toContain('first chapter of the separate index');
    expect(text).not.toContain('Database archive navigation controls');
    expect(text).not.toContain('A | B');
    expect(result.content.some(item => item.type === 'table')).toBe(false);
  });

  it('preserves independent appendix prose in a wrapper containing repeated index links', async () => {
    const links = 'abcdefghij'.split('').map(letter =>
      '<a href="/catalogue#' + letter + '">' + letter.toUpperCase() + '</a>').join(' | ');
    const protectedText = 'The final appendix documents a separate measurement made after the main survey.';
    const win = unwrappedPage('<table><tr><td>' + links + '</td></tr></table>' +
      '<h1>Field report</h1><h2>Methods</h2>' +
      '<p>The research team recorded the reference amplitude after the equipment had stabilized.</p>' +
      '<p>Two observers independently compared their notebooks before plotting the measured waveform.</p>' +
      '<h2>Conclusions</h2><p>The final comparison used a separate reference recorded before the survey.</p>' +
      '<p>The results aligned with the reference samples selected in the first phase of the survey.</p>' +
      '<div id="appendix"><p>' + protectedText + '</p>' + links + '</div>', 'Field report');
    const result = await runExtraction(win.location.href);
    const text = result.content.map(item => item.text).join(' ');
    expect(text).toContain(protectedText);
    expect(text).toContain('independently compared their notebooks');
    expect(result.content.some(item => item.type === 'table')).toBe(false);
  });

  it('keeps a flat reference document with separately anchored entries and no main heading', async () => {
    const sections = ['Vibration', 'Resonance', 'Attenuation'].map(topic =>
      `<h3 id="${topic.toLowerCase()}">${topic}</h3>` +
      `<p>${topic} is measured after the instruments have been calibrated against the previous baseline.</p>` +
      `<p>A second ${topic.toLowerCase()} measurement provides an independent check on the recorded value.</p>`).join('');
    const win = unwrappedPage('<nav><p>Publication index links</p></nav>' +
      '<p>The reference describes how to handle the equipment during a field survey.</p>' + sections +
      '<div><p>A separate note documents which equipment is available in the laboratory.</p></div>', 'Instrument reference');
    const result = await runExtraction(win.location.href);
    const text = result.content.map(item => item.text).join(' ');
    expect(text).toContain('handle the equipment');
    expect(text).toContain('second attenuation measurement');
    expect(text).not.toContain('Publication index links');
  });

  it('keeps prose and a figure around a newsletter signup in a non-semantic article wrapper', async () => {
    const before = 'The researchers compared the original readings with the measurements from an independent observation station.';
    const after = 'The final observation records the effect of calibration on the spread of values across the entire series.';
    const win = unwrappedPage('<div class="header"><div>Independent measurements</div></div><div class="post-content">' +
      `<p>${before}</p><form><p>Subscribe to our newsletter</p><input type="email"><button>Subscribe</button></form>` +
      '<figure><img src="/figure.png" width="640" height="420" alt="Recorded measurements">' +
      `<figcaption>Comparison with the baseline.</figcaption></figure><p>${after}</p></div>`, 'Independent measurements');
    const result = await runExtraction(win.location.href);
    expect(result.content.filter(item => item.type === 'paragraph').map(item => item.text)).toEqual([before, after]);
    expect(result.content.find(item => item.type === 'image')?.caption).toBe('Comparison with the baseline.');
  });

  it('selects the strongest article instead of the first qualifying teaser', () => {
    const win = page(`<article id="teaser"><p>${'A short overview introduces another story. '.repeat(16)}</p></article><article id="body">${Array.from({ length: 12 }, (_, i) => `<p>Observation ${i} explains the method and the measured response in sufficient detail. ${'The independent analysis includes repeated samples and explicit controls. '.repeat(4)}</p>`).join('')}</article>`);
    const container = win.document.querySelector('article');
    container.replaceWith(...container.childNodes);
    expect(findMainContent(win, win.document, element => isExcluded(win, element, constants), null, () => {}).id).toBe('body');
  });

  it('joins a split article by publication identity while omitting other article cards', async () => {
    const paragraphs = [
      'The field team adjusted its survey route to reach the observation point at the agreed time. Each observer carried an independent recording device.',
      'The recording instruments registered separate readings at the beginning and end of the inspection. The results were reviewed against the working log.',
      'The observers verified the reference value with the equipment from the previous inspection. Weather and visibility were similar at both observation times.',
      'The concluding observation was carried out by two independent observers working at adjacent locations. Their records were combined after leaving the field.'
    ];
    const prose = paragraphs.map(text => `<p>${text}</p>`).join('');
    const win = unwrappedPage('<section><div class="widget"><article class="post-8402"><div class="widget__body">' +
      '<h1 class="widget__headline">Field survey</h1><p>A record of the summer inspection.</p></div></article></div>' +
      '<div class="article-body-and-tags"><div class="widget"><article class="post-8402"><div class="widget__body"><div>' +
      prose + '<div><div class="stories-headline">Articles from our site</div><ul>' +
      '<li><a href="/other/1">Browse unrelated study</a></li><li><a href="/other/2">Discover another report</a></li></ul></div>' +
      '</div></div></article></div><div class="tags"><p>Publication topic navigation</p></div></div>' +
      '<div class="widget"><article class="post-8402"><p>The publication author contributes to three other newsletters.</p></article></div>' +
      '<aside class="related"><article class="post-9913"><h2>Another report</h2>' + prose + '</article></aside></section>', 'Field survey');
    const result = await runExtraction(win.location.href);
    const text = result.content.map(item => item.text).join(' ');
    expect(text).toContain(paragraphs[0]);
    expect(text).toContain(paragraphs.at(-1));
    expect(text.split(paragraphs[0])).toHaveLength(2);
    expect(text).not.toMatch(/Another report|other newsletters|Publication topic navigation|Articles from our site|Browse unrelated study/i);
  });

  it('recovers the declared cover from a separate article header without replacing the body figures', async () => {
    const first = 'The scientific observations started before sunrise, when the surface of the lake was calm.';
    const last = 'The reference measurements taken the following week confirmed the main observation from the equipment.';
    const win = unwrappedPage('<header><h1>Lake observations</h1><picture>' +
      '<img src="/images/report/field/cover.jpg?id=16&width=1200" alt="Observatory at sunrise"></picture></header>' +
      '<main><div class="article-body"><p>' + (first + ' ').repeat(5) + '</p>' +
      '<figure><img src="/images/plot.png" alt="Recorded data"><figcaption>Measurements over time.</figcaption></figure>' +
      '<p>' + (last + ' ').repeat(4) + '</p></div></main>', 'Lake observations');
    const meta = win.document.createElement('meta');
    meta.setAttribute('property', 'og:image');
    meta.content = '/images/report/field/cover.jpg?id=16&width=600';
    win.document.head.append(meta);
    for (const image of win.document.images) image.getBoundingClientRect = () => ({ width: 640, height: 420 });
    const result = await runExtraction(win.location.href);
    expect(result.content.filter(item => item.type === 'image').map(item => [item.alt, item.isFeatured])).toEqual([
      ['Observatory at sunrise', true], ['Recorded data', undefined]
    ]);
    expect(matchesMetadataImage('/images/report/field/cover.jpg?id=17&width=1200', meta.content, win.location.href)).toBe(false);
  });

  it('selects the document scope when its contents link to independently wrapped chapters', () => {
    const win = page(`<h1>Field Manual</h1>
      <nav role="doc-toc"><a href="#setup">Setup</a><a href="#sampling">Sampling</a><a href="#closure">Closure</a></nav>
      <div><section id="setup"><h2>Setup</h2><p>The initial procedure establishes the calibration.</p></section></div>
      <div><section id="sampling"><h2>Sampling</h2><p>${'The equipment collects a new measurement. '.repeat(15)}</p></section></div>
      <div><section id="closure"><h2>Closure</h2><p>The final procedure records the coordinates.</p></section></div>
      <footer><p>Publisher links</p></footer>`);
    win.document.title = 'Technical Reports: Field Manual';
    const container = win.document.querySelector('article');
    container.replaceWith(...container.childNodes);
    win.document.body.className = 'toc-sidebar';

    expect(findMainContent(win, win.document, element => isExcluded(win, element, constants))).toBe(win.document.body);
  });

  it('uses authored chapter links when headings and prose are flat siblings', () => {
    const win = page(`<h1>Workshop Notes</h1>
      <ol class="toc"><li><a href="#tools">Tools</a></li><li><a href="#records">Records</a></li></ol>
      <h2 id="tools">Tools</h2><p>Set the baseline with a calibrated meter.</p>
      <h2 id="records">Records</h2><p>Copy the final reading into the separate log.</p>
      <div><p>${'A separate note adds an observation about the terminal. '.repeat(12)}</p></div>`);
    win.document.title = 'Workshop Notes and Guidelines';
    const container = win.document.querySelector('article');
    container.replaceWith(...container.childNodes);

    expect(findMainContent(win, win.document, element => isExcluded(win, element, constants))).toBe(win.document.body);
  });

  it.each(['<div id="TOC"><ul>', '<div><ul class="TOC">'])(
    'keeps the entire unwrapped document identified by %s', async contentsStart => {
      const win = unwrappedPage(`<h1>Field Survey. Prepared by the survey team.</h1>
        ${contentsStart}<li><a href="#origin">Origin</a></li><li><a href="#appendix">Appendix</a></li></ul></div>
        <h1 id="origin">Origin</h1><h2>Preparation</h2><p>The first survey marker identifies the origin of the reference grid.</p>
        <p>The staff noted whether the horizon was visible before recording a reading.</p>
        <p>Two survey staff independently inspected the area and noted where cloud cover and uneven ground affected their measurements.</p>
        <p>Before taking another reading, they returned to the first marker, compared their notebooks, and checked the direction of the grid.</p>
        <p>They compared a second reading with the original baseline because the initial reading was taken at the limit of their equipment.</p>
        <div><pre><code>${'measureGridPoint();\n'.repeat(50)}</code></pre></div>
        <h1 id="appendix">Appendix</h1><p>The last marker was reserved for an independent measurement.</p>
        <footer><p>Publisher controls and recommendations belong outside the document.</p></footer>`, 'Field Survey | Scientific Archive');
      const result = await runExtraction(win.location.href);
      const paragraphs = result.content.filter(item => item.type === 'paragraph').map(item => item.text);
      expect(result.error).toBeUndefined();
      expect(paragraphs).toContain('The first survey marker identifies the origin of the reference grid.');
      expect(paragraphs.at(-1)).toBe('The last marker was reserved for an independent measurement.');
      expect(result.content.some(item => item.type === 'code')).toBe(true);
      expect(result.content.some(item => item.id === 'appendix' || item.sourceFragmentIds?.includes('appendix'))).toBe(true);
    });

  it('uses named chapter destinations with a punctuated document headline', async () => {
    const win = unwrappedPage(`<div><h1>Field. Survey</h1></div>
      <p class="toc"><a href="#origin">Origin</a>, <a href="#appendix">Appendix</a>.</p>
      <h2><a name="origin"></a>Origin</h2><p>The first measurement established an initial baseline.</p>
      <div><pre><code>${'readMeasurement();\n'.repeat(50)}</code></pre></div>
      <h2><a name="appendix"></a>Appendix</h2><p>Additional data appear at the end of the record.</p>`, 'Field Survey | Scientific Archive');
    expect(findMainContent(win, win.document, element => isExcluded(win, element, constants))).toBe(win.document.body);
    const result = await runExtraction(win.location.href);
    expect(result.error).toBeUndefined();
    expect(result.content.filter(item => item.type === 'paragraph').map(item => item.text)).toEqual([
      'The first measurement established an initial baseline.', 'Additional data appear at the end of the record.'
    ]);
    expect(result.content.some(item => item.id === 'appendix' || item.sourceFragmentIds?.includes('appendix'))).toBe(true);
  });

  it('uses the declared reading language rather than the page shell language', async () => {
    const win = unwrappedPage(`<article lang="zh-Hant"><h1>Field Survey</h1><p>這是一篇介紹測量方法的文章。</p></article>`, 'Field Survey');
    win.document.documentElement.lang = 'en';
    expect((await runExtraction(win.location.href)).detectedLanguage).toBe('zh-Hant');
  });

  it('reads an independent newsletter edition with a masthead outside its body', async () => {
    const win = unwrappedPage(`<div><h1>Field Survey</h1><p>Published by the regional research group.</p></div>
      <a href="/edit" aria-label="Edit issue"> </a><div class="main newsletter">
      <section><h2>Observations</h2><p>The field team recorded two separate measurements to account for changing visibility.</p>
      <p>You can subscribe to future issues of this newsletter and find the original records from this edition.</p></section>
      <section><h2>Comparison</h2><p>The second survey used the same reference points and narrower measurement intervals.</p>
      <p>The final comparison supports the equipment ratings from the independent inspection.</p></section>
      <div class="newsletter"><form><label>Sign up to our newsletter<input type="email"></label><button>Subscribe</button></form></div></div>`, 'Field Survey');
    const result = await runExtraction(win.location.href);
    expect(result.content.map(item => item.text).join(' ')).toContain('The field team recorded two separate measurements');
    expect(result.content.map(item => item.text).join(' ')).toContain('The final comparison supports the equipment ratings');
    expect(result.content.map(item => item.text).join(' ')).not.toContain('Sign up to our newsletter');
  });

  it('does not choose an adjacent signup panel by its newsletter class and heading', async () => {
    const win = unwrappedPage(`<h1>Field Survey</h1><div class="main newsletter">
      <section><h2>Register</h2><p>Subscribe to our newsletter to receive announcements from the publishing team.</p>
      <p>Plans are available in several regions with delivery options for individual subscribers.</p>
      <form><input type="email"><button>Subscribe</button></form></section>
      <section><h2>Membership</h2><p>The membership includes a digest with the most recent subscription offers and announcements.</p>
      <p>Applications for membership can be completed after choosing the frequency of published issues.</p></section></div>
      <div class="entry-content"><p>The field report contains the original account of the inspection across both locations.</p>
      <p>The team repeated the observations on the following morning under independent supervision.</p></div>`, 'Field Survey');
    const result = await runExtraction(win.location.href);
    expect(result.content.map(item => item.text).join(' ')).toContain('original account of the inspection');
    expect(result.content.map(item => item.text).join(' ')).not.toContain('delivery options for individual subscribers');
  });

  it('keeps adjacent chapter titles and independently wrapped prose with no contents panel', async () => {
    const initial = 'The field crew arrived early and used the original compass to establish an independent baseline.';
    const method = 'Measurements in a separate lane were marked in a notebook before transfer to the main register.';
    const closing = 'The final record associates these observations with the reference marker on the northern slope.';
    const win = unwrappedPage(`<div><h1>Field Survey</h1></div><p>${initial}</p>
      <div><h2 id="method">Method</h2></div><div><p>${method}</p>
      <p>Each measurement was taken after the equipment had acclimated to the temperature and wind.</p></div>
      <div><h2 id="conclusion">Conclusion</h2></div><div><p>${closing}</p>
      <p>The original record and independent controls provide enough information to repeat the measurements.</p></div>
      <footer><p>Download our unrelated promotional materials.</p></footer>`, 'Field Survey');
    const result = await runExtraction(win.location.href);
    const paragraphs = result.content.filter(item => item.type === 'paragraph').map(item => item.text);
    expect(result.error).toBeUndefined();
    expect(paragraphs).toEqual([initial, method,
      'Each measurement was taken after the equipment had acclimated to the temperature and wind.', closing,
      'The original record and independent controls provide enough information to repeat the measurements.']);
  });

  it('keeps externally linked recommendations out of document scope', () => {
    const win = unwrappedPage(`<div><h1>Field Survey</h1></div>
      <div><h2><a href="/publications/one">Other work</a></h2></div>
      <div><p>${'This summary describes an unrelated publication in separate field offices. '.repeat(3)}</p>
      <p>${'The same publication has a distinct editor and observes a separate location. '.repeat(3)}</p></div>
      <div><h2><a href="/publications/two">More work</a></h2></div>
      <div><p>${'This summary introduces another article in a separate project with different equipment. '.repeat(3)}</p>
      <p>${'The study is compared with other publications that use different tools and methods. '.repeat(3)}</p></div>
      <div class="entry-content"><p>Only the current reading belongs to the current document.</p>
      <p>The selected reading has independent observations and a published measurement.</p></div>`, 'Field Survey');
    expect(findMainContent(win, win.document, element => isExcluded(win, element, constants))).toBe(win.document.querySelector('.entry-content'));
  });

  it('distinguishes a listed chapter heading from an unrelated panel with a similar name', () => {
    const win = page('<nav role="doc-toc"><a href="#widgets">Widgets</a></nav><h4 id="widgets">4. Widgets</h4><p>Each component has an independent control.</p><aside><h4 id="promo">Sponsored equipment</h4></aside>');
    const root = win.document.querySelector('article');

    expect(isExcluded(win, win.document.getElementById('widgets'), constants, [root])).toBe(false);
    expect(isExcluded(win, win.document.getElementById('promo'), constants, [root])).toBe(true);
  });

  it('keeps an ordinary navigation widget from widening the chosen reading scope', () => {
    const win = page(`<h1>Project Library</h1>
      <nav class="toc"><a href="#current">Current</a><a href="/archive#other">Archived</a></nav>
      <section id="current" class="article-body"><h2>Current release</h2><p>${'This part explains the procedure in detail. '.repeat(10)}</p></section>
      <section id="other"><h2>Unrelated resources</h2><p>Links for other projects are kept in a separate listing.</p></section>`);
    win.document.title = 'Project Library';
    const container = win.document.querySelector('article');
    container.replaceWith(...container.childNodes);

    expect(findMainContent(win, win.document, element => isExcluded(win, element, constants))?.id).toBe('current');
  });
  it('retains structural blocks and headings belonging to different sections', () => {
    const content = [
      { type: 'heading', text: 'Parameters', level: 2 },
      { type: 'paragraph', text: 'The first experiment uses a narrow range.' },
      { type: 'table', headers: ['Depth', 'Temperature'], rows: [['2', '18']] },
      { type: 'separator' },
      { type: 'infobox_start' },
      { type: 'heading', text: 'Parameters', level: 2 },
      { type: 'paragraph', text: 'The second experiment uses a wider range.' },
      { type: 'infobox_end' }
    ];
    expect(mergeChunkContent([content], [''])).toEqual(content);
  });

  it.each(['pre', 'blockquote', 'ul'])('preserves navigation words inside %s content', tag => {
    const text = 'Read more records from the database, then sign up another observer and compare the next: measurement. '.repeat(4);
    const win = page(`<${tag}>${tag === 'ul' ? `<li>${text}</li>` : text}</${tag}>`);
    expect(isExcluded(win, win.document.querySelector(tag), constants)).toBe(false);
  });

  it.each(['comments', 'related-stories'])('inherits a %s exclusion from an ancestor', className => {
    const win = page(`<section class="${className}"><p>A long reader response belongs to the surrounding panel.</p></section>`);
    expect(isExcluded(win, win.document.querySelector('p'), constants)).toBe(true);
  });

  it('excludes footer descendants but keeps text waiting for a fade animation', () => {
    const win = page('<footer><p>Footer navigation for the publication.</p></footer><p class="fade" style="opacity:0">A real observation is temporarily transparent during the page transition.</p>');
    expect(isExcluded(win, win.document.querySelector('footer p'), constants)).toBe(true);
    expect(isExcluded(win, win.document.querySelector('.fade'), constants)).toBe(false);
  });

  it('does not interpret ordinary class-name substrings as icons', () => {
    const win = page('<p><span class="lexicon">Scientific vocabulary</span> helps describe the results.</p>');
    expect(isIcon(win.document.querySelector('span'))).toBe(false);
  });

  it.each(['/sites/default/files/clear-water.png', '/user/brand-study/pixel-art.png'])('keeps a full-size source illustration at %s', src => {
    const win = page(`<img src="${src}" width="640" height="480" alt="Measurements across the sample">`);
    const img = win.document.querySelector('img');
    expect(isDecorativeImage(win, img, constants.LOGO_PATTERNS)).toBe(false);
    expect(isTrackingPixel(win, img)).toBe(false);
  });

  it('prefers a deferred source over a transparent loading pixel', () => {
    const win = page('<img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" data-src="/sample.png" width="640" height="480">');
    expect(extractBestImageUrl(win.document.querySelector('img'))).toBe('/sample.png');
  });

  it('uses a full deferred source when a preview URL is already present', () => {
    const win = page('<img src="/preview.jpg" data-src="/full.png" width="640" height="480">');
    expect(extractBestImageUrl(win.document.querySelector('img'))).toBe('/full.png');
  });

  it.each([
    'Precise measurements reveal the effect of seasonal changes in the surrounding water.',
    'Измерения показывают, как меняются свойства воды в течение всего исследуемого периода.',
    'Messungen zeigen, wie sich die Eigenschaften des Wassers während des gesamten Versuchs verändern.'
  ])('keeps an unmarked opening paragraph in the article body', text => {
    const win = page(`<p>${text}</p>`);
    expect(extractStandfirst(win.document.querySelector('article'))).toEqual({ text: null, element: null });
  });

  it('keeps the body after a middle section named Notes and repeated headings', () => {
    const content = extract('<h2>Parameters</h2><p>The first procedure measures temperature.</p><h2>Notes</h2><p>The observations require careful interpretation.</p><h2>Parameters</h2><p>The second procedure measures pressure.</p>');
    expect(content.filter(item => item.type === 'heading').map(item => item.text)).toEqual(['Parameters', 'Notes', 'Parameters']);
    expect(content.some(item => item.text?.includes('The second procedure'))).toBe(true);
  });

  it('preserves a restored plain-text generic expression as visible text', () => {
    const content = extract('<p data-original-text="Use Array&lt;T&gt; values in the calculation.">Translated sample text.</p>');
    expect(content[0].html).toBe('Use Array&lt;T&gt; values in the calculation.');
  });

  it('retains an article separator between two paragraphs', () => {
    const content = extract('<p>The first observation completes this section.</p><hr><p>The second observation starts a separate section.</p>');
    expect(content.map(item => item.type)).toEqual(['paragraph', 'separator', 'paragraph']);
  });

  it('represents a short data table as cells without treating row labels as column headers', () => {
    const win = page('<table><tr><th>A</th><td>1</td></tr><tr><th>B</th><td>2</td></tr></table>');
    const item = handleTable(win.document.querySelector('table'));
    expect(item?.type).toBe('table');
    expect(item.cellFormat).toBe('html');
    expect(item.hasHeaders).toBe(false);
    expect(item.rows).toEqual([['A', '1'], ['B', '2']]);
    expect(item.headers || []).toEqual([]);
  });

  it('keeps multiple images inside a figure and an inline paragraph', () => {
    const content = extract('<p>The first image <img src="/a.png" width="640" height="480"> supports the observation.</p><figure><img src="/b.png" width="640" height="480"><img src="/c.png" width="640" height="480"><figcaption>Two independent sample views.</figcaption></figure>');
    expect(content.filter(item => item.type === 'image').map(item => item.src)).toEqual(['https://example.test/a.png', 'https://example.test/b.png', 'https://example.test/c.png']);
    expect(content.map(item => item.text || '').join(' ')).toContain('supports the observation');
  });

  it('retains nested list structure and inline emphasis', () => {
    const content = extract('<ul><li><strong>First stage</strong><ul><li>Nested observation</li></ul></li><li>Second stage</li></ul>');
    const lists = content.filter(item => item.type === 'list');
    expect(lists).toHaveLength(1);
    expect(lists[0].items).toHaveLength(2);
    expect(lists[0].items[0].html).toContain('<strong>First stage</strong>');
    expect(lists[0].items[0].html).toContain('<ul><li>Nested observation</li></ul>');
  });

  it('preserves the order of images, code, tables and captions inside one figure', () => {
    const content = extract('<figure><img src="/first.png" width="640" height="480"><pre><code>const measured = 42;</code></pre><table><tr><td>Sample A</td><td>42</td></tr></table><img src="/last.png" width="640" height="480"><figcaption>Independent measurements.</figcaption></figure>');
    expect(content.map(item => item.type)).toEqual(['image', 'code', 'table', 'image', 'paragraph']);
    expect(content[1].text).toBe('const measured = 42;');
    expect(content[2].rows).toEqual([['Sample A', '42']]);
    expect(content.at(-1).text).toBe('Independent measurements.');
  });

  it('preserves the caption of a figure containing a table without images', () => {
    const content = extract('<figure><table><tr><td>Sample B</td><td>17</td></tr></table><figcaption>Observed results.</figcaption></figure>');
    expect(content.map(item => item.type)).toEqual(['table', 'paragraph']);
    expect(content[0].rows).toEqual([['Sample B', '17']]);
    expect(content[1].text).toBe('Observed results.');
  });
});
