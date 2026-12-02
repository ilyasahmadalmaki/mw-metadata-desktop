import type { ReactNode } from 'react'

interface ModuleShellProps {
  title: string
  description: string
  actions?: ReactNode
  children: ReactNode
}

export function ModuleShell({ title, description, actions, children }: ModuleShellProps) {
  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-6">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-zinc-900 dark:text-zinc-50">{title}</h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{description}</p>
        </div>
        {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </div>
      <div className="mb-6 h-px bg-gradient-to-r from-cyan-400 via-fuchsia-500 to-transparent opacity-60" />
      {children}
    </div>
  )
}
