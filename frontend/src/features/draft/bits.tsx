/** Small controls shared by the draft and series screens. */
import clsx from 'clsx'
import { AlertTriangle, X } from 'lucide-react'
import { AlertDialog, Tooltip } from 'radix-ui'
import { useEffect, type ReactNode } from 'react'
import { Button } from '@/components/ui'

export const TipProvider = ({ children }: { children: ReactNode }) =>
  <Tooltip.Provider delayDuration={200} skipDelayDuration={300}>{children}</Tooltip.Provider>

/** Text on hover and on keyboard focus. The trigger must be focusable. */
export function Tip({ text, children, side = 'top' }: { text: ReactNode; children: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  if (!text) return children
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side={side} sideOffset={5} collisionPadding={8}
          // Clicking something unavailable must not hide the reason it is unavailable.
          onPointerDownOutside={(e) => { if ((e.detail.originalEvent.target as Element).closest('[aria-disabled=true]')) e.preventDefault() }}
          className="z-50 max-w-72 rounded-md border border-line-strong bg-raised px-2.5 py-1.5 text-xs text-ink">
          {text}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

export interface Option<T> { value: T; label: ReactNode; disabled?: boolean }

export function Segmented<T extends string | number | null>({ label, options, value, onChange, disabled, className }:
  { label: string; options: Option<T>[]; value: T; onChange: (value: T) => void; disabled?: boolean; className?: string }) {
  return (
    <div role="group" aria-label={label} className={clsx('inline-flex h-7 rounded-md border border-line bg-page p-px', className)}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={o.value === value} disabled={disabled || o.disabled}
          onClick={() => o.value !== value && onChange(o.value)}
          className={clsx('flex-1 rounded-sm px-2 text-[13px] font-medium whitespace-nowrap transition-colors disabled:opacity-50',
            o.value === value ? 'bg-raised text-ink' : 'text-ink-3 hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Toast({ message, onClose }: { message: string | null; onClose: () => void }) {
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(onClose, 7000)
    return () => clearTimeout(timer)
  }, [message, onClose])
  return (
    <div role="alert" className="pointer-events-none fixed inset-x-0 top-1.5 z-40 flex justify-center">
      {message && (
        <div className="pointer-events-auto flex max-w-lg items-center gap-2.5 rounded-md border border-warn bg-warn-dim py-2 pr-2 pl-3 text-[13px] text-ink">
          <AlertTriangle className="size-4 shrink-0 text-warn" aria-hidden />{message}
          <button type="button" aria-label="Dismiss" onClick={onClose} className="p-1 text-ink-2 hover:text-ink"><X className="size-4" /></button>
        </div>
      )}
    </div>
  )
}

export function ConfirmDialog({ open, title, children, confirm, onConfirm, onClose, pending }:
  { open: boolean; title: string; children: ReactNode; confirm: string; onConfirm: () => void; onClose: () => void; pending?: boolean }) {
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-page/80" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-lg border border-line-strong bg-panel p-5">
          <AlertDialog.Title className="text-base font-semibold">{title}</AlertDialog.Title>
          <AlertDialog.Description className="mt-1.5 text-ink-2">{children}</AlertDialog.Description>
          <div className="mt-5 flex justify-end gap-2">
            <AlertDialog.Cancel asChild><Button>Cancel</Button></AlertDialog.Cancel>
            <Button variant="primary" disabled={pending} onClick={onConfirm}>{confirm}</Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
