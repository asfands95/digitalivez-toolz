import { drawShapesCanvas, type ShapeAnnotation } from '@/lib/shape-annotations'
import { drawTextsCanvas, type TextAnnotation } from '@/lib/text-annotations'

export type { ShapeAnnotation, TextAnnotation }

export type LocalOutput = { name: string; blob: Blob; kind: 'pdf' | 'image' | 'text'; compressionStatus?: string }
export type ProgressUpdate = (status: string, current: number, total: number) => void
export type PdfPagePreview = { page: number; src: string; width: number; height: number; rotation: number }

async function pdfJs() {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString()
  return pdfjs
}

async function openPdf(file: File) {
  const pdfjs = await pdfJs()
  const data = new Uint8Array(await file.arrayBuffer())
  const loadingTask = pdfjs.getDocument({ data })
  return { document: await loadingTask.promise, destroy: () => loadingTask.destroy() }
}

const friendlyPdfError = (cause: unknown) => cause instanceof Error && /encrypt|password/i.test(cause.message)
  ? new Error('This PDF is password-protected. Remove the password first, then try again.')
  : cause instanceof Error && /parse|invalid|corrupt|header|xref|trailer/i.test(cause.message)
    ? new Error('This PDF could not be read. It may be damaged or unsupported — try another copy.')
    : cause

async function loadPdfDocument(bytes: ArrayBuffer | Uint8Array) {
  const { PDFDocument } = await import('pdf-lib')
  try { return await PDFDocument.load(bytes) } catch (cause) { throw friendlyPdfError(cause) }
}

/** JPEG EXIF orientation (1-8), or 1 when absent/unreadable. Phone photos
 *  are usually stored landscape with orientation 6/8; embedding the raw
 *  bytes would put them sideways in the PDF while every preview (which
 *  honours EXIF) shows them upright. */
export function jpegExifOrientation(bytes: Uint8Array): number {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1
  let offset = 2
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return 1
    const marker = bytes[offset + 1]
    if (marker === 0xda || marker === 0xd9) return 1
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3]
    if (length < 2 || offset + 2 + length > bytes.length) return 1
    if (marker === 0xe1 && length >= 8 && bytes[offset + 4] === 0x45 && bytes[offset + 5] === 0x78 && bytes[offset + 6] === 0x69 && bytes[offset + 7] === 0x66) {
      const tiff = offset + 10
      const little = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49
      const u16 = (at: number) => little ? bytes[at] | (bytes[at + 1] << 8) : (bytes[at] << 8) | bytes[at + 1]
      const u32 = (at: number) => little ? (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0 : ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0
      if (tiff + 8 > bytes.length || u16(tiff + 2) !== 42) return 1
      const ifd = tiff + u32(tiff + 4)
      if (ifd + 2 > bytes.length) return 1
      const entries = u16(ifd)
      for (let index = 0; index < entries; index += 1) {
        const entry = ifd + 2 + index * 12
        if (entry + 12 > bytes.length) return 1
        if (u16(entry) === 0x0112) {
          const value = u16(entry + 8)
          return value >= 1 && value <= 8 ? value : 1
        }
      }
      return 1
    }
    offset += 2 + length
  }
  return 1
}

export async function countPdfPages(file: File) {
  const { document: pdf, destroy } = await openPdf(file)
  try { return pdf.numPages } finally { await destroy() }
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('This browser could not create the requested image format.')), type, quality))
}

export async function inspectPdf(file: File, onProgress?: ProgressUpdate): Promise<{ pageCount: number; thumbnails: PdfPagePreview[] }> {
  const { document: pdf, destroy } = await openPdf(file)
  const thumbnails: PdfPagePreview[] = []
  // Long documents: smaller thumbnails keep every page selectable without
  // holding hundreds of 520px data URLs in phone memory. The stage page
  // is re-rendered sharp separately (renderPdfPagePreview).
  const thumbWidth = pdf.numPages > 200 ? 170 : pdf.numPages > 60 ? 280 : 520
  try {
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber)
    const baseViewport = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: Math.min(0.9, thumbWidth / baseViewport.width) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil(viewport.width))
    canvas.height = Math.max(1, Math.ceil(viewport.height))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Your browser could not render this PDF page.')
    await page.render({ canvas, canvasContext: context, viewport }).promise
    thumbnails.push({ page: pageNumber, src: canvas.toDataURL('image/jpeg', 0.85), width: baseViewport.width, height: baseViewport.height, rotation: page.rotate })
    onProgress?.('Rendering page thumbnails', pageNumber, pdf.numPages)
    page.cleanup()
  }
  return { pageCount: pdf.numPages, thumbnails }
  } finally { await destroy() }
}

/** Sharp, readable render of one uploaded page for the live/full preview.
 *  Thumbnails are only ~520px wide; stretching one across the studio stage
 *  made uploaded PDFs look blurred until processing produced a result.
 *  Render the page the user is looking at at ~1500px wide (retina-crisp
 *  on the stage), capped by total pixels so huge pages stay safe. */
export async function renderPdfPagePreview(file: File, pageNumber: number, targetWidth = 1500): Promise<string> {
  const { document: pdf, destroy } = await openPdf(file)
  try {
    const page = await pdf.getPage(Math.min(Math.max(1, pageNumber), pdf.numPages))
    const baseViewport = page.getViewport({ scale: 1 })
    const pixelCapScale = Math.sqrt(6_000_000 / Math.max(1, baseViewport.width * baseViewport.height))
    const scale = Math.max(0.5, Math.min(targetWidth / baseViewport.width, 3, pixelCapScale))
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil(viewport.width))
    canvas.height = Math.max(1, Math.ceil(viewport.height))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Your browser could not render this PDF page.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvas, canvasContext: context, viewport }).promise
    const src = canvas.toDataURL('image/jpeg', 0.92)
    page.cleanup()
    canvas.width = 0
    canvas.height = 0
    return src
  } finally { await destroy() }
}

export async function mergePdfs(files: File[], onProgress: ProgressUpdate): Promise<LocalOutput> {
  if (files.length < 2) throw new Error('Choose at least two PDF files to merge.')
  const { PDFDocument } = await import('pdf-lib')
  const merged = await PDFDocument.create()
  for (let index = 0; index < files.length; index += 1) {
    const source = await loadPdfDocument(await files[index].arrayBuffer())
    const pages = await merged.copyPages(source, source.getPageIndices())
    pages.forEach(page => merged.addPage(page))
    onProgress('Merging documents', index + 1, files.length)
  }
  return { name: 'merged-document.pdf', blob: new Blob([await merged.save({ useObjectStreams: true })], { type: 'application/pdf' }), kind: 'pdf' }
}

