import { afterEach, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { waitForContentLoad } from '../../scripts/extraction/extractor/spa.js';

const documents = [];
const longBody = 'A completed observation documents the procedure and the findings. '.repeat(10);

async function loadedDocument(markup) {
  const dom = new JSDOM(markup);
  documents.push(dom);
  if (dom.window.document.readyState !== 'complete') {
    await new Promise(resolve => dom.window.addEventListener('load', resolve, { once: true }));
  }
  return dom.window.document;
}

function observeReadiness(doc, options) {
  let ready = false;
  const settled = waitForContentLoad(doc, options).then(() => { ready = true; });
  return { settled, get ready() { return ready; } };
}

afterEach(() => {
  vi.useRealTimers();
  for (const dom of documents.splice(0)) dom.window.close();
});

it('accepts a complete short semantic article with only declarative metadata', async () => {
  const doc = await loadedDocument('<script type="application/ld+json">{"@type":"Article"}</script><article><h1>Survey</h1><p>The reading was recorded at noon.</p></article>');
  vi.useFakeTimers();

  const status = observeReadiness(doc);
  await vi.advanceTimersByTimeAsync(0);

  expect(status.ready).toBe(true);
  await status.settled;
});

it('waits for an explicitly busy article even when the shell has plentiful text', async () => {
  const doc = await loadedDocument('<main aria-busy="true"><article><h1>Survey</h1><p>Loading the observations.</p><nav>' + longBody + '</nav></article></main>');
  vi.useFakeTimers();

  const status = observeReadiness(doc);
  await vi.advanceTimersByTimeAsync(600);
  expect(status.ready).toBe(false);

  doc.querySelector('article').innerHTML = '<p>' + longBody + '</p>';
  doc.querySelector('main').setAttribute('aria-busy', 'false');
  await vi.advanceTimersByTimeAsync(1000);
  expect(status.ready).toBe(true);
  await status.settled;
});

it.each([false, true])('waits for prose inside an already laid-out page shell (%s)', async layoutOnly => {
  const doc = await loadedDocument(`<main><header><p>Dispatch, 12 April</p></header><p class="label">Short issue label</p><div><p>${longBody}</p><p>${longBody}</p></div></main>`);
  let height = 0;
  doc.querySelector('main').getBoundingClientRect = () => ({ width: 800, height: 340 });
  doc.querySelector('.label').getBoundingClientRect = () => ({ width: 200, height: 35 });
  for (const paragraph of doc.querySelectorAll('div p')) {
    paragraph.getBoundingClientRect = () => ({ width: 600, height });
  }
  vi.useFakeTimers();

  const status = observeReadiness(doc, { layoutOnly });
  await vi.advanceTimersByTimeAsync(1200);
  expect(status.ready).toBe(false);
  height = 480;
  await vi.advanceTimersByTimeAsync(600);
  expect(status.ready).toBe(true);
  await status.settled;
});

it.each(['hidden', 'aria-hidden="true"'])('does not wait on suppressed material (%s)', async attribute => {
  const doc = await loadedDocument(`<main><section ${attribute}><p>${longBody}</p><p>${longBody}</p></section></main>`);
  doc.querySelector('main').getBoundingClientRect = () => ({ width: 800, height: 0 });
  vi.useFakeTimers();

  const status = observeReadiness(doc, { layoutOnly: true });
  await vi.advanceTimersByTimeAsync(0);
  expect(status.ready).toBe(true);
  await status.settled;
});

it.each([false, true])('accepts visible prose after hidden alternatives (%s)', async layoutOnly => {
  const alternative = '<p>' + longBody + '</p>';
  const doc = await loadedDocument('<main><div style="display: none">' + alternative.repeat(12) +
    '</div><article><p>' + longBody + '</p></article></main>');
  doc.querySelector('main').getBoundingClientRect = () => ({ width: 800, height: 340 });
  const article = doc.querySelector('article');
  article.getBoundingClientRect = () => ({ width: 600, height: 90 });
  article.querySelector('p').getBoundingClientRect = () => ({ width: 600, height: 90 });
  vi.useFakeTimers();

  const status = observeReadiness(doc, { layoutOnly });
  await vi.advanceTimersByTimeAsync(0);
  expect(status.ready).toBe(true);
  await status.settled;
});

it('accepts painted prose inside a zero-height container', async () => {
  const doc = await loadedDocument(`<main><div style="position:absolute"><p>${longBody}</p><p>${longBody}</p></div></main>`);
  doc.querySelector('main').getBoundingClientRect = () => ({ width: 800, height: 0 });
  for (const paragraph of doc.querySelectorAll('p')) {
    paragraph.getBoundingClientRect = () => ({ width: 600, height: 40 });
  }
  vi.useFakeTimers();

  const status = observeReadiness(doc);
  await vi.advanceTimersByTimeAsync(0);
  expect(status.ready).toBe(true);
  await status.settled;
});

it('reports an unpainted article at the end of the wait', async () => {
  const doc = await loadedDocument(`<main><div><p>${longBody}</p><p>${longBody}</p></div></main>`);
  doc.querySelector('main').getBoundingClientRect = () => ({ width: 800, height: 340 });
  vi.useFakeTimers();

  const result = waitForContentLoad(doc);
  await vi.advanceTimersByTimeAsync(5100);
  await expect(result).resolves.toBe(false);
});

it.each([
  ['<script type="module" src="/report.js"></script>', '<article><p>An initial excerpt.</p></article>'],
  ['', '<div id="root"><article><p>An initial excerpt.</p></article></div>'],
  ['', '<article><img src="/figure.png" onload="updateReport()"><p>An initial excerpt.</p></article>']
])('retains the wait for a short article that can still hydrate (%s%s)', async (head, body) => {
  const doc = await loadedDocument(head + body);
  vi.useFakeTimers();

  const status = observeReadiness(doc);
  await vi.advanceTimersByTimeAsync(600);
  expect(status.ready).toBe(false);

  doc.querySelector('article p').textContent = longBody;
  await vi.advanceTimersByTimeAsync(1000);
  expect(status.ready).toBe(true);
  await status.settled;
});
