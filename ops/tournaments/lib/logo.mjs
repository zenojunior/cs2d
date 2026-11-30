// Turns a team logo (PNG/SVG/WebP/JPG file) into a small WebP data URI, so an
// event's logos ride inside its event.json. 96px covers the largest on-screen
// size (24-32px) at 3x density and keeps each logo at a few KB.
import sharp from 'sharp'

const SIZE = 96

export async function logoDataUri(file) {
  const buf = await sharp(file, { density: 300 })
    .resize(SIZE, SIZE, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 90, alphaQuality: 100 })
    .toBuffer()
  return `data:image/webp;base64,${buf.toString('base64')}`
}
