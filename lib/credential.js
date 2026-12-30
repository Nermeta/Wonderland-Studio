/**
 * Find a credential's official page with Claude + the Anthropic web search tool.
 * Needs an API key. Returns { url, issuer, topic, skills[], summary, source, confidence }.
 */
const { ask, readJson } = require('./claude');
const { normKey, asList, kebab } = require('./tags');

function buildPrompt({ title, issuer, topics = [], skills = [] }) {
  return `Find the official page for this credential using web search.

Credential: ${title}
Issuer (may be blank): ${issuer || '(unknown)'}

Rules:
- Prefer the issuer's own website (the certification page, or the page where it is verified). Avoid resellers, courses and blog posts.
- Pick a topic from this list if one fits, otherwise a short lowercase word: ${topics.join(', ') || '(none yet)'}
- Give up to 6 skills the credential covers. Reuse the exact spelling from this list when a skill fits: ${skills.slice(0, 120).join(', ') || '(none yet)'}
- If you cannot find an official page, set url to "" and confidence to "low".

Reply with JSON only:
{"url":"https://...","issuer":"...","topic":"...","skills":["..."],"summary":"one sentence","source":"page title","confidence":"high|medium|low"}`;
}

function parseResult(answer, { topics = [], skills = [] } = {}) {
  const o = typeof answer === 'string' ? readJson(answer) : answer;
  let url = '';
  try { const u = new URL(String(o.url || '')); if (u.protocol === 'https:') url = u.toString(); } catch { /* no usable link */ }
  const canonSkill = Object.fromEntries(skills.map(s => [normKey(s), s]));
  const seen = new Set(), outSkills = [];
  for (const s of asList(o.skills)) {
    const k = normKey(s);
    if (!k || seen.has(k) || s.length > 40) continue;
    seen.add(k); outSkills.push(canonSkill[k] || kebab(s));
  }
  const t = String(o.topic || '').trim();
  const topic = topics.find(x => normKey(x) === normKey(t)) || kebab(t);
  return {
    url, issuer: String(o.issuer || '').trim(), topic, skills: outSkills.slice(0, 6),
    summary: String(o.summary || '').slice(0, 240), source: String(o.source || '').slice(0, 120),
    confidence: ['high', 'medium', 'low'].includes(o.confidence) ? o.confidence : 'low'
  };
}

async function findCredential(input, api) {
  if (!String(input.title || '').trim()) throw Object.assign(new Error('Enter a title first.'), { status: 400 });
  const answer = await ask({ prompt: buildPrompt(input), tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }] }, { timeout: 120000, ...api });
  return parseResult(answer, input);
}

module.exports = { findCredential, parseResult, buildPrompt };
