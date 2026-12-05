import { describe, expect, it } from 'vitest';
import type { OPDSPublication } from '@/types/opds';
import { directEPUBs, gutenbergDetailURLs, matchEPUBs, sameWork } from './bookstreamResolver';

const make = (title: string, name: string, href?: string): OPDSPublication => ({
  metadata: { title, author: [{ name, links: [] }], language: 'en' },
  images: [],
  links: href ? [{ rel: 'http://opds-spec.org/acquisition/open-access', type: 'application/epub+zip', href }] : [],
});
const base = 'https://www.gutenberg.org/';
const book = make('Pride and Prejudice', 'Jane Austen');
const correct = make('Pride and Prejudice', 'Austen, Jane', '/ebooks/1342.epub3.images');

describe('BookStream source matching', () => {
  it('requires exact normalized title and author', () => {
    expect(sameWork(book, correct)).toBe(true);
    expect(sameWork(book, make('Pride and Prejudice and Zombies', 'Jane Austen'))).toBe(false);
    expect(sameWork(book, make('Pride and Prejudice', 'Someone Else'))).toBe(false);
    expect(sameWork(book, make('Pride and Prejudice', ''))).toBe(false);
  });
  it('accepts only Gutenberg direct EPUB links', () => {
    expect(directEPUBs(correct, base)[0]?.url).toBe(base + 'ebooks/1342.epub3.images');
    expect(directEPUBs(make('Pride and Prejudice', 'Jane Austen', 'https://example.org/file.epub'), base)).toEqual([]);
    expect(directEPUBs(make('Pride and Prejudice', 'Jane Austen', '/ebooks/1342'), base)).toEqual([]);
  });
  it('does not pick similarly titled books and deduplicates URLs', () => {
    expect(matchEPUBs(book, [make('Pride and Prejudice 2', 'Jane Austen', '/ebooks/123.epub3.images'), correct, correct], base)).toHaveLength(1);
  });
});

it('follows Gutenberg navigation entries without trusting their incomplete metadata', () => {
  const document = new DOMParser().parseFromString(
    '<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Other book</title><link rel="subsection" href="/ebooks/1.opds"/></entry><entry><title>Pride and Prejudice</title><link rel="subsection" href="/ebooks/1342.opds"/></entry><entry><title>Pride and Prejudice</title><link rel="subsection" href="https://example.org/ebooks/1342.opds"/></entry></feed>',
    'application/xml',
  );
  expect(gutenbergDetailURLs(document, book, base)).toEqual([base + 'ebooks/1342.opds', base + 'ebooks/1.opds']);
});
