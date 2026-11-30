// Turns a team logo (PNG/SVG/WebP/JPG file or buffer) into a small WebP data
// URI, so an event's logos ride inside its event.json. 96px covers the largest
// on-screen size (24-32px) at 3x density and keeps each logo at a few KB.
//
// The pages draw logos on a dark UI, so they must have a transparent
// background. Logos grabbed from a web page often come flattened onto the
// page's colour (white, or a dark card); `stripBackground` cuts that colour out
// from the edges inwards, so a white shape *inside* the logo survives.
import sharp from 'sharp'

const SIZE = 96
// Distance (RGB, 0-441) under which a pixel counts as the background colour,
// and the band above it where edge pixels fade out (anti-aliasing).
const SOLID = 18
const FADE = 90

const dist = (d, i, bg) => Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2])

/**
 * Makes a flat border colour transparent. Returns the raw RGBA image, untouched
 * when the logo already has a transparent border or has no uniform border.
 */
export function stripBackground({ data, info }) {
  const { width: w, height: h } = info
  const d = Buffer.from(data)
  const border = []
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x)
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1)

  if (border.filter((p) => d[p * 4 + 3] < 128).length > border.length / 2) return { data: d, info, changed: false }

  // Background = the most common (quantised) border colour.
  const counts = new Map()
  for (const p of border) {
    const i = p * 4
    const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const [top, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
  if (n < border.length * 0.5) return { data: d, info, changed: false }
  const near = border.filter((p) => {
    const i = p * 4
    return (((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4)) === top
  })
  const bg = [0, 1, 2].map((c) => Math.round(near.reduce((s, p) => s + d[p * 4 + c], 0) / near.length))

  // Flood fill from the border through background-ish pixels.
  const seen = new Uint8Array(w * h)
  const queue = border.filter((p) => dist(d, p * 4, bg) < FADE)
  for (const p of queue) seen[p] = 1
  for (let q = 0; q < queue.length; q++) {
    const p = queue[q]
    const x = p % w
    const y = (p - x) / w
    const i = p * 4
    const k = dist(d, i, bg)
    const a = k <= SOLID ? 0 : Math.min(1, (k - SOLID) / (FADE - SOLID))
    if (a === 0) {
      d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0
    } else {
      // Un-blend the background so edges don't keep a white/dark fringe.
      for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.min(255, Math.round((d[i + c] - bg[c] * (1 - a)) / a)))
      d[i + 3] = Math.round(d[i + 3] * a)
    }
    // Only keep spreading through the solid background, not through the
    // fading edge, so the fill stops at the logo's outline.
    if (a > 0) continue
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const np = ny * w + nx
      if (seen[np] || dist(d, np * 4, bg) >= FADE) continue
      seen[np] = 1
      queue.push(np)
    }
  }
  return { data: d, info, changed: true }
}

/** True when the logo has a transparent border (what the pages expect). */
export async function hasTransparentBorder(input) {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return !stripBackground({ data, info }).changed
}

export async function logoDataUri(input) {
  const raw = await sharp(input, { density: 300 })
    .resize(SIZE * 2, SIZE * 2, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { data, info } = stripBackground(raw)
  const buf = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .trim({ threshold: 0 })
    .resize(SIZE, SIZE, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 90, alphaQuality: 100 })
    .toBuffer()
  return `data:image/webp;base64,${buf.toString('base64')}`
}

/** Re-encodes an existing data-URI logo with a transparent background. */
export async function cleanLogoDataUri(uri) {
  const buf = Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64')
  // Already transparent: keep it as is (re-encoding would only lose quality).
  if (await hasTransparentBorder(buf)) return uri
  return logoDataUri(buf)
}

/** Share of the logo's pixels that are visible (0-1); ~0 means an empty logo. */
export async function logoCoverage(uri) {
  const buf = Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64')
  const { data } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  let n = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] > 32) n++
  // An opaque flat image counts as empty too: only a backdrop, no logo.
  const { data: cut } = stripBackground(await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true }))
  let m = 0
  for (let i = 3; i < cut.length; i += 4) if (cut[i] > 32) m++
  return Math.min(n, m) / (data.length / 4)
}
