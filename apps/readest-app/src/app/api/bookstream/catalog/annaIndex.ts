// Search a locally curated bibliographic index. No requests to Anna's website,
// download URLs, file hashes, account keys or third-party credentials.
import data from './anna-index.json';

export interface AnnaBibliographicRecord {
  title: string;
  authors: string[];
  isbn?: string;
  publisher?: string;
  year?: string;
}

const normalize = (value: string) =>
  value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function validISBN(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const isbn = value.replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{9}[\dX]$/.test(isbn)) {
    const sum = [...isbn].reduce((acc, char, index) =>
      acc + (char === 'X' ? 10 : Number(char)) * (10 - index), 0);
    return sum % 11 === 0 ? isbn : undefined;
  }
  if (/^97[89]\d{10}$/.test(isbn)) {
    const sum = [...isbn].reduce((acc, char, index) =>
      acc + Number(char) * (index % 2 ? 3 : 1), 0);
    return sum % 10 === 0 ? isbn : undefined;
  }
  return undefined;
}

export function parseRecord(input: unknown): AnnaBibliographicRecord | null {
  if (!input || typeof input !== 'object') return null;
  const value = input as Record<string, unknown>;
  const title = typeof value['title'] === 'string' ? value['title'].trim().slice(0, 300) : '';
  if (!title) return null;
  const authors = Array.isArray(value['authors']) ? value['authors']
    .filter((author): author is string => typeof author === 'string')
    .map(author => author.trim().slice(0, 160)).filter(Boolean).slice(0, 6) : [];
  return {
    title, authors, isbn: validISBN(value['isbn']),
    publisher: typeof value['publisher'] === 'string' ? value['publisher'].slice(0, 160) : undefined,
    year: typeof value['year'] === 'string' && /^\d{4}$/.test(value['year']) ? value['year'] : undefined,
  };
}

export function searchAnnaIndex(query: string, records: readonly unknown[] = data): AnnaBibliographicRecord[] {
  const normalized = normalize(query);
  const terms = normalized.split(' ').filter(Boolean);
  if (!terms.length) return [];
  const queryISBN = validISBN(query);
  const matches: { record: AnnaBibliographicRecord; score: number }[] = [];
  const seen = new Set<string>();
  for (const item of records) {
    const record = parseRecord(item);
    if (!record) continue;
    const title = normalize(record.title);
    const authors = normalize(record.authors.join(' '));
    const text = title + ' ' + authors;
    const exactISBN = !!queryISBN && record.isbn === queryISBN;
    if (!exactISBN && !terms.every(term => text.includes(term))) continue;
    const key = record.isbn || title + '|' + authors;
    if (seen.has(key)) continue;
    seen.add(key);
    const score = exactISBN ? 100 : title === normalized ? 60 : title.startsWith(normalized) ? 40 : title.includes(normalized) ? 30 : 10;
    matches.push({ record, score });
  }
  return matches.sort((a, b) => b.score - a.score || a.record.title.localeCompare(b.record.title))
    .slice(0, 24).map(match => match.record);
}
