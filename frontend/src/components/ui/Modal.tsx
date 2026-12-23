import React, { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'
import { cn } from '../../lib/utils'

interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children: React.ReactNode
  maxWidthClass?: string
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  maxWidthClass = 'max-w-xl',
}: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      if (!dialog.open) {
        dialog.showModal()
      }
    } else if (dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const handleClose = () => {
      dialog.returnValue = ''
      onClose()
    }
    const handleCancel = (e: Event) => {
      e.preventDefault()
      onClose()
    }
    // Fallback light dismiss for browsers without closedby="any"
    const handleBackdropPointer = (e: PointerEvent) => {
      if ('closedBy' in HTMLDialogElement.prototype) return
      const rect = dialog.getBoundingClientRect()
      const outside =
        e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom
      if (outside) onClose()
    }
    dialog.addEventListener('close', handleClose)
    dialog.addEventListener('cancel', handleCancel)
    dialog.addEventListener('pointerup', handleBackdropPointer)
    return () => {
      dialog.removeEventListener('close', handleClose)
      dialog.removeEventListener('cancel', handleCancel)
      dialog.removeEventListener('pointerup', handleBackdropPointer)
    }
  }, [onClose])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      className={cn(
        'w-[calc(100%-2rem)] rounded-2xl border border-white/10 bg-[#111114] p-0 text-zinc-100 shadow-2xl shadow-black/70 backdrop:bg-black/75 m-auto',
        maxWidthClass,
      )}
    >
      <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-6 py-4">
        <div>
          <h1 id={titleId} className="text-base font-semibold tracking-tight text-white">
            {title}
          </h1>
          {description && <p className="mt-0.5 text-xs text-zinc-400">{description}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="max-h-[78vh] overflow-y-auto px-6 py-5">{children}</div>
    </dialog>
  )
}
