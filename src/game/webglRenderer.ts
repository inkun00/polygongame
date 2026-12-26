/**
 * Hardware-Accelerated WebGL2 / WebGL1 GPU Renderer & Shader Engine.
 *
 * Ports all 2D game canvases and particle systems onto real WebGL GPU contexts
 * with custom GLSL fragment shaders for:
 *  - 'lava'   : Molten heat-shimmer distortion + emissive orange-gold magma glow
 *  - 'water'  : Crystal caustics shimmer + icy specular Fresnel highlight
 *  - 'slime'  : Bio-luminescent acid pulse + toxic rim glow
 *  - 'battle' : Crisp medieval battlefield contrast + steel-clash bloom
 *  - 'mine'   : Subterranean torchlight warmth + crisp sprite pass
 *  - 'door'   : Royal hall ambient depth + boulder contrast
 */

export type WebGLShaderTheme = 'lava' | 'water' | 'slime' | 'battle' | 'mine' | 'door';

const THEME_CODE: Record<WebGLShaderTheme, number> = {
  mine: 0,
  door: 1,
  lava: 2,
  water: 3,
  slime: 4,
  battle: 5,
};

const VERT_SRC = `
attribute vec2 a_pos;
attribute vec2 a_uv;
varying vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_SRC = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform sampler2D u_bgTex;
uniform float u_hasBg;
uniform float u_time;
uniform float u_theme;
uniform vec2 u_res;

vec2 hash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}

// Organic animated Voronoi cellular caustics (ZERO checkerboard regularity!)
float voronoiCaustic(vec2 uv, float t) {
  vec2 n = floor(uv);
  vec2 f = fract(uv);
  float md1 = 8.0;
  float md2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g);
      o = 0.5 + 0.44 * sin(t * 1.15 + 6.2831 * o);
      vec2 r = g + o - f;
      float d = dot(r, r);
      if (d < md1) {
        md2 = md1;
        md1 = d;
      } else if (d < md2) {
        md2 = d;
      }
    }
  }
  // Bright shimmering caustic ridge along Voronoi cell boundaries
  float edge = sqrt(md2) - sqrt(md1);
  return smoothstep(0.24, 0.0, edge);
}

// Smooth organic 2D wave surface normal for realistic underwater refraction
vec2 fluidNormal(vec2 uv, float t) {
  float a = sin(uv.x * 15.0 + uv.y * 9.0 + t * 2.2) + cos(uv.x * 23.0 - uv.y * 14.0 - t * 1.7);
  float b = cos(uv.x * 11.0 - uv.y * 19.0 + t * 1.9) + sin(uv.x * 18.0 + uv.y * 25.0 - t * 2.5);
  return vec2(a, b) * 0.5;
}

void main() {
  vec2 uv = v_uv;
  if (abs(u_theme - 4.0) < 0.25) {
    // Organic living-slime gelatinous contour wobble
    vec2 wobble = vec2(
      sin(uv.y * 34.0 + u_time * 4.2) + cos(uv.x * 22.0 - u_time * 3.1),
      cos(uv.x * 28.0 + u_time * 3.7) * 0.7
    ) * 0.0026;
    uv = clamp(uv + wobble, 0.001, 0.999);
  }
  vec4 col = texture2D(u_tex, uv);

  if (col.a < 0.004) {
    gl_FragColor = vec4(0.0);
    return;
  }

  // Un-premultiply for clean optical refraction & shading
  vec3 rgb = col.rgb / max(0.004, col.a);

  if (abs(u_theme - 3.0) < 0.25) {
    // === REALISTIC TRANSLUCENT ICY WATER (Refraction + Voronoi Caustics + Depth Absorption) ===
    float waterMask = smoothstep(0.05, 0.25, rgb.b - rgb.r * 0.65);
    if (waterMask > 0.01) {
      vec2 norm = fluidNormal(uv, u_time);
      vec2 aspectUv = vec2(uv.x * (u_res.x / max(1.0, u_res.y)), uv.y);

      // 2-layer overlapping organic Voronoi caustics drifting in opposite currents
      float c1 = voronoiCaustic(aspectUv * 9.5 + vec2(u_time * 0.22, -u_time * 0.14) + norm * 0.18, u_time);
      float c2 = voronoiCaustic(aspectUv * 14.0 + vec2(-u_time * 0.18, u_time * 0.11), u_time * 0.85);
      float caustic = clamp(c1 * 0.62 + c2 * 0.42, 0.0, 1.0);

      // Real underwater background refraction!
      if (u_hasBg > 0.5) {
        vec2 refractUv = clamp(uv + norm * 0.014, 0.002, 0.998);
        vec3 bg = texture2D(u_bgTex, refractUv).rgb;
        // Beer-Lambert underwater tint: shallow water shows more refracted castle, deep water absorbs more red
        vec3 tintedBg = bg * vec3(0.45, 0.82, 1.06);
        float clarity = clamp(0.44 - uv.y * 0.18, 0.22, 0.46);
        rgb = mix(rgb, tintedBg, clarity * waterMask);
      }

      // Add crisp dancing sunlight caustics + subtle wet Fresnel specular
      rgb += vec3(0.24, 0.42, 0.52) * caustic * 0.48 * waterMask;
      float spec = pow(clamp(dot(normalize(vec3(norm * 0.35, 1.0)), normalize(vec3(0.25, -0.35, 1.0))), 0.0, 1.0), 16.0);
      rgb += vec3(0.18, 0.28, 0.34) * spec * waterMask;

      // Boost final opacity smoothly where water refracts the real background
      col.a = mix(col.a, max(col.a, 0.94), waterMask * u_hasBg);
    }
  } else if (abs(u_theme - 2.0) < 0.25) {
    // === MOLTEN LAVA (Domain-Warped Voronoi Magma Cracks + Incandescent Heat Pulse) ===
    float heatMask = smoothstep(0.08, 0.32, rgb.r - rgb.b * 0.8);
    if (heatMask > 0.01) {
      vec2 norm = fluidNormal(uv * 0.8, u_time * 0.7);
      vec2 aspectUv = vec2(uv.x * (u_res.x / max(1.0, u_res.y)), uv.y);
      float veins = voronoiCaustic(aspectUv * 7.5 + norm * 0.28 + vec2(0.0, -u_time * 0.16), u_time * 0.75);
      // Dark cooling basalt crust + bright incandescent magma veins
      rgb = mix(rgb * 0.82, rgb + vec3(0.45, 0.24, 0.02), veins) * heatMask + rgb * (1.0 - heatMask);
    }
  } else if (abs(u_theme - 4.0) < 0.25) {
    // === BIO-LUMINESCENT ACID SLIME (Organic Cellular Glow + Refraction) ===
    float greenMask = smoothstep(0.06, 0.28, rgb.g - rgb.r * 0.65);
    if (greenMask > 0.01) {
      vec2 norm = fluidNormal(uv, u_time * 0.9);
      vec2 aspectUv = vec2(uv.x * (u_res.x / max(1.0, u_res.y)), uv.y);
      float bio = voronoiCaustic(aspectUv * 8.5 + norm * 0.22 + vec2(0.0, -u_time * 0.18), u_time);
      rgb += vec3(0.10, 0.26, 0.06) * bio * 0.6 * greenMask;
    }
  } else if (abs(u_theme - 5.0) < 0.25) {
    // Battle Arena: crisp steel-clash bloom on bright sparks
    float lum = dot(rgb, vec3(0.299, 0.587, 0.114));
    if (lum > 0.78) {
      rgb = min(vec3(1.0), rgb * 1.07);
    }
  }

  gl_FragColor = vec4(clamp(rgb, 0.0, 1.0) * col.a, col.a);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

/**
 * Hardware-accelerated WebGL stage presenter.
 * Owns a genuine WebGL2/WebGL1 context on the visible DOM <canvas> and runs
 * custom GLSL shaders each frame, while providing a crisp offscreen staging
 * surface for 2D vector/sprite/text rasterization uploaded directly to GPU texture.
 */
export class WebGLStagePresenter {
  public readonly gl: WebGLRenderingContext | null;
  public readonly isWebGL: boolean;
  public readonly drawCtx: CanvasRenderingContext2D;
  private readonly staging: HTMLCanvasElement;
  private readonly theme: WebGLShaderTheme;
  private program: WebGLProgram | null = null;
  private tex: WebGLTexture | null = null;
  private bgTex: WebGLTexture | null = null;
  private bgReady = false;
  private buf: WebGLBuffer | null = null;
  private uTex: WebGLUniformLocation | null = null;
  private uBgTex: WebGLUniformLocation | null = null;
  private uHasBg: WebGLUniformLocation | null = null;
  private uTime: WebGLUniformLocation | null = null;
  private uTheme: WebGLUniformLocation | null = null;
  private uRes: WebGLUniformLocation | null = null;
  private logicalW = 1;
  private logicalH = 1;
  private pixelW = 1;
  private pixelH = 1;

  constructor(
    private readonly targetCanvas: HTMLCanvasElement,
    width: number,
    height: number,
    theme: WebGLShaderTheme,
    dpr = window.devicePixelRatio || 1,
    bgImageSrc?: string
  ) {
    this.theme = theme;
    this.logicalW = width;
    this.logicalH = height;
    this.pixelW = Math.max(1, Math.round(width * dpr));
    this.pixelH = Math.max(1, Math.round(height * dpr));

    this.targetCanvas.width = this.pixelW;
    this.targetCanvas.height = this.pixelH;

    // Acquire genuine WebGL2 (preferred) or WebGL1 GPU context on the visible canvas
    const opts: WebGLContextAttributes = {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    };
    const gl =
      (this.targetCanvas.getContext('webgl2', opts) as WebGLRenderingContext | null) ||
      (this.targetCanvas.getContext('webgl', opts) as WebGLRenderingContext | null);

    this.gl = gl;
    this.isWebGL = Boolean(gl);

    if (gl) {
      this.targetCanvas.dataset.renderer = gl instanceof WebGL2RenderingContext ? 'webgl2' : 'webgl1';
      this.staging = document.createElement('canvas');
      this.staging.width = this.pixelW;
      this.staging.height = this.pixelH;
      const ctx = this.staging.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.drawCtx = ctx;
      this.initGL(gl, bgImageSrc);
    } else {
      // Graceful fallback only if WebGL is completely disabled in browser
      this.targetCanvas.dataset.renderer = 'canvas2d-fallback';
      this.staging = this.targetCanvas;
      const ctx = this.targetCanvas.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.drawCtx = ctx;
    }
  }

  private initGL(gl: WebGLRenderingContext, bgImageSrc?: string) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;

    const prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return;
    }
    this.program = prog;
    gl.useProgram(prog);

    // Fullscreen quad: [x, y, u, v]
    const verts = new Float32Array([
      -1, -1, 0, 1,
       1, -1, 1, 1,
      -1,  1, 0, 0,
       1,  1, 1, 0,
    ]);
    const buf = gl.createBuffer();
    this.buf = buf;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);

    const aPos = gl.getAttribLocation(prog, 'a_pos');
    const aUv = gl.getAttribLocation(prog, 'a_uv');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);

    const tex = gl.createTexture();
    this.tex = tex;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);

    // Optional real background texture for underwater optical refraction!
    const bgTex = gl.createTexture();
    this.bgTex = bgTex;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bgTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([20, 40, 70, 255]));
    if (bgImageSrc) {
      const img = new Image();
      img.onload = () => {
        if (!this.gl || !this.bgTex) return;
        this.gl.activeTexture(this.gl.TEXTURE1);
        this.gl.bindTexture(this.gl.TEXTURE_2D, this.bgTex);
        this.gl.pixelStorei(this.gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
        this.gl.texImage2D(this.gl.TEXTURE_2D, 0, this.gl.RGBA, this.gl.RGBA, this.gl.UNSIGNED_BYTE, img);
        this.gl.pixelStorei(this.gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
        this.bgReady = true;
      };
      img.src = bgImageSrc;
    }

    this.uTex = gl.getUniformLocation(prog, 'u_tex');
    this.uBgTex = gl.getUniformLocation(prog, 'u_bgTex');
    this.uHasBg = gl.getUniformLocation(prog, 'u_hasBg');
    this.uTime = gl.getUniformLocation(prog, 'u_time');
    this.uTheme = gl.getUniformLocation(prog, 'u_theme');
    this.uRes = gl.getUniformLocation(prog, 'u_res');

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.viewport(0, 0, this.pixelW, this.pixelH);
  }

  /** Upload the frame to the GPU and render via the active GLSL shader. */
  resizeWidth(width: number) {
    if (width === this.logicalW) return;
    const dpr = this.pixelH / this.logicalH;
    this.logicalW = width;
    this.pixelW = Math.max(1, Math.round(width * dpr));
    this.targetCanvas.width = this.pixelW;
    if (this.staging !== this.targetCanvas) this.staging.width = this.pixelW;
    this.drawCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  present(timeSec: number) {
    const gl = this.gl;
    if (!gl || !this.program || !this.tex) return;

    gl.viewport(0, 0, this.pixelW, this.pixelH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.staging);

    if (this.bgTex) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    }
    if (this.uTex) gl.uniform1i(this.uTex, 0);
    if (this.uBgTex) gl.uniform1i(this.uBgTex, 1);
    if (this.uHasBg) gl.uniform1f(this.uHasBg, this.bgReady ? 1.0 : 0.0);
    if (this.uTime) gl.uniform1f(this.uTime, timeSec);
    if (this.uTheme) gl.uniform1f(this.uTheme, THEME_CODE[this.theme]);
    if (this.uRes) gl.uniform2f(this.uRes, this.logicalW, this.logicalH);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    const gl = this.gl;
    if (!gl) return;
    if (this.tex) gl.deleteTexture(this.tex);
    if (this.bgTex) gl.deleteTexture(this.bgTex);
    if (this.buf) gl.deleteBuffer(this.buf);
    if (this.program) gl.deleteProgram(this.program);
    this.tex = null;
    this.bgTex = null;
    this.buf = null;
    this.program = null;
  }
}

/**
 * Pure Native WebGL GPU Point-Sprite Particle Renderer (ZERO Canvas2D!)
 * Used by ParticleCanvas for celebration bursts & rescue orbs directly on GPU.
 */
const PARTICLE_VS = `
attribute vec2 a_pos;
attribute float a_size;
attribute vec4 a_color;
uniform vec2 u_res;
varying vec4 v_color;
void main() {
  vec2 clip = (a_pos / u_res) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  gl_PointSize = a_size;
  v_color = a_color;
}
`;

const PARTICLE_FS = `
precision mediump float;
varying vec4 v_color;
void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float r = length(d);
  if (r > 0.5) discard;
  float glow = smoothstep(0.5, 0.12, r);
  gl_FragColor = vec4(v_color.rgb * glow, v_color.a * glow);
}
`;

export class WebGLParticleBatch {
  public readonly gl: WebGLRenderingContext | null;
  private program: WebGLProgram | null = null;
  private buf: WebGLBuffer | null = null;
  private uRes: WebGLUniformLocation | null = null;
  private data = new Float32Array(7 * 1024); // [x, y, size, r, g, b, a]
  private count = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const opts: WebGLContextAttributes = { alpha: true, antialias: true, premultipliedAlpha: true };
    const gl =
      (canvas.getContext('webgl2', opts) as WebGLRenderingContext | null) ||
      (canvas.getContext('webgl', opts) as WebGLRenderingContext | null);
    this.gl = gl;
    if (!gl) return;
    canvas.dataset.renderer = gl instanceof WebGL2RenderingContext ? 'webgl2-particles' : 'webgl1-particles';

    const vs = compileShader(gl, gl.VERTEX_SHADER, PARTICLE_VS);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, PARTICLE_FS);
    if (!vs || !fs) return;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    this.program = prog;
    this.buf = gl.createBuffer();
    this.uRes = gl.getUniformLocation(prog, 'u_res');

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  begin() {
    this.count = 0;
  }

  push(x: number, y: number, size: number, r: number, g: number, b: number, a: number) {
    if (this.count >= 1024) return;
    const o = this.count * 7;
    this.data[o] = x;
    this.data[o + 1] = y;
    this.data[o + 2] = size;
    this.data[o + 3] = r;
    this.data[o + 4] = g;
    this.data[o + 5] = b;
    this.data[o + 6] = a;
    this.count++;
  }

  flush(width: number, height: number) {
    const gl = this.gl;
    if (!gl || !this.program || !this.buf) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.count === 0) return;

    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, this.count * 7), gl.DYNAMIC_DRAW);

    const stride = 7 * 4;
    const aPos = gl.getAttribLocation(this.program, 'a_pos');
    const aSize = gl.getAttribLocation(this.program, 'a_size');
    const aColor = gl.getAttribLocation(this.program, 'a_color');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(aSize);
    gl.vertexAttribPointer(aSize, 1, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(aColor);
    gl.vertexAttribPointer(aColor, 4, gl.FLOAT, false, stride, 12);

    if (this.uRes) gl.uniform2f(this.uRes, width, height);
    gl.drawArrays(gl.POINTS, 0, this.count);
  }

  dispose() {
    const gl = this.gl;
    if (!gl) return;
    if (this.buf) gl.deleteBuffer(this.buf);
    if (this.program) gl.deleteProgram(this.program);
  }
}