export async function splitPdf(file: File, selectedPages: number[], onProgress: ProgressUpdate, mode: 'separate' | 'combined' = 'separate'): Promise<LocalOutput[]> {
  const { PDFDocument } = await import('pdf-lib')
  const source = await loadPdfDocument(await file.arrayBuffer())
  const pages = [...new Set(selectedPages.filter(page => Number.isInteger(page) && page >= 1 && page <= source.getPageCount()))].sort((a, b) => a - b)
  if (!pages.length) throw new Error('Select at least one valid page to extract.')
  if (mode === 'combined') {
    const output = await PDFDocument.create()
    const copied = await output.copyPages(source, pages.map(page => page - 1))
    copied.forEach(page => output.addPage(page))
    onProgress('Extracting selected pages', pages.length, pages.length)
    return [{ name: 'extracted-pages.pdf', blob: new Blob([await output.save({ useObjectStreams: true })], { type: 'application/pdf' }), kind: 'pdf' }]
  }
  const results: LocalOutput[] = []
  for (let index = 0; index < pages.length; index += 1) {
    const pageNumber = pages[index]
    const output = await PDFDocument.create()
    const [page] = await output.copyPages(source, [pageNumber - 1])
    output.addPage(page)
    results.push({ name: `page-${String(pageNumber).padStart(3, '0')}.pdf`, blob: new Blob([await output.save({ useObjectStreams: true })], { type: 'application/pdf' }), kind: 'pdf' })
    onProgress('Extracting selected pages', index + 1, pages.length)
  }
  return results
}

export async function compressPdf(file: File, quality: 'low' | 'medium' | 'high', onProgress: ProgressUpdate, grayscale = false): Promise<{ output: LocalOutput; originalSize: number }> {
  const { PDFDocument } = await import('pdf-lib')
  const { document: source, destroy } = await openPdf(file)
  try {
  const scale = quality === 'low' ? 2 : quality === 'medium' ? 1.4 : 1.05
  const jpegQuality = quality === 'low' ? 0.84 : quality === 'medium' ? 0.66 : 0.46
  const result = await PDFDocument.create()
  for (let pageNumber = 1; pageNumber <= source.numPages; pageNumber += 1) {
    const page = await source.getPage(pageNumber)
    const base = page.getViewport({ scale: 1 })
    const cappedScale = Math.min(scale, Math.sqrt(16_000_000 / Math.max(1, base.width * base.height)))
    const viewport = page.getViewport({ scale: cappedScale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil(viewport.width))
    canvas.height = Math.max(1, Math.ceil(viewport.height))
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Your browser could not render this PDF page.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvas, canvasContext: context, viewport, background: '#ffffff' }).promise
    if (grayscale) {
      const gray = document.createElement('canvas')
      gray.width = canvas.width; gray.height = canvas.height
      const grayContext = gray.getContext('2d')
      if (grayContext) { grayContext.filter = 'grayscale(1)'; grayContext.drawImage(canvas, 0, 0); context.drawImage(gray, 0, 0) }
      gray.width = 0; gray.height = 0
    }
    const jpeg = await canvasBlob(canvas, 'image/jpeg', jpegQuality)
    const image = await result.embedJpg(await jpeg.arrayBuffer())
    const outputPage = result.addPage([viewport.width / cappedScale, viewport.height / cappedScale])
    outputPage.drawImage(image, { x: 0, y: 0, width: viewport.width / cappedScale, height: viewport.height / cappedScale })
    onProgress('Rendering and compressing pages', pageNumber, source.numPages)
    page.cleanup()
    canvas.width = 0
    canvas.height = 0
  }
  const bytes = await result.save({ useObjectStreams: true })
  // Rasterising an already-optimised/text PDF can make it bigger. Never
  // hand back a larger "compressed" file: keep the original (its text
  // stays selectable too). Grayscale is exempt — the user asked for a
  // visual change even when it does not shrink the file.
  if (!grayscale && bytes.length >= file.size) {
    return { output: { name: 'compressed-document.pdf', blob: file, kind: 'pdf', compressionStatus: 'No reduction was achieved, so the original PDF is kept unchanged.' }, originalSize: file.size }
  }
  return { output: { name: 'compressed-document.pdf', blob: new Blob([bytes], { type: 'application/pdf' }), kind: 'pdf' }, originalSize: file.size }
  } finally { await destroy() }
}

export type ImagePdfOptions = { pageSize: 'a4' | 'letter' | 'fit'; orientation: 'portrait' | 'landscape'; margin: number; scaling: 'fit' | 'fill'; background?: string; offsetX?: number; offsetY?: number; zoom?: number }
export async function imagesToPdf(files: File[], options: ImagePdfOptions, onProgress: ProgressUpdate): Promise<LocalOutput> {
  if (!files.length) throw new Error('Choose at least one JPG or PNG image.')
  const { PDFDocument, rgb } = await import('pdf-lib')
  const document = await PDFDocument.create()
  const a4: [number, number] = [595.28, 841.89]
  const letter: [number, number] = [612, 792]
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index]
    const bytes = await file.arrayBuffer()
    const isPng = file.type === 'image/png' || /\.png$/i.test(file.name)
    // EXIF-rotated phone photos: decode with orientation applied and
    // re-encode, so the PDF page matches the upright preview. Upright
    // JPEGs embed byte-for-byte (no quality loss).
    const orientation = isPng ? 1 : jpegExifOrientation(new Uint8Array(bytes))
    let image
    if (!isPng && orientation !== 1) {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null)
      if (!bitmap) throw new Error(`${file.name} could not be decoded by this browser.`)
      const canvas = globalThis.document.createElement('canvas')
      canvas.width = bitmap.width; canvas.height = bitmap.height
      const context = canvas.getContext('2d')
      if (!context) { bitmap.close(); throw new Error('Your browser could not prepare this image for the PDF.') }
      context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0); bitmap.close()
      const jpeg = await canvasBlob(canvas, 'image/jpeg', 0.92)
      canvas.width = 0; canvas.height = 0
      image = await document.embedJpg(await jpeg.arrayBuffer())
    } else {
      image = isPng ? await document.embedPng(bytes) : await document.embedJpg(bytes)
    }
    let [pageWidth, pageHeight] = options.pageSize === 'a4' ? a4 : options.pageSize === 'letter' ? letter : [image.width, image.height]
    if (options.pageSize !== 'fit' && options.orientation === 'landscape') [pageWidth, pageHeight] = [pageHeight, pageWidth]
    const page = document.addPage([pageWidth, pageHeight])
    if (options.background && options.background !== '#ffffff') { const bg = parseHexColor(options.background); page.drawRectangle({ x: 0, y: 0, width: pageWidth, height: pageHeight, color: rgb(bg.r / 255, bg.g / 255, bg.b / 255) }) }
    const margin = Math.min(Math.max(0, Number.isFinite(options.margin) ? options.margin : 0) * 72 / 25.4, Math.max(0, Math.min(pageWidth, pageHeight) / 2 - 18))
    const boxWidth = Math.max(1, pageWidth - margin * 2)
    const boxHeight = Math.max(1, pageHeight - margin * 2)
    const zoom = clampNumber(options.zoom ?? 1, 1, 4, 1)
    const scale = (options.scaling === 'fill' ? Math.max(boxWidth / image.width, boxHeight / image.height) : Math.min(boxWidth / image.width, boxHeight / image.height)) * zoom
    const width = image.width * scale
    const height = image.height * scale
    // Focal pan: offsetX/offsetY are % from the top-left (default centre);
    // PDF y grows upward, so the vertical fraction is inverted.
    const focalX = clampNumber(options.offsetX ?? 50, 0, 100, 50)
    const focalY = clampNumber(options.offsetY ?? 50, 0, 100, 50)
    page.drawImage(image, { x: margin + (boxWidth - width) * focalX / 100, y: margin + (boxHeight - height) * (1 - focalY / 100), width, height })
    onProgress('Placing images on PDF pages', index + 1, files.length)
  }
  return { name: 'images-to-pdf.pdf', blob: new Blob([await document.save({ useObjectStreams: true })], { type: 'application/pdf' }), kind: 'pdf' }
}

