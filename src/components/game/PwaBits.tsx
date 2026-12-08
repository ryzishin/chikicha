'use client'

/**
 * CHIKICHA — PWA plumbing: service-worker registration and the install
 * button. Installing the PWA is what makes offline multiplayer possible:
 * once installed, the whole app is cached and runs with no internet.
 */

import { useEffect, useState, useSyncExternalStore } from 'react'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const DISMISS_KEY = 'chikicha-install-dismissed'
const DISMISS_EVENT = 'chikicha-install-dismissed-change'

/** Registers the offline service worker once, on the client. */
export function usePwaRegister() {
  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!('serviceWorker' in navigator)) return
    const register = () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // SW support is progressive enhancement; ignore failures.
      })
    }
    if (document.readyState === 'complete') register()
    else {
      window.addEventListener('load', register, { once: true })
      return () => window.removeEventListener('load', register)
    }
  }, [])
}

// --- external-store subscriptions (no setState-in-effect) -------------------

function subscribeStandalone(onChange: () => void): () => void {
  const mq = window.matchMedia('(display-mode: standalone)')
  mq.addEventListener('change', onChange)
  window.addEventListener('appinstalled', onChange)
  return () => {
    mq.removeEventListener('change', onChange)
    window.removeEventListener('appinstalled', onChange)
  }
}

function getStandaloneSnapshot(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  )
}

function subscribeDismissed(onChange: () => void): () => void {
  window.addEventListener(DISMISS_EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(DISMISS_EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

function getDismissedSnapshot(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1'
  } catch {
    return false
  }
}

function getDismissedServerSnapshot(): boolean {
  return true // never show the install suggestion during SSR
}

export function InstallAppButton() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null)
  const standalone = useSyncExternalStore(subscribeStandalone, getStandaloneSnapshot, () => false)
  const dismissed = useSyncExternalStore(subscribeDismissed, getDismissedSnapshot, getDismissedServerSnapshot)

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setPromptEvent(e as BeforeInstallPromptEvent)
    }
    const onInstalled = () => setPromptEvent(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (standalone || !promptEvent || dismissed) return null

  return (
    <div className="w-full max-w-sm rounded-2xl bg-emerald-900/60 border border-emerald-400/30 px-4 py-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-sm font-bold text-emerald-50">Install Chikicha</div>
        <div className="text-[11px] text-emerald-200/70 truncate">Works offline · needed for hotspot play</div>
      </div>
      <div className="flex gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            localStorage.setItem(DISMISS_KEY, '1')
            window.dispatchEvent(new Event(DISMISS_EVENT))
          }}
          aria-label="Dismiss install suggestion"
          className="w-9 h-9 rounded-lg bg-black/30 border border-white/10 text-emerald-200/70 text-sm"
        >
          ×
        </button>
        <button
          type="button"
          onClick={async () => {
            if (!promptEvent) return
            await promptEvent.prompt()
            const choice = await promptEvent.userChoice
            if (choice.outcome === 'accepted') setPromptEvent(null)
          }}
          className="h-9 px-4 rounded-lg bg-amber-500 text-emerald-950 font-bold text-sm"
        >
          Install
        </button>
      </div>
    </div>
  )
}
