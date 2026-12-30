/**
 * The travel journal: quick private notes while you're away, gathered into a Journey later.
 *   { "trips": [{ id, name, done }], "notes": [{ id, trip, at, kind, text }] }
 * The website's repository is public, so this is kept beside the Studio's own settings and never in the site folder:
 * nothing here can be committed or published.
 */
const fs = require('fs');

// each kind of note goes under one heading of the Journey template
const KINDS = [
  { id: 'looking', label: 'Looking for', heading: 'What I Went Looking For' },
  { id: 'found', label: 'Found out', heading: 'What I Found' },
  { id: 'surprise', label: 'Surprised me', heading: 'What Surprised Me' },
  { id: 'question', label: 'Still wondering', heading: 'What I\'m Still Wondering' }
];
const MAX = 10000;
const fail = (status, message) => Object.assign(new Error(message), { status });
const idOk = id => { if (!/^[a-z0-9-]{8,64}$/i.test(String(id))) throw fail(400, 'That id is not valid.'); return String(id); };

function make(file) {
  /** A journal that can't be read is never written over. */
  function load() {
    if (!fs.existsSync(file)) return { trips: [], notes: [] };
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(j.trips) || !Array.isArray(j.notes)) throw new Error('it is not a journal');
      return j;
    } catch (e) { throw fail(500, `Your journal can’t be read (${e.message}). Nothing was changed.`); }
  }
  const save = j => { fs.writeFileSync(file, JSON.stringify(j, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 }); return j; };
  const tripOf = (j, id) => { const t = j.trips.find(x => x.id === id); if (!t) throw fail(404, 'That trip is not in your journal.'); return t; };
  const noteOf = (j, id) => { const n = j.notes.find(x => x.id === id); if (!n) throw fail(404, 'That note is not in your journal.'); return n; };
  const nameOk = v => { const s = String(v || '').replace(/\s+/g, ' ').trim(); if (!s || s.length > 100) throw fail(400, 'Give the trip a name, up to 100 characters.'); return s; };
  const textOk = v => { const s = String(v || '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '').trim(); if (!s) throw fail(400, 'The note is empty.'); if (s.length > MAX) throw fail(400, `A note can be up to ${MAX} characters.`); return s; };
  const kindOk = v => { if (!KINDS.some(k => k.id === v)) throw fail(400, 'That is not a kind of note.'); return v; };

  return {
    all: load,
    addTrip({ id, name }) {
      const j = load(); id = idOk(id);
      if (!j.trips.some(t => t.id === id)) j.trips.push({ id, name: nameOk(name), done: false });
      return save(j);
    },
    editTrip(id, b) {
      const j = load(), t = tripOf(j, id);
      if ('name' in b) t.name = nameOk(b.name);
      if ('done' in b) t.done = !!b.done;
      return save(j);
    },
    removeTrip(id) {
      const j = load(), t = tripOf(j, id);
      if (j.notes.some(n => n.trip === id)) throw fail(400, 'Delete this trip’s notes first.');
      j.trips = j.trips.filter(x => x !== t);
      return save(j);
    },
    /** Sending the same note twice, after a dropped connection, adds it once. */
    addNote({ id, trip, at, kind, text }) {
      const j = load(); id = idOk(id); tripOf(j, trip);
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(at))) throw fail(400, 'That is not a time.');
      if (!j.notes.some(n => n.id === id)) j.notes.push({ id, trip, at, kind: kindOk(kind), text: textOk(text) });
      return save(j);
    },
    editNote(id, b) {
      const j = load(), n = noteOf(j, id);
      if ('text' in b) n.text = textOk(b.text);
      if ('kind' in b) n.kind = kindOk(b.kind);
      return save(j);
    },
    removeNote(id) { const j = load(), n = noteOf(j, id); j.notes = j.notes.filter(x => x !== n); return save(j); }
  };
}

module.exports = { make, KINDS };