export async function pdfToJpg(file: File, selectedPages: number[], scale: number, quality: number, onProgress: ProgressUpdate, watermark?: StudioWatermark, options: { format?: 'jpeg' | 'png'; shapes?: ShapeAnnotation[]; texts?: TextAnnotation[] } = {}): Promise<LocalOutput[]> {
  const { document: pdf, destroy } = await openPdf(file)
  const pages = [...new Set(selectedPages.filter(page => Number.isInteger(page) && page >= 1 && page <= pdf.numPages))].sort((a, b) => a - b)
  if (!pages.length) { await destroy(); throw new Error('Select at least one valid page to convert.') }
  const safeScale = Math.max(0.5, Math.min(4, Number.isFinite(scale) ? scale : 2))
  const safeQuality = Math.max(0.1, Math.min(1, Number.isFinite(quality) ? quality : 0.85))
  const results: LocalOutput[] = []
  try {
  for (let index = 0; index < pages.length; index += 1) {
    const pageNumber = pages[index]
    const page = await pdf.getPage(pageNumber)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: Math.min(safeScale, Math.sqrt(24_000_000 / Math.max(1, base.width * base.height))) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Your browser could not render this PDF page.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvas, canvasContext: context, viewport, background: '#ffffff' }).promise
    if (watermark && hasStudioWatermark(watermark)) await drawStudioWatermarkCanvas(context, canvas.width, canvas.height, watermark)
    drawShapesCanvas(context, options.shapes, canvas.width, canvas.height)
    drawTextsCanvas(context, options.texts, canvas.width, canvas.height)
    const asPng = options.format === 'png'
    results.push({ name: `page-${String(pageNumber).padStart(3, '0')}.${asPng ? 'png' : 'jpg'}`, blob: await canvasBlob(canvas, asPng ? 'image/png' : 'image/jpeg', safeQuality), kind: 'image' })
    onProgress(asPng ? 'Converting PDF pages to PNG' : 'Converting PDF pages to JPG', index + 1, pages.length)
    page.cleanup()
    canvas.width = 0
    canvas.height = 0
  }
  return results
  } finally { await destroy() }
}

export async function rotatePdf(file: File, rotations: Record<number, number>, onProgress: ProgressUpdate): Promise<LocalOutput> {
  const { PDFDocument, degrees } = await import('pdf-lib')
  const document = await loadPdfDocument(await file.arrayBuffer())
  document.getPages().forEach((page, index) => {
    const current = page.getRotation().angle
    page.setRotation(degrees((current + (rotations[index + 1] || 0) + 360) % 360))
    onProgress('Rotating PDF pages', index + 1, document.getPageCount())
  })
  return { name: 'rotated-document.pdf', blob: new Blob([await document.save({ useObjectStreams: true })], { type: 'application/pdf' }), kind: 'pdf' }
}

export type PageNumberOptions = { start: number; pages: number[]; position: 'top' | 'bottom'; align: 'left' | 'center' | 'right'; size: number; color: string; format?: 'plain' | 'page' | 'of'; opacity?: number }
export async function addPdfPageNumbers(file: File, options: PageNumberOptions, onProgress: ProgressUpdate): Promise<LocalOutput> {
  const { StandardFonts, rgb, degrees } = await import('pdf-lib')
  const document = await loadPdfDocument(await file.arrayBuffer())
  const font = await document.embedFont(StandardFonts.Helvetica)
  const pages = document.getPages()
  // Only real pages count: an out-of-range entry must not inflate the
  // "N of M" total or shift the numbering.
  const chosen = new Set(options.pages.filter(page => Number.isInteger(page) && page >= 1 && page <= pages.length))
  const start = Math.max(0, Math.min(999999, Math.floor(Number.isFinite(options.start) ? options.start : 1)))
  let number = start
  for (let index = 0; index < pages.length; index += 1) {
    if (!chosen.has(index + 1)) { onProgress('Adding page numbers', index + 1, pages.length); continue }
    const page = pages[index]
    const size = Math.max(6, Math.min(48, Number.isFinite(options.size) ? options.size : 12))
    const current = number++
    const text = options.format === 'page' ? `Page ${current}` : options.format === 'of' ? `${current} of ${start + chosen.size - 1}` : String(current)
    const textWidth = font.widthOfTextAtSize(text, size)
    // Preview overlay anchors by edge (left/right 5%, top/bottom 4.5%);
    // convert that edge anchor to the box centre placeOnRotatedPage wants,
    // so the exported number sits exactly where the preview shows it.
    const pageRotation = ((page.getRotation().angle % 360) + 360) % 360
    const { width: pageWidth, height: pageHeight } = page.getSize()
    const visualWidth = pageRotation === 90 || pageRotation === 270 ? pageHeight : pageWidth
    const visualHeight = pageRotation === 90 || pageRotation === 270 ? pageWidth : pageHeight
    const centreX = options.align === 'left' ? (visualWidth * 0.05 + textWidth / 2) / visualWidth
      : options.align === 'right' ? 1 - (visualWidth * 0.05 + textWidth / 2) / visualWidth : 0.5
    const centreY = options.position === 'top' ? (visualHeight * 0.045 + size / 2) / visualHeight
      : 1 - (visualHeight * 0.045 + size / 2) / visualHeight
    const placed = placeOnRotatedPage(page, centreX, centreY, textWidth, size)
    const color = parseHexColor(options.color)
    page.drawText(text, { x: placed.x, y: placed.y, size, font, color: rgb(color.r / 255, color.g / 255, color.b / 255), opacity: clampNumber(options.opacity ?? 1, 0.05, 1, 1), rotate: degrees(placed.rotation) })
    onProgress('Adding page numbers', index + 1, pages.length)
  }
  return { name: 'numbered-document.pdf', blob: new Blob([await document.save({ useObjectStreams: true })], { type: 'application/pdf' }), kind: 'pdf' }
}

