'use client'

/**
 * CHIKICHA — themed confirm modal (replaces window.confirm dialogs).
 */

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { cn } from '@/lib/utils'

export function ConfirmDialog({
  trigger,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  onConfirm,
}: {
  trigger: React.ReactNode
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  onConfirm: () => void
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent className="max-w-sm bg-[#0a2f23] border-amber-500/40 text-emerald-50 shadow-2xl">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-emerald-50">{title}</AlertDialogTitle>
          {description && (
            <AlertDialogDescription className="text-emerald-200/70">{description}</AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-row gap-2">
          <AlertDialogCancel className="mt-0 h-11 flex-1 rounded-xl border-white/15 bg-black/40 text-sm font-semibold text-emerald-100 hover:bg-black/60">
            {cancelLabel}
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={onConfirm}
            className={cn(
              'mt-0 h-11 flex-1 rounded-xl text-sm font-bold shadow-lg',
              danger
                ? 'bg-red-600 text-white hover:bg-red-500'
                : 'bg-amber-500 text-emerald-950 hover:bg-amber-400',
            )}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
