// Anthropic Claude Messages API, no SDK. Docs: https://platform.claude.com/docs/en/build-with-claude/streaming
import { sseData } from './sse.js';

const base = () => (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/+$/, '');
const model = () => process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';

export const info = () => ({ provider: 'anthropic', model: model() });

function requestBody(messages, opts, streaming) {
  const body = {
    model: model(),
    max_tokens: Number(opts.max_tokens || process.env.MAX_TOKENS || 1024),
    messages,
    stream: streaming,
  };
  const system = process.env.SYSTEM_PROMPT;
  if (system) {
    // Prompt caching: a cache_control marker on the last block of the stable prefix. The next request that starts
    // with the same system text reads it from the cache (about 0.05x the input price on Sonnet 5.5).
    // The prefix must be at least 512 tokens on Sonnet 5.5, otherwise it is simply not cached (no error).
    const block = { type: 'text', text: system };
    if (process.env.PROMPT_CACHE !== 'off') block.cache_control = { type: 'ephemeral' };
    body.system = [block];
  }
  return body;
}

async function post(body) {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not set');
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${base()}/v1/messages`, {
      method: 'POST',
      headers: {
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
    if (res.ok) return res;
    // 429 = rate limit, 529 = overloaded: wait and try again, twice at most.
    if ([429, 529].includes(res.status) && attempt < 2) {
      await new Promise((r) => setTimeout(r, Number(res.headers.get('retry-after') || 2 ** attempt) * 1000));
      continue;
    }
    const text = await res.text();
    let msg = text.slice(0, 300);
    try { msg = JSON.parse(text).error.message; } catch { /* not JSON */ }
    throw Object.assign(new Error(`Anthropic ${res.status}: ${msg}`), { status: res.status, upstream: true });
  }
}

export async function chat(messages, opts = {}) {
  const data = await (await post(requestBody(messages, opts, false))).json();
  const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  return { text, model: data.model, stop_reason: data.stop_reason, usage: data.usage };
}

// Yields { text } for every piece of text, then { done: true, usage, stop_reason }.
export async function* stream(messages, opts = {}) {
  const res = await post(requestBody(messages, opts, true));
  let usage = {}, stop_reason = null;
  for await (const data of sseData(res)) {
    const e = JSON.parse(data);
    if (e.type === 'message_start') usage = { ...e.message.usage };
    else if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') yield { text: e.delta.text };
    else if (e.type === 'message_delta') { usage = { ...usage, ...e.usage }; stop_reason = e.delta.stop_reason; } // usage here is cumulative
    else if (e.type === 'error') throw Object.assign(new Error(`Anthropic stream error: ${e.error.type}: ${e.error.message}`), { upstream: true });
    // ping and unknown event types are ignored on purpose
  }
  yield { done: true, usage, stop_reason };
}
