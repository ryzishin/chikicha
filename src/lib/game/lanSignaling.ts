/**
 * CHIKICHA — LAN (offline) multiplayer signaling codec.
 *
 * WebRTC still needs one manual exchange of session descriptions before the
 * direct device-to-device channel opens. We encode the SDP offer/answer into
 * compact text codes that can be carried by a QR code or pasted by hand:
 *
 *     CHKC1.<base64url(deflate-raw(json))>   (compressed, preferred)
 *     CHKC0.<base64url(json)>                (fallback, uncompressed)
 *
 * The JSON payload is { v, t: 'o' | 'a', tag, sdp } — `tag` ties an answer
 * back to the specific invite that produced it.
 */

export interface SignalPayload {
  v: 1
  /** 'o' = offer (host invite), 'a' = answer (guest reply) */
  t: 'o' | 'a'
  /** Random tag linking an answer to its invite. */
  tag: string
  sdp: string
}

const PREFIX_COMPRESSED = 'CHKC1.'
const PREFIX_PLAIN = 'CHKC0.'

function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/')
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4))
  const bin = atob(b64 + pad)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function deflateRaw(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function inflateRaw(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return await new Response(stream).text()
}

export function newSignalTag(): string {
  return Math.random().toString(36).slice(2, 10)
}

/** Tolerate pastes that wrapped lines or picked up stray whitespace. */
export function normalizeCode(raw: string): string {
  return raw.trim().replace(/\s+/g, '')
}

export async function encodeSignal(payload: SignalPayload): Promise<string> {
  const json = JSON.stringify(payload)
  if (typeof CompressionStream !== 'undefined') {
    try {
      return PREFIX_COMPRESSED + toBase64Url(await deflateRaw(json))
    } catch {
      // fall through to the plain encoding
    }
  }
  return PREFIX_PLAIN + toBase64Url(new TextEncoder().encode(json))
}

export async function decodeSignal(code: string): Promise<SignalPayload> {
  const cleaned = normalizeCode(code)
  if (cleaned.startsWith(PREFIX_COMPRESSED)) {
    const json = await inflateRaw(fromBase64Url(cleaned.slice(PREFIX_COMPRESSED.length)))
    return JSON.parse(json) as SignalPayload
  }
  if (cleaned.startsWith(PREFIX_PLAIN)) {
    const bytes = fromBase64Url(cleaned.slice(PREFIX_PLAIN.length))
    return JSON.parse(new TextDecoder().decode(bytes)) as SignalPayload
  }
  throw new Error('That is not a Chikicha invite code.')
}
