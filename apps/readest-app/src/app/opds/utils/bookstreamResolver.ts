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

/**
 * Gutenberg's search OPDS feed is often a navigation feed, not an
 * acquisition feed. The complete book metadata and EPUB links live at
 * /ebooks/{id}.opds. Only follow bounded, same-provider detail links.
 */
export function gutenbergDetailURLs(document: Document, selected: OPDSPublication, base: string): string[] {
  const target = normalize(titleOf(selected));
  if (!target || !isGutenbergURL(base)) return [];
  const found = new Map<string, number>();
  for (const entry of Array.from(document.getElementsByTagNameNS('*', 'entry'))) {
    const title = normalize(entry.getElementsByTagNameNS('*', 'title')[0]?.textContent || '');
    const score = title === target ? 3 : title.startsWith(target + ' ') ? 2 : 0;
    for (const link of Array.from(entry.getElementsByTagNameNS('*', 'link'))) {
      const rel = (link.getAttribute('rel') || '').split(/\s+/);
      const href = link.getAttribute('href');
      if (!href || !rel.some(value => ['subsection', 'self', 'alternate'].includes(value))) continue;
      const resolved = resolveURL(href, base);
      if (!isGutenbergURL(resolved) || !/^\/ebooks\/\d+\.opds\/?$/.test(new URL(resolved).pathname)) continue;
      found.set(resolved, Math.max(found.get(resolved) || 0, score));
    }
  }
  return [...found.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([url]) => url);
}