export type WatermarkOptions = { text: string; size: number; color: string; opacity: number; rotation: number; position: 'center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'; x?: number; y?: number; pages: number[] }
export async function watermarkPdf(file: File, options: WatermarkOptions, imageFile: File | null, onProgress: ProgressUpdate): Promise<LocalOutput> {
  const { StandardFonts, rgb, degrees } = await import('pdf-lib')
  const document = await loadPdfDocument(await file.arrayBuffer())
  const pages = document.getPages()
  const chosen = new Set(options.pages.filter(page => Number.isInteger(page) && page >= 1 && page <= pages.length))
  const color = parseHexColor(options.color)
  const opacity = clampNumber(options.opacity, 0, 1, 0.25)
  const size = clampNumber(options.size, 6, 200, 36)
  const rotation = clampNumber(options.rotation, -180, 180, 0)
  const imageBytes = imageFile ? await imageFile.arrayBuffer() : null
  const image = imageBytes ? imageFile?.type === 'image/png' || imageFile?.name.toLowerCase().endsWith('.png') ? await document.embedPng(imageBytes) : await document.embedJpg(imageBytes) : null
  // Text the standard fonts cannot encode (Urdu, emoji, ...) is rendered
  // to a transparent PNG in the chosen colour instead of throwing.
  const text = options.text.trim()
  let textFont: Awaited<ReturnType<typeof document.embedFont>> | null = null
  let textImage: Awaited<ReturnType<typeof document.embedPng>> | null = null
  let textAspect = 0.3
  if (!image && text) {
    const font = await document.embedFont(StandardFonts.HelveticaBold)
    try { font.encodeText(text); textFont = font } catch { textFont = null }
    if (!textFont) {
      const rendered = await studioWatermarkPng({ type: 'text', text, image: '', opacity: 100, x: 50, y: 50, rotation: 0, scale: 1 }, options.color)
      if (!rendered) throw new Error('This watermark text could not be rendered. Try shorter text or an image watermark.')
      textImage = await document.embedPng(rendered.bytes)
      textAspect = rendered.aspect
    }
  }
  for (let index = 0; index < pages.length; index += 1) {
    if (!chosen.has(index + 1)) { onProgress('Applying watermark', index + 1, pages.length); continue }
    const page = pages[index]
    const pageRotation = ((page.getRotation().angle % 360) + 360) % 360
    const { width, height } = page.getSize()
    const visualWidth = pageRotation === 90 || pageRotation === 270 ? height : width
    const visualHeight = pageRotation === 90 || pageRotation === 270 ? width : height
    // Centre of the watermark as a fraction of the page as the viewer
    // shows it (honouring /Rotate); rotation is about that centre.
    const centreFor = (boxWidth: number, boxHeight: number) => ({
      x: options.x !== undefined ? clampNumber(options.x, 0, 100, 50) / 100
        : options.position.includes('left') ? (28 + boxWidth / 2) / visualWidth
        : options.position.includes('right') ? 1 - (28 + boxWidth / 2) / visualWidth : 0.5,
      y: options.y !== undefined ? clampNumber(options.y, 0, 100, 50) / 100
        : options.position.includes('top') ? (28 + boxHeight / 2) / visualHeight
        : options.position.includes('bottom') ? 1 - (28 + boxHeight / 2) / visualHeight : 0.5,
    })
    if (image) {
      const drawWidth = Math.min(visualWidth * 0.45, image.width)
      const drawHeight = drawWidth * image.height / image.width
      const centre = centreFor(drawWidth, drawHeight)
      const placed = placeOnRotatedPage(page, centre.x, centre.y, drawWidth, drawHeight, rotation)
      page.drawImage(image, { x: placed.x, y: placed.y, width: drawWidth, height: drawHeight, opacity, rotate: degrees(placed.rotation) })
    } else if (textImage) {
      const drawWidth = Math.min(visualWidth * 0.8, size * text.length * 0.62)
      const drawHeight = drawWidth * textAspect
      const centre = centreFor(drawWidth, drawHeight)
      const placed = placeOnRotatedPage(page, centre.x, centre.y, drawWidth, drawHeight, rotation)
      page.drawImage(textImage, { x: placed.x, y: placed.y, width: drawWidth, height: drawHeight, opacity, rotate: degrees(placed.rotation) })
    } else if (textFont && text) {
      const textWidth = textFont.widthOfTextAtSize(text, size)
      const centre = centreFor(textWidth, size)
      const placed = placeOnRotatedPage(page, centre.x, centre.y, textWidth, size, rotation)
      page.drawText(text, { x: placed.x, y: placed.y, size, font: textFont, color: rgb(color.r / 255, color.g / 255, color.b / 255), opacity, rotate: degrees(placed.rotation) })
    }
    onProgress('Applying watermark', index + 1, pages.length)
  }
  return { name: 'watermarked-document.pdf', blob: new Blob([await document.save({ useObjectStreams: true })], { type: 'application/pdf' }), kind: 'pdf' }
}


/**
 * Studio watermark model shared with Image Tools (text or image, centre
 * x/y %, rotation, uniform scale, opacity %, extra copies). Exports draw
 * it into the PDF itself — handles/guides are screen-only and never export.
 */
export type StudioWatermark = { type: 'text' | 'image'; text: string; image: string; opacity: number; x: number; y: number; rotation: number; scale: number; copies?: { x: number; y: number; rotation: number; scale: number }[] }
export const hasStudioWatermark = (value?: StudioWatermark) => Boolean(value && (value.type === 'image' ? value.image : value.text.trim()))

const clampNumber = (value: number, min: number, max: number, fallback: number) => Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback

/**
 * Map a visual centre (x/y as fractions from the top-left of the page as
 * the viewer shows it, honouring the page /Rotate value) plus a content
 * box to pdf-lib draw coordinates. pdf-lib rotates drawn content around
 * its (x, y) origin, so the origin is offset so rotation happens around
 * the visual centre — the same centre the on-screen overlay uses.
 * `visualRotation` is clockwise degrees as seen on screen.
 */
export function placeOnRotatedPage(
  page: { getSize: () => { width: number; height: number }; getRotation: () => { angle: number } },
  centerXFraction: number, centerYFraction: number, boxWidth: number, boxHeight: number, visualRotation = 0,
) {
  const { width, height } = page.getSize()
  const rotation = ((page.getRotation().angle % 360) + 360) % 360
  const visualWidth = rotation === 90 || rotation === 270 ? height : width
  const visualHeight = rotation === 90 || rotation === 270 ? width : height
  const vx = clampNumber(centerXFraction, 0, 1, 0.5) * visualWidth
  const vy = clampNumber(centerYFraction, 0, 1, 0.5) * visualHeight // from visual top
  // Visual point -> unrotated PDF point (origin bottom-left). The viewer
  // rotates the page clockwise by `rotation`, so invert that mapping.
  let cx = vx
  let cy = height - vy
  if (rotation === 90) { cx = vy; cy = vx }
  else if (rotation === 180) { cx = width - vx; cy = vy }
  else if (rotation === 270) { cx = width - vy; cy = height - vx }
  // On screen clockwise = negative in PDF coordinates; the page rotation
  // itself also turns drawn content, so compensate for both.
  const pdfRotation = rotation - visualRotation
  const radians = pdfRotation * Math.PI / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  // Origin such that the box centre lands on (cx, cy) after rotation.
  const x = cx - (boxWidth / 2 * cos - boxHeight / 2 * sin)
  const y = cy - (boxWidth / 2 * sin + boxHeight / 2 * cos)
  return { x, y, rotation: pdfRotation, visualWidth, visualHeight }
}

