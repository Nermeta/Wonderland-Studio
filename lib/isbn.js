/** ISBN lookup via the Open Library search API (public, no key). */
const isbn13 = s => String(s).replace(/[^0-9X]/gi, '');

function pickIsbn(list) {
  const ids = (Array.isArray(list) ? list : []).map(isbn13);
  return ids.find(i => /^97[89]\d{10}$/.test(i)) || ids.find(i => i.length === 10) || '';
}

async function lookupIsbn({ title, author, genres = [], topics = [] }, { fetchImpl = fetch, limit = 6 } = {}) {
  title = String(title || '').trim();
  author = String(author || '').trim();
  if (!title) throw Object.assign(new Error('Enter a title first.'), { status: 400 });
  const q = new URLSearchParams({ title, limit: '10', fields: 'title,author_name,isbn,first_publish_year,number_of_pages_median,subject' });
  if (author) q.set('author', author);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  let res;
  try { res = await fetchImpl(`https://openlibrary.org/search.json?${q}`, { signal: ctl.signal, headers: { 'user-agent': 'WonderlandStudio/0.2 (local editor)' } }); }
  catch (e) { throw Object.assign(new Error(e.name === 'AbortError' ? 'Open Library took too long to answer.' : `Could not reach Open Library: ${e.message}`), { status: 502 }); }
  finally { clearTimeout(timer); }
  if (!res.ok) throw Object.assign(new Error(`Open Library error (${res.status})`), { status: 502 });
  const data = await res.json().catch(() => ({}));
  const seen = new Set(), out = [];
  for (const d of data.docs || []) {
    const isbn = pickIsbn(d.isbn);
    if (!isbn || seen.has(isbn)) continue;
    seen.add(isbn);
    out.push({ title: d.title || '', author: (d.author_name || []).slice(0, 2).join(' & '), year: d.first_publish_year || null, pages: d.number_of_pages_median || null, isbn, ...classify(d.subject, { genres, topics }) });
    if (out.length >= limit) break;
  }
  return out;
}

const key = x => String(x).toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * Map Open Library subjects onto values you already use. Never invents new genres:
 * fiction/nonfiction is inferred from the subjects, the rest must match your vocabulary.
 */
function classify(subjects, { genres = [], topics = [] } = {}) {
  const subs = (Array.isArray(subjects) ? subjects : []).map(x => String(x).toLowerCase());
  const joined = ' ' + subs.map(x => x.replace(/[^a-z0-9]+/g, ' ').trim()).join(' | ') + ' ';
  const hits = vocab => vocab.filter(v => { const k = String(v).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); return k.length > 2 && joined.includes(' ' + k); });
  const genre = [];
  if (subs.length) {
    const fic = subs.some(x => /fiction/.test(x) && !/non-?fiction/.test(x));
    const non = subs.some(x => /non-?fiction/.test(x));
    genre.push(fic && !non ? 'fiction' : 'nonfiction');
  }
  for (const g of hits(genres)) if (!genre.some(x => key(x) === key(g))) genre.push(g);
  const canon = genre.map(g => genres.find(v => key(v) === key(g)) || g);
  const topic = hits(topics)[0] || canon.find(g => !['fiction', 'nonfiction'].includes(key(g))) || '';
  return { genre: canon.slice(0, 4), topic };
}

/** Pages of one edition: its page count, else the main number in a note such as "xi, 433 p. :". */
function editionPages(e) {
  const n = Number(e && e.number_of_pages);
  if (n > 0) return Math.round(n);
  const all = (String((e && e.pagination) || '').match(/\d+/g) || []).map(Number).filter(x => x < 10000);
  return all.length ? Math.max(...all) : null;
}

/**
 * Page count: this exact edition, else what is typical of the book's other editions. Many editions on Open Library
 * have none, so each step is a fallback for the one before. Returns { pages, reason } or null.
 */
async function findPages({ isbn, title, author }, { fetchImpl = fetch } = {}) {
  isbn = isbn13(isbn || '').toUpperCase(); title = String(title || '').trim(); author = String(author || '').trim();
  if (!/^(\d{9}[\dX]|\d{13})$/.test(isbn)) isbn = '';
  let trouble = null;
  const signal = AbortSignal.timeout(20000); // for all steps together
  const get = async p => {
    try {
      const r = await fetchImpl('https://openlibrary.org' + p, { signal, headers: { 'user-agent': 'WonderlandStudio/0.2' } });
      if (r.ok) return await r.json();
      if (r.status !== 404) trouble = `Open Library error (${r.status})`;
    } catch { trouble = 'Could not reach Open Library.'; }
    return null;
  };
  const middle = list => { const s = list.filter(n => n >= 20).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
  if (isbn) {
    const e = await get(`/isbn/${isbn}.json`), own = editionPages(e);
    if (own) return { pages: own, reason: 'this edition, from Open Library' };
    const work = e && Array.isArray(e.works) && e.works[0] && String(e.works[0].key);
    if (/^\/works\/OL\d+W$/.test(work || '')) {
      const all = await get(`${work}/editions.json?limit=100`), n = middle(((all && all.entries) || []).map(editionPages));
      if (n) return { pages: n, reason: 'typical of its other editions. Check your copy' };
    }
  }
  for (const q of [isbn && { q: 'isbn:' + isbn }, title && { title, ...(author && { author }) }].filter(Boolean)) {
    const r = await get(`/search.json?${new URLSearchParams({ ...q, fields: 'number_of_pages_median', limit: '5' })}`);
    const n = ((r && r.docs) || []).map(d => Number(d.number_of_pages_median)).find(x => x > 0);
    if (n) return { pages: Math.round(n), reason: 'typical of its editions. Check your copy' };
  }
  if (trouble) throw Object.assign(new Error(trouble), { status: 502 });
  return null;
}

module.exports = { classify, lookupIsbn, pickIsbn, findPages };
