// "hydra-bell" — the Muse bell for BRINGAS METADATA (Phase 14).
//
// Pure handler: takes (request, env, kv) and returns a standard Response,
// so `node --test` can exercise it without the Workers runtime. The only
// Workers-specific piece is the entrypoint (worker.js), which passes
// env.BELL_KV in as `kv`.
//
// Routes:
//   POST /ring      — requires header `x-bell-key: <BELL_KEY>` (else 401).
//                     Stores the job JSON as `job:<jobId>` and updates the
//                     `latest` pointer. Returns {ok:true, jobId}.
//   GET  /latest   — public. The latest job pointer, or
//                     {ok:false, reason:"empty"} when nothing rang yet.
//   GET  /job/:id  — public. The stored job JSON, or 404
//                     {ok:false, reason:"not_found"}.
//
// GET responses allow CORS `*` so a browser dashboard can read them.
// POST /ring never allows CORS: only the desktop app (or curl) rings the
// bell, and the key must stay out of web pages.
//
// `env` needs BELL_KEY (a secret, never committed). `kv` needs
// { get(key): Promise<string|null>, put(key, value): Promise<void> }.

function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...extraHeaders },
  })
}

const CORS = { 'Access-Control-Allow-Origin': '*' }

export async function handleBellRequest(request, env, kv) {
  const url = new URL(request.url)

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...CORS,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'content-type, x-bell-key',
      },
    })
  }

  if (request.method === 'POST' && url.pathname === '/ring') {
    const key = request.headers.get('x-bell-key')
    if (!env?.BELL_KEY || key !== env.BELL_KEY) {
      return json({ ok: false, reason: 'unauthorized' }, 401)
    }
    let body
    try {
      body = await request.json()
    } catch {
      return json({ ok: false, reason: 'invalid_json' }, 400)
    }
    if (!body || typeof body.jobId !== 'string' || body.jobId.length === 0) {
      return json({ ok: false, reason: 'missing_jobId' }, 400)
    }
    const video = body.video ?? {}
    await kv.put(`job:${body.jobId}`, JSON.stringify(body))
    await kv.put(
      'latest',
      JSON.stringify({
        jobId: body.jobId,
        videoId: typeof video.videoId === 'string' ? video.videoId : null,
        title: typeof video.title === 'string' ? video.title : null,
        channelTitle:
          typeof video.channelTitle === 'string' ? video.channelTitle : null,
        createdAt: typeof body.createdAt === 'string' ? body.createdAt : null,
      }),
    )
    return json({ ok: true, jobId: body.jobId })
  }

  if (request.method === 'GET' && url.pathname === '/latest') {
    const latest = await kv.get('latest')
    if (!latest) return json({ ok: false, reason: 'empty' }, 200, CORS)
    return json(JSON.parse(latest), 200, CORS)
  }

  if (request.method === 'GET' && url.pathname.startsWith('/job/')) {
    const id = decodeURIComponent(url.pathname.slice('/job/'.length))
    if (!id) return json({ ok: false, reason: 'not_found' }, 404, CORS)
    const stored = await kv.get(`job:${id}`)
    if (!stored) return json({ ok: false, reason: 'not_found' }, 404, CORS)
    return json(JSON.parse(stored), 200, CORS)
  }

  return json({ ok: false, reason: 'not_found' }, 404, CORS)
}
