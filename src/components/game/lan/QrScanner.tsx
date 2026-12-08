'use client'

/**
 * CHIKICHA — LAN signaling QR scanner. Camera frames are decoded with jsQR
 * (pure JS, works on iOS Safari and Android Chrome). Falls back to manual
 * paste when the camera is unavailable (desktop testing, permissions).
 */

import { useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'

export function QrScanner({
  label,
  onResult,
  onClose,
}: {
  label: string
  onResult: (text: string) => void
  onClose: () => void
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number | null>(null)
  const [state, setState] = useState<'starting' | 'scanning' | 'denied' | 'unavailable'>('starting')
  const [paste, setPaste] = useState('')

  useEffect(() => {
    let alive = true
    let lastDecode = 0

    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setState('unavailable')
          return
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        })
        if (!alive) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        const video = videoRef.current
        if (!video) return
        video.srcObject = stream
        await video.play().catch(() => undefined)
        setState('scanning')

        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d', { willReadFrequently: true })

        const tick = () => {
          if (!alive) return
          const v = videoRef.current
          if (v && v.videoWidth > 0 && ctx) {
            canvas.width = v.videoWidth
            canvas.height = v.videoHeight
            ctx.drawImage(v, 0, 0)
            const now = performance.now()
            if (now - lastDecode > 120) {
              lastDecode = now
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
              const found = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })
              if (found?.data) {
                onResult(found.data)
                return
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick)
        }
        rafRef.current = requestAnimationFrame(tick)
      } catch (err) {
        if (!alive) return
        const name = (err as DOMException)?.name
        setState(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable')
      }
    }

    void start()
    return () => {
      alive = false
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
  }, [onResult])

  return (
    <div className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-[#0a2f23] border border-amber-500/40 p-4 shadow-2xl space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-amber-400 font-bold text-sm tracking-wide">{label}</h3>
          <button type="button" onClick={onClose} className="text-emerald-200/80 text-sm px-2 py-1">Close</button>
        </div>

        {state !== 'denied' && state !== 'unavailable' && (
          <div className="relative rounded-xl overflow-hidden bg-black aspect-square">
            <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
            {state === 'starting' && (
              <div className="absolute inset-0 flex items-center justify-center text-xs text-emerald-200/70">
                Starting camera…
              </div>
            )}
            {state === 'scanning' && (
              <div className="absolute inset-x-10 top-1/2 -translate-y-1/2 h-40 border-2 border-amber-400/80 rounded-lg pointer-events-none" />
            )}
          </div>
        )}

        {(state === 'denied' || state === 'unavailable') && (
          <p className="text-xs text-emerald-200/80 leading-relaxed">
            {state === 'denied'
              ? 'Camera access was blocked. Allow the camera in your browser settings, or paste the code below.'
              : 'No camera available here — paste the code below instead.'}
          </p>
        )}

        <div className="space-y-2">
          <textarea
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            placeholder="…or paste the code here"
            rows={3}
            className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-[11px] text-emerald-50 font-mono break-all outline-none focus:border-amber-400/60 resize-none"
          />
          <button
            type="button"
            disabled={paste.trim().length === 0}
            onClick={() => onResult(paste)}
            className="w-full h-10 rounded-xl bg-amber-500 text-emerald-950 font-bold text-sm disabled:opacity-40"
          >
            Use pasted code
          </button>
        </div>
      </div>
    </div>
  )
}
