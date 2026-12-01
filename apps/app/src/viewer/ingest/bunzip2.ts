/**
 * bzip2 (`.dem.bz2`) decoding for the decompression worker, via the pure-JS
 * `seek-bzip` decoder. Valve's matchmaking replay servers (and Perfect World's,
 * for CS2 China) serve demos in this format.
 *
 * `seek-bzip` targets Node: it allocates its small internal tables with
 * `new Buffer(n)` and reads block magics with `buf.toString('hex')`. Instead of
 * pulling a full Buffer polyfill we install a tiny Uint8Array-based shim on the
 * worker's global scope (this only runs inside the throwaway decompression
 * worker, which is terminated right after). We also hand it our own output
 * stream so the output grows into a single Uint8Array with a hard size cap:
 * the upload is untrusted, and a small bzip2 file can expand to gigabytes.
 */
import Bunzip from 'seek-bzip'

/** Refuse to decode beyond this many bytes (no real CS2 demo is this large). */
export const BZ2_MAX_OUTPUT = 2 * 1024 * 1024 * 1024 - 1

/** Minimal stand-in for Node's `Buffer`, covering what `seek-bzip` uses. */
class BufferShim extends Uint8Array {
  override toString(encoding?: string): string {
    if (encoding !== 'hex') return super.toString()
    let s = ''
    for (let i = 0; i < this.length; i++) s += this[i].toString(16).padStart(2, '0')
    return s
  }
}

function ensureBufferShim(): void {
  const g = globalThis as { Buffer?: unknown }
  if (g.Buffer === undefined) g.Buffer = BufferShim
}

/** Growable byte sink implementing the `writeByte` contract `seek-bzip` expects. */
class CappedOutput {
  private buf: Uint8Array
  private pos = 0

  constructor(
    initial: number,
    private readonly max: number,
  ) {
    this.buf = new Uint8Array(Math.min(Math.max(initial, 1 << 20), max))
  }

  writeByte(byte: number): void {
    if (this.pos >= this.buf.length) this.grow()
    this.buf[this.pos++] = byte
  }

  private grow(): void {
    if (this.buf.length >= this.max) {
      throw new Error('O arquivo .bz2 descomprimido é grande demais para ser uma demo.')
    }
    const next = new Uint8Array(Math.min(Math.ceil(this.buf.length * 1.5), this.max))
    next.set(this.buf)
    this.buf = next
  }

  /** The decoded bytes, in a buffer sized exactly to them. */
  result(): Uint8Array {
    if (this.pos === this.buf.length) return this.buf
    // `ArrayBuffer.prototype.transfer` can shrink in place without a copy;
    // fall back to a copy on engines that lack it.
    const ab = this.buf.buffer as ArrayBuffer & { transfer?: (len: number) => ArrayBuffer }
    if (typeof ab.transfer === 'function') return new Uint8Array(ab.transfer(this.pos))
    return this.buf.slice(0, this.pos)
  }
}

/** Decodes a (possibly multi-stream) bzip2 buffer into the raw bytes. */
export function bunzip2(input: Uint8Array, maxOutput = BZ2_MAX_OUTPUT): Uint8Array {
  ensureBufferShim()
  // Demos compress roughly 1.5-3x with bzip2; start at 2x to avoid most regrowth.
  const out = new CappedOutput(input.length * 2, maxOutput)
  try {
    Bunzip.decode(input, out, true)
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('O arquivo .bz2')) throw err
    throw new Error('Não foi possível descomprimir o arquivo .bz2 (arquivo corrompido ou incompleto).')
  }
  return out.result()
}
