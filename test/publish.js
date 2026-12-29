/** Drafts, ready pages and going live, against a throwaway "GitHub": a bare repo plus a stand-in API that really merges. */
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-publish-'));
const g = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, stdio: 'pipe' }).toString().trim();
const origin = path.join(tmp, 'origin.git'), other = path.join(tmp, 'other'), site = path.join(tmp, 'site');
const put = (root, f, s) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); };
const page = (t, b) => `---\ntitle: "${t}"\n---\n\n${b}\n`;
g(['init', '-q', '--bare', '-b', 'main', origin], tmp); g(['clone', '-q', origin, other], tmp); g(['checkout', '-qB', 'main'], other);
put(other, '_config.yml', 'title: T\n'); for (const n of ['one', 'two', 'three']) put(other, `_book-reviews/${n}.md`, page(n, 'Live ' + n));
const remote = m => { g(['add', '-A'], other); g(['commit', '-qm', m], other); g(['push', '-q', 'origin', 'main'], other); };
remote('start'); g(['clone', '-q', origin, site], tmp);
g(['remote', 'set-url', 'origin', 'https://github.com/o/r'], site); g(['config', `url.${origin}.insteadOf`, 'https://github.com/o/r'], site);
g(['config', 'user.name', 't'], site); g(['config', 'user.email', 't@example.com'], site);

Object.assign(process.env, { JEKYLL_REPO: site, STUDIO_CONFIG: path.join(tmp, 'c.json'), STUDIO_TEMPLATES: path.join(tmp, 't.json'), GITHUB_TOKEN: 'tok' });
const prs = [], gh = { down: false, busy: 0 }, realFetch = global.fetch, J = (o, status = 200) => new Response(JSON.stringify(o), { status });
const mergePr = p => { g(['fetch', '-q'], other); g(['reset', '-q', '--hard', 'origin/main'], other); g(['merge', '-q', '--no-ff', '-m', 'Merge', 'origin/' + p.ref], other); g(['push', '-q', 'origin', 'main'], other); p.merged_at = 'x'; p.state = 'closed'; };
const api = (url, o) => {
  if (gh.down) return J({ message: 'down' }, 500);
  const m = url.match(/\/pulls\/(\d+)\/merge$/), b = o.body && JSON.parse(o.body);
  if (m) { const p = prs[m[1] - 1]; if (gh.busy-- > 0) return J({ message: 'not mergeable' }, 405); if (b.sha !== p.head.sha) return J({}, 409); mergePr(p); return J({ merged: true }); }
  if (o.method === 'POST') { const p = { number: prs.length + 1, html_url: 'https://github.com/o/r/pull/' + (prs.length + 1), title: b.title, body: b.body, state: 'open', merged_at: null, ref: b.head, head: { sha: g(['rev-parse', 'refs/heads/' + b.head], origin) } }; prs.push(p); return J(p, 201); }
  const head = new URL(url).searchParams.get('head').split(':')[1]; return J(prs.filter(p => p.ref === head));
};
global.fetch = (u, o) => (String(u).startsWith('https://api.github.com/') ? Promise.resolve(api(String(u), o)) : realFetch(u, o));

