import clsx from 'clsx'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import styles from './ConfirmDialog.module.css'

export type ConfirmDialogOptions = {
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'danger' | 'primary'
}

type ConfirmRequest = ConfirmDialogOptions & {
  resolve: (confirmed: boolean) => void
}

type ConfirmStoreState = {
  active: ConfirmRequest | null
  queue: ConfirmRequest[]
  enqueue: (options: ConfirmDialogOptions) => Promise<boolean>
  settle: (confirmed: boolean) => void
}

export const useConfirmStore = create<ConfirmStoreState>((set, get) => ({
  active: null,
  queue: [],
  enqueue: (options) =>
    new Promise<boolean>((resolve) => {
      const req: ConfirmRequest = { ...options, resolve }
      const { active, queue } = get()
      if (!active) {
        set({ active: req })
      } else {
        set({ queue: [...queue, req] })
      }
    }),
  settle: (confirmed) => {
    const { active, queue } = get()
    if (!active) return
    active.resolve(confirmed)
    const [next, ...rest] = queue
    set({ active: next ?? null, queue: rest })
  },
}))

export function confirmDialog(options: ConfirmDialogOptions): Promise<boolean> {
  return useConfirmStore.getState().enqueue(options)
}

export const ConfirmDialog = () => {
  const active = useConfirmStore((s) => s.active)
  const settle = useConfirmStore((s) => s.settle)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!active) return
    const timer = window.requestAnimationFrame(() => {
      if (active.tone === 'danger') {
        cancelRef.current?.focus()
      } else {
        confirmRef.current?.focus()
      }
    })
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        settle(false)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.cancelAnimationFrame(timer)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [active, settle])

  if (!active) return null

  const isDanger = active.tone === 'danger'

  return createPortal(
    <div
      className={styles.backdrop}
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) settle(false)
      }}
    >
      <div
        className={styles.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="tavern-confirm-title"
        aria-describedby={active.description ? 'tavern-confirm-desc' : undefined}
      >
        <div className={styles.body}>
          <h2 id="tavern-confirm-title" className={styles.title}>
            {active.title}
          </h2>
          {active.description ? (
            <p id="tavern-confirm-desc" className={styles.description}>
              {active.description}
            </p>
          ) : null}
        </div>
        <div className={styles.actions}>
          <button
            ref={cancelRef}
            type="button"
            className={styles.cancelBtn}
            onClick={() => settle(false)}
          >
            {active.cancelLabel ?? '取消'}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={clsx(styles.confirmBtn, isDanger && styles.confirmBtnDanger)}
            onClick={() => settle(true)}
          >
            {active.confirmLabel ?? (isDanger ? '确认删除' : '确定')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
