'use client'

/**
 * Cinematic Moon renderer — raw WebGL2, no 3D library.
 *
 * A fullscreen quad ray-casts a sphere in the fragment shader. The surface
 * is NASA's CGI Moon Kit colour map (LROC WAC mosaic, 2k) with the LOLA
 * elevation map driving bump shading along the terminator, so crater
 * relief catches the light the way it does through a telescope. Lighting
 * is a Hapke-inspired lunar photometric model (opposition surge + limb
 * darkening behaviour), plus earthshine on the dark side and a soft
 * atmospheric-style glow. The Sun direction, libration and phase all come
 * from real ephemeris geometry (see lib/moon.ts) — the terminator is
 * where astronomy says it is, tilted the way it really tilts.
 *
 * Adaptive quality: texture size and pixel ratio scale with device
 * capability, data-saver and motion preferences. If WebGL2 is missing or
 * the context is lost, a 2D-canvas fallback draws the same texture with a
 * geometrically correct terminator shadow.
 *
 * Textures are self-hosted under /moon/ as base64 text (the repository's
 * asset pipeline is text-only; see public/moon/README.md) and decoded to
 * blob URLs at runtime. Credit: NASA's Scientific Visualization Studio,
 * CGI Moon Kit; LROC: NASA/GSFC/Arizona State University; LOLA:
 * NASA/GSFC. NASA material is not subject to copyright in the US.
 */

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

export interface MoonCanvasHandle {
  /** Render the current scene offscreen at `size` px and return a PNG blob. */
  exportPng: (size: number) => Promise<Blob | null>
}

export interface MoonCanvasProps {
  /** Unit vector toward the Sun in view space (+Z viewer, +X Crisium side, +Y north). */
  sunDirection: [number, number, number]
  /** Libration angles in degrees (texture rotation). */
  librationLon: number
  librationLat: number
  /** Illuminated fraction 0–1 (drives earthshine + glow strength). */
  illumination: number
  /** Rotate the whole disc, degrees clockwise (hemisphere / parallactic view). */
  viewRotationDeg?: number
  /** Slow cinematic drift of the starfield + glow (disabled for reduced motion). */
  animate?: boolean
  /** Telescope magnification factor (1 = whole disc, >1 zooms into the surface). */
  zoom?: number
  /** Pan offset in disc-radius units (telescope view); +x moves the image right. */
  panX?: number
  panY?: number
  /** Export through a circular telescope eyepiece mask. */
  eyepiece?: boolean
  /** Accessible description of what the canvas shows. */
  label: string
  className?: string
}

const VERT = `#version 300 es
layout(location=0) in vec2 a_pos;
out vec2 v_pos;
void main(){ v_pos = a_pos; gl_Position = vec4(a_pos, 0.0, 1.0); }`

