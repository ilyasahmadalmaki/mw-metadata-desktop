import { AlertTriangle, Braces, Play, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { ApiEndpoint, ApiExploreResult } from '../../shared/mwApi'
import { ModuleShell } from '../components/ModuleShell'
import { RawJson } from '../components/RawJson'
import { mw } from '../lib/mw'

const ENDPOINTS: { value: ApiEndpoint; label: string; cost: number }[] = [
  { value: 'videos', label: 'videos.list', cost: 1 },
  { value: 'channels', label: 'channels.list', cost: 1 },
  { value: 'playlists', label: 'playlists.list', cost: 1 },
  { value: 'playlistItems', label: 'playlistItems.list', cost: 1 },
  { value: 'search', label: 'search.list', cost: 100 },
]

const DEFAULT_PARAMS: Record<ApiEndpoint, { key: string; value: string }[]> = {
  videos: [
    { key: 'part', value: 'snippet,statistics' },
    { key: 'id', value: 'dQw4w9WgXcQ' },
  ],
  channels: [
    { key: 'part', value: 'snippet,statistics' },
    { key: 'id', value: 'UCK8sQmJBp8GCxrOtXWBpyEA' },
  ],
  playlists: [
    { key: 'part', value: 'snippet,contentDetails' },
    { key: 'id', value: 'UUK8sQmJBp8GCxrOtXWBpyEA' },
  ],
  playlistItems: [
    { key: 'part', value: 'snippet' },
    { key: 'playlistId', value: 'UUK8sQmJBp8GCxrOtXWBpyEA' },
    { key: 'maxResults', value: '5' },
  ],
  search: [
    { key: 'part', value: 'id' },
    { key: 'q', value: 'lofi hip hop radio' },
    { key: 'type', value: 'video' },
    { key: 'maxResults', value: '5' },
  ],
}

export function ApiExplorerPage() {
  const [endpoint, setEndpoint] = useState<ApiEndpoint>('videos')
  const [params, setParams] = useState<{ key: string; value: string }[]>(
    DEFAULT_PARAMS.videos,
  )
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<ApiExploreResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [saved, setSaved] = useState(false)

  const pickEndpoint = (next: ApiEndpoint) => {
    setEndpoint(next)
    setParams(DEFAULT_PARAMS[next])
    setResult(null)
    setError(null)
  }

  const updateParam = (index: number, field: 'key' | 'value', next: string) => {
    setParams((prev) => prev.map((p, i) => (i === index ? { ...p, [field]: next } : p)))
  }

  const removeParam = (index: number) => {
    setParams((prev) => prev.filter((_, i) => i !== index))
  }

  const run = async () => {
    setLoading(true)
    setError(null)
    setResult(null)
    setSaved(false)
    try {
      const query: Record<string, string> = {}
      for (const p of params) {
        if (p.key.trim()) query[p.key.trim()] = p.value
      }
      setResult(await mw().apiExplore(endpoint, query))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'API call failed.')
    } finally {
      setLoading(false)
    }
  }

  const saveResponse = async () => {
    if (!result) return
    try {
      await mw().exportData({
        label: `api-${result.endpoint}`,
        videos: [],
        channels: [],
        playlists: [],
        unavailable: [],
        raw: { name: 'response.json', data: result.raw },
      })
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.')
    }
  }



  return (
    <ModuleShell
      title="API Explorer"
      description="Call any whitelisted YouTube Data API endpoint through the proxy and inspect the raw JSON. Nothing is dropped or re-shaped."
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <select
          value={endpoint}
          onChange={(e) => pickEndpoint(e.target.value as ApiEndpoint)}
          disabled={loading}
          className="h-10 rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 disabled:opacity-60 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
        >
          {ENDPOINTS.map((e) => (
            <option key={e.value} value={e.value}>
              {e.label} — {e.cost} quota unit{e.cost > 1 ? 's' : ''}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void run()}
          disabled={loading}
          className="flex h-10 items-center gap-2 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white transition-colors hover:bg-violet-500 disabled:opacity-50"
        >
          <Play className="h-4 w-4" />
          {loading ? 'Calling…' : 'Run request'}
        </button>
      </div>

      <div className="mt-4 space-y-2">
        {params.map((p, i) => (
          <div key={i} className="flex gap-2">
            <input
              value={p.key}
              onChange={(e) => updateParam(i, 'key', e.target.value)}
              placeholder="param"
              spellCheck={false}
              className="h-10 w-40 rounded-lg border border-zinc-300 bg-white px-3 font-mono text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
            />
            <input
              value={p.value}
              onChange={(e) => updateParam(i, 'value', e.target.value)}
              placeholder="value"
              spellCheck={false}
              className="h-10 flex-1 rounded-lg border border-zinc-300 bg-white px-3 font-mono text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
            />
            <button
              type="button"
              onClick={() => removeParam(i)}
              aria-label="Remove parameter"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-300 text-zinc-500 transition-colors hover:bg-zinc-100 dark:border-edge dark:text-zinc-400 dark:hover:bg-white/5"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setParams((prev) => [...prev, { key: '', value: '' }])}
          className="flex h-9 items-center gap-1.5 rounded-lg border border-zinc-300 px-3 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
        >
          <Plus className="h-4 w-4" />
          Add parameter
        </button>
      </div>

      <p className="mt-3 flex items-start gap-2 text-xs text-zinc-400 dark:text-zinc-500">
        <Braces className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Calls go through the author&apos;s proxy with the same 600 ms pacing as every
        other lookup. `key` and `quotaUser` are added automatically and never shown
        here. A 3 s guard applies between explorer calls.
      </p>

      {error ? (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {result ? (
        <div className="mt-6">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-violet-600/10 px-3 py-1 text-xs font-medium text-violet-700 dark:text-violet-300">
              {result.endpoint} · {result.costUnits} quota unit{result.costUnits > 1 ? 's' : ''}
            </span>
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search inside the JSON…"
              spellCheck={false}
              className="h-9 flex-1 rounded-lg border border-zinc-300 bg-white px-3 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 dark:border-edge dark:bg-panel2 dark:text-zinc-100"
            />
            <button
              type="button"
              onClick={() => void saveResponse()}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-zinc-300 px-3 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-edge dark:text-zinc-300 dark:hover:bg-white/5"
            >
              {saved ? 'Saved to export folder' : 'Save response JSON'}
            </button>
          </div>
          <RawJson data={result.raw} filter={filter} />
        </div>
      ) : null}
    </ModuleShell>
  )
}
