/** Finds a place by address or name, with OpenStreetMap's search. Only the words typed and the rough area on screen are sent: never a pin. */
const URL_ = 'https://nominatim.openstreetmap.org/search';
const fail = (status, message) => Object.assign(new Error(message), { status });
let turn = Promise.resolve(), last = 0; // their rule: one search a second

async function find({ q, near }, lang) {
  q = String(q || '').replace(/\s+/g, ' ').trim();
  if (!q || q.length > 200) throw fail(400, 'Type an address or a name, up to 200 characters.');
  const p = new URLSearchParams({ format: 'jsonv2', limit: '6', q });
  if (Array.isArray(near) && near.length === 4 && near.every(Number.isFinite)) p.set('viewbox', near.map((n, i) => ((i === 0 || i === 3 ? Math.floor(n * 10) - 1 : Math.ceil(n * 10) + 1) / 10).toFixed(1)).join(',')); // west, north, east, south, widened: prefers what's nearby, doesn't insist
  const mine = turn.then(async () => {
    await new Promise(r => setTimeout(r, Math.max(0, last + 1000 - Date.now()))); last = Date.now();
    let r;
    try { r = await fetch(`${URL_}?${p}`, { headers: { 'User-Agent': 'wonderland-studio', 'Accept-Language': String(lang || 'en').slice(0, 100) }, signal: AbortSignal.timeout(12000) }); }
    catch { throw fail(502, 'The place search didn’t answer. Try again, or tap the map.'); }
    if (!r.ok) throw fail(502, `The place search isn’t available right now (${r.status}). Try again later, or tap the map.`);
    return r.json();
  });
  turn = mine.catch(() => {});
  return (await mine).map(x => ({ name: x.name || '', where: x.display_name, lat: +x.lat, lng: +x.lon })).filter(x => Number.isFinite(x.lat) && Number.isFinite(x.lng));
}
module.exports = { find };