const FRAG = `#version 300 es
precision highp float;
in vec2 v_pos;
out vec4 fragColor;
uniform sampler2D u_color;
uniform sampler2D u_height;
uniform vec3 u_sunDir;      // view space, toward the Sun
uniform vec2 u_libration;   // lon, lat in radians
uniform float u_rotation;   // disc rotation, radians clockwise
uniform float u_illum;      // illuminated fraction
uniform float u_time;       // seconds, for star twinkle (0 = static)
uniform float u_aspect;     // width / height
uniform float u_radius;     // disc radius in NDC-ish units (y)
uniform float u_bump;       // bump strength (0 disables height sampling detail)
uniform float u_zoom;       // telescope magnification factor
uniform vec2 u_pan;         // pan offset, disc-radius units

const float PI = 3.141592653589793;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }

vec3 starfield(vec2 uv){
  // Two layers of sparse stars with soft cores; subtle, never competing
  // with the Moon. Twinkle is gentle and time-scaled by the caller.
  vec3 col = vec3(0.0);
  for (int layer = 0; layer < 2; layer++){
    float scale = layer == 0 ? 90.0 : 160.0;
    vec2 grid = uv * scale;
    vec2 cell = floor(grid);
    vec2 f = fract(grid) - 0.5;
    float h = hash(cell + float(layer) * 17.0);
    if (h > 0.90){
      vec2 starPos = vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5;
      float d = length(f - starPos * 0.7);
      float twinkle = 0.75 + 0.25 * sin(u_time * (0.6 + h) + h * 40.0);
      float star = smoothstep(0.10, 0.0, d) * (h - 0.90) * 10.0 * twinkle;
      vec3 tint = mix(vec3(0.85, 0.90, 1.0), vec3(1.0, 0.94, 0.85), hash(cell + 5.3));
      col += tint * star * (layer == 0 ? 0.8 : 0.45);
    }
  }
  return col;
}

// Rotate a view-space normal into Moon-fixed (texture) space.
// Libration: positive elon reveals more of the eastern (Crisium) limb,
// which is a rotation of the texture by -elon about Y; positive elat
// reveals more of the northern limb (texture rotated by +elat about X).
// The inverse is applied here so a fixed surface point moves correctly.
vec3 toMoonFixed(vec3 n){
  float cy = cos(u_libration.x), sy = sin(u_libration.x);
  n = vec3(n.x * cy + n.z * sy, n.y, -n.x * sy + n.z * cy);
  float cx = cos(u_libration.y), sx = sin(u_libration.y);
  n = vec3(n.x, n.y * cx - n.z * sx, n.y * sx + n.z * cx);
  return n;
}

vec2 moonUv(vec3 m){
  float lon = atan(m.x, m.z);           // 0 at disc centre, + toward Crisium
  float lat = asin(clamp(m.y, -1.0, 1.0));
  return vec2(0.5 + lon / (2.0 * PI), 0.5 - lat / PI);
}

void main(){
  vec2 p = vec2(v_pos.x * u_aspect, v_pos.y);
  // Disc rotation (southern-hemisphere / parallactic orientation).
  float cr = cos(u_rotation), sr = sin(u_rotation);
  vec2 rp = vec2(p.x * cr - p.y * sr, p.x * sr + p.y * cr);
  // Sun direction in the same rotated frame.
  vec3 sun = u_sunDir;
  sun.xy = vec2(sun.x * cr - sun.y * sr, sun.x * sr + sun.y * cr);

  // Fit the whole disc inside the stage whatever its aspect: radius is
  // in half-height units, so narrow stages scale it by the aspect.
  float discRadius = u_radius * min(1.0, u_aspect) * u_zoom;
  vec2 q = rp / discRadius - u_pan;
  float r2 = dot(q, q);
  float r = sqrt(r2);

  // Deep-space backdrop: near-black blue with a faint vignette + stars.
  vec3 bg = mix(vec3(0.004, 0.006, 0.016), vec3(0.001, 0.002, 0.006), clamp(r * 0.55, 0.0, 1.0));
  bg += starfield((v_pos * vec2(u_aspect, 1.0) * 0.5 + 0.5) / max(u_zoom, 1.0) + u_pan * 0.05);

  // Soft halo around the disc, stronger when the Moon is fuller.
  float halo = exp(-max(r - 1.0, 0.0) * 5.5) * (0.05 + 0.16 * u_illum);
  bg += vec3(0.75, 0.82, 0.95) * halo * smoothstep(1.0, 1.02, r);

  if (r > 1.0){
    fragColor = vec4(bg, 1.0);
    return;
  }

  vec3 n = vec3(q, sqrt(max(1.0 - r2, 0.0)));
  vec3 m = toMoonFixed(n);
  vec2 uv = moonUv(m);
  vec3 albedo = texture(u_color, uv).rgb;

  // Bump from the LOLA elevation map: perturb the normal by the height
  // gradient in tangent space so relief shadows near the terminator.
  vec3 shadingNormal = n;
  if (u_bump > 0.001){
    vec2 texel = vec2(1.0 / 512.0, 1.0 / 256.0);
    float hC = texture(u_height, uv).r;
    float hX = texture(u_height, uv + vec2(texel.x, 0.0)).r;
    float hY = texture(u_height, uv + vec2(0.0, texel.y)).r;
    // Tangent frame on the sphere (east / north in view space).
    vec3 east = normalize(vec3(n.z, 0.0, -n.x) + vec3(0.0001));
    vec3 north = cross(n, east);
    float dLon = (hX - hC) * u_bump;
    float dLat = (hY - hC) * u_bump;
    shadingNormal = normalize(n - east * dLon + north * dLat);
  }

  float mu0 = dot(shadingNormal, sun);          // cos incidence
  float mu = n.z;                               // cos emission (viewer)
  float phaseCos = clamp(sun.z, -1.0, 1.0);     // cos phase angle

  // Hapke-inspired lunar photometry: the Moon is strongly backscattering,
  // so it looks almost uniformly bright across the disc at full phase
  // (no Lambertian limb darkening) and drops off fast past the terminator.
  float lommel = max(mu0, 0.0) / max(mu0 + mu, 0.001);
  float opposition = 1.0 + 0.55 * exp(-acos(phaseCos) * 3.2);
  float diffuse = lommel * opposition;

  // Terminator softness: the real terminator is razor sharp in vacuum,
  // but a hair of softening (plus bump) reads as photographic.
  float terminator = smoothstep(-0.012, 0.012, mu0);

  // Earthshine: faint blue-grey light on the dark side, strongest near
  // new moon when Earth is "full" as seen from the Moon.
  float earthshine = (1.0 - u_illum) * 0.055 * pow(mu, 0.6);

  vec3 lit = albedo * (diffuse * 1.55 * terminator + earthshine);
  // Slight warm tint in direct sunlight, cool in earthshine.
  lit *= mix(vec3(0.92, 0.97, 1.10), vec3(1.04, 1.01, 0.96), terminator);

  // Limb anti-aliasing against the backdrop.
  float edge = smoothstep(1.0, 0.997, r);
  vec3 col = mix(bg, lit, edge);

  // Gentle filmic curve + gamma (textures are sRGB; work in linear-ish).
  col = pow(col, vec3(0.92));
  fragColor = vec4(col, 1.0);
}`

