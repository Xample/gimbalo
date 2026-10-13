import type { SceneUniforms } from '../core/sphere/scene';
import { FRAGMENT_SHADER, VERTEX_SHADER } from './shaders';

export type FrameSource = TexImageSource;

/** WebGL2 renderer drawing the dual-fisheye frame through {@link SceneUniforms}. */
export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly texture: WebGLTexture;
  private readonly locations: Record<string, WebGLUniformLocation | null>;
  private hasFrame = false;

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas, options: WebGLContextAttributes = {}) {
    const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, ...options }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error('WebGL2 n’est pas disponible dans ce navigateur.');
    this.gl = gl;
    this.program = link(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    this.texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const names = ['uSource', 'uMode', 'uCameraFromView', 'uLensFromCamera', 'uLens', 'uBlend', 'uSpin', 'uHalfWidth', 'uDistortion', 'uAspect', 'uShowGuides'];
    this.locations = Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(this.program, n)]));
  }

  /** Uploads the current video frame (a <video>, a VideoFrame, an ImageBitmap…). */
  setFrame(source: FrameSource): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    this.hasFrame = true;
  }

  get ready(): boolean {
    return this.hasFrame;
  }

  render(u: SceneUniforms, showGuides = false): void {
    const gl = this.gl;
    const { width, height } = this.canvas;
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    const l = this.locations;
    gl.uniform1i(l.uSource!, 0);
    gl.uniform1i(l.uMode!, u.mode);
    // Our matrices are row-major: let WebGL transpose them.
    gl.uniformMatrix3fv(l.uCameraFromView!, true, u.cameraFromView as unknown as number[]);
    gl.uniformMatrix3fv(l.uLensFromCamera!, true, [...u.lensFromCamera[0], ...u.lensFromCamera[1]]);
    gl.uniform4fv(l.uLens!, [...u.lenses[0], ...u.lenses[1]]);
    gl.uniform1f(l.uBlend!, u.blend);
    gl.uniform3fv(l.uSpin!, u.spin as unknown as number[]);
    gl.uniform1f(l.uHalfWidth!, u.halfWidth);
    gl.uniform1f(l.uDistortion!, u.distortion);
    gl.uniform1f(l.uAspect!, u.aspect);
    gl.uniform1f(l.uShowGuides!, showGuides ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose(): void {
    this.gl.deleteTexture(this.texture);
    this.gl.deleteProgram(this.program);
  }
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`Shader: ${gl.getShaderInfoLog(shader) ?? 'compilation failed'}`);
  }
  return shader;
}

function link(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Program: ${gl.getProgramInfoLog(program) ?? 'link failed'}`);
  }
  return program;
}
