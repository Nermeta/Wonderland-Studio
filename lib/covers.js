/**
 * Book covers, found the way the website's own build finds them (its scripts/fetch-covers.js): this edition's cover,
 * else any edition of the same book by ISBN, else by title and author. Kept outside the site folder, so a cover never
 * shows up as a change to publish.
 */
const fs = require('fs');
const path = require('path');

const DAY = 864e5;
const isJpeg = b => b.length >= 2000 && b[0] === 0xff && b[1] === 0xd8; // Open Library sends a tiny blank picture for "none"

function make(dir) {
  const none = new Map(), busy = new Map(); // isbn → when we last found nothing · isbn → lookup under way
  const get = async (url, as) => {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'WonderlandStudio/0.2' } });
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { missing: r.status === 404 });
    return as === 'json' ? r.json() : Buffer.from(await r.arrayBuffer());
  };

  async function look(isbn, title, author) {
    let failed = false;
    const attempt = async fn => { try { return await fn(); } catch (e) { if (!e.missing) failed = true; return null; } };
    const image = url => attempt(async () => { const b = await get(url); return isJpeg(b) ? b : null; });
    let buf = await image(`https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg?default=false`);
    const searches = [new URLSearchParams({ q: 'isbn:' + isbn }), title && new URLSearchParams({ title, ...(author && { author }) })].filter(Boolean);
    for (const q of searches) {
      if (buf) break;
      const found = await attempt(() => get(`https://openlibrary.org/search.json?${q}&fields=cover_i&limit=5`, 'json'));
      const hit = found && (found.docs || []).find(d => Number.isInteger(d.cover_i) && d.cover_i > 0);
      if (hit) buf = await image(`https://covers.openlibrary.org/b/id/${hit.cover_i}-M.jpg`);
    }
    if (!buf) { if (!failed) none.set(isbn, Date.now()); return null; } // an outage is not "no cover": ask again next time
    const file = path.join(dir, isbn + '.jpg');
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(file, buf);
    return file;
  }

  /** Path of the cover picture, or null. */
  async function find({ isbn, title = '', author = '' }) {
    isbn = String(isbn || '').replace(/[^0-9Xx]/g, '').toUpperCase();
    if (!/^(\d{9}[\dX]|\d{13})$/.test(isbn)) return null;
    const file = path.join(dir, isbn + '.jpg');
    if (fs.existsSync(file)) return file;
    if (Date.now() - (none.get(isbn) || 0) < DAY) return null;
    if (!busy.has(isbn)) busy.set(isbn, look(isbn, String(title).trim(), String(author).trim()).finally(() => busy.delete(isbn)));
    return busy.get(isbn);
  }
  return { find };
}

module.exports = { make };