interface TextureSet {
  color: HTMLImageElement
  height: HTMLImageElement
}

let texturePromise: Promise<TextureSet> | null = null

async function fetchBase64Image(path: string): Promise<HTMLImageElement> {
  const response = await fetch(path)
  if (!response.ok) throw new Error(`Texture failed to load: ${path}`)
  const text = await response.text()
  const binary = atob(text.replace(/\s+/g, ''))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } finally {
    // Keep the blob alive until decode finished; the bitmap is retained.
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

function loadTextures(): Promise<TextureSet> {
  if (!texturePromise) {
    const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
    const saveData = nav.connection?.saveData || /2g/.test(nav.connection?.effectiveType ?? '')
    const smallScreen = Math.min(window.innerWidth, window.innerHeight) < 640
    const colorPath =
      saveData || (smallScreen && window.devicePixelRatio < 2)
        ? '/moon/moon-color-1k.jpg.b64.txt'
        : '/moon/moon-color-2k.jpg.b64.txt'
    texturePromise = Promise.all([
      fetchBase64Image(colorPath),
      fetchBase64Image('/moon/moon-height-1k.jpg.b64.txt'),
    ])
      .then(([color, height]) => ({ color, height }))
      .catch(error => {
        texturePromise = null
        throw error
      })
  }
  return texturePromise
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('Shader allocation failed')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(`Shader compile failed: ${log}`)
  }
  return shader
}

interface GlState {
  gl: WebGL2RenderingContext
  program: WebGLProgram
  uniforms: Record<string, WebGLUniformLocation | null>
  colorTexture: WebGLTexture
  heightTexture: WebGLTexture
}

