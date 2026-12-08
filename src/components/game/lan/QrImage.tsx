'use client'

/**
 * CHIKICHA — LAN lobby QR code renderer (uses the `qrcode` browser build).
 */

import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

interface Generated {
  text: string
  url: string | null
  failed: boolean
}

export function QrImage({ text, size = 300, className }: { text: string; size?: number; className?: string }) {
  const [generated, setGenerated] = useState<Generated | null>(null)

  useEffect(() => {
    let alive = true
    QRCode.toDataURL(text, {
      errorCorrectionLevel: 'L',
      margin: 1,
      width: size,
      color: { dark: '#04241a', light: '#f5f0e6' },
    })
      .then((url) => {
        if (alive) setGenerated({ text, url, failed: false })
      })
      .catch(() => {
        if (alive) setGenerated({ text, url: null, failed: true })
      })
    return () => {
      alive = false
    }
  }, [text, size])

  const stale = !generated || generated.text !== text
  if (!stale && generated!.failed) {
    return (
      <div className={className} style={{ width: size, height: size / 2 }}>
        <p className="text-[11px] text-red-300">Code too long for a QR — use the copy/paste box below.</p>
      </div>
    )
  }
  if (stale || !generated!.url) {
    return <div className={className} style={{ width: size, height: size }} aria-label="Generating QR code" />
  }
  return <img src={generated!.url} width={size} height={size} alt="QR code" className={className} />
}
