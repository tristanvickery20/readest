import { NextRequest, NextResponse } from 'next/server';
import { searchAnnaIndex } from './annaIndex';

type Person = { name: string; links: [] };
type Link = { rel: string; href: string; type: string };
type Entry = {
  metadata: { id: string; title: string; author: Person[]; description?: string; language?: string[] };
  links: Link[];
  images: Link[];
};
type Gutenberg = { id: number; title: string; authors: { name: string }[]; languages: string[]; formats: Record<string, string> };
type OpenLibrary = { key: string; title: string; author_name?: string[]; cover_i?: number; first_publish_year?: number };

const EPUB = 'application/epub+zip';
const ACQ = 'http://opds-spec.org/acquisition';
const COVER = 'http://opds-spec.org/image';

const safeGutenbergURL = (value: string) => {
  try {
    const u = new URL(value);
    if (!['https:', 'http:'].includes(u.protocol) || !['www.gutenberg.org', 'gutenberg.org'].includes(u.hostname) || u.username || u.password || u.port) return null;
    u.protocol = 'https:';
    return u.toString();
  } catch { return null; }
};

const people = (names: string[]): Person[] => names.slice(0, 6).map(name => ({ name, links: [] }));
const fetchJSON = async <T,>(url: URL): Promise<T> => {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(12000),
    headers: { Accept: 'application/json', 'User-Agent': 'BookStream/2 (personal ebook discovery)' },
    next: { revalidate: 3600 },
  });
  if (!response.ok) throw new Error('Catalog provider HTTP ' + response.status);
  return response.json() as Promise<T>;
};

async function gutenberg(q: string, topic: string): Promise<Entry[]> {
  const url = new URL('https://gutendex.com/books/');
  url.searchParams.set('languages', 'en');
  url.searchParams.set('copyright', 'false');
  if (q) url.searchParams.set('search', q);
  if (topic) url.searchParams.set('topic', topic);
  const data = await fetchJSON<{ results: Gutenberg[] }>(url);
  return (data.results ?? []).slice(0, 24).flatMap(book => {
    if (!Number.isSafeInteger(book.id) || !book.title) return [];
    const epub = Object.entries(book.formats ?? {}).filter(([type]) => type.split(';')[0]?.trim() === EPUB)
      .map(([, href]) => safeGutenbergURL(href)).filter((href): href is string => !!href);
    if (!epub.length) return [];
    const cover = safeGutenbergURL(book.formats?.['image/jpeg'] ?? '');
    return [{
      metadata: { id: 'gutenberg:' + book.id, title: book.title, author: people((book.authors ?? []).map(a => a.name)), language: book.languages, description: 'Free ebook from Project Gutenberg.' },
      links: [...new Set(epub)].map(href => ({ rel: ACQ + '/open-access', href, type: EPUB })),
      images: cover ? [{ rel: COVER, href: cover, type: 'image/jpeg' }] : [],
    }];
  });
}

async function openLibrary(q: string): Promise<Entry[]> {
  if (!q) return [];
  const url = new URL('https://openlibrary.org/search.json');
  url.searchParams.set('q', q);
  url.searchParams.set('fields', 'key,title,author_name,cover_i,first_publish_year');
  url.searchParams.set('limit', '24');
  const data = await fetchJSON<{ docs: OpenLibrary[] }>(url);
  return (data.docs ?? []).slice(0, 24).flatMap(book => {
    if (!/^\/works\/OL\d+W$/.test(book.key) || !book.title) return [];
    return [{
      metadata: { id: book.key, title: book.title, author: people(book.author_name ?? []), description: 'Open Library catalog record. No free EPUB is guaranteed. Open the library record to check reading or borrowing availability.' },
      links: [{ rel: 'alternate', href: 'https://openlibrary.org' + book.key, type: 'text/html' }],
      images: Number.isSafeInteger(book.cover_i) && Number(book.cover_i) > 0
        ? [{ rel: COVER, href: 'https://covers.openlibrary.org/b/id/' + book.cover_i + '-M.jpg', type: 'image/jpeg' }] : [],
    }];
  });
}

type AppleBook = { trackId: number; trackName?: string; artistName?: string; trackViewUrl?: string; kind?: string };
async function appleBooks(q: string): Promise<Entry[]> {
  if (!q) return [];
  const url = new URL('https://itunes.apple.com/search');
  url.searchParams.set('term', q);
  url.searchParams.set('country', 'US');
  url.searchParams.set('media', 'ebook');
  url.searchParams.set('entity', 'ebook');
  url.searchParams.set('limit', '20');
  const data = await fetchJSON<{ results: AppleBook[] }>(url);
  return (data.results ?? []).flatMap(book => {
    if (!Number.isSafeInteger(book.trackId) || !book.trackName || !book.trackViewUrl) return [];
    let target: URL;
    try { target = new URL(book.trackViewUrl); } catch { return []; }
    if (target.protocol !== 'https:' || !['books.apple.com', 'itunes.apple.com'].includes(target.hostname) || target.username || target.password || target.port) return [];
    return [{
      metadata: {
        id: 'apple-books:' + book.trackId, title: book.trackName,
        author: people(book.artistName ? [book.artistName] : []),
        description: 'Apple Books catalog result. Check the store for availability and price. No free EPUB is guaranteed.',
      },
      links: [{ rel: 'alternate', href: target.toString(), type: 'text/html' }],
      images: [],
    }];
  });
}

