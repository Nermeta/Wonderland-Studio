/** Covers (stand-in for Open Library) and the built website (a stand-in for Jekyll that copies the site). */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-preview-'));
const jpg = n => Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(3000, n)]);

(async () => {
  // covers
  const realFetch = global.fetch, asked = []; let world = {};
  global.fetch = async url => { asked.push(url); const k = Object.keys(world).find(x => url.includes(x)), v = k && world[k]; if (v === 'down') throw new Error('down'); return v ? new Response(v) : new Response('', { status: 404 }); };
  const C = d => require('../lib/covers').make(path.join(tmp, d)), book = { isbn: '978-0-7704-3619-3', title: 'Countdown', author: 'Zetter' };
  world = { '/b/isbn/9780770436193': jpg(1) };
  assert.strictEqual(fs.readFileSync(await C('a').find(book))[5], 1);
  world = { '/b/isbn/': Buffer.alloc(43), 'q=isbn%3A9780770436193': '{"docs":[{},{"cover_i":77}]}', '/b/id/77-': jpg(2) };
  const c = C('b'); assert.strictEqual(fs.readFileSync(await c.find(book))[5], 2, 'another edition');
  const n = asked.length; await c.find(book); assert.strictEqual(asked.length, n, 'kept for next time');
  world = { 'q=isbn': '{"docs":[]}', 'title=Countdown&author=Zetter': '{"docs":[{"cover_i":88}]}', '/b/id/88-': jpg(3) };
  assert.strictEqual(fs.readFileSync(await C('c').find(book))[5], 3, 'by title and author');
  world = { 'search.json': 'down' }; const d = C('d'); assert.strictEqual(await d.find(book), null);
  world = { '/b/isbn/': jpg(4) }; assert.ok(await d.find(book), 'an outage is tried again');
  for (const isbn of ['', '../../etc/passwd', '123']) assert.strictEqual(await d.find({ isbn }), null);
  global.fetch = realFetch;

  // website preview
  const site = path.join(tmp, 'site'), bin = path.join(tmp, 'bundle');
  const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(site, f)), { recursive: true }); fs.writeFileSync(path.join(site, f), s); };
  put('_config.yml', 'collections:\n  tutorials:\n    output: true\n    permalink: /tutorials/:name/\n'); put('assets/a.css', 'css'); put('tutorials/x/index.html', 'draft x'); put('.git/secret', 'no'); put('Gemfile', '');
  fs.writeFileSync(bin, '#!/bin/sh\nenv > "$HOME/env"\n[ -f "$5/fail" ] && { echo "  Liquid Exception: Unknown tag in $5/_tutorials/x.md" >&2; exit 1; }\ncp -r "$5" "$7"\n', { mode: 0o755 });
  process.env.GITHUB_TOKEN = 'tok-123'; process.env.ANTHROPIC_API_KEY = 'key-123';
  const P = require('../lib/preview').make({ repo: site, dir: path.join(tmp, 'p'), bundle: bin });
  fs.mkdirSync(path.join(tmp, 'p')); fs.writeFileSync(path.join(tmp, 'c.jpg'), jpg(1));
  await P.build([['978-1', path.join(tmp, 'c.jpg')]]);
  assert.ok(P.has('/tutorials/x/') && P.has('/assets/a.css') && P.has('/assets/images/covers/978-1.jpg'));
  assert.ok(!P.has('/') && !P.has('/nope') && !P.has('/../env') && !P.has('/%2e%2e/env') && !P.has('/.git/secret'));
  assert.ok(!/123/.test(fs.readFileSync(path.join(tmp, 'p/env'), 'utf8').replace(/PATH=.*/g, '')), 'no keys reach the site build');
  assert.ok(!fs.existsSync(path.join(site, 'assets/images')), 'the site folder is untouched');
  fs.rmSync(P.out, { recursive: true }); await P.build([], async dir => fs.writeFileSync(path.join(dir, 'assets/a.css'), 'newer')); assert.strictEqual(fs.readFileSync(path.join(P.out, 'assets/a.css'), 'utf8'), 'newer'); assert.strictEqual(fs.readFileSync(path.join(site, 'assets/a.css'), 'utf8'), 'css');
  put('fail', ''); await assert.rejects(P.build([]), /could not be built: Liquid Exception: Unknown tag in _tutorials\/x\.md/);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('preview tests passed');
})().catch(e => { console.error(e); process.exit(1); });
