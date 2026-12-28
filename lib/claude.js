/** One question to the Claude API, answered as JSON. Used by Suggest tags, Auto-fill and Find credential. */

const fail = (msg, status = 502) => Object.assign(new Error(msg), { status });

/** The JSON object in a piece of text, which may have words or a code fence around it. */
function readJson(text) {
  const s = String(text), a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a === -1) throw fail('Claude returned no JSON. Try again.');
  try { return JSON.parse(s.slice(a, b + 1)); } catch { throw fail('Claude’s answer came back garbled. Try again.'); }
}

/**
 * schema: the API then keeps the answer to that shape. Leave it out with web search, whose citations don't mix with it.
 * maxTokens is a ceiling, not a cost: the model's thinking counts toward it, so a tight one cuts the answer short.
 */
async function ask({ prompt, schema, tools }, { apiKey, model, fetchImpl = fetch, timeout = 60000, maxTokens = 8000 }) {
  if (!apiKey) throw fail('No Anthropic API key configured. Set ANTHROPIC_API_KEY or "anthropicApiKey" in config.json.', 400);
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeout);
  let res, data;
  try {
    res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model, max_tokens: maxTokens,
        ...(schema && { output_config: { format: { type: 'json_schema', schema } } }),
        ...(tools && { tools }),
        messages: [{ role: 'user', content: prompt }]
      })
    });
    data = await res.json().catch(e => { if (e.name === 'AbortError') throw e; return {}; });
  } catch (e) {
    throw fail(e.name === 'AbortError' ? 'Claude took too long to answer. Try again.' : `Could not reach the Claude API: ${e.message}`);
  } finally { clearTimeout(timer); }
  if (!res.ok) throw fail(`Claude API error${data.error && data.error.message ? ': ' + data.error.message : ` (${res.status})`}`);
  if (data.stop_reason === 'refusal') throw fail('Claude declined to answer for this entry.');
  if (['max_tokens', 'schema_enforcement_failed', 'pause_turn', 'model_context_window_exceeded'].includes(data.stop_reason)) throw fail('Claude’s answer was cut short. Try again.');
  const texts = (data.content || []).filter(p => p.type === 'text').map(p => p.text);
  return readJson(schema ? texts[texts.length - 1] || '' : texts.join(''));
}

module.exports = { ask, readJson };
