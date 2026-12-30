/**
 * The daily log: one small file a day in the website's _data/daily folder, covering every subject you practiced.
 *   { "skills": { "<subject>": { "did": ["stances"], "minutes": 40, "note": "…", "private": true } } }
 * The website lists these under "Recent practice" on each subject's page. `private` keeps the note off the page.
 */
const fs = require('fs');
const path = require('path');

const DIR = '_data/daily';
const fail = message => Object.assign(new Error(message), { status: 400 });
const line = (v, max, what) => {
  const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  if (s.length > max) throw fail(`${what} can be up to ${max} characters.`);
  return s;
};

function dateOk(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = new Date(d + 'T00:00:00Z');
  return !isNaN(t) && t.toISOString().slice(0, 10) === d;
}

/** Only what was filled in, checked. Subjects you did nothing for are left out. */
function clean(skills) {
  const out = {};
  for (const [slug, v] of Object.entries(skills && typeof skills === 'object' && !Array.isArray(skills) ? skills : {})) {
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(slug) || !v || typeof v !== 'object') throw fail('That is not a subject.');
    const did = [...new Set((Array.isArray(v.did) ? v.did : []).map(x => line(x, 80, 'Each thing you did')).filter(Boolean))];
    if (did.length > 40) throw fail('That is more than 40 things for one subject.');
    const typed = v.minutes == null ? '' : String(v.minutes).trim(), minutes = Number(typed);
    if (typed && (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440)) throw fail('Minutes must be a whole number, up to 1440 in a day.');
    const note = line(v.note, 500, 'A note');
    if (!did.length && !minutes && !note) continue;
    out[slug] = { ...(did.length && { did }), ...(minutes && { minutes }), ...(note && { note }), ...(note && v.private && { private: true }) };
  }
  return out;
}

function make(repo) {
  const file = date => path.join(repo, DIR, date + '.json');

  function read(date) {
    const f = file(date), rel = `${DIR}/${date}.json`;
    if (!fs.existsSync(f)) return { date, skills: {}, mtime: null, file: rel };
    let data;
    try { data = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { throw Object.assign(new Error(`${rel} can’t be read: ${e.message}`), { status: 500 }); }
    return { date, skills: (data && data.skills) || {}, mtime: fs.statSync(f).mtimeMs, file: rel };
  }

  /** Newest first. A file that can't be read is still listed, so it can be found. */
  function list() {
    const dir = path.join(repo, DIR);
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter(f => f.endsWith('.json') && dateOk(f.slice(0, -5))).sort().reverse().map(f => {
      const date = f.slice(0, -5);
      try {
        const all = Object.entries(read(date).skills);
        return { date, skills: all.map(([slug]) => slug), minutes: all.reduce((n, [, v]) => n + (v.minutes || 0), 0) };
      } catch { return { date, skills: [], minutes: 0, error: true }; }
    });
  }

  /** Saving an empty day removes it. */
  function write(date, skills) {
    const next = clean(skills), f = file(date);
    if (!Object.keys(next).length) fs.rmSync(f, { force: true });
    else {
      const text = JSON.stringify({ skills: next }, null, 2) + '\n';
      fs.mkdirSync(path.dirname(f), { recursive: true });
      if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== text) fs.writeFileSync(f, text);
    }
    return read(date);
  }

  const dateOf = p => { const m = p.match(/^_data\/daily\/(\d{4}-\d{2}-\d{2})\.json$/); return m && dateOk(m[1]) ? m[1] : null; };
  return { read, list, write, dateOk, dateOf };
}

module.exports = { make, clean };
