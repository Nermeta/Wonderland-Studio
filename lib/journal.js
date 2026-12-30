/**
 * The travel journal: quick private notes while you're away, gathered into a Journey later.
 *   { "trips": [{ id, name, done }], "notes": [{ id, trip, at, kind, text }],
 *     "pins": [{ id, at, kind, name, note, lat, lng, trip, date }] }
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
const PINS = ['memory', 'favorite', 'learned', 'want']; // named in public/map.js
const firstDate = p => (p.kind === 'want' ? '' : String(p.at).slice(0, 10)); // the day it was pinned, unless you haven't been yet
const MAX = 10000;
const fail = (status, message) => Object.assign(new Error(message), { status });
const idOk = id => { if (!/^[a-z0-9-]{8,64}$/i.test(String(id))) throw fail(400, 'That id is not valid.'); return String(id); };

function make(file) {
  /** A journal that can't be read is never written over. */
  function load() {
    if (!fs.existsSync(file)) return { trips: [], notes: [], pins: [] };
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(j.trips) || !Array.isArray(j.notes)) throw new Error('it is not a journal');
      if (!('pins' in j)) j.pins = []; // from before there was a map
      if (!Array.isArray(j.pins)) throw new Error('its pins are damaged');
      for (const p of j.pins) if (!('date' in p)) p.date = firstDate(p); // from before pins had dates
      return j;
    } catch (e) { throw fail(500, `Your journal can’t be read (${e.message}). Nothing was changed.`); }
  }
  const save = j => { fs.writeFileSync(file, JSON.stringify(j, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 }); return j; };
  const tripOf = (j, id) => { const t = j.trips.find(x => x.id === id); if (!t) throw fail(404, 'That trip is not in your journal.'); return t; };
  const noteOf = (j, id) => { const n = j.notes.find(x => x.id === id); if (!n) throw fail(404, 'That note is not in your journal.'); return n; };
  const pinOf = (j, id) => { const p = j.pins.find(x => x.id === id); if (!p) throw fail(404, 'That pin is not on your map.'); return p; };
  const nameOk = (v, what = 'trip') => { const s = String(v || '').replace(/\s+/g, ' ').trim(); if (!s || s.length > 100) throw fail(400, 'Give the ' + what + ' a name, up to 100 characters.'); return s; };
  const textOk = v => { const s = String(v || '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '').trim(); if (!s) throw fail(400, 'The note is empty.'); if (s.length > MAX) throw fail(400, `A note can be up to ${MAX} characters.`); return s; };
  const kindOk = v => { if (!KINDS.some(k => k.id === v)) throw fail(400, 'That is not a kind of note.'); return v; };

  const timeOk = at => { if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(at))) throw fail(400, 'That is not a time.'); return at; };
  const dateOk = v => { if (v === '') return v; const d = new Date(v + 'T00:00:00Z'); if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || isNaN(d) || d.toISOString().slice(0, 10) !== v) throw fail(400, 'That is not a date.'); return v; };
  const spotOk = (v, most) => { if (typeof v !== 'number' || !(Math.abs(v) <= most)) throw fail(400, 'That is not a place on the map.'); return v; };
  const pinOk = (j, b) => {
    if (!PINS.includes(b.kind)) throw fail(400, 'That is not a kind of pin.');
    return { kind: b.kind, name: nameOk(b.name, 'pin'), note: String(b.note || '').trim() ? textOk(b.note) : '', lat: spotOk(b.lat, 90), lng: spotOk(b.lng, 180), date: dateOk('date' in b ? b.date : firstDate(b)), trip: j.trips.some(t => t.id === b.trip) ? b.trip : '' };
  };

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
      for (const p of j.pins) if (p.trip === id) p.trip = ''; // its pins stay on the map
      return save(j);
    },
    /** Sending the same note twice, after a dropped connection, adds it once. */
    addNote({ id, trip, at, kind, text }) {
      const j = load(); id = idOk(id); tripOf(j, trip);
      timeOk(at);
      if (!j.notes.some(n => n.id === id)) j.notes.push({ id, trip, at, kind: kindOk(kind), text: textOk(text) });
      return save(j);
    },
    editNote(id, b) {
      const j = load(), n = noteOf(j, id);
      if ('text' in b) n.text = textOk(b.text);
      if ('kind' in b) n.kind = kindOk(b.kind);
      return save(j);
    },
    removeNote(id) { const j = load(), n = noteOf(j, id); j.notes = j.notes.filter(x => x !== n); return save(j); },
    addPin(b) {
      const j = load(), id = idOk(b.id), pin = { id, at: timeOk(b.at), ...pinOk(j, b) };
      if (!j.pins.some(p => p.id === id)) j.pins.push(pin);
      return save(j);
    },
    editPin(id, b) { const j = load(), p = pinOf(j, id); Object.assign(p, pinOk(j, { ...p, ...b })); return save(j); },
    removePin(id) { const j = load(), p = pinOf(j, id); j.pins = j.pins.filter(x => x !== p); return save(j); }
  };
}

module.exports = { make, KINDS };
