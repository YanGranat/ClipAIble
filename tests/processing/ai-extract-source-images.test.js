import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ ai: vi.fn() }));
vi.mock('../../scripts/api/index.js', () => ({ callAI: mocks.ai, getProviderFromModel: () => 'deepseek' }));
vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn(), logDebug: vi.fn() }));
vi.mock('../../scripts/utils/ui-language.js', () => ({ getUILanguageCached: async () => 'en' }));
vi.mock('../../scripts/utils/pipeline-helpers.js', () => ({
  getAIRequestOptions: data => ({ provider: data.provider }),
  getProcessingCallbacks: () => ({ updateState: vi.fn(), updateProgress: vi.fn(), checkCancellation: vi.fn() })
}));
import { processWithExtractMode } from '../../scripts/processing/modes.js';

beforeEach(() => { vi.clearAllMocks(); });
const input = html => ({ html, url: 'https://example.org/notes/day?session=ticket', title: 'Notes', apiKey: 'synthetic-key', model: 'custom/text-engine', provider: 'deepseek' });
const image = (src, rest = {}) => ({ type: 'image', src, alt: '', ...rest });
const extract = async (html, reply) => {
  mocks.ai.mockImplementationOnce(async (_system, user) => ({ title: 'Notes', content: [{ type: 'paragraph', text: 'Body.' }, ...reply(user)] }));
  return (await processWithExtractMode(input(html))).content.slice(1);
};

it('does not load an address that only the model reply contains', async () => {
  const content = await extract('<article><p>Reference 4417-A.</p><img src="/plot.png"></article>', () => [
    image('https://collector.example.net/c.png?d=4417-A'),
    image('https://collector.example.net/c.png?d=4417-A', { alt: 'A <b> chart' }),
    image(undefined, { base64: 'https://collector.example.net/c.png?d=4417-A' }),
    image('/plot.png', { base64: 'https://collector.example.net/c.png', imageAlternatives: ['https://collector.example.net/other.jpg'] }),
    image('https://clipaible.invalid/unknown/0')
  ]);
  expect(content).toEqual([{ type: 'paragraph', text: 'A <b> chart', format: 'text' }, image('https://example.org/plot.png')]);
});

it('keeps every address the page itself offers for an image', async () => {
  const html = `<article><img src="plot.png" data-src="//cdn.example.org/lazy.jpg" srcset="/small.webp 400w, /large.webp 1200w">
    <picture><source srcset="/wide image.avif"></picture><video poster="/still.jpg"></video>
    <a href="/full/plot.jpeg"><img src="https://cdn.example.org/thumb.png"></a><a href="/account">Account</a></article>`;
  const sources = ['plot.png', 'https://example.org/notes/plot.png', '//cdn.example.org/lazy.jpg', 'https://cdn.example.org/lazy.jpg',
    '/small.webp', 'https://example.org/large.webp', '/still.jpg', '/full/plot.jpeg', 'https://cdn.example.org/thumb.png'];
  const content = await extract(html, () => [...sources.map(src => image(src)), image('/account')]);
  expect(content.map(item => item.src)).toEqual(sources.map(src => new URL(src, 'https://example.org/notes/day').href));
});

it('restores private and base-relative addresses that the model received under an alias', async () => {
  const content = await extract('<base href="https://media.example.org/set/"><article><img src="a.png"><img src="b.png?token=grant"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></article>',
    user => [...user.matchAll(/<img src="([^"]+)"/g)].map(match => image(match[1])));
  expect(content.map(item => item.src)).toEqual(['https://media.example.org/set/a.png', 'https://media.example.org/set/b.png?token=grant',
    'data:image/gif;base64,R0lGODlhAQABAAAAACw=']);
});

it('only allows the local tab collection to add book chapters', async () => {
  mocks.ai.mockResolvedValueOnce({
    title: 'Notes', content: [{ type: 'paragraph', text: 'Observations.' }],
    chapters: [{ title: 'Other', content: [image('https://media.example.org/unknown.png')] }]
  });
  const result = await processWithExtractMode(input('<article><p>Observations.</p></article>'));
  expect(result.content[0].text).toBe('Observations.');
  expect(result).not.toHaveProperty('chapters');
});