async function studioWatermarkPng(value: StudioWatermark, textColor = '#667085'): Promise<{ bytes: Uint8Array; aspect: number } | null> {
  if (value.type === 'image') {
    const match = value.image.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/)
    if (!match) return null
    const binary = atob(match[2])
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0))
    // Re-encode through canvas so WebP/JPEG also embed cleanly as PNG.
    const bitmap = await createImageBitmap(new Blob([bytes], { type: `image/${match[1]}` })).catch(() => null)
    if (!bitmap) return null
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width; canvas.height = bitmap.height
    const context = canvas.getContext('2d')
    if (!context) { bitmap.close(); return null }
    context.drawImage(bitmap, 0, 0); bitmap.close()
    const blob = await canvasBlob(canvas, 'image/png')
    return { bytes: new Uint8Array(await blob.arrayBuffer()), aspect: canvas.height / Math.max(1, canvas.width) }
  }
  // Render text to a transparent PNG so any script (Urdu, emoji, …)
  // exports exactly as previewed instead of failing on WinAnsi limits.
  const text = value.text.trim().slice(0, 40)
  if (!text) return null
  const fontSize = 160
  const canvas = document.createElement('canvas')
  const measure = canvas.getContext('2d')
  if (!measure) return null
  measure.font = `800 ${fontSize}px Arial, sans-serif`
  const textWidth = Math.ceil(measure.measureText(text).width) + fontSize * 0.3
  canvas.width = Math.max(2, textWidth)
  canvas.height = Math.ceil(fontSize * 1.5)
  const context = canvas.getContext('2d')
  if (!context) return null
  context.font = `800 ${fontSize}px Arial, sans-serif`
  context.fillStyle = textColor
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(text, canvas.width / 2, canvas.height / 2)
  const blob = await canvasBlob(canvas, 'image/png')
  return { bytes: new Uint8Array(await blob.arrayBuffer()), aspect: canvas.height / canvas.width }
}

/** Draw the studio watermark onto selected pages of an existing PDF blob. */
export async function applyStudioWatermarkToPdf(output: LocalOutput, value: StudioWatermark, pages?: number[]): Promise<LocalOutput> {
  if (!hasStudioWatermark(value) || output.kind !== 'pdf') return output
  const rendered = await studioWatermarkPng(value)
  if (!rendered) return output
  const { PDFDocument, degrees } = await import('pdf-lib')
  const document = await loadPdfDocument(await output.blob.arrayBuffer())
  const image = await document.embedPng(rendered.bytes)
  const chosen = pages && pages.length ? new Set(pages) : null
  const placements = [{ x: value.x, y: value.y, rotation: value.rotation, scale: value.scale }, ...(value.copies || [])]
  document.getPages().forEach((page, index) => {
    if (chosen && !chosen.has(index + 1)) return
    const rotation = ((page.getRotation().angle % 360) + 360) % 360
    const { width, height } = page.getSize()
    const visualWidth = rotation === 90 || rotation === 270 ? height : width
    for (const placement of placements) {
      const boxWidth = visualWidth * 0.5 * clampNumber(placement.scale, 0.25, 4, 1)
      const boxHeight = boxWidth * rendered.aspect
      const placed = placeOnRotatedPage(page, clampNumber(placement.x, 0, 100, 50) / 100, clampNumber(placement.y, 0, 100, 50) / 100, boxWidth, boxHeight, clampNumber(placement.rotation, -180, 180, 0))
      page.drawImage(image, { x: placed.x, y: placed.y, width: boxWidth, height: boxHeight, opacity: clampNumber(value.opacity, 0, 100, 20) / 100, rotate: degrees(placed.rotation) })
    }
  })
  return { ...output, blob: new Blob([await document.save({ useObjectStreams: true })], { type: 'application/pdf' }) }
}

/** Bake shape annotations onto selected pages (default: every page) of a PDF. */
export async function applyShapesToPdf(output: LocalOutput, shapes: ShapeAnnotation[], pages?: number[]): Promise<LocalOutput> {
  if (!shapes.length || output.kind !== 'pdf') return output
  const { PDFDocument, degrees } = await import('pdf-lib')
  const document = await loadPdfDocument(await output.blob.arrayBuffer())
  const chosen = pages && pages.length ? new Set(pages) : null
  const cache = new Map<string, Awaited<ReturnType<typeof document.embedPng>>>()
  for (const [index, page] of document.getPages().entries()) {
    if (chosen && !chosen.has(index + 1)) continue
    const rotation = ((page.getRotation().angle % 360) + 360) % 360
    const { width, height } = page.getSize()
    const visualWidth = rotation === 90 || rotation === 270 ? height : width
    const visualHeight = rotation === 90 || rotation === 270 ? width : height
    const key = `${Math.round(visualWidth)}x${Math.round(visualHeight)}`
    let image = cache.get(key)
    if (!image) {
      const scale = Math.min(3, Math.max(1, 1600 / Math.max(1, visualWidth)))
      const canvas = globalThis.document.createElement('canvas')
      canvas.width = Math.max(2, Math.ceil(visualWidth * scale))
      canvas.height = Math.max(2, Math.ceil(visualHeight * scale))
      const context = canvas.getContext('2d')
      if (!context) return output
      drawShapesCanvas(context, shapes, canvas.width, canvas.height)
      const blob = await canvasBlob(canvas, 'image/png')
      canvas.width = 0; canvas.height = 0
      image = await document.embedPng(new Uint8Array(await blob.arrayBuffer()))
      cache.set(key, image)
    }
    const placed = placeOnRotatedPage(page, 0.5, 0.5, visualWidth, visualHeight, 0)
    page.drawImage(image, { x: placed.x, y: placed.y, width: visualWidth, height: visualHeight, rotate: degrees(placed.rotation) })
  }
  return { ...output, blob: new Blob([await document.save({ useObjectStreams: true })], { type: 'application/pdf' }) }
}

/** Bake text annotations onto selected pages (default: every page) of a PDF. */
export async function applyTextsToPdf(output: LocalOutput, texts: TextAnnotation[], pages?: number[]): Promise<LocalOutput> {
  if (!texts.length || output.kind !== 'pdf') return output
  const { PDFDocument, degrees } = await import('pdf-lib')
  const document = await loadPdfDocument(await output.blob.arrayBuffer())
  const chosen = pages && pages.length ? new Set(pages) : null
  const cache = new Map<string, Awaited<ReturnType<typeof document.embedPng>>>()
  for (const [index, page] of document.getPages().entries()) {
    if (chosen && !chosen.has(index + 1)) continue
    const rotation = ((page.getRotation().angle % 360) + 360) % 360
    const { width, height } = page.getSize()
    const visualWidth = rotation === 90 || rotation === 270 ? height : width
    const visualHeight = rotation === 90 || rotation === 270 ? width : height
    const key = `${Math.round(visualWidth)}x${Math.round(visualHeight)}`
    let image = cache.get(key)
    if (!image) {
      const scale = Math.min(3, Math.max(1, 1600 / Math.max(1, visualWidth)))
      const canvas = globalThis.document.createElement('canvas')
      canvas.width = Math.max(2, Math.ceil(visualWidth * scale))
      canvas.height = Math.max(2, Math.ceil(visualHeight * scale))
      const context = canvas.getContext('2d')
      if (!context) return output
      drawTextsCanvas(context, texts, canvas.width, canvas.height)
      const blob = await canvasBlob(canvas, 'image/png')
      canvas.width = 0; canvas.height = 0
      image = await document.embedPng(new Uint8Array(await blob.arrayBuffer()))
      cache.set(key, image)
    }
    const placed = placeOnRotatedPage(page, 0.5, 0.5, visualWidth, visualHeight, 0)
    page.drawImage(image, { x: placed.x, y: placed.y, width: visualWidth, height: visualHeight, rotate: degrees(placed.rotation) })
  }
  return { ...output, blob: new Blob([await document.save({ useObjectStreams: true })], { type: 'application/pdf' }) }
}