function initGl(canvas: HTMLCanvasElement, textures: TextureSet): GlState {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    preserveDrawingBuffer: true, // enables PNG export of the live frame
    powerPreference: 'high-performance',
  })
  if (!gl) throw new Error('WebGL2 unavailable')
  const program = gl.createProgram()
  if (!program) throw new Error('Program allocation failed')
  gl.attachShader(program, compileShader(gl, gl.VERTEX_SHADER, VERT))
  gl.attachShader(program, compileShader(gl, gl.FRAGMENT_SHADER, FRAG))
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Program link failed: ${gl.getProgramInfoLog(program)}`)
  }
  gl.useProgram(program)

  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

  const makeTexture = (image: HTMLImageElement, unit: number) => {
    const texture = gl.createTexture()
    if (!texture) throw new Error('Texture allocation failed')
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    // Upload as plain RGBA8 and shade in display space: the Hapke curve
    // below is tuned for it and it avoids a double gamma conversion.
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.generateMipmap(gl.TEXTURE_2D)
    return texture
  }
  const colorTexture = makeTexture(textures.color, 0)
  const heightTexture = makeTexture(textures.height, 1)

  const names = [
    'u_color',
    'u_height',
    'u_sunDir',
    'u_libration',
    'u_rotation',
    'u_illum',
    'u_time',
    'u_aspect',
    'u_radius',
    'u_bump',
    'u_zoom',
    'u_pan',
  ]
  const uniforms: Record<string, WebGLUniformLocation | null> = {}
  for (const name of names) uniforms[name] = gl.getUniformLocation(program, name)
  gl.uniform1i(uniforms.u_color, 0)
  gl.uniform1i(uniforms.u_height, 1)
  return { gl, program, uniforms, colorTexture, heightTexture }
}

export interface DrawParams {
  zoom: number
  panX: number
  panY: number
  sunDirection: [number, number, number]
  librationLon: number
  librationLat: number
  illumination: number
  viewRotationDeg: number
  timeSeconds: number
  radius: number
  bump: number
}

function drawGl(state: GlState, width: number, height: number, params: DrawParams) {
  const { gl, uniforms } = state
  gl.viewport(0, 0, width, height)
  gl.uniform3f(uniforms.u_sunDir, params.sunDirection[0], params.sunDirection[1], params.sunDirection[2])
  gl.uniform2f(
    uniforms.u_libration,
    (params.librationLon * Math.PI) / 180,
    (params.librationLat * Math.PI) / 180,
  )
  gl.uniform1f(uniforms.u_rotation, (params.viewRotationDeg * Math.PI) / 180)
  gl.uniform1f(uniforms.u_illum, params.illumination)
  gl.uniform1f(uniforms.u_time, params.timeSeconds)
  gl.uniform1f(uniforms.u_aspect, width / height)
  gl.uniform1f(uniforms.u_radius, params.radius)
  gl.uniform1f(uniforms.u_bump, params.bump)
  gl.uniform1f(uniforms.u_zoom, params.zoom)
  gl.uniform2f(uniforms.u_pan, params.panX, params.panY)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
}

/**
 * 2D fallback: draw the texture disc with a terminator shadow computed
 * from the same Sun geometry. Used when WebGL2 is unavailable.
 */
function drawFallback(
  canvas: HTMLCanvasElement,
  textures: TextureSet,
  params: DrawParams,
) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const { width, height } = canvas
  const radius = ((params.radius * Math.min(width, height)) / 2) * params.zoom
  const cx = width / 2 + params.panX * radius
  const cy = height / 2 - params.panY * radius
  ctx.fillStyle = '#05070f'
  ctx.fillRect(0, 0, width, height)

  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((params.viewRotationDeg * Math.PI) / 180)
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, Math.PI * 2)
  ctx.clip()
  // Near-side hemisphere of the equirectangular map.
  const img = textures.color
  ctx.drawImage(img, img.width * 0.25, 0, img.width * 0.5, img.height, -radius, -radius, radius * 2, radius * 2)

  // Terminator: ellipse whose minor axis follows the Sun's z component,
  // drawn as a shadow path on the dark side.
  const [sx, sy, sz] = params.sunDirection
  const sunAngle = Math.atan2(sy, sx)
  ctx.rotate(-sunAngle)
  const k = Math.max(-1, Math.min(1, sz))
  ctx.beginPath()
  // Dark region: half-disc away from the Sun + terminator ellipse.
  ctx.arc(0, 0, radius, Math.PI / 2, Math.PI * 1.5, false)
  ctx.ellipse(0, 0, Math.abs(k) * radius, radius, 0, Math.PI * 1.5, Math.PI / 2, k > 0)
  ctx.closePath()
  ctx.fillStyle = 'rgba(3,5,12,0.94)'
  ctx.fill()
  ctx.restore()
}

export const MoonCanvas = forwardRef<MoonCanvasHandle, MoonCanvasProps>(function MoonCanvas(
  {
    sunDirection,
    librationLon,
    librationLat,
    illumination,
    viewRotationDeg = 0,
    animate = false,
    zoom = 1,
    panX = 0,
    panY = 0,
    eyepiece = false,
    label,
    className,
  },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef<GlState | null>(null)
  const texturesRef = useRef<TextureSet | null>(null)
  const fallbackRef = useRef(false)
  const paramsRef = useRef<DrawParams>({
    sunDirection,
    librationLon,
    librationLat,
    illumination,
    viewRotationDeg,
    timeSeconds: 0,
    radius: 0.86,
    bump: 1.9,
    zoom,
    panX,
    panY,
  })
  paramsRef.current = {
    ...paramsRef.current,
    sunDirection,
    librationLon,
    librationLat,
    illumination,
    viewRotationDeg,
    zoom,
    panX,
    panY,
  }

  useImperativeHandle(ref, () => ({
    exportPng: async (size: number) => {
      const textures = texturesRef.current ?? (await loadTextures())
      texturesRef.current = textures
      const offscreen = document.createElement('canvas')
      offscreen.width = size
      offscreen.height = size
      const params = { ...paramsRef.current, radius: 0.88, timeSeconds: 0 }
      let state: GlState | null = null
      try {
        state = initGl(offscreen, textures)
        drawGl(state, size, size, params)
      } catch {
        drawFallback(offscreen, textures, params)
      }
      // Capture BEFORE losing the context: loseContext clears the
      // drawing buffer and would export a blank image.
      let exportCanvas = offscreen
      if (eyepiece) {
        // Telescope snapshot: circular eyepiece field with a fine ring,
        // exactly what the observer sees.
        const masked = document.createElement('canvas')
        masked.width = size
        masked.height = size
        const mctx = masked.getContext('2d')
        if (mctx) {
          mctx.fillStyle = '#010208'
          mctx.fillRect(0, 0, size, size)
          mctx.save()
          mctx.beginPath()
          mctx.arc(size / 2, size / 2, size * 0.46, 0, Math.PI * 2)
          mctx.clip()
          mctx.drawImage(offscreen, 0, 0)
          mctx.restore()
          mctx.beginPath()
          mctx.arc(size / 2, size / 2, size * 0.46, 0, Math.PI * 2)
          mctx.strokeStyle = 'rgba(196,164,108,0.85)'
          mctx.lineWidth = Math.max(2, size * 0.004)
          mctx.stroke()
          exportCanvas = masked
        }
      }
      const blob = await new Promise<Blob | null>(resolve => exportCanvas.toBlob(resolve, 'image/png'))
      state?.gl.getExtension('WEBGL_lose_context')?.loseContext()
      return blob
    },
  }))

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    let raf = 0
    let resizeObserver: ResizeObserver | null = null
    const start = performance.now()

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const width = Math.max(2, Math.round(rect.width * dpr))
      const height = Math.max(2, Math.round(rect.height * dpr))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
    }

    const render = () => {
      if (cancelled) return
      resize()
      const params = {
        ...paramsRef.current,
        timeSeconds: animate ? (performance.now() - start) / 1000 : 0,
      }
      if (stateRef.current && !fallbackRef.current) {
        drawGl(stateRef.current, canvas.width, canvas.height, params)
      } else if (texturesRef.current) {
        drawFallback(canvas, texturesRef.current, params)
      }
      if (animate && !document.hidden) {
        raf = requestAnimationFrame(render)
      }
    }

    const onContextLost = (event: Event) => {
      event.preventDefault()
      fallbackRef.current = true
      stateRef.current = null
      render()
    }
    canvas.addEventListener('webglcontextlost', onContextLost)

    loadTextures()
      .then(textures => {
        if (cancelled) return
        texturesRef.current = textures
        try {
          stateRef.current = initGl(canvas, textures)
        } catch {
          fallbackRef.current = true
        }
        render()
      })
      .catch(() => {
        // Texture failure: leave the styled backdrop; the data panels
        // remain fully usable and the canvas keeps its accessible label.
      })

    resizeObserver = new ResizeObserver(() => render())
    resizeObserver.observe(canvas)
    const onVisibility = () => {
      if (!document.hidden && animate) render()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      resizeObserver?.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('webglcontextlost', onContextLost)
    }
    // Re-run when animation toggles; geometry changes flow via paramsRef
    // and the render loop / resize observer, plus the effect below.
  }, [animate])

  // Redraw immediately when geometry changes (scrubbing, playback steps).
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || canvas.width < 2) return
    const params = { ...paramsRef.current, timeSeconds: animate ? paramsRef.current.timeSeconds : 0 }
    if (stateRef.current && !fallbackRef.current) {
      drawGl(stateRef.current, canvas.width, canvas.height, params)
    } else if (texturesRef.current) {
      drawFallback(canvas, texturesRef.current, params)
    }
  }, [sunDirection, librationLon, librationLat, illumination, viewRotationDeg, animate, zoom, panX, panY])

  return (
    <canvas
      ref={canvasRef}
      className={className}
      role="img"
      aria-label={label}
      data-moon-canvas=""
    />
  )
})
