# Claude Messages API with streaming and prompt caching

A small web service and command line tool that calls the Claude Messages API directly with `fetch`: one JSON answer, or a stream of text pieces as they are written. The system prompt is sent as a block with prompt caching switched on.

Part of the CMO Studio integrations catalog. MIT licensed, no dependencies, Node.js 22 or newer.

## When to use it

You want Claude behind your own endpoint (a support answer drafter, a product guide, a text rewriter) and do not want an SDK. Our own products use the same pattern for support reply drafts and a product guide chat.

## Setup

1. Create an API key at https://platform.claude.com (API keys).
2. Make an `ACCESS_TOKEN`: `openssl rand -base64 32`.
3. Optionally set `SYSTEM_PROMPT` to your instructions.

Copy `.env.example` to `.env` and fill it in (never commit `.env`). Node does not read `.env` by itself, so start it like this:

```bash
set -a; source .env; set +a
```

## Run locally

```bash
export ANTHROPIC_API_KEY=...  ACCESS_TOKEN=...   # or use the .env step above
npm start                       # web page and API on http://localhost:8000
npm run chat -- "Say hello"     # same call from the command line
npm test                        # runs against a fake server, needs no key
```

Call the API:

```bash
curl -sS http://localhost:8000/api/chat \
  -H "Authorization: Bearer $ACCESS_TOKEN" -H "Content-Type: application/json" \
  -d '{"prompt":"Say hello in one short sentence","stream":false}'
```

`GET /health` answers `{"ok":true,...}` without a token and shows which model is configured. It never shows keys.

## Streaming

Send `"stream": true` and the answer comes back as server-sent events: `data: {"text":"Hel"}`, `data: {"text":"lo"}`, then `data: {"done":true,"usage":{...},"stop_reason":"end_turn"}`. Behind the scenes `llm.js` reads Anthropic's events (`message_start`, `content_block_delta` with `text_delta`, `message_delta`, `message_stop`), ignores `ping` and unknown events, and stops with an error on an `error` event. Token counts in `message_delta` are cumulative, so the last one wins.

## Prompt caching note

If `SYSTEM_PROMPT` is set, it is sent as `system: [{type:"text", text, cache_control:{type:"ephemeral"}}]`. The next request that starts with exactly the same text reads it from the cache at a fraction of the input price instead of paying full price again.

- The cached part must be at least 512 tokens on Claude Sonnet 5.5 (1,024 on Sonnet 5 and Sonnet 4.6, 4,096 on Haiku 4.5 and Opus 4.5). Shorter prompts are processed normally and no error is returned. A short system prompt is therefore not cached, and that is fine.
- The cache lives 5 minutes and every hit refreshes it. `{"type":"ephemeral","ttl":"1h"}` keeps it 1 hour at a higher write price.
- Check that it works in the `usage` of the answer: `cache_creation_input_tokens` (written now) and `cache_read_input_tokens` (read from cache). Both 0 means nothing was cached, usually because the prompt is too short or changed.
- Put the stable text first and the changing text (the user question) last. Any change in the cached prefix, even one character, makes a new cache entry.
- Prices at the time of writing for Sonnet 5.5: input $2 per million tokens, 5-minute cache write $2.50, cache read $0.10. Check the docs for current numbers.
- `PROMPT_CACHE=off` removes the marker.

## Deploy on CMO Studio

This is a web app with a `cmo-studio.json`, so it can be deployed from its repository with the Deploy button on the template page. Browse the gallery at https://studio.cmopartners.co/templates/ . Set the variables listed below in the project settings, then open the project address and test with the page or with curl.

## For AI agents

- Files to adapt: `llm.js` (the provider call, the only file that talks to the provider), `server.js` (token check, rate limit, body checks), `public/index.html` (test page). `chat.js` is the command line twin.
- Set these variables in CMO Studio with `request_env_values` (the person pastes the values, you never see or type them), then check with `list_env`: `ANTHROPIC_API_KEY` (secret), `ACCESS_TOKEN` (generated), optional `ANTHROPIC_MODEL`, `SYSTEM_PROMPT`.
- `ACCESS_TOKEN` can be generated for the person at the deploy. Without it the API is closed on purpose.
- Pitfalls:
  - The API key must stay on the server. Never put it in `public/index.html` or any browser code.
  - Keep the `anthropic-version: 2023-06-01` header; the API requires it.
  - Model ids change. If a call returns a model error, check https://platform.claude.com/docs for the current id and set `ANTHROPIC_MODEL`.
  - 429 and 529 (overloaded) are retried twice in non-streaming calls. Streaming calls are not retried once text has started, so show the error to the user.
  - A prompt below the cache minimum is not cached and gives no error: look at `usage` before assuming caching works.

## Docs this example is written from

- Streaming messages: https://platform.claude.com/docs/en/build-with-claude/streaming
- Prompt caching: https://platform.claude.com/docs/en/build-with-claude/prompt-caching

## Credit

Built by CMO Partners. **Used in:** [CMO Studio](https://studio.cmopartners.co/), [Badstueshop](https://badstueshop.no/).
