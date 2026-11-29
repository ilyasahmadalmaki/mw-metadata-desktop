import { create } from 'zustand'
import type { AppInfo, AppSettings, ModuleId, ServiceStatus, ThemeMode } from '../../shared/mwApi'

interface AppState {
  page: ModuleId
  theme: ThemeMode
  serviceStatus: ServiceStatus
  settings: AppSettings | null
  appInfo: AppInfo | null
  maximized: boolean
  /** Text pre-filled into the Bulk page (e.g. "expand this playlist/channel"). */
  bulkPrefill: string
  /** History item to reopen: which module page + what input to fetch. */
  lookupPrefill: { target: ModuleId; input: string } | null
  /** Channel to load in the DNA tracker (set by the Channel page's shortcut). */
  dnaChannelId: string | null
  setPage: (page: ModuleId) => void
  setTheme: (theme: ThemeMode) => void
  setServiceStatus: (status: ServiceStatus) => void
  setSettings: (settings: AppSettings) => void
  setAppInfo: (info: AppInfo) => void
  setMaximized: (maximized: boolean) => void
  setBulkPrefill: (text: string) => void
  setLookupPrefill: (prefill: { target: ModuleId; input: string } | null) => void
  setDnaChannelId: (channelId: string | null) => void
}

export const useAppStore = create<AppState>()((set) => ({
  page: 'dashboard',
  theme: 'dark',
  serviceStatus: {
    state: 'checking',
    latencyMs: null,
    checkedAt: null,
    message: 'Checking proxy…',
  },
  settings: null,
  appInfo: null,
  maximized: false,
  bulkPrefill: '',
  lookupPrefill: null,
  dnaChannelId: null,
  setPage: (page) => set({ page }),
  setTheme: (theme) => set({ theme }),
  setServiceStatus: (serviceStatus) => set({ serviceStatus }),
  setSettings: (settings) => set({ settings }),
  setAppInfo: (appInfo) => set({ appInfo }),
  setMaximized: (maximized) => set({ maximized }),
  setBulkPrefill: (bulkPrefill) => set({ bulkPrefill }),
  setLookupPrefill: (lookupPrefill) => set({ lookupPrefill }),
  setDnaChannelId: (dnaChannelId) => set({ dnaChannelId }),
}))
