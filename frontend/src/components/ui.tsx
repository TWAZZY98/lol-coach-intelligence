/** The small shared vocabulary of the interface. Prefer these over one-off styling. */
import clsx from 'clsx'
import { AlertTriangle, Loader2 } from 'lucide-react'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'

const BUTTON = {
  primary: 'bg-accent text-page hover:bg-white',
  secondary: 'bg-raised text-ink border border-line hover:border-line-strong',
  ghost: 'text-ink-2 hover:text-ink hover:bg-raised',
  danger: 'text-ink-2 border border-line hover:text-warn hover:border-warn',
}

export function Button({ variant = 'secondary', className, ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON }) {
  return (
    <button type="button" {...props} className={clsx(
      'inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-[13px] font-medium whitespace-nowrap',
      'transition-colors disabled:pointer-events-none disabled:opacity-40', BUTTON[variant], className)} />
  )
}

const FIELD = 'h-8 rounded-md border border-line bg-page px-2.5 text-[13px] text-ink placeholder:text-ink-3 focus:border-line-strong'

export const Input = ({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) =>
  <input {...props} className={clsx(FIELD, className)} />

export const Select = ({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) =>
  <select {...props} className={clsx(FIELD, className)} />

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[13px] font-medium text-ink-2">{label}</span>
      {children}
      {hint && <span className="text-xs text-ink-3">{hint}</span>}
    </label>
  )
}

export function Panel({ title, actions, children, className, flush }:
  { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={clsx('rounded-lg border border-line bg-panel', className)}>
      {(title || actions) && (
        <header className="flex min-h-10 items-center justify-between gap-3 border-b border-line px-3.5 py-1.5">
          <h2 className="text-[13px] font-semibold text-ink">{title}</h2>
          {actions}
        </header>
      )}
      <div className={flush ? undefined : 'p-3.5'}>{children}</div>
    </section>
  )
}

export function Page({ title, lead, actions, children }:
  { title: string; lead?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-[1440px] px-6 py-5">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl leading-tight font-semibold">{title}</h1>
          {lead && <p className="mt-0.5 max-w-[70ch] text-ink-2">{lead}</p>}
        </div>
        {actions && <div className="flex gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  )
}

const TAG = {
  neutral: 'bg-raised text-ink-2', good: 'bg-good-dim text-good', warn: 'bg-warn-dim text-warn',
  blue: 'bg-blue-dim text-blue-team', red: 'bg-red-dim text-red-team',
}

export const Tag = ({ tone = 'neutral', children, title }: { tone?: keyof typeof TAG; children: ReactNode; title?: string }) =>
  <span title={title} className={clsx('inline-flex items-center rounded-sm px-1.5 py-px text-xs font-medium whitespace-nowrap', TAG[tone])}>{children}</span>

/** Shown wherever sample data appears. Sample teams and matches are fictional. */
export const SampleTag = () => <Tag tone="warn" title="Fictional team and synthetic matches, for demonstration only">Sample data</Tag>

export const Loading = ({ label = 'Loading' }: { label?: string }) => (
  <div role="status" className="flex items-center justify-center gap-2 py-10 text-ink-3">
    <Loader2 className="size-4 animate-spin" aria-hidden /> {label}
  </div>
)

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-center gap-3 py-8 text-ink-2">
      <AlertTriangle className="size-4 text-warn" aria-hidden />
      <span>{error instanceof Error ? error.message : 'Something went wrong.'}</span>
      {retry && <Button onClick={retry}>Try again</Button>}
    </div>
  )
}

export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
  <div className="flex flex-col items-center gap-3 py-8 text-center text-ink-3"><p className="max-w-[46ch]">{children}</p>{action}</div>
)