/** Draw the studio watermark (with copies) onto a canvas export. */
export async function drawStudioWatermarkCanvas(context: CanvasRenderingContext2D, width: number, height: number, value: StudioWatermark) {
  const rendered = await studioWatermarkPng(value)
  if (!rendered) return
  const bitmap = await createImageBitmap(new Blob([rendered.bytes as BlobPart], { type: 'image/png' })).catch(() => null)
  if (!bitmap) return
  const placements = [{ x: value.x, y: value.y, rotation: value.rotation, scale: value.scale }, ...(value.copies || [])]
  for (const placement of placements) {
    const boxWidth = width * 0.5 * clampNumber(placement.scale, 0.25, 4, 1)
    const boxHeight = boxWidth * rendered.aspect
    context.save()
    context.globalAlpha = clampNumber(value.opacity, 0, 100, 20) / 100
    context.translate(clampNumber(placement.x, 0, 100, 50) / 100 * width, clampNumber(placement.y, 0, 100, 50) / 100 * height)
    context.rotate(clampNumber(placement.rotation, -180, 180, 0) * Math.PI / 180)
    context.drawImage(bitmap, -boxWidth / 2, -boxHeight / 2, boxWidth, boxHeight)
    context.restore()
  }
  bitmap.close()
}

export type ImageWatermark = { type: 'text' | 'image'; text: string; image: string; opacity: number; x: number; y: number; rotation: number; scale: number }

export const hasImageWatermark = (value?: ImageWatermark) => Boolean(value && (value.type === 'image' ? value.image : value.text.trim()))

/** Draw the studio watermark onto a canvas (exports only; no handles/guides). */
export async function drawImageWatermark(context: CanvasRenderingContext2D, width: number, height: number, value: ImageWatermark) {
  if (!hasImageWatermark(value)) return
  context.save()
  context.beginPath()
  context.rect(0, 0, width, height)
  context.clip()
  context.globalAlpha = Math.min(1, Math.max(0, value.opacity / 100))
  context.translate(value.x / 100 * width, value.y / 100 * height)
  context.rotate(value.rotation * Math.PI / 180)
  context.scale(value.scale, value.scale)
  if (value.type === 'image') {
    try {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = value.image
      })
      const boxW = width * 0.34
      const boxH = height * 0.34
      const fit = Math.min(boxW / image.width, boxH / image.height)
      context.drawImage(image, -image.width * fit / 2, -image.height * fit / 2, image.width * fit, image.height * fit)
    } catch { /* an unreadable watermark image is skipped, never blocks export */ }
  } else {
    let fontSize = width * 0.105
    context.font = `800 ${fontSize}px Arial, sans-serif`
    const measured = context.measureText(value.text.trim()).width
    if (measured > width * 0.92) {
      fontSize = fontSize * width * 0.92 / measured
      context.font = `800 ${fontSize}px Arial, sans-serif`
    }
    context.fillStyle = '#ffffff'
    context.shadowColor = 'rgba(20,35,54,.45)'
    context.shadowBlur = Math.max(2, fontSize * 0.08)
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(value.text.trim().slice(0, 40), 0, 0)
  }
  context.restore()
}

export type ImageAdjustments = { brightness?: number; contrast?: number; saturation?: number; grayscale?: number; blur?: number }
export type AlphaMask = { alpha: Uint8Array; width: number; height: number }
export type ImageOperationOptions = { shapes?: ShapeAnnotation[]; texts?: TextAnnotation[]; adjustments?: ImageAdjustments; watermark?: ImageWatermark; output: string; quality: number; targetBytes?: number; onProgress?: ProgressUpdate; width?: number; height?: number; crop?: { x: number; y: number; width: number; height: number }; background?: string; tolerance?: number; edge?: number; alphaMask?: AlphaMask; fitMode?: 'fit' | 'fill'; offsetX?: number; offsetY?: number; zoom?: number; mode?: 'compress' | 'resize' | 'convert' | 'crop' | 'remove-background' | 'social' }

