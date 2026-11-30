# Deploying the "hydra-bell" Worker (Phase 14)

The bell is a tiny Cloudflare Worker: the app rings it (`POST /ring`) right
before sending the job file to your Telegram bot, and Muse watches the bell
so a click turns into work within seconds. It stores each job in KV
(`job:<jobId>`) and keeps a `latest` pointer for polling.

You need a free Cloudflare account. Two ways to deploy — pick one.

## A. Dashboard (no terminal)

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Worker** →
   name it `hydra-bell` → **Deploy** (it deploys a hello-world first).
2. Open the Worker → **Edit code** (the editor supports multiple modules).
   Replace `worker.js` with the contents of `worker/worker.js` from this
   repo, then add a file `bell.mjs` (Explorer → **+**) with the contents
   of `worker/bell.mjs`. **Deploy**.
3. **Storage & Databases** → **KV** → **Create a namespace** → name it
   `BELL_KV` (or any name — only the binding below matters).
4. Back in the Worker → **Settings** → **Bindings** → **Add binding** →
   **KV Namespace** → variable name `BELL_KV` → pick the namespace →
   **Deploy**.
5. **Settings** → **Variables and Secrets** → **Add secret** → name
   `BELL_KEY`, value = a long random string you invent (e.g. 32+ random
   characters). **This is the bell key — keep it private, never commit it.**
6. Your Worker URL is `https://hydra-bell.<your-subdomain>.workers.dev`
   (shown on the Worker overview). Copy it.

## B. Wrangler CLI (alternative)

```bash
cd worker
npm i -g wrangler            # once
npx wrangler kv namespace create BELL_KV
# → paste the returned id into wrangler.toml (replace PASTE_YOUR_KV_NAMESPACE_ID_HERE)
npx wrangler secret put BELL_KEY    # paste your invented key when asked
npx wrangler deploy
# → prints https://hydra-bell.<you>.workers.dev
```

## Test it (curl)

Replace the URL and key with yours:

```bash
# Ring the bell (must answer {"ok":true,"jobId":...}):
curl -X POST https://hydra-bell.<you>.workers.dev/ring \
  -H "content-type: application/json" \
  -H "x-bell-key: <BELL_KEY>" \
  -d '{"jobId":"muse-dQw4w9WgXcQ-20261130220000","app":"bringas-metadata","appVersion":"0.14.0","createdAt":"2026-11-30T15:00:00.000Z","source":"video-page","video":{"videoId":"dQw4w9WgXcQ","url":"https://youtu.be/dQw4w9WgXcQ","title":"test"}}'

# Latest pointer (public, no key needed):
curl https://hydra-bell.<you>.workers.dev/latest
# → {"jobId":"muse-dQw4w9WgXcQ-20261130220000","videoId":"dQw4w9WgXcQ","title":"test","channelTitle":null,"createdAt":"2026-11-30T15:00:00.000Z"}

# Fetch the stored job (public):
curl https://hydra-bell.<you>.workers.dev/job/muse-dQw4w9WgXcQ-20261130220000

# Wrong key must fail with 401:
curl -X POST https://hydra-bell.<you>.workers.dev/ring \
  -H "content-type: application/json" \
  -H "x-bell-key: wrong" \
  -d '{"jobId":"x"}'
# → {"ok":false,"reason":"unauthorized"}
```

## Wire it into the app

In BRINGAS METADATA → **Settings** → **Kirim ke Muse**, paste:

- **Worker URL (bell):** the `https://hydra-bell.<you>.workers.dev` URL
- **Bell key (x-bell-key):** the `BELL_KEY` secret value
- **Telegram bot token** + **Telegram chat ID** (see PHASE-14-REPORT.md)

Then open a video, click **Kirim ke Muse**, and Muse picks the job up
within seconds of the bell ringing.