const app = require('../server');
(async () => {
  const srv = app.listen(0, '127.0.0.1'); await new Promise(r => srv.once('listening', r));
  const call = async (p, body, method = body ? 'POST' : 'GET') => {
    const r = await realFetch(`http://127.0.0.1:${srv.address().port}${p}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const ok = async (...a) => { const r = await call(...a); assert.ok(r.status < 300, `${a[0]}: ${r.error}`); return r; };
  const states = r => Object.fromEntries(r.items.map(i => [path.basename(i.path, '.md'), i.state]));
  const R = n => `_book-reviews/${n}.md`, disk = n => fs.readFileSync(path.join(site, R(n)), 'utf8'), live = n => g(['show', 'main:' + R(n)], origin);
  const mark = (ready, ...n) => ok('/api/publish/ready', { paths: n.map(R), ready });

  assert.deepStrictEqual((await ok('/api/publish')).items, []);
  put(site, R('one'), page('one', 'Edited one')); put(site, R('two'), page('two', 'Half-written')); put(site, R('new'), page('new', 'Brand new'));
  put(site, '.studio-trash/x.md', 'x');
  assert.deepStrictEqual(states(await ok('/api/publish')), { one: 'draft', two: 'draft', new: 'draft' });

  // editing a ready page makes it a draft again, and only ready pages can be published
  await mark(true, 'one', 'new'); put(site, R('one'), page('one', 'Edited one again'));
  assert.deepStrictEqual(states(await ok('/api/publish')), { one: 'draft', two: 'draft', new: 'ready' });
  assert.strictEqual((await call('/api/publish', { paths: [R('two')], title: 'x' })).status, 409);
  assert.strictEqual((await call('/api/publish', { paths: [R('new')], title: '' })).status, 400);
  fs.rmSync(path.join(site, R('three'))); await mark(true, 'one', 'three');

  // publish: ready pages only; drafts, branch and staging area untouched
  const before = [g(['rev-parse', 'HEAD'], site), g(['status', '--porcelain'], site)];
  let r = await ok('/api/publish', { paths: ['one', 'new', 'three'].map(R), title: 'Three things' });
  assert.strictEqual(r.warning, null); assert.deepStrictEqual(states(r), { one: 'waiting', two: 'draft', new: 'waiting', three: 'waiting' });
  assert.deepStrictEqual([g(['rev-parse', 'HEAD'], site), g(['status', '--porcelain'], site)], before);
  assert.deepStrictEqual(g(['diff', '--name-status', 'main', r.branch], origin).split('\n'), [`A\t${R('new')}`, `M\t${R('one')}`, `D\t${R('three')}`]);
  assert.ok(!g(['log', '-p', r.branch], origin).includes('Half-written'), 'a draft never reaches GitHub');
  assert.match(live('one'), /Live one/);

  // edit a waiting page, then go live: the newer edit is kept as a draft
  put(site, R('new'), page('new', 'Newer edit')); await mark(true, 'new');
  assert.match((await call('/api/publish', { paths: [R('new')], title: 'x' })).error, /still waiting/); await mark(false, 'new');
  gh.busy = 1; r = await ok('/api/publish/live', { branch: r.branch });
  assert.strictEqual(r.note, null); assert.deepStrictEqual(r.pending, []); assert.deepStrictEqual(states(r), { two: 'draft', new: 'draft' });
  assert.match(live('one'), /Edited one again/); assert.match(live('new'), /Brand new/); assert.match(disk('new'), /Newer edit/); assert.match(disk('two'), /Half-written/);
  assert.strictEqual(g(['rev-parse', 'HEAD'], site), g(['rev-parse', 'main'], origin)); assert.strictEqual(g(['branch'], origin), '* main', 'its branch is cleaned up');
  await mark(true, 'new'); r = await ok('/api/publish', { paths: [R('new')], title: 'Newer' });

  // merged on GitHub instead, while other work landed there too
  mergePr(prs[1]); put(other, R('one'), page('one', 'From elsewhere')); put(other, R('four'), page('four', 'Four')); remote('elsewhere');
  r = await ok('/api/publish/refresh', {});
  assert.deepStrictEqual([states(r), r.pending, r.note], [{ two: 'draft' }, [], null]); assert.match(disk('one'), /From elsewhere/); assert.match(disk('four'), /Four/);

  // the same page changed in both places: nothing is overwritten either way
  put(other, R('two'), page('two', 'Theirs')); put(other, R('one'), page('one', 'More')); remote('clash');
  r = await ok('/api/publish/refresh', {}); assert.match(r.note, /two/); assert.match(disk('two'), /Half-written/); assert.match(disk('one'), /From elsewhere/);
  // this copy could not catch up, but previews still use the live site's newer files, except the ones being edited
  put(other, 'assets/js/recipe.js', '// new drawing'); put(other, 'assets/js/amounts.js', '// new amounts'); remote('recipes'); g(['fetch', '-q', 'origin'], site);
  assert.ok(!fs.existsSync(path.join(site, 'assets/js/recipe.js'))); assert.match((await ok('/api/recipe-parts')).js, /new amounts[\s\S]*new drawing/);
  put(site, 'assets/js/recipe.js', '// mine'); assert.match((await ok('/api/recipe-parts')).js, /mine/); fs.rmSync(path.join(site, 'assets/js/recipe.js'));
  await mark(true, 'two'); assert.match((await call('/api/publish', { paths: [R('two')], title: 'x' })).error, /also changed on GitHub|was also changed/); assert.match(live('two'), /Theirs/);

  // two versions of a page: keep yours, or take the website's and keep yours in the trash
  assert.strictEqual((await ok('/api/newer')).behind, true); assert.strictEqual((await call('/api/publish/choose', { path: R('one'), keep: 'website' })).status, 409);
  r = await ok('/api/publish/choose', { path: R('two'), keep: 'mine' }); assert.strictEqual(r.note, null); assert.match(disk('two'), /Half-written/); assert.match(disk('one'), /More/);
  assert.strictEqual((await ok('/api/newer')).behind, false); assert.ok(!r.items.find(i => i.path === R('two')).stale);
  put(other, R('two'), page('two', 'Theirs again')); remote('clash 2'); r = await ok('/api/publish/refresh', {}); assert.match(r.note, /two/);
  r = await ok('/api/publish/choose', { path: R('two'), keep: 'website' }); assert.strictEqual(r.note, null); assert.match(disk('two'), /Theirs again/); assert.ok(!('two' in states(r)));
  const bin = path.join(site, '.studio-trash'), old = fs.readdirSync(bin).find(f => /two/.test(f)); assert.match(fs.readFileSync(path.join(bin, old), 'utf8'), /Half-written/);

  // GitHub's API fails after the push: nothing is lost, and taking it back returns the page to ready
  put(site, R('five'), page('five', 'Five')); await mark(true, 'five'); gh.down = true;
  r = await ok('/api/publish', { paths: [R('five')], title: 'Five' }); assert.match(r.warning, /not opened/); assert.strictEqual(r.pending[0].number, null); gh.down = false;
  assert.strictEqual((await call('/api/publish/live', { branch: r.branch })).status, 400);
  r = await ok('/api/publish/take-back', { branch: r.branch }); assert.strictEqual(states(r).five, 'ready'); assert.ok(!/five/.test(g(['branch'], origin)));

  // changed on GitHub after publishing: not merged from here
  r = await ok('/api/publish', { paths: [R('five')], title: 'Five' }); prs[prs.length - 1].head.sha = 'f'.repeat(40);
  assert.match((await call('/api/publish/live', { branch: r.branch })).error, /changed on GitHub/); await ok('/api/publish/take-back', { branch: r.branch });

  // a badge picture goes with its emblem
  put(site, 'assets/images/badges/b.png', 'png'); put(site, '_certifications/c.md', '---\ntitle: "C"\nbadge_image: /assets/images/badges/b.png\n---\n');
  r = await ok('/api/publish/ready', { paths: ['_certifications/c.md'], ready: true });
  assert.strictEqual(r.items.find(i => i.path.endsWith('b.png')).with, '_certifications/c.md');
  r = await ok('/api/publish', { paths: ['_certifications/c.md'], title: 'C' }); assert.match(g(['ls-tree', '-r', '--name-only', r.branch], origin), /badges\/b\.png/);

  // one step: publish and go live; if GitHub will not merge, the page waits and can be retried
  put(site, R('six'), page('six', 'Six')); await mark(true, 'six');
  r = await ok('/api/publish', { paths: [R('six')], title: 'Six', live: true });
  assert.strictEqual(r.live, true); assert.ok(!('six' in states(r))); assert.match(live('six'), /Six/); assert.ok(!/six/.test(g(['branch'], origin)));
  put(site, R('six'), page('six', 'Six again')); await mark(true, 'six'); gh.busy = 99;
  r = await ok('/api/publish', { paths: [R('six')], title: 'Six again', live: true });
  assert.strictEqual(r.live, false); assert.match(r.warning, /Not live yet/); assert.strictEqual(states(r).six, 'waiting'); assert.ok(!/again/.test(live('six')));
  gh.busy = 0; r = await ok('/api/publish/live', { branch: r.pending.find(p => p.title === 'Six again').branch }); assert.match(live('six'), /Six again/);

  srv.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log('publishing tests passed');
})().catch(e => { console.error(e); process.exit(1); });