export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 160);
  const topic = (request.nextUrl.searchParams.get('topic') ?? '').trim().slice(0, 60);
  // Independent source service. A provider outage or deployment protection
  // failure must never take down the established in-app catalog.
  try {
    const engine = new URL('https://bookstream-source.vercel.app/api/catalog');
    if (q) engine.searchParams.set('q', q);
    if (topic) engine.searchParams.set('topic', topic);
    const response = await fetch(engine, {
      signal: AbortSignal.timeout(14000),
      cache: 'no-store',
      redirect: 'error',
      headers: { Accept: 'application/opds+json' },
    });
    if (response.ok) {
      const feed = await response.json();
      if (Array.isArray(feed.groups) && feed.metadata && Number(feed.metadata.numberOfItems) > 0) {
        // The client always searches the same-origin endpoint, so its
        // authentication and known Gutenberg download checks remain intact.
        return NextResponse.json({
          ...feed,
          links: [{ rel: 'search', href: '/api/bookstream/catalog{?q}', type: 'application/opds+json', templated: true }],
        }, { headers: {
          'Content-Type': 'application/opds+json',
          'Cache-Control': 'private, no-store',
          'X-BookStream-Engine': 'standalone',
        } });
      }
    }
  } catch {
    // Existing providers are the fallback, including offline/outage scenarios.
  }

  const [free, catalog] = await Promise.allSettled([gutenberg(q, topic), openLibrary(q)]);
  const books = free.status === 'fulfilled' ? free.value : [];
  const records = catalog.status === 'fulfilled' ? catalog.value : [];
  const fallback = q && !records.length ? await Promise.allSettled([appleBooks(q)]).then(results => results[0]) : undefined;
  const store = fallback?.status === 'fulfilled' ? fallback.value : [];
  if (free.status === 'rejected') console.warn('BookStream Gutenberg:', String(free.reason));
  if (catalog.status === 'rejected') console.warn('BookStream Open Library:', String(catalog.reason));
  if (fallback?.status === 'rejected') console.warn('BookStream Apple Books:', String(fallback.reason));
  const anna: Entry[] = searchAnnaIndex(q).map((book, index) => ({
    metadata: {
      id: 'anna-metadata:' + (book.isbn || String(index)),
      title: book.title,
      author: people(book.authors),
      description: [book.publisher, book.year, book.isbn ? 'ISBN: ' + book.isbn : '',
        'Bibliographic metadata only. Ebook availability is not verified.'].filter(Boolean).join(' · '),
    },
    links: book.isbn ? [{ rel: 'alternate', href: 'https://openlibrary.org/isbn/' + book.isbn, type: 'text/html' }] : [],
    images: book.isbn ? [{ rel: COVER, href: 'https://covers.openlibrary.org/b/isbn/' + book.isbn + '-M.jpg', type: 'image/jpeg' }] : [],
  }));
  const groups = [
    ...(books.length ? [{ metadata: { title: 'Read free now' }, links: [], publications: books }] : []),
    ...(records.length ? [{ metadata: { title: 'Open Library • check availability' }, links: [], publications: records }] : []),
    ...(store.length ? [{ metadata: { title: 'Apple Books · check availability' }, links: [], publications: store }] : []),
    ...(anna.length ? [{ metadata: { title: 'Anna bibliographic records' }, links: [], publications: anna }] : []),
  ];
  const title = q ? 'Search: ' + q : topic || 'Popular free books';
  if (free.status === 'rejected' && (!q || (catalog.status === 'rejected' && fallback?.status !== 'fulfilled')) && !anna.length) {
    return NextResponse.json({ error: 'Catalog temporarily unavailable' }, { status: 503 });
  }
  return NextResponse.json({ metadata: { title, numberOfItems: books.length + records.length + anna.length + store.length, subtitle: free.status === 'rejected' ? 'Free-book provider temporarily unavailable' : catalog.status === 'rejected' ? 'Open Library temporarily unavailable' : undefined }, links: [{ rel: 'search', href: '/api/bookstream/catalog{?q}', type: 'application/opds+json', templated: true }], groups }, { headers: { 'Content-Type': 'application/opds+json', 'Cache-Control': 'private, no-store' } });
}
