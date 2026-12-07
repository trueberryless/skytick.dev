const END_SIGNATURE = 0x06054b50
const CENTRAL_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50
const STORED = 0
const DEFLATED = 8

export interface ZipEntry {
  bytes: () => Promise<Uint8Array>
  name: string
}

export function isZip(data: Uint8Array): boolean {
  return data.length > 4 && view(data).getUint32(0, true) === LOCAL_SIGNATURE
}

export function readZip(data: Uint8Array): ZipEntry[] {
  const bytes = view(data)
  const end = findEnd(bytes)
  if (end < 0) throw new Error('The ZIP file is damaged.')
  const count = bytes.getUint16(end + 10, true)
  let offset = bytes.getUint32(end + 16, true)
  const entries: ZipEntry[] = []
  const decoder = new TextDecoder()

  for (let i = 0; i < count; i++) {
    if (bytes.getUint32(offset, true) !== CENTRAL_SIGNATURE) throw new Error('The ZIP file is damaged.')
    const flags = bytes.getUint16(offset + 8, true)
    const method = bytes.getUint16(offset + 10, true)
    const size = bytes.getUint32(offset + 20, true)
    const nameLength = bytes.getUint16(offset + 28, true)
    const extraLength = bytes.getUint16(offset + 30, true)
    const commentLength = bytes.getUint16(offset + 32, true)
    const local = bytes.getUint32(offset + 42, true)
    const name = decoder.decode(data.subarray(offset + 46, offset + 46 + nameLength))
    offset += 46 + nameLength + extraLength + commentLength
    if (name.endsWith('/') || flags & 1 || (method !== STORED && method !== DEFLATED)) continue
    entries.push({ name, bytes: () => readEntry(data, local, size, method) })
  }

  return entries
}

async function readEntry(data: Uint8Array, local: number, size: number, method: number): Promise<Uint8Array> {
  const bytes = view(data)
  const start = local + 30 + bytes.getUint16(local + 26, true) + bytes.getUint16(local + 28, true)
  const raw = data.slice(start, start + size)
  if (method === STORED) return raw
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

function findEnd(bytes: DataView): number {
  for (let i = bytes.byteLength - 22; i >= Math.max(0, bytes.byteLength - 65_557); i--) {
    if (bytes.getUint32(i, true) === END_SIGNATURE) return i
  }
  return -1
}

function view(data: Uint8Array): DataView {
  return new DataView(data.buffer, data.byteOffset, data.byteLength)
}
