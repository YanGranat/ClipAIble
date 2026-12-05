import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../scripts/utils/logging.js', () => ({ log: vi.fn(), logWarn: vi.fn() }));

import { extractPdfMetadata } from '../../scripts/offscreen/pdf/utils/metadata-extractor.js';

describe('PDF metadata deadlines', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('clears the deadline after reading metadata', async () => {
    await expect(extractPdfMetadata({ getMetadata: async () => ({ info: { Title: 'Sample document' } }) }))
      .resolves.toEqual({ title: 'Sample document', author: '', publishDate: '' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears the deadline after a metadata failure', async () => {
    await expect(extractPdfMetadata({ getMetadata: async () => { throw new Error('Unavailable'); } }))
      .resolves.toEqual({ title: '', author: '', publishDate: '' });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('PDF metadata calendar dates', () => {
  const readDate = async info => (await extractPdfMetadata({ getMetadata: async () => ({ info }) })).publishDate;

  it.each([
    ['D:2024', '2024-01-01'],
    ['D:202405', '2024-05-01'],
    ['D:20240229', '2024-02-29'],
    ['D:202402291125', '2024-02-29'],
    ["D:20240229003515+14'00", '2024-02-29'],
    ["D:20241231235515-08'00'", '2024-12-31'],
    ['2024-06-18T09:40:00.000Z', '2024-06-18']
  ])('preserves the source calendar date in %s', async (CreationDate, expected) => {
    await expect(readDate({ CreationDate, ModDate: 'D:20250701144000Z' })).resolves.toBe(expected);
  });

  it.each(['unavailable', 'D:20230229071530Z', 'D:20241921071530Z', 'D:20241121261530Z', 'D:20241121071530Z trailing data'])
    ('uses the modification date when the creation date is invalid: %s', async CreationDate => {
      await expect(readDate({ CreationDate, ModDate: 'D:20241122' })).resolves.toBe('2024-11-22');
    });
});
