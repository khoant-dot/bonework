/**
 * WebGL2 renderer for draw lists. Textures are uploaded premultiplied (the images are premultiplied on
 * the CPU first, so the result does not depend on the browser), and every blend mode works on
 * premultiplied colour.
 */
import type { BlendMode } from '../core/model';
import { premultiply, type RgbaImage } from '../io/image';
import { FLOATS_PER_VERTEX, type DrawCommand } from './draw-list';

const VERTEX_SHADER = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in vec4 aTint;
uniform vec4 uClip;
out vec2 vUv;
out vec4 vTint;
void main() {
  vUv = aUv;
  vTint = aTint;
  gl_Position = vec4(aPos * uClip.xy + uClip.zw, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
uniform vec3 uDark;
in vec2 vUv;
in vec4 vTint;
out vec4 outColor;
void main() {
  vec4 texColor = texture(uTex, vUv);
  outColor = vec4(
    texColor.rgb * vTint.rgb + max(vec3(0.0), vec3(texColor.a) - texColor.rgb) * vTint.a * uDark,
    texColor.a * vTint.a
  );
}`;

const ZERO_DARK = new Float32Array([0, 0, 0]);

export class GlRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly clipLocation: WebGLUniformLocation;
  private readonly darkLocation: WebGLUniformLocation;
  private readonly vao: WebGLVertexArrayObject;
  private readonly vertexBuffer: WebGLBuffer;
  private readonly indexBuffer: WebGLBuffer;
  private readonly white: WebGLTexture;
  private textures = new Map<string, WebGLTexture>();

  constructor(private readonly canvas: HTMLCanvasElement, transparent = false) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: true, alpha: transparent });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.program = linkProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    this.clipLocation = gl.getUniformLocation(this.program, 'uClip')!;
    this.darkLocation = gl.getUniformLocation(this.program, 'uDark')!;
    this.vao = gl.createVertexArray()!;
    this.vertexBuffer = gl.createBuffer()!;
    this.indexBuffer = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    const stride = FLOATS_PER_VERTEX * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
    gl.bindVertexArray(null);
    this.white = this.upload({ width: 1, height: 1, data: new Uint8Array([255, 255, 255, 255]) });
  }

  /** Replaces every texture with these images (straight alpha in, premultiplied on the GPU). */
  setTextures(images: ReadonlyMap<string, RgbaImage>): void {
    for (const t of this.textures.values()) this.gl.deleteTexture(t);
    this.textures = new Map();
    for (const [name, img] of images) this.textures.set(name, this.upload(premultiply(img)));
  }

  hasTexture(name: string): boolean {
    return this.textures.has(name);
  }

  textureCount(): number {
    return this.textures.size;
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    const w = Math.max(1, Math.round(cssWidth * dpr));
    const h = Math.max(1, Math.round(cssHeight * dpr));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }

  render(commands: readonly DrawCommand[], clip: Float32Array, background: readonly [number, number, number], alpha = 1): void {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(background[0], background[1], background[2], alpha);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.uniform4fv(this.clipLocation, clip);
    gl.enable(gl.BLEND);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    for (const cmd of commands) {
      if (cmd.indices.length === 0) continue;
      setBlend(gl, cmd.blend);
      gl.uniform3fv(this.darkLocation, cmd.dark ?? ZERO_DARK);
      gl.bindTexture(gl.TEXTURE_2D, (cmd.texture !== null && this.textures.get(cmd.texture)) || this.white);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, cmd.vertices, gl.STREAM_DRAW);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, cmd.indices, gl.STREAM_DRAW);
      gl.drawElements(gl.TRIANGLES, cmd.indices.length, gl.UNSIGNED_SHORT, 0);
    }
    gl.bindVertexArray(null);
  }

  /** Read the rendered framebuffer into top-down, straight-alpha pixels for PNG encoding. */
  readImage(): RgbaImage {
    const { width, height } = this.canvas, gl = this.gl;
    const pixels = new Uint8Array(width * height * 4), out = new Uint8Array(pixels.length);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('Could not read the rendered frame from the GPU.');
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const src = ((height - 1 - y) * width + x) * 4, dst = (y * width + x) * 4, a = pixels[src + 3];
      out[dst + 3] = a;
      for (let c = 0; c < 3; c++) out[dst + c] = a ? Math.min(255, Math.round(pixels[src + c] * 255 / a)) : 0;
    }
    return { width, height, data: out };
  }

  maxSize(): number { return Math.min(this.gl.getParameter(this.gl.MAX_RENDERBUFFER_SIZE), this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE)); }

  dispose(): void {
    const gl = this.gl;
    for (const t of this.textures.values()) gl.deleteTexture(t);
    this.textures.clear();
    gl.deleteTexture(this.white);
    gl.deleteBuffer(this.vertexBuffer);
    gl.deleteBuffer(this.indexBuffer);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
  }

  private upload(img: RgbaImage): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, img.width, img.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, img.data);
    if (img.width > 1 || img.height > 1) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }
}

function setBlend(gl: WebGL2RenderingContext, mode: BlendMode): void {
  switch (mode) {
    case 'additive': gl.blendFunc(gl.ONE, gl.ONE); break;
    case 'multiply': gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA); break;
    case 'screen': gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR); break;
    default: gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
}

function linkProgram(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Shader error: ${gl.getShaderInfoLog(shader)}`);
    return shader;
  };
  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Shader link error: ${gl.getProgramInfoLog(program)}`);
  return program;
}