export async function processImage(file: File, options: ImageOperationOptions): Promise<LocalOutput> {
  const image = await decodeImage(file)
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { willReadFrequently: options.mode === 'remove-background' })
  if (!context) throw new Error('Your browser could not process this image.')
  const adjust = options.adjustments
  const filter = adjust ? `brightness(${adjust.brightness ?? 100}%) contrast(${adjust.contrast ?? 100}%) saturate(${adjust.saturation ?? 100}%) grayscale(${adjust.grayscale ?? 0}%) blur(${adjust.blur ?? 0}px)` : 'none'
  const crop = options.crop
  if (options.mode === 'crop' && crop) {
    // Clamp the selection to the source so rounding can never read outside it.
    const cropX = Math.max(0, Math.min(image.width - 1, Math.round(crop.x)))
    const cropY = Math.max(0, Math.min(image.height - 1, Math.round(crop.y)))
    canvas.width = Math.max(1, Math.min(image.width - cropX, Math.round(crop.width)))
    canvas.height = Math.max(1, Math.min(image.height - cropY, Math.round(crop.height)))
    context.filter = filter
    context.drawImage(image, cropX, cropY, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
  } else if (options.mode === 'resize') {
    canvas.width = Math.max(1, Math.round(options.width || image.width))
    canvas.height = Math.max(1, Math.round(options.height || image.height))
    if (options.fitMode === 'fill') {
      // Cover-crop: scale to cover (× focal zoom), then pan by
      // offsetX/offsetY % across the overflow (default centre).
      context.fillStyle = options.background || '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      const zoom = clampNumber(options.zoom ?? 1, 1, 4, 1)
      const scale = Math.max(canvas.width / image.width, canvas.height / image.height) * zoom
      const drawWidth = image.width * scale
      const drawHeight = image.height * scale
      const dx = (canvas.width - drawWidth) * clampNumber(options.offsetX ?? 50, 0, 100, 50) / 100
      const dy = (canvas.height - drawHeight) * clampNumber(options.offsetY ?? 50, 0, 100, 50) / 100
      context.filter = filter
      context.drawImage(image, dx, dy, drawWidth, drawHeight)
    } else {
      context.filter = filter
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
    }
  } else if (options.mode === 'social' && options.width && options.height) {
    canvas.width = options.width
    canvas.height = options.height
    context.fillStyle = options.background || '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    const zoom = clampNumber(options.zoom ?? 1, 1, 4, 1)
    const scale = (options.fitMode === 'fit' ? Math.min(canvas.width / image.width, canvas.height / image.height) : Math.max(canvas.width / image.width, canvas.height / image.height)) * zoom
    const drawWidth = image.width * scale
    const drawHeight = image.height * scale
    const rangeX = canvas.width - drawWidth
    const rangeY = canvas.height - drawHeight
    const offsetX = clampNumber(options.offsetX ?? 50, 0, 100, 50) / 100
    const offsetY = clampNumber(options.offsetY ?? 50, 0, 100, 50) / 100
    context.filter = filter
    context.drawImage(image, rangeX * offsetX, rangeY * offsetY, drawWidth, drawHeight)
  } else {
    canvas.width = image.width
    canvas.height = image.height
    context.filter = filter
    context.drawImage(image, 0, 0)
  }
  if (canvas.width * canvas.height > 64_000_000) { image.close(); throw new Error('That output is larger than 64 megapixels, which browsers cannot encode reliably. Choose smaller dimensions.') }
  if (options.mode === 'remove-background' && options.alphaMask) applyAlphaMask(context, canvas.width, canvas.height, options.alphaMask, options.edge ?? 18, options.background || 'transparent')
  else if (options.mode === 'remove-background') removeBackground(context, canvas.width, canvas.height, options.tolerance || 40, options.edge || 12, options.background || 'transparent')
  // Watermark is drawn before encoding, so compression targets and quality
  // measurements include it exactly as downloaded.
  context.filter = 'none'
  if (options.watermark) await drawImageWatermark(context, canvas.width, canvas.height, options.watermark)
  drawShapesCanvas(context, options.shapes, canvas.width, canvas.height)
  drawTextsCanvas(context, options.texts, canvas.width, canvas.height)
  const format = options.output === 'jpeg' ? 'image/jpeg' : options.output === 'png' ? 'image/png' : options.output === 'webp' ? 'image/webp' : options.output === 'avif' ? 'image/avif' : file.type || 'image/png'
  let outputCanvas = canvas
  if (format === 'image/jpeg') {
    const flattened = document.createElement('canvas')
    flattened.width = canvas.width
    flattened.height = canvas.height
    const flattenedContext = flattened.getContext('2d')
    if (!flattenedContext) throw new Error('Your browser could not flatten transparent pixels for JPG output.')
    flattenedContext.fillStyle = options.background || '#ffffff'
    flattenedContext.fillRect(0, 0, flattened.width, flattened.height)
    flattenedContext.drawImage(canvas, 0, 0)
    outputCanvas = flattened
  }
  const encode = (quality: number) => canvasBlob(outputCanvas, format, quality)
  let blob: Blob
  let compressionStatus: string | undefined
  if (options.mode === 'compress' && (format === 'image/jpeg' || format === 'image/webp') && options.targetBytes) {
    let low = 0.08
    let high = Math.max(low, Math.min(1, options.quality))
    let bestUnder: Blob | null = null
    let bestOver: Blob | null = null
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidateQuality = (low + high) / 2
      options.onProgress?.('Adjusting image quality to approach the requested size', attempt + 1, 10)
      const candidate = await encode(candidateQuality)
      if (candidate.size <= options.targetBytes) { if (!bestUnder || candidate.size > bestUnder.size) bestUnder = candidate }
      else if (!bestOver || candidate.size < bestOver.size) bestOver = candidate
      if (candidate.size > options.targetBytes) high = candidateQuality
      else low = candidateQuality
    }
    blob = bestUnder || bestOver || await encode(0.08)
    if (blob.size > options.targetBytes) compressionStatus = 'The requested file size could not be achieved with this format. Showing the best available result.'
    else compressionStatus = 'The requested file-size target was reached.'
  } else {
    blob = await encode(options.quality)
  }
  if (options.mode === 'compress' && blob.size > file.size && !hasImageWatermark(options.watermark) && !options.shapes?.length && !options.texts?.length && filter === 'none') {
    blob = file
    compressionStatus = 'No reduction was achieved. The original file is kept because encoding would make it larger.'
  } else if (options.mode === 'compress' && !compressionStatus) {
    compressionStatus = blob.size < file.size ? 'Compression completed.' : 'No size reduction was achieved; the original-size result is retained.'
  }
  const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1] || 'png'
  const stem = file.name.replace(/\.[^.]+$/, '')
  const retainedOriginal = blob === file
  image.close()
  canvas.width = 0
  canvas.height = 0
  if (outputCanvas !== canvas) { outputCanvas.width = 0; outputCanvas.height = 0 }
  return { name: retainedOriginal ? file.name : `${stem}-${options.mode || 'processed'}.${extension}`, blob, kind: 'image', compressionStatus }
}

/** Composite an AI alpha mask (at model resolution) onto the
 *  original-resolution image already drawn on the canvas. The mask is
 *  scaled up with high-quality smoothing, so hair-level matte values are
 *  preserved; `edge` (1-80, default 18) adds a small extra feather blur
 *  that scales with image size. A replacement colour is painted behind
 *  the cut-out; 'transparent' leaves real alpha for PNG/WebP. */
function applyAlphaMask(context: CanvasRenderingContext2D, width: number, height: number, mask: AlphaMask, edge: number, background: string) {
  if (mask.alpha.length < mask.width * mask.height) throw new Error('The AI mask was incomplete. Try again, or use Solid color mode.')
  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = mask.width
  maskCanvas.height = mask.height
  const maskContext = maskCanvas.getContext('2d')
  if (!maskContext) throw new Error('Your browser could not apply the AI cut-out.')
  const maskPixels = maskContext.createImageData(mask.width, mask.height)
  for (let pixel = 0, target = 0; pixel < mask.width * mask.height; pixel += 1, target += 4) {
    maskPixels.data[target] = 255
    maskPixels.data[target + 1] = 255
    maskPixels.data[target + 2] = 255
    maskPixels.data[target + 3] = mask.alpha[pixel]
  }
  maskContext.putImageData(maskPixels, 0, 0)
  const feather = Math.min(8, Math.max(0, edge) / 80 * Math.max(width, height) / 1000)
  context.save()
  context.globalCompositeOperation = 'destination-in'
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  if (feather >= 0.25) {
    // Blur on a padded canvas so subjects touching the image border do
    // not fade out at the edges; older browsers without canvas filter
    // simply ignore it and keep the smoothed mask.
    const pad = Math.ceil(feather * 3)
    const padded = document.createElement('canvas')
    padded.width = width + pad * 2
    padded.height = height + pad * 2
    const paddedContext = padded.getContext('2d')
    if (paddedContext) {
      paddedContext.imageSmoothingEnabled = true
      paddedContext.imageSmoothingQuality = 'high'
      paddedContext.filter = `blur(${feather}px)`
      paddedContext.drawImage(maskCanvas, pad, pad, width, height)
      context.drawImage(padded, -pad, -pad)
    } else {
      context.drawImage(maskCanvas, 0, 0, width, height)
    }
    padded.width = 0
    padded.height = 0
  } else {
    context.drawImage(maskCanvas, 0, 0, width, height)
  }
  if (background !== 'transparent') {
    context.globalCompositeOperation = 'destination-over'
    context.fillStyle = background
    context.fillRect(0, 0, width, height)
  }
  context.restore()
  maskCanvas.width = 0
  maskCanvas.height = 0
}

function removeBackground(context: CanvasRenderingContext2D, width: number, height: number, tolerance: number, edge: number, background: string) {
  const pixels = context.getImageData(0, 0, width, height)
  const data = pixels.data
  const corners = [[0, 0], [Math.max(0, width - 1), 0], [0, Math.max(0, height - 1)], [Math.max(0, width - 1), Math.max(0, height - 1)]]
  const sample = corners.map(([x, y]) => { const index = (y * width + x) * 4; return [data[index], data[index + 1], data[index + 2]] })
  const bg = [0, 1, 2].map(channel => Math.round(sample.reduce((sum, color) => sum + color[channel], 0) / sample.length))
  const replacement = background === 'transparent' ? null : parseHexColor(background)
  const softness = Math.max(1, edge)
  for (let index = 0; index < data.length; index += 4) {
    const distance = Math.hypot(data[index] - bg[0], data[index + 1] - bg[1], data[index + 2] - bg[2])
    const alpha = Math.max(0, Math.min(255, Math.round(((distance - tolerance) / softness) * 255)))
    if (replacement) {
      const blend = alpha / 255
      data[index] = Math.round(replacement.r * (1 - blend) + data[index] * blend)
      data[index + 1] = Math.round(replacement.g * (1 - blend) + data[index + 1] * blend)
      data[index + 2] = Math.round(replacement.b * (1 - blend) + data[index + 2] * blend)
      data[index + 3] = 255
    } else data[index + 3] = Math.min(data[index + 3], alpha)
  }
  context.putImageData(pixels, 0, 0)
}

