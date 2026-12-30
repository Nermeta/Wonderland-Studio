/** Pull requests through GitHub's API. The token stays on the server; it is never sent to the browser. */
const { execFile } = require('child_process');

const fail = (status, message) => Object.assign(new Error(message), { status });

/** GITHUB_TOKEN (the online Studio), else the GitHub CLI's sign-in, else ''. */
const token = () => (process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  ? Promise.resolve(process.env.GITHUB_TOKEN || process.env.GH_TOKEN)
  : new Promise(resolve => execFile('gh', ['auth', 'token'], { timeout: 8000, windowsHide: true }, (err, out) => resolve(err ? '' : out.trim()))));

const raw = (tok, method, path, body) => fetch('https://api.github.com' + path, {
  method, signal: AbortSignal.timeout(15000), body: body && JSON.stringify(body),
  headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'wonderland-studio' }
}).catch(e => { throw fail(502, `Could not reach GitHub: ${e.message}`); });

async function call(tok, method, path, body) {
  const r = await raw(tok, method, path, body);
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  if (r.status === 401) throw fail(400, 'GitHub did not accept the sign-in. The token may have expired.');
  if (r.status === 403 || r.status === 404) throw fail(400, 'GitHub refused. The token needs “Pull requests: Read and write” on the website repository.');
  const why = (j.errors || []).map(e => e.message).filter(Boolean).join(' ') || j.message || `HTTP ${r.status}`;
  throw fail(400, `GitHub said: ${why}`);
}

const view = p => ({ number: p.number, url: p.html_url, title: p.title, sha: p.head.sha, state: p.merged_at ? 'MERGED' : String(p.state).toUpperCase() });

/** "https://github.com/owner/name" → { owner, path } */
function repoOf(web) {
  const [, owner, name] = String(web || '').match(/^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)$/) || [];
  if (!owner) throw fail(400, 'This site folder has no GitHub remote called origin.');
  return { owner, path: `/repos/${owner}/${name}/pulls` };
}

/** The branch's open pull request, else its newest one, else null. */
async function find(tok, web, branch) {
  const { owner, path } = repoOf(web);
  const list = (await call(tok, 'GET', `${path}?state=all&per_page=20&head=${encodeURIComponent(`${owner}:${branch}`)}`)).map(view);
  return list.find(p => p.state === 'OPEN') || list[0] || null;
}

const create = async (tok, web, { branch, base, title, body }) =>
  view(await call(tok, 'POST', repoOf(web).path, { title, body, head: branch, base }));

/** Merges only if the pull request is still exactly what was published (sha). */
async function merge(tok, web, number, sha) {
  if (!tok) throw fail(400, 'The Studio is not signed in to GitHub.');
  const path = `${repoOf(web).path}/${Number(number)}/merge`;
  for (let n = 0, method = 'merge'; ; n++) {
    const r = await raw(tok, 'PUT', path, { sha, merge_method: method });
    if (r.ok) return;
    const why = (await r.json().catch(() => ({}))).message || `HTTP ${r.status}`;
    if (r.status === 405 && /merge commits are not allowed/i.test(why)) { method = 'squash'; if (n < 4) continue; }
    if (r.status === 405 && n < 4) { await new Promise(k => setTimeout(k, 1500)); continue; } // GitHub is still checking a new pull request
    if (r.status === 409) throw fail(409, 'The pull request was changed on GitHub. Review it there before it goes live.');
    if (r.status === 403 || r.status === 404) throw fail(400, 'GitHub refused. The token needs “Contents: Read and write” on the website repository.');
    throw fail(400, `GitHub would not merge it: ${why}`);
  }
}

// ---------- replacing the online Studio's token ----------
/** GitHub's new-token page with everything filled in except the repository, which it does not let a link choose. */
function newTokenLink(web, today = new Date().toISOString().slice(0, 10)) {
  const { owner } = repoOf(web);
  return 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({
    name: `Wonderland Studio ${today}`, description: 'Lets the online Wonderland Studio push branches and open pull requests.',
    target_name: owner, expires_in: '90', contents: 'write', pull_requests: 'write'
  });
}

/** When the token in use stops working: { ok, expires: 'YYYY-MM-DD' | null } */
async function status(tok, web) {
  if (!tok) return { ok: false, expires: null };
  const r = await raw(tok, 'GET', repoOf(web).path.replace(/\/pulls$/, ''));
  if (r.status >= 500 || r.status === 429) throw fail(502, 'GitHub is not answering right now.');
  const m = String(r.headers.get('github-authentication-token-expiration') || '').match(/^\d{4}-\d{2}-\d{2}/);
  return { ok: r.ok, expires: m ? m[0] : null };
}

/** Asks for two impossible things. GitHub checks permission first, so "invalid" means allowed, and nothing is ever created. */
async function check(tok, web) {
  const pulls = repoOf(web).path, repo = pulls.replace(/\/pulls$/, '');
  const tries = [
    ['Contents', `${repo}/git/refs`, { ref: 'refs/heads/studio-token-check', sha: '0'.repeat(40) }],
    ['Pull requests', pulls, { title: 'Token check', head: 'studio-token-check-no-such-branch', base: 'studio-token-check-no-such-base' }]
  ];
  for (const [name, path, body] of tries) {
    const r = await raw(tok, 'POST', path, body);
    if (r.status === 401) throw fail(400, 'GitHub does not recognise this token. Copy it again, all of it.');
    if (r.status === 403 || r.status === 404) throw fail(400, `This token cannot do its job yet. On GitHub, check that it covers ${repo.replace('/repos/', '')} and has “${name}: Read and write”.`);
    if (r.status !== 422) throw fail(502, `GitHub gave an unexpected answer (${r.status}). Try again in a minute.`);
  }
}

/** Adds the token to Google Secret Manager, which the online Studio reads each time it starts. secret = projects/N/secrets/NAME */
async function keep(tok, secret) {
  const failed = why => fail(502, `The token works, but Google could not store it (${why}). The old one is still in use.`);
  try {
    const m = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(5000) });
    if (!m.ok) throw new Error(`sign-in ${m.status}`);
    const r = await fetch(`https://secretmanager.googleapis.com/v1/${secret}:addVersion`, {
      method: 'POST', signal: AbortSignal.timeout(15000), body: JSON.stringify({ payload: { data: Buffer.from(tok).toString('base64') } }),
      headers: { Authorization: `Bearer ${(await m.json()).access_token}`, 'Content-Type': 'application/json' }
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  } catch (e) { throw failed(e.message); }
  process.env.GITHUB_TOKEN = tok; // git and the API calls use it from now on
}

module.exports = { token, find, create, merge, newTokenLink, status, check, keep };
