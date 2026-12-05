import { describe, expect, it } from 'vitest';
import { parseRecord, searchAnnaIndex, validISBN } from './annaIndex';

describe('Anna metadata index', () => {
  const records = [
    { title: 'Pride and Prejudice', authors: ['Jane Austen'], isbn: '9780141439518' },
    { title: 'Emma', authors: ['Jane Austen'] },
    { title: 'Frankenstein', authors: ['Mary Shelley'] },
  ];
  it('ranks exact titles and matches author and title together', () => {
    expect(searchAnnaIndex('pride austen', records)[0]?.title).toBe('Pride and Prejudice');
    expect(searchAnnaIndex('EMMA', records)[0]?.title).toBe('Emma');
  });
  it('validates ISBNs and strips any file information', () => {
    expect(validISBN('978-0-14-143951-8')).toBe('9780141439518');
    expect(validISBN('9780141439519')).toBeUndefined();
    expect(searchAnnaIndex('9780141439518', records)[0]?.title).toBe('Pride and Prejudice');
    expect(parseRecord({ title: 'Test', authors: [], downloadUrl: 'https://example.com/file' })).not.toHaveProperty('downloadUrl');
  });
  it('returns nothing for empty or unmatched queries and deduplicates editions', () => {
    expect(searchAnnaIndex('', records)).toEqual([]);
    expect(searchAnnaIndex('unmatched', records)).toEqual([]);
    expect(searchAnnaIndex('emma', [...records, records[1]])).toHaveLength(1);
  });
});
