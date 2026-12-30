/**
 * Drafts, ready pages and publishing.
 *
 * Saved work that is not on the live site is a draft until it is marked ready. Publishing builds a commit straight
 * from GitHub's main plus the ready files, so drafts, the current branch and git's staging area are never touched.
 * Marks are kept in .git/studio-publish.json, tied to the exact content: editing a ready page makes it a draft again.
 */
const fs = require('fs');
const path = require('path');

const GONE = 'deleted';
const fail = (status, message) => Object.assign(new Error(message), { status });
const lines = s => s.split('\0').filter(Boolean);
const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** git(args, env) runs git in repo · describe(path) → { title, … } · needs(path) → files that must go with it */
function make({ repo, git, github, web, describe, needs, prefix, ignore, stash = () => {} }) {
  const file = path.join(repo, '.git', 'studio-publish.json');
  const load = () => { try { return { ready: {}, pending: [], published: {}, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { return { ready: {}, pending: [], published: {} }; } };
  const store = s => { fs.writeFileSync(file + '.tmp', JSON.stringify(s)); fs.renameSync(file + '.tmp', file); };
  const tryGit = async (...a) => { try { return (await git(...a)).trim(); } catch { return null; } };

  async function mainName() {
    for (const b of ['main', 'master']) if (await tryGit(['rev-parse', '--verify', '-q', `refs/remotes/origin/${b}`])) return b;
    throw fail(400, 'This site folder is not connected to GitHub yet.');
  }

  /** path → content id, in a commit */
  async function blobs(ref, paths) {
    const out = {};
    if (paths.length) for (const l of lines(await git(['ls-tree', '-r', '-z', ref, '--', ...paths]))) { const [meta, p] = l.split('\t'); out[p] = meta.split(' ')[2]; }
    return out;
  }
  /** path → content id, on disk */
  async function onDisk(paths) {
    const out = {}, here = paths.filter(p => fs.existsSync(path.join(repo, p)));
    if (here.length) (await git(['hash-object', '--', ...here])).trim().split('\n').forEach((h, i) => { out[here[i]] = h; });
    return out;
  }

  /** Everything that differs from the live site. */
  async function list(s = load()) {
    const main = await mainName(), live = `refs/remotes/origin/${main}`;
    const base = (await git(['merge-base', 'HEAD', live])).trim();
    const paths = [...new Set([
      ...lines(await git(['diff', '--name-only', '--no-renames', '-z', base])),
      ...lines(await git(['ls-files', '--others', '--exclude-standard', '-z']))
    ])].filter(p => !ignore(p));
    const [now, then, disk] = [await blobs(live, paths), await blobs(base, paths), await onDisk(paths)];
    const items = [];
    for (const p of paths) {
      if ((disk[p] || null) === (now[p] || null)) continue;
      const id = disk[p] || GONE, waiting = s.pending.find(x => p in x.paths);
      items.push({
        path: p, id, ...describe(p),
        change: !disk[p] ? 'removed' : now[p] ? 'updated' : 'new',
        state: waiting && waiting.paths[p] === id ? 'waiting' : s.ready[p] === id ? 'ready' : 'draft',
        waiting: waiting ? waiting.branch : null,
        stale: (now[p] || null) !== (then[p] || null) && s.published[p] !== (now[p] || GONE)
      });
    }
    // a new badge picture travels with its emblem instead of being listed by itself
    const byPath = new Map(items.map(i => [i.path, i]));
    for (const i of items) if (i.change !== 'removed') for (const n of needs(i.path)) if (byPath.has(n) && !byPath.get(n).with) byPath.get(n).with = i.path;
    return { main, live, base, items };
  }

  const view = async (s = load()) => {
    const { main, items } = await list(s);
    return { main, items: items.map(({ id, ...i }) => i), pending: s.pending.map(({ paths, ...p }) => ({ ...p, files: Object.keys(paths) })) };
  };

  async function mark(paths, ready) {
    const s = load(), { items } = await list(s);
    for (const p of paths) {
      const it = items.find(i => i.path === p);
      if (ready && it) s.ready[p] = it.id; else delete s.ready[p];
    }
    store(s);
    return view(s);
  }

  async function publish(paths, title) {
    await git(['fetch', '--prune', 'origin']);
    const s = load(), { main, live, items } = await list(s);
    const picked = items.filter(i => paths.includes(i.path));
    if (!picked.length || picked.length !== new Set(paths).size || picked.some(i => i.state !== 'ready')) throw fail(409, 'Some of these pages changed since the list was drawn. Check it and publish again.');
    const all = [...picked];
    for (const i of picked) for (const n of i.change === 'removed' ? [] : needs(i.path)) { const x = items.find(y => y.path === n); if (x && !all.includes(x)) all.push(x); }
    const busy = all.find(i => i.waiting);
    if (busy) throw fail(409, `An earlier version of “${busy.title}” is still waiting. Put that live or take it back first.`);
    const stale = all.find(i => i.stale);
    if (stale) throw fail(409, `“${stale.title}” was also changed on GitHub since you started on it. Publishing would undo that change, so nothing was sent.`);

    // The commit is GitHub's main plus these files, made in a separate staging area.
    const env = { GIT_INDEX_FILE: path.join(repo, '.git', 'studio-publish.index') };
    let commit;
    try {
      await git(['read-tree', live], env);
      for (const i of all) {
        if (i.id === GONE) { await git(['update-index', '--force-remove', '--', i.path], env); continue; }
        const id = (await git(['hash-object', '-w', '--', i.path])).trim();
        if (id !== i.id) throw fail(409, `“${i.title}” changed while publishing. Try again.`);
        await git(['update-index', '--add', '--cacheinfo', `100644,${id},${i.path}`], env);
      }
      const tree = (await git(['write-tree'], env)).trim();
      commit = (await git(['commit-tree', tree, '-p', live, '-m', title])).trim();
    } finally { fs.rmSync(env.GIT_INDEX_FILE, { force: true }); }

    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-$/, '') || 'pages';
    const stem = `${prefix()}${new Date().toISOString().slice(0, 10)}-${slug}`;
    let branch = stem;
    for (let n = 2; await tryGit(['rev-parse', '--verify', '-q', `refs/remotes/origin/${branch}`]); n++) branch = `${stem}-${n}`;
    await git(['push', 'origin', `${commit}:refs/heads/${branch}`]);

    const site = await web();
    const job = { branch, title, sha: commit, number: null, url: `${site}/compare/${main}...${branch}?expand=1`, paths: Object.fromEntries(all.map(i => [i.path, i.id])) };
    s.pending.push(job); store(s); // noted before asking GitHub, so a failure below loses nothing
    let warning = null;
    try {
      const tok = await github.token();
      if (!tok) throw new Error('The Studio is not signed in to GitHub.');
      const pr = await github.create(tok, site, { branch, base: main, title, body: all.map(i => `- ${i.change}: ${i.title}`).join('\n') });
      job.number = pr.number; job.url = pr.url; store(s);
    } catch (e) { warning = `The pages are on GitHub, but the pull request was not opened: ${e.message}`; }
    return { ...(await view(s)), branch, warning };
  }

  /** Publish and go live in one step. If GitHub will not merge it, the pages stay waiting and nothing is lost. */
  async function publishLive(paths, title) {
    const sent = await publish(paths, title);
    if (sent.warning) return { ...sent, live: false };
    try { return { ...(await goLive(sent.branch)), live: true }; }
    catch (e) {
      if (!load().pending.some(x => x.branch === sent.branch)) return { ...(await view()), live: true, warning: `It is live, but this copy could not be updated: ${e.message}` };
      return { ...(await view()), live: false, warning: `Not live yet: ${e.message}` };
    }
  }

  const finish = (s, job) => {
    for (const [p, id] of Object.entries(job.paths)) { s.published[p] = id; if (s.ready[p] === id) delete s.ready[p]; }
    s.pending = s.pending.filter(x => x !== job);
  };
  const jobOf = (s, branch) => { const j = s.pending.find(x => x.branch === branch); if (!j) throw fail(404, 'That is no longer waiting.'); return j; };

  /** Merge the pull request, which is what publishes the live site. */
  async function goLive(branch) {
    const s = load(), job = jobOf(s, branch);
    if (!job.number) throw fail(400, 'This has no pull request yet. Open it on GitHub first.');
    await github.merge(await github.token(), await web(), job.number, job.sha);
    finish(s, job); store(s);
    await tryGit(['push', 'origin', '--delete', branch]); // GitHub may already have removed it
    return refresh();
  }

  /** Deleting the branch closes its pull request; the pages go back to ready. */
  async function takeBack(branch) {
    const s = load(), job = jobOf(s, branch);
    await git(['fetch', '--prune', 'origin']);
    if (await tryGit(['rev-parse', '--verify', '-q', `refs/remotes/origin/${branch}`])) await git(['push', 'origin', '--delete', branch]);
    s.pending = s.pending.filter(x => x !== job); store(s);
    return refresh();
  }

  /** Learn what happened on GitHub, and bring merged work into this copy without disturbing drafts. */
  async function refresh() {
    await git(['fetch', '--prune', 'origin']);
    const s = load(), live = `refs/remotes/origin/${await mainName()}`, tok = s.pending.length ? await github.token() : '';
    const site = s.pending.length ? await web() : '';
    for (const job of [...s.pending]) {
      const paths = Object.keys(job.paths), there = await blobs(live, paths);
      if (paths.every(p => (there[p] || GONE) === job.paths[p])) { finish(s, job); continue; }
      if (!tok) continue;
      const pr = await github.find(tok, site, job.branch).catch(() => null);
      if (!pr) continue;
      if (pr.state === 'MERGED') finish(s, job);
      else if (pr.state === 'CLOSED') s.pending = s.pending.filter(x => x !== job);
      else Object.assign(job, { number: pr.number, url: pr.url });
    }
    store(s);
    const note = await catchUp(s);
    return { ...(await view(s)), note };
  }

  /** Move a clean-of-commits main up to GitHub's, keeping every unpublished edit. Changes nothing if any file clashes. */
  async function catchUp(s) {
    const main = await mainName(), live = `refs/remotes/origin/${main}`;
    if ((await tryGit(['symbolic-ref', '--short', '-q', 'HEAD'])) !== main) return null;
    if ((await tryGit(['merge-base', '--is-ancestor', 'HEAD', live])) === null) return `Your copy of ${main} has commits of its own, so it was not updated.`;
    const paths = lines(await git(['diff', '--name-only', '--no-renames', '-z', 'HEAD', live]));
    if (!paths.length) return null;
    const [old, next, disk] = [await blobs('HEAD', paths), await blobs(live, paths), await onDisk(paths)];
    const update = [], remove = [], clash = [];
    for (const p of paths) {
      const d = disk[p] || null, n = next[p] || null;
      if (d === n) continue;
      if (d === (old[p] || null)) (n ? update : remove).push(p);
      else if (s.published[p] !== (n || GONE)) clash.push(p); // else: edited again after it was published, so keep the edit
    }
    if (clash.length) return `GitHub has newer work, but ${count(clash.length, 'page')} you are editing changed there too (${clash.map(p => describe(p).title).join(', ')}). Nothing was updated yet: choose which version to keep, below.`;
    if (update.length) await git(['checkout', live, '--', ...update]);
    for (const p of remove) fs.rmSync(path.join(repo, p), { force: true });
    await git(['update-ref', 'HEAD', live]);
    await git(['read-tree', 'HEAD']);
    await tryGit(['update-index', '-q', '--refresh']);
    return null;
  }

  /** Is there anything on the live site this copy doesn't have? Only looks, so nothing needs storing. */
  async function look() {
    const main = await mainName(); await git(['fetch', '--prune', 'origin']);
    if ((await tryGit(['symbolic-ref', '--short', '-q', 'HEAD'])) !== main) return { behind: false };
    return { behind: (await git(['rev-parse', 'HEAD'])).trim() !== (await git(['rev-parse', `refs/remotes/origin/${main}`])).trim() };
  }

  /** A page changed both here and on GitHub: keep this one, or take the website's and put this one in the trash. */
  async function choose(p, mine) {
    await git(['fetch', '--prune', 'origin']);
    const s = load(), { live, items } = await list(s), it = items.find(i => i.path === p);
    if (!it || !it.stale) throw fail(409, 'That page no longer has two versions. Check the list again.');
    if (it.waiting) throw fail(409, `An earlier version of “${it.title}” is still waiting. Put that live or take it back first.`);
    const now = (await blobs(live, [p]))[p] || null;
    if (mine) s.published[p] = now || GONE; // seen, so publishing this copy replaces it on purpose
    else {
      if (it.id !== GONE) stash(p);
      if (now) await git(['checkout', live, '--', p]);
      delete s.ready[p];
    }
    store(s);
    return refresh();
  }

  /** Catch up without asking GitHub anything else, for when the Studio wakes up. */
  const sync = () => catchUp(load());

  /**
   * The live site's files that are newer than this copy's and that you haven't edited, for previews. This copy can stay
   * behind (another branch, or a clash with a draft), and a preview drawn with old files would not match the website.
   */
  async function newer() {
    const live = `refs/remotes/origin/${await mainName()}`, base = (await git(['merge-base', 'HEAD', live])).trim();
    const paths = lines(await git(['diff', '--name-only', '--no-renames', '-z', base, live]));
    if (!paths.length) return { live, update: [], remove: [] };
    const [then, now, disk] = [await blobs(base, paths), await blobs(live, paths), await onDisk(paths)];
    const mine = paths.filter(p => (disk[p] || null) === (then[p] || null));
    return { live, update: mine.filter(p => now[p]), remove: mine.filter(p => !now[p]) };
  }

  return { sync, look, choose, newer, view, mark, publish, publishLive, goLive, takeBack, refresh };
}

module.exports = { make };
