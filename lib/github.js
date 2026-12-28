/** Pull requests through GitHub's API. The token stays on the server; it is never sent to the browser. */
const { execFile } = require('child_process');

const fail = (status, message) => Object.assign(new Error(message), { status });

/** GITHUB_TOKEN (the online Studio), else the GitHub CLI's sign-in, else ''. */
const token = () => (process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  ? Promise.resolve(process.env.GITHUB_TOKEN || process.env.GH_TOKEN)
  : new Promise(resolve => execFile('gh', ['auth', 'token'], { timeout: 8000, windowsHide: true }, (err, out) => resolve(err ? '' : out.trim()))));

async function call(tok, method, path, body) {
  let r;
  try {
    r = await fetch('https://api.github.com' + path, {
      method, signal: AbortSignal.timeout(15000), body: body && JSON.stringify(body),
      headers: { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'wonderland-studio' }
    });
  } catch (e) { throw fail(502, `Could not reach GitHub: ${e.message}`); }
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

module.exports = { token, find, create };
