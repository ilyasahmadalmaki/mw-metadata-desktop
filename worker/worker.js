// Thin Workers-runtime adapter for bell.mjs — the entrypoint Wrangler (and
// the dashboard editor) deploys. All route logic lives in bell.mjs so
// `node --test` can exercise it without the Workers runtime.
//
// Deploy: see worker/DEPLOY.md. The dashboard editor supports multiple
// modules, so keep both files (worker.js as entrypoint, bell.mjs imported).
import { handleBellRequest } from './bell.mjs'

export default {
  async fetch(request, env, _ctx) {
    return handleBellRequest(request, env, env.BELL_KV)
  },
}
