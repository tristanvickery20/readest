import type { OPDSPublication } from '@/types/opds';
import { getOPDSLocalizedText } from '@/services/opds/metadata';
import { REL } from '@/types/opds';
import { parseMediaType, resolveURL } from './opdsUtils';

export type ResolvedEPUB = { url: string; type: string; publication: OPDSPublication };

const normalize = (value: string): string =>
  value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const nameKey = (value: string): string =>
  normalize(value.replace(/\b\d{4}\s*[-–—]\s*\d{0,4}\b/g, ''))
    .split(' ').filter(Boolean).sort().join(' ');

export const titleOf = (book: OPDSPublication): string =>
  getOPDSLocalizedText(book.metadata?.title) || '';

export const authorsOf = (book: OPDSPublication): string[] => {
  const authors = book.metadata?.author;
  if (!Array.isArray(authors)) return [];
  return authors.map(author => typeof author === 'string'
    ? author : getOPDSLocalizedText(author?.name) || '').filter(Boolean);
};

export function sameWork(selected: OPDSPublication, source: OPDSPublication): boolean {
  const title = normalize(titleOf(selected));
  if (!title || title !== normalize(titleOf(source))) return false;
  const first = authorsOf(selected).map(nameKey).filter(Boolean).sort();
  const second = authorsOf(source).map(nameKey).filter(Boolean).sort();
  if (!first.length || first.length !== second.length) return false;
  if (!first.every((name, index) => name === second[index])) return false;
  const sourceLanguages = source.metadata?.language;
  const languages = Array.isArray(sourceLanguages) ? sourceLanguages : [sourceLanguages];
  return !sourceLanguages || languages.some(language => /^(en|eng)(-|$)/i.test(language || ''));
}

export function isGutenbergURL(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      ['www.gutenberg.org', 'gutenberg.org'].includes(url.hostname) &&
      !url.username && !url.password && !url.port;
  } catch { return false; }
}

export function directEPUBs(book: OPDSPublication, base: string): ResolvedEPUB[] {
  return (book.links ?? []).flatMap(link => {
    const rels = Array.isArray(link.rel) ? link.rel : [link.rel ?? ''];
    if (!link.href || link.templated || link.properties?.price ||
        link.properties?.indirectAcquisition ||
        parseMediaType(link.type)?.mediaType !== 'application/epub+zip' ||
        !rels.some(rel => rel === REL.ACQ || rel === REL.ACQ + '/open-access')) return [];
    const url = resolveURL(link.href, base);
    if (!isGutenbergURL(url)) return [];
    // Accept only actual Gutenberg ebook download paths, never arbitrary links.
    const path = new URL(url).pathname;
    if (!/^\/(?:ebooks\/\d+\.epub3?(?:\.images|\.noimages)?|cache\/epub\/\d+\/[^/]+\.epub3?)$/i.test(path)) return [];
    return [{ url, type: 'application/epub+zip', publication: book }];
  }).sort((a, b) => Number(b.url.includes('.epub3')) - Number(a.url.includes('.epub3')));
}

export function matchEPUBs(selected: OPDSPublication, publications: OPDSPublication[], base: string): ResolvedEPUB[] {
  const matches = publications.filter(source => sameWork(selected, source))
    .flatMap(source => directEPUBs(source, base));
  return [...new Map(matches.map(match => [match.url, match])).values()];
}
