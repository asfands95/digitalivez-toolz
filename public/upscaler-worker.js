const VERSION = '1.31.1'
const MODEL_URL = 'https://huggingface.co/Heliosoph/realesrgan-onnx/resolve/488e5dda07333179f229a6205d92135eea4c25e9/realesr-general-x4v3.onnx'
const RUNTIME_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${VERSION}/dist/`
// Larger tiles = far less duplicated overlap work and fewer inference calls.
// 1024x1024: 128px tiles process 1.49x the pixels in 64 calls;
// 384px tiles process 1.13x in 9 calls. Same model, same overlap context.
const TILE_SIZE_GPU = 384
const TILE_SIZE_CPU = 256
// Mobile/low-memory: smaller tiles cut peak activation + output buffers
// roughly in half, trading a little overlap duplication for not crashing
// the tab. Desktop sizes above are unchanged.
const TILE_SIZE_GPU_MOBILE = 256
const TILE_SIZE_CPU_MOBILE = 192
const OVERLAP = 16
const cancelledJobs = new Set()
let session = null
let modelBytes = null
let runtime = null
let backend = 'wasm'
let initializing = null

function send(message, transfer = []) {
  self.postMessage(message, transfer)
}

function cancelled(id) {
  return cancelledJobs.has(id)
}

async function downloadModel(id) {
  if (id) send({ type: 'status', id, message: 'Loading the Real-ESRGAN model…' })
  const response = await fetch(MODEL_URL, { cache: 'force-cache', mode: 'cors' })
  if (!response.ok || !response.body) throw new Error('The AI model could not be downloaded. Check your connection and try again.')
  const total = Number(response.headers.get('content-length')) || null
  const reader = response.body.getReader()
  const chunks = []
  let loaded = 0
  while (true) {
    if (id && cancelled(id)) {
      await reader.cancel()
      throw new Error('Processing cancelled.')
    }
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      chunks.push(value)
      loaded += value.byteLength
      if (id) send({ type: 'model-progress', id, loaded, total })
    }
  }
  const bytes = new Uint8Array(loaded)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

async function getRuntime(useGpu) {
  const url = `${RUNTIME_BASE}${useGpu ? 'ort.webgpu.min.mjs' : 'ort.min.mjs'}`
  const ort = await import(url)
  ort.env.wasm.wasmPaths = RUNTIME_BASE
  // Multi-threaded WASM needs cross-origin isolation (COOP/COEP headers on the
  // upscaler pages). Without it SharedArrayBuffer is unavailable: stay at 1.
  ort.env.wasm.numThreads = self.crossOriginIsolated
    ? Math.min(4, self.navigator.hardwareConcurrency || 2)
    : 1
  return ort
}

const SESSION_OPTIONS = { graphOptimizationLevel: 'all', enableCpuMemArena: true, enableMemPattern: true }

async function initialize(id) {
  if (session) return
  // Warm-up and a real job may race; share one initialization.
  initializing ??= (async () => {
    // Download the model and the runtime in parallel instead of sequentially.
    const preferGpu = 'gpu' in self.navigator
    const runtimePromise = getRuntime(preferGpu).catch(() => null)
    modelBytes ??= await downloadModel(id)
    if (id && cancelled(id)) throw new Error('Processing cancelled.')
    if (id) send({ type: 'status', id, message: 'Starting the local AI engine…' })
    if (preferGpu) {
      try {
        runtime = (await runtimePromise) ?? (await getRuntime(true))
        session = await runtime.InferenceSession.create(modelBytes, { ...SESSION_OPTIONS, executionProviders: ['webgpu'] })
        backend = 'webgpu'
      } catch {
        session = null
        runtime = null
      }
    }
    if (!session) {
      runtime = (!preferGpu && (await runtimePromise)) || (await getRuntime(false))
      session = await runtime.InferenceSession.create(modelBytes, { ...SESSION_OPTIONS, executionProviders: ['wasm'] })
      backend = 'wasm'
    }
  })()
  try {
    await initializing
  } catch (error) {
    initializing = null
    throw error
  }
  if (id) send({ type: 'status', id, message: backend === 'webgpu' ? 'AI model ready · WebGPU acceleration' : 'AI model ready · WebAssembly CPU mode' })
}

async function switchToWasm(id) {
  if (backend === 'wasm' || !modelBytes) throw new Error('This device could not run the AI model. Try a supported desktop browser or a smaller image.')
  await session?.release()
  runtime = await getRuntime(false)
  session = await runtime.InferenceSession.create(modelBytes, { ...SESSION_OPTIONS, executionProviders: ['wasm'] })
  backend = 'wasm'
  send({ type: 'status', id, message: 'WebGPU is unavailable for this model on this device. Continuing with the WebAssembly CPU fallback…' })
}

async function infer(input, width, height, id) {
  if (!session || !runtime) throw new Error('The AI model did not initialize.')
  const inputName = session.inputNames[0]
  const outputName = session.outputNames[0]
  if (!inputName || !outputName) throw new Error('The AI model has an unsupported input or output layout.')
  const execute = async () => {
    const tensor = new runtime.Tensor('float32', input, [1, 3, height, width])
    const outputs = await session.run({ [inputName]: tensor }, [outputName])
    const output = outputs[outputName]
    const expectedLength = 3 * height * 4 * width * 4
    if (!output || output.dims.length !== 4 || output.dims[1] !== 3 || output.dims[2] !== height * 4 || output.dims[3] !== width * 4 || output.data?.length !== expectedLength) throw new Error('The loaded model returned an unexpected image size.')
    // No separate full finite-scan pass: invalid values are caught during the
    // RGBA conversion loop, which already touches every output value.
    return { data: output.data, width: output.dims[3], height: output.dims[2] }
  }
  try {
    return await execute()
  } catch (error) {
    if (backend !== 'webgpu') throw error
    await switchToWasm(id)
    return execute()
  }
}

async function upscale({ id, image, factor, device }) {
  try {
    await initialize(id)
    if (cancelled(id)) throw new Error('Processing cancelled.')
    const constrained = Boolean(device?.mobile || device?.lowMemory)
    const tileSize = backend === 'webgpu'
      ? (constrained ? TILE_SIZE_GPU_MOBILE : TILE_SIZE_GPU)
      : (constrained ? TILE_SIZE_CPU_MOBILE : TILE_SIZE_CPU)
    const outputWidth = image.width * factor
    const outputHeight = image.height * factor
    const outputCanvas = new OffscreenCanvas(outputWidth, outputHeight)
    const outputContext = outputCanvas.getContext('2d', { alpha: true })
    if (!outputContext) throw new Error('This browser could not allocate the enhanced image preview.')
    outputContext.imageSmoothingEnabled = true
    outputContext.imageSmoothingQuality = 'high'

    // Read the source pixels once; tiles slice from this buffer instead of a
    // canvas draw + readback per tile.
    const sourceCanvas = new OffscreenCanvas(image.width, image.height)
    const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true })
    if (!sourceContext) throw new Error('The browser could not prepare the image for AI processing.')
    sourceContext.drawImage(image, 0, 0)
    const sourcePixels = sourceContext.getImageData(0, 0, image.width, image.height).data
    const sourceStride = image.width * 4

    const columns = Math.ceil(image.width / tileSize)
    const rows = Math.ceil(image.height / tileSize)
    const total = columns * rows
    const coverageMap = new Uint8Array(total)
    const tileAudit = []
    let completed = 0

    // Reused across tiles to avoid GC churn on multi-megapixel outputs.
    let input = null
    let rgba = null
    let modelCanvas = null
    let modelContext = null
    // 4x output is assembled directly into one ImageData (exact pixels, no
    // per-tile canvas round-trip). 2x keeps the canvas downsample path so the
    // smoothing result is unchanged.
    const direct = factor === 4 ? new ImageData(outputWidth, outputHeight) : null

    for (let y = 0; y < image.height; y += tileSize) {
      for (let x = 0; x < image.width; x += tileSize) {
        if (cancelled(id)) throw new Error('Processing cancelled.')
        const coreWidth = Math.min(tileSize, image.width - x)
        const coreHeight = Math.min(tileSize, image.height - y)
        const cropX = Math.max(0, x - OVERLAP)
        const cropY = Math.max(0, y - OVERLAP)
        const cropRight = Math.min(image.width, x + coreWidth + OVERLAP)
        const cropBottom = Math.min(image.height, y + coreHeight + OVERLAP)
        const cropWidth = cropRight - cropX
        const cropHeight = cropBottom - cropY
        const planeSize = cropWidth * cropHeight
        if (!input || input.length < planeSize * 3) input = new Float32Array(planeSize * 3)
        const tileInput = input.length === planeSize * 3 ? input : input.subarray(0, planeSize * 3)
        const inv255 = 1 / 255
        for (let row = 0; row < cropHeight; row++) {
          let source = (cropY + row) * sourceStride + cropX * 4
          let pixel = row * cropWidth
          const rowEnd = pixel + cropWidth
          while (pixel < rowEnd) {
            tileInput[pixel] = sourcePixels[source] * inv255
            tileInput[planeSize + pixel] = sourcePixels[source + 1] * inv255
            tileInput[planeSize * 2 + pixel] = sourcePixels[source + 2] * inv255
            source += 4
            pixel++
          }
        }
        const output = await infer(tileInput, cropWidth, cropHeight, id)
        if (cancelled(id)) throw new Error('Processing cancelled.')
        const modelWidth = cropWidth * 4
        const modelHeight = cropHeight * 4
        const audit = {
          tileId: completed,
          input: { x: cropX, y: cropY, width: cropWidth, height: cropHeight },
          expectedModelOutput: { width: modelWidth, height: modelHeight },
          actualModelOutput: { width: output.width, height: output.height },
          destination: { x: x * factor, y: y * factor, width: coreWidth * factor, height: coreHeight * factor },
          status: 'processing',
          covered: false,
        }
        if (output.width !== modelWidth || output.height !== modelHeight) throw new Error(`Tile ${audit.tileId + 1} returned unexpected dimensions.`)
        tileAudit.push(audit)
        const modelPlaneSize = modelWidth * modelHeight
        if (!rgba || rgba.length < modelPlaneSize * 4) rgba = new Uint8ClampedArray(modelPlaneSize * 4)
        const data = output.data
        // Uint8ClampedArray assignment clamps and rounds; range check also
        // rejects NaN/Infinity from a broken model run.
        for (let pixel = 0; pixel < modelPlaneSize; pixel++) {
          const r = data[pixel]
          const g = data[modelPlaneSize + pixel]
          const b = data[modelPlaneSize * 2 + pixel]
          if (!(r >= -1 && r <= 2 && g >= -1 && g <= 2 && b >= -1 && b <= 2)) throw new Error('The AI model returned invalid pixel data. Try again or use a smaller image.')
          const target = pixel * 4
          rgba[target] = r * 255
          rgba[target + 1] = g * 255
          rgba[target + 2] = b * 255
          rgba[target + 3] = 255
        }
        if (direct) {
          const srcX = (x - cropX) * 4
          const srcY = (y - cropY) * 4
          const copyWidth = coreWidth * 4
          const copyHeight = coreHeight * 4
          for (let row = 0; row < copyHeight; row++) {
            const src = ((srcY + row) * modelWidth + srcX) * 4
            const dst = ((y * 4 + row) * outputWidth + x * 4) * 4
            direct.data.set(rgba.subarray(src, src + copyWidth * 4), dst)
          }
        } else {
          modelCanvas ??= new OffscreenCanvas(modelWidth, modelHeight)
          if (modelCanvas.width !== modelWidth || modelCanvas.height !== modelHeight) {
            modelCanvas.width = modelWidth
            modelCanvas.height = modelHeight
            modelContext = null
          }
          modelContext ??= modelCanvas.getContext('2d', { alpha: false })
          if (!modelContext) throw new Error('The browser could not assemble the enhanced image tile.')
          modelContext.putImageData(new ImageData(rgba.subarray(0, modelPlaneSize * 4), modelWidth, modelHeight), 0, 0)
          outputContext.drawImage(modelCanvas, (x - cropX) * 4, (y - cropY) * 4, coreWidth * 4, coreHeight * 4, x * factor, y * factor, coreWidth * factor, coreHeight * factor)
        }
        coverageMap[completed] = 1
        tileAudit[completed].status = 'complete'
        tileAudit[completed].covered = true
        completed++
        send({ type: 'progress', id, completed, total })
      }
    }

    if (cancelled(id)) throw new Error('Processing cancelled.')
    const coveredTiles = coverageMap.reduce((count, covered) => count + covered, 0)
    const auditIsComplete = tileAudit.length === total && tileAudit.every(tile => tile.status === 'complete' && tile.covered && tile.destination.x >= 0 && tile.destination.y >= 0 && tile.destination.x + tile.destination.width <= outputWidth && tile.destination.y + tile.destination.height <= outputHeight)
    if (completed !== total || coveredTiles !== total || !auditIsComplete) throw new Error('The enhanced image is incomplete because one or more tiles did not cover their output region.')
    if (direct) outputContext.putImageData(direct, 0, 0)
    outputContext.globalCompositeOperation = 'destination-in'
    outputContext.drawImage(image, 0, 0, outputWidth, outputHeight)
    const result = outputCanvas.transferToImageBitmap()
    send({ type: 'result', id, image: result, width: outputWidth, height: outputHeight, backend, integrity: { expectedTiles: total, completedTiles: completed, coveredTiles }, tileAudit }, [result])
  } catch (error) {
    const raw = error instanceof Error ? error.message : 'The AI model could not process this image.'
    const message = /memory|allocation|out of|RangeError|canvas/i.test(raw) && !cancelled(id)
      ? 'This device ran out of memory for an image this size. Try 2× instead of 4×, or a smaller source image.'
      : raw
    send({ type: 'error', id, message, cancelled: cancelled(id) })
  } finally {
    cancelledJobs.delete(id)
    image.close()
  }
}

self.onmessage = event => {
  const message = event.data
  if (message.type === 'cancel') {
    cancelledJobs.add(message.id)
    return
  }
  if (message.type === 'warmup') {
    // Preload model + runtime while the user picks options; failures surface
    // again (with a real job id) when processing actually starts.
    void initialize(null).catch(() => { initializing = null })
    return
  }
  void upscale(message)
}