async function decodeImage(file: File): Promise<ImageBitmap> {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }) }
  catch { throw new Error('This image format could not be decoded by your browser.') }
}

function parseHexColor(value: string) {
  const hex = value.replace('#', '')
  const normalized = hex.length === 3 ? hex.split('').map(character => character + character).join('') : hex
  const parsed = Number.parseInt(normalized, 16)
  return { r: (parsed >> 16) & 255, g: (parsed >> 8) & 255, b: parsed & 255 }
}

/** Detect an image MIME type from magic bytes (raw Base64 has no prefix). */
export function sniffImageType(bytes: Uint8Array): string | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp'
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70 && bytes[8] === 0x61 && bytes[9] === 0x76 && bytes[10] === 0x69 && bytes[11] === 0x66) return 'image/avif'
  return null
}

export async function imageDimensions(file: File): Promise<{ width: number; height: number }> {
  const image = await decodeImage(file)
  const size = { width: image.width, height: image.height }
  image.close()
  return size
}

export async function canEncode(type: string): Promise<boolean> {
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  try { return (await canvasBlob(canvas, type)).type === type }
  catch { return false }
}

export const FAVICON_SIZES = [16, 32, 48, 64, 128, 180, 192, 512]

export async function makeFavicons(file: File, onProgress: ProgressUpdate, options: { watermark?: ImageWatermark; sizes?: number[]; shapes?: ShapeAnnotation[]; texts?: TextAnnotation[]; background?: string; padding?: number; mask?: 'none' | 'circle' | 'rounded'; offsetX?: number; offsetY?: number; zoom?: number } = {}): Promise<LocalOutput[]> {
  const image = await decodeImage(file)
  const sizes = (options.sizes?.length ? options.sizes : FAVICON_SIZES).filter(size => FAVICON_SIZES.includes(size)).sort((a, b) => a - b)
  // Compose once at 512px with the source contained (never stretched) on a
  // transparent square, then downscale — small icons stay sharp and logos
  // keep their true proportions.
  const master = document.createElement('canvas')
  master.width = 512
  master.height = 512
  const masterContext = master.getContext('2d')
  if (!masterContext) { image.close(); throw new Error('Your browser could not generate favicon previews.') }
  masterContext.imageSmoothingEnabled = true
  masterContext.imageSmoothingQuality = 'high'
  if (options.background && options.background !== 'transparent') { masterContext.fillStyle = options.background; masterContext.fillRect(0, 0, 512, 512) }
  if (options.mask && options.mask !== 'none') {
    masterContext.beginPath()
    if (options.mask === 'circle') masterContext.arc(256, 256, 256, 0, Math.PI * 2)
    else if (typeof masterContext.roundRect === 'function') masterContext.roundRect(0, 0, 512, 512, 112)
    else masterContext.rect(0, 0, 512, 512)
    masterContext.clip()
    if (options.background && options.background !== 'transparent') { masterContext.fillStyle = options.background; masterContext.fillRect(0, 0, 512, 512) }
  }
  const padding = Math.max(0, Math.min(40, options.padding ?? 0)) / 100
  const zoom = clampNumber(options.zoom ?? 1, 1, 4, 1)
  const fit = Math.min(512 / image.width, 512 / image.height) * (1 - padding * 2) * zoom
  const drawWidth = Math.max(1, Math.round(image.width * fit))
  const drawHeight = Math.max(1, Math.round(image.height * fit))
  const dx = Math.round((512 - drawWidth) * clampNumber(options.offsetX ?? 50, 0, 100, 50) / 100)
  const dy = Math.round((512 - drawHeight) * clampNumber(options.offsetY ?? 50, 0, 100, 50) / 100)
  masterContext.drawImage(image, dx, dy, drawWidth, drawHeight)
  if (options.watermark) await drawImageWatermark(masterContext, 512, 512, options.watermark)
  drawShapesCanvas(masterContext, options.shapes, 512, 512)
  drawTextsCanvas(masterContext, options.texts, 512, 512)
  image.close()
  const results: LocalOutput[] = []
  for (let index = 0; index < sizes.length; index += 1) {
    const size = sizes[index]
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Your browser could not generate favicon previews.')
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(master, 0, 0, size, size)
    results.push({ name: `favicon-${size}.png`, blob: await canvasBlob(canvas, 'image/png'), kind: 'image' })
    onProgress('Generating favicon sizes', index + 1, sizes.length)
  }
  const icoSizes = [16, 32, 48, 64]
  const icoPngs: Blob[] = []
  for (const size of icoSizes) {
    const existing = results.find(result => result.name === `favicon-${size}.png`)
    if (existing) { icoPngs.push(existing.blob); continue }
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Your browser could not generate favicon previews.')
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(master, 0, 0, size, size)
    icoPngs.push(await canvasBlob(canvas, 'image/png'))
  }
  results.push({ name: 'favicon.ico', blob: await pngsToIco(icoPngs), kind: 'image' })
  master.width = 0
  master.height = 0
  return results
}

async function pngsToIco(pngs: Blob[]) {
  const images = await Promise.all(pngs.map(blob => blob.arrayBuffer()))
  const headerSize = 6 + images.length * 16
  const totalSize = images.reduce((sum, image) => sum + image.byteLength, headerSize)
  const output = new ArrayBuffer(totalSize)
  const view = new DataView(output)
  view.setUint16(0, 0, true)
  view.setUint16(2, 1, true)
  view.setUint16(4, images.length, true)
  let offset = headerSize
  images.forEach((image, index) => {
    const entry = 6 + index * 16
    const size = [16, 32, 48, 64][index]
    view.setUint8(entry, size === 256 ? 0 : size)
    view.setUint8(entry + 1, size === 256 ? 0 : size)
    view.setUint8(entry + 2, 0)
    view.setUint8(entry + 3, 0)
    view.setUint16(entry + 4, 1, true)
    view.setUint16(entry + 6, 32, true)
    view.setUint32(entry + 8, image.byteLength, true)
    view.setUint32(entry + 12, offset, true)
    new Uint8Array(output, offset, image.byteLength).set(new Uint8Array(image))
    offset += image.byteLength
  })
  return new Blob([output], { type: 'image/x-icon' })
}

export async function zipOutputs(outputs: LocalOutput[]): Promise<Blob> {
  const JSZip = (await import('jszip')).default
  const zip = new JSZip()
  const seen = new Map<string, number>()
  outputs.forEach(output => {
    const count = (seen.get(output.name) || 0) + 1
    seen.set(output.name, count)
    const dot = output.name.lastIndexOf('.')
    const name = count === 1 ? output.name : dot > 0 ? `${output.name.slice(0, dot)}-${count}${output.name.slice(dot)}` : `${output.name}-${count}`
    zip.file(name, output.blob)
  })
  return zip.generateAsync({ type: 'blob' })
}
