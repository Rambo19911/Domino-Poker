import type { Rows } from "./rows";
import { SHADERS, type Layer } from "./shaders";

/** The graphics card, as far as the scene needs it: pictures, layers, and lists of many things. All it holds is given back by `close`. */

type Values = Readonly<Record<string, WebGLTexture | number | readonly number[]>>;
interface Program {
  readonly program: WebGLProgram;
  readonly uniforms: readonly { readonly name: string; readonly at: WebGLUniformLocation; readonly type: number }[];
}
export interface List {
  readonly rows: Rows;
  readonly buffer: WebGLBuffer;
  readonly shape: WebGLVertexArrayObject;
}
/** A picture the card draws for itself. */
export interface Field {
  readonly picture: WebGLTexture;
  readonly frame: WebGLFramebuffer;
  readonly width: number;
  readonly height: number;
}

export class Card {
  private readonly programs = new Map<Layer, Program>();
  private readonly nothing: WebGLVertexArrayObject;
  private readonly soft: { readonly format: number; readonly type: number };

  private constructor(private readonly gl: WebGL2RenderingContext) {
    this.nothing = gl.createVertexArray();
    // What is liquid is added up to more than one. Without such pictures it is flatter, and still gold.
    const hasHalf = gl.getExtension("EXT_color_buffer_float") !== null || gl.getExtension("EXT_color_buffer_half_float") !== null;
    this.soft = hasHalf ? { format: gl.RGBA16F, type: gl.HALF_FLOAT } : { format: gl.RGBA8, type: gl.UNSIGNED_BYTE };
    const linked = SHADERS.map(([layer, codes]) => [layer, this.link(codes)] as const);
    // Asked only now: the driver builds all of them side by side.
    for (const [layer, program] of linked) this.programs.set(layer, this.read(layer, program));
    gl.enable(gl.BLEND);
  }

  /** `null`: the browser has no WebGL2, or it would be drawn by the processor. */
  static of(canvas: HTMLCanvasElement): Card | null {
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true });
    return gl === null ? null : new Card(gl);
  }

  /** It holds nothing any more, and can not be used again. */
  close(): void {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  private link(codes: readonly [vertex: string, fragment: string]): WebGLProgram {
    const { gl } = this;
    const program = gl.createProgram();
    codes.forEach((code, nth) => {
      const shader = gl.createShader(nth === 0 ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER)!;
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    });
    gl.linkProgram(program);
    return program;
  }

  private read(layer: Layer, program: WebGLProgram): Program {
    const { gl } = this;
    if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) throw new Error(`The layer "${layer}" can not be drawn: ${gl.getProgramInfoLog(program)}`);
    const uniforms = Array.from({ length: gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number }, (_, nth) => {
      const { name, type } = gl.getActiveUniform(program, nth)!;
      return { name: name.replace("[0]", ""), at: gl.getUniformLocation(program, name)!, type };
    });
    return { program, uniforms };
  }

  /** `isEndless`: it goes on at its edges. `isShrunk`: it is drawn much smaller than it is. */
  picture(source: TexImageSource, { isEndless = false, isShrunk = false } = {}): WebGLTexture {
    const { gl } = this;
    return this.texture(isEndless ? gl.REPEAT : gl.CLAMP_TO_EDGE, isShrunk, () => {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    });
  }

  /** Four numbers for each point of a square: they are no colours, and are not multiplied. */
  numbers(points: Uint8Array, side: number): WebGLTexture {
    const { gl } = this;
    return this.texture(gl.CLAMP_TO_EDGE, false, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, side, side, 0, gl.RGBA, gl.UNSIGNED_BYTE, points));
  }

  private texture(wrap: number, isShrunk: boolean, fill: () => void): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    fill();
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, isShrunk ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (isShrunk) gl.generateMipmap(gl.TEXTURE_2D);
    return texture;
  }

  field(width: number, height: number): Field {
    const { gl, soft } = this;
    const picture = this.texture(gl.CLAMP_TO_EDGE, false, () => gl.texImage2D(gl.TEXTURE_2D, 0, soft.format, width, height, 0, gl.RGBA, soft.type, null));
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { picture, frame, width, height };
  }

  forget({ picture, frame }: Field): void {
    this.gl.deleteFramebuffer(frame);
    this.gl.deleteTexture(picture);
  }

  list(rows: Rows): List {
    const { gl } = this;
    const [buffer, shape] = [gl.createBuffer(), gl.createVertexArray()];
    gl.bindVertexArray(shape);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, rows.data.byteLength, gl.DYNAMIC_DRAW);
    let from = 0;
    rows.sizes.forEach((size, nth) => {
      gl.enableVertexAttribArray(nth);
      gl.vertexAttribPointer(nth, size, gl.FLOAT, false, rows.wide * 4, from * 4);
      gl.vertexAttribDivisor(nth, 1);
      from += size;
    });
    gl.bindVertexArray(null);
    return { rows, buffer, shape };
  }

  /** From here on it is drawn on the page, or into a field, which is empty then. Things there lie over one another; in a field they add up. */
  begin(into: Field | null): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, into?.frame ?? null);
    gl.viewport(0, 0, into?.width ?? gl.drawingBufferWidth, into?.height ?? gl.drawingBufferHeight);
    gl.blendFunc(gl.ONE, into === null ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE);
    if (into !== null) this.clear();
  }

  clear(): void {
    this.gl.clearColor(0, 0, 0, 0);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }

  /** One rectangle. */
  draw(layer: Layer, values: Values): void {
    this.use(layer, values);
    this.gl.bindVertexArray(this.nothing);
    this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4);
  }

  /** What was drawn by now is taken away again where the layer covers: there the page is seen. */
  erase(layer: Layer, values: Values): void {
    const { gl } = this;
    gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    this.draw(layer, values);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** All that is in the list, in one go. */
  drawAll(layer: Layer, { rows, buffer, shape }: List, values: Values): void {
    if (rows.count === 0) return;
    const { gl } = this;
    this.use(layer, values);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, rows.data, 0, rows.count * rows.wide);
    gl.bindVertexArray(shape);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, rows.count);
    gl.bindVertexArray(null);
  }

  private use(layer: Layer, values: Values): void {
    const { gl } = this;
    const { program, uniforms } = this.programs.get(layer)!;
    gl.useProgram(program);
    let unit = 0;
    for (const { name, at, type } of uniforms) {
      const value = values[name];
      if (value === undefined) throw new Error(`The layer "${layer}" was not told "${name}"`);
      if (typeof value === "number") gl.uniform1f(at, value);
      else if (Array.isArray(value)) this.setMany(at, type, value);
      else {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, value as WebGLTexture);
        gl.uniform1i(at, unit);
        unit += 1;
      }
    }
  }

  private setMany(at: WebGLUniformLocation, type: number, value: readonly number[]): void {
    const { gl } = this;
    if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, value);
    else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, value);
    else gl.uniform4fv(at, value);
  }
}
