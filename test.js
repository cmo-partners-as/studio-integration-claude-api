// node --test : runs against a fake Anthropic server, no key and no network needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

let seen;
const fake = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    seen = { headers: req.headers, body: JSON.parse(b) };
    if (seen.body.stream) {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const ev = (t, o) => res.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...o })}\n\n`);
      ev('message_start', { message: { usage: { input_tokens: 10, cache_read_input_tokens: 600, output_tokens: 1 } } });
      ev('ping', {});
      ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'Hel' } });
      ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'lo' } });
      ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } });
      ev('message_stop', {});
      return res.end();
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Hi' }], usage: { input_tokens: 3, output_tokens: 1 } }));
  });
});
await new Promise((r) => fake.listen(0, r));
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${fake.address().port}`;
process.env.ANTHROPIC_API_KEY = 'test-key';
process.env.SYSTEM_PROMPT = 'You are a test.';
const { chat, stream } = await import('./llm.js');

test('chat sends the headers, model and a cached system block', async () => {
  const r = await chat([{ role: 'user', content: 'hi' }]);
  assert.equal(r.text, 'Hi');
  assert.equal(seen.headers['x-api-key'], 'test-key');
  assert.equal(seen.headers['anthropic-version'], '2023-06-01');
  assert.equal(seen.body.model, 'claude-sonnet-5-5');
  assert.deepEqual(seen.body.system[0].cache_control, { type: 'ephemeral' });
});

test('stream yields text pieces and merged usage', async () => {
  let text = '', last;
  for await (const p of stream([{ role: 'user', content: 'hi' }])) { if (p.text) text += p.text; last = p; }
  assert.equal(text, 'Hello');
  assert.equal(last.done, true);
  assert.equal(last.usage.cache_read_input_tokens, 600);
  assert.equal(last.usage.output_tokens, 5);
  assert.equal(last.stop_reason, 'end_turn');
});

test.after(() => fake.close());
