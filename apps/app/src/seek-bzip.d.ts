// Minimal typings for the subset of `seek-bzip` used by `viewer/ingest/bunzip2.ts`.
declare module 'seek-bzip' {
  interface OutputStream {
    writeByte(byte: number): void
  }
  const Bunzip: {
    decode(input: Uint8Array, output: OutputStream, multistream?: boolean): void
  }
  export default Bunzip
}
