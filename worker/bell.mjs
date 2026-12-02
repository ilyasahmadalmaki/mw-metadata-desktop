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
//   POST /result   — (Phase 15) Muse writes a job result back so the app
//                     can show it. Requires header
//                     `x-result-token: <job.resultToken>` — the per-job
//                     token the app generated when it rang the bell and
//                     embedded in the job JSON. The token is checked
//                     against the stored job; a job with no resultToken
//                     (sent by app < 0.15.0) can never accept a result.
//                     Body: {jobId, status, blueprint?, error?} with
//                     status one of working | done | failed. `done`
//                     requires a non-empty `blueprint` string. Stores the
//                     result as `result:<jobId>` (overwritten on every
//                     write — revisions replace the previous blueprint).
//                     Returns {ok:true, jobId, status}.
//   GET  /result/:id — public. The stored result, or 404
//                     {ok:false, reason:"not_found"} when Muse has not
//                     written one yet (the app reads that as "still
//                     working").
//
// GET responses allow CORS `*` so a browser dashboard can read them.
// POST /ring and POST /result never allow CORS: only the desktop app (or
// curl) rings the bell, and the keys must stay out of web pages.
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
        'Access-Control-Allow-Headers': 'content-type, x-bell-key, x-result-token',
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

  // Phase 15: Muse writes a job result back. The per-job token in the
  // header must match the resultToken stored inside the job JSON — the
  // token never leaves the job payload, so only Muse (which read the job)
  // can write its result. Writes are never CORS-allowed.
  if (request.method === 'POST' && url.pathname === '/result') {
    let body
    try {
      body = await request.json()
    } catch {
      return json({ ok: false, reason: 'invalid_json' }, 400)
    }
    if (!body || typeof body.jobId !== 'string' || body.jobId.length === 0) {
      return json({ ok: false, reason: 'missing_jobId' }, 400)
    }
    const storedJob = await kv.get(`job:${body.jobId}`)
    if (!storedJob) return json({ ok: false, reason: 'not_found' }, 404)
    const job = JSON.parse(storedJob)
    const token = request.headers.get('x-result-token')
    if (
      typeof job.resultToken !== 'string' ||
      job.resultToken.length === 0 ||
      !token ||
      token !== job.resultToken
    ) {
      return json({ ok: false, reason: 'unauthorized' }, 401)
    }
    const status = body.status
    if (status !== 'working' && status !== 'done' && status !== 'failed') {
      return json({ ok: false, reason: 'invalid_status' }, 400)
    }
    if (status === 'done') {
      if (typeof body.blueprint !== 'string' || body.blueprint.trim().length === 0) {
        return json({ ok: false, reason: 'missing_blueprint' }, 400)
      }
      if (body.blueprint.length > 100000) {
        return json({ ok: false, reason: 'blueprint_too_large' }, 400)
      }
    }
    const result = {
      jobId: body.jobId,
      status,
      ...(status === 'done' ? { blueprint: body.blueprint } : {}),
      ...(status === 'failed' && typeof body.error === 'string' && body.error
        ? { error: body.error.slice(0, 500) }
        : {}),
      updatedAt: new Date().toISOString(),
    }
    await kv.put(`result:${body.jobId}`, JSON.stringify(result))
    return json({ ok: true, jobId: body.jobId, status })
  }

  if (request.method === 'GET' && url.pathname.startsWith('/result/')) {
    const id = decodeURIComponent(url.pathname.slice('/result/'.length))
    if (!id) return json({ ok: false, reason: 'not_found' }, 404, CORS)
    const stored = await kv.get(`result:${id}`)
    if (!stored) return json({ ok: false, reason: 'not_found' }, 404, CORS)
    return json(JSON.parse(stored), 200, CORS)
  }

  return json({ ok: false, reason: 'not_found' }, 404, CORS)
}
