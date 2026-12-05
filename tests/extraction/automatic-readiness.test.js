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

function observeReadiness(doc) {
  let ready = false;
  const settled = waitForContentLoad(doc).then(() => { ready = true; });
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
