// Minimal GIF89a encoder (fixed 3-3-2 palette + LZW). No dependencies.
// Frames are RGBA pixel buffers; output is a looping animated GIF blob.
export type GifFrame = { data: Uint8ClampedArray; delayCs: number }

const PALETTE: number[][] = []
for (let i = 0; i < 256; i++) {
  const r = ((i >> 5) & 7) * 36
  const g = ((i >> 2) & 7) * 36
  const b = (i & 3) * 85
  PALETTE.push([Math.min(255, r), Math.min(255, g), b])
}

function quantize(data: Uint8ClampedArray, count: number): Uint8Array {
  const out = new Uint8Array(count)
  for (let p = 0; p < count; p++) {
    const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2]
    out[p] = ((r >> 5) << 5) | ((g >> 5) << 2) | (b >> 6)
  }
  return out
}

function lzwEncode(indices: Uint8Array, minCodeSize: number): number[] {
  const out: number[] = []
  let bitBuffer = 0
  let bitCount = 0
  const emit = (code: number, size: number) => {
    bitBuffer |= code << bitCount
    bitCount += size
    while (bitCount >= 8) {
      out.push(bitBuffer & 0xff)
      bitBuffer >>= 8
      bitCount -= 8
    }
  }
  const clearCode = 1 << minCodeSize
  const eoiCode = clearCode + 1
  let codeSize = minCodeSize + 1
  let nextCode = eoiCode + 1
  let table = new Map<string, number>()
  const reset = () => {
    table = new Map()
    for (let i = 0; i < clearCode; i++) table.set(String(i), i)
    nextCode = eoiCode + 1
    codeSize = minCodeSize + 1
  }
  reset()
  emit(clearCode, codeSize)
  let prefix = String(indices[0])
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]
    const joined = prefix + ',' + k
    if (table.has(joined)) {
      prefix = joined
    } else {
      emit(table.get(prefix) as number, codeSize)
      if (nextCode < 4096) {
        table.set(joined, nextCode++)
        if (nextCode > (1 << codeSize) && codeSize < 12) codeSize++
      } else {
        emit(clearCode, codeSize)
        reset()
      }
      prefix = String(k)
    }
  }
  emit(table.get(prefix) as number, codeSize)
  emit(eoiCode, codeSize)
  if (bitCount > 0) out.push(bitBuffer & 0xff)
  return out
}

export function encodeGif(width: number, height: number, frames: GifFrame[]): Blob {
  const bytes: number[] = []
  const push = (...vals: number[]) => { for (const v of vals) bytes.push(v & 0xff) }
  const pushStr = (s: string) => { for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i)) }
  const push16 = (v: number) => push(v & 0xff, (v >> 8) & 0xff)
  pushStr('GIF89a')
  push16(width); push16(height)
  push(0xf7, 0, 0) // 256-color global palette
  for (const [r, g, b] of PALETTE) push(r, g, b)
  // Netscape loop extension
  push(0x21, 0xff, 11); pushStr('NETSCAPE2.0'); push(3, 1, 0, 0, 0)
  for (const frame of frames) {
    push(0x21, 0xf9, 4, 0); push16(frame.delayCs); push(0, 0)
    push(0x2c); push16(0); push16(0); push16(width); push16(height); push(0)
    const indices = quantize(frame.data, width * height)
    const compressed = lzwEncode(indices, 8)
    push(8)
    for (let i = 0; i < compressed.length; i += 255) {
      const chunk = compressed.slice(i, i + 255)
      push(chunk.length, ...chunk)
    }
    push(0)
  }
  push(0x3b)
  return new Blob([new Uint8Array(bytes)], { type: 'image/gif' })
}
