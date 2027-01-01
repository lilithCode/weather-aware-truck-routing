import {
  MercatorCoordinate,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MapLibreMap,
} from "maplibre-gl";
import { RISKS } from "../lib/risk";
import type { Heatmap, LayerKey, Route } from "../types";
import { BYTES_PER_LEVEL, CHANNELS, buildHeatTexture, type HeatTexture } from "./heatGrid";

const VERTEX = `#version 300 es
in vec2 a_corner;
uniform mat4 u_matrix;
uniform vec4 u_bounds;
out vec2 v_corner;
out float v_y;
void main() {
  vec2 position = mix(u_bounds.xy, u_bounds.zw, a_corner);
  v_corner = a_corner;
  v_y = position.y;
  gl_Position = u_matrix * vec4(position, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec2 v_corner;
in float v_y;
uniform sampler2DArray u_frames;
uniform sampler2D u_corridor;
uniform float u_hour;
uniform vec4 u_channel;
uniform vec2 u_latitudes;
uniform vec3 u_colors[5];
uniform float u_fade;
out vec4 color;

void main() {
  float corridor = texture(u_corridor, v_corner).r;
  if (corridor == 0.0) discard;

  // The map is Mercator but the grid is even in degrees, so turn y back into latitude.
  float latitude = degrees(atan(sinh(radians(180.0) * (1.0 - 2.0 * v_y))));
  vec2 size = vec2(textureSize(u_frames, 0).xy);
  vec2 grid = vec2(v_corner.x, (latitude - u_latitudes.x) / (u_latitudes.y - u_latitudes.x));
  vec2 uv = (grid * (size - 1.0) + 0.5) / size;

  // Blend the two nearest hours, so the slider moves smoothly between them.
  float before = dot(texture(u_frames, vec3(uv, floor(u_hour))), u_channel);
  float after = dot(texture(u_frames, vec3(uv, ceil(u_hour))), u_channel);
  float score = mix(before, after, fract(u_hour)) * 255.0 / ${BYTES_PER_LEVEL.toFixed(1)};

  vec3 paint = u_colors[0];
  for (int level = 1; level < 5; level++) {
    paint = mix(paint, u_colors[level], smoothstep(float(level) - 0.1, float(level) + 0.05, score));
  }
  float strength = mix(0.06, 0.42, min(score, 1.0));
  strength = mix(strength, 0.68, smoothstep(0.9, 1.1, score)) * corridor * u_fade;
  color = vec4(paint * strength, strength);
}`;

interface Scene {
  texture: HeatTexture;
  corridor: HTMLCanvasElement;
  /** West, north, east and south in Mercator units. */
  bounds: [number, number, number, number];
  latitudes: [number, number];
}

/** Draws the forecast on the graphics card, so moving the slider only changes one number. */
export class HeatLayer implements CustomLayerInterface {
  readonly id = "heat";
  readonly type = "custom" as const;
  private map?: MapLibreMap;
  private program?: WebGLProgram;
  private vertices?: WebGLVertexArrayObject;
  private frames?: WebGLTexture;
  private corridor?: WebGLTexture;
  private scene: Scene | null = null;
  private uploaded = false;
  private shownAt = 0;
  private hour = 0;
  private layer: LayerKey = "risk";

  setHeatmap(heatmap: Heatmap | null, routes: Route[]): void {
    this.scene = heatmap && buildScene(heatmap, routes);
    this.uploaded = false;
    this.map?.triggerRepaint();
  }

  setHour(hour: number): void {
    this.hour = hour;
    this.map?.triggerRepaint();
  }

  setLayer(layer: LayerKey): void {
    this.layer = layer;
    this.map?.triggerRepaint();
  }

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext): void {
    this.map = map;
    this.uploaded = false;
    this.program = createProgram(gl);
    this.frames = gl.createTexture();
    this.corridor = gl.createTexture();
    this.vertices = gl.createVertexArray();
    gl.bindVertexArray(this.vertices);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(this.program, "a_corner");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  render(gl: WebGL2RenderingContext, input: CustomRenderMethodInput): void {
    const { scene, program } = this;
    if (!scene || !program) return;
    if (!this.uploaded) this.upload(gl, scene);

    const uniform = (name: string) => gl.getUniformLocation(program, name);
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.frames!);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.corridor!);
    gl.uniform1i(uniform("u_frames"), 0);
    gl.uniform1i(uniform("u_corridor"), 1);
    gl.uniformMatrix4fv(uniform("u_matrix"), false, input.defaultProjectionData.mainMatrix);
    gl.uniform4fv(uniform("u_bounds"), scene.bounds);
    gl.uniform2fv(uniform("u_latitudes"), scene.latitudes);
    gl.uniform1f(uniform("u_hour"), Math.min(this.hour, scene.texture.frames - 1));
    gl.uniform4fv(
      uniform("u_channel"),
      CHANNELS.map((channel) => Number(channel === this.layer)),
    );
    gl.uniform3fv(uniform("u_colors"), COLORS);
    const fade = Math.min((performance.now() - this.shownAt) / FADE_MS, 1);
    gl.uniform1f(uniform("u_fade"), fade);
    if (fade < 1) this.map?.triggerRepaint();

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vertices!);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  onRemove(_map: MapLibreMap, gl: WebGL2RenderingContext): void {
    gl.deleteTexture(this.frames ?? null);
    gl.deleteTexture(this.corridor ?? null);
    gl.deleteVertexArray(this.vertices ?? null);
    gl.deleteProgram(this.program ?? null);
    this.map = undefined;
  }

  private upload(gl: WebGL2RenderingContext, scene: Scene): void {
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.activeTexture(gl.TEXTURE0);

    const { data, width, height, frames } = scene.texture;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.frames!);
    gl.texImage3D(
      gl.TEXTURE_2D_ARRAY,
      0,
      gl.RGBA8,
      width,
      height,
      frames,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      data,
    );
    smoothAndClamp(gl, gl.TEXTURE_2D_ARRAY);

    gl.bindTexture(gl.TEXTURE_2D, this.corridor!);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, scene.corridor);
    smoothAndClamp(gl, gl.TEXTURE_2D);
    this.uploaded = true;
    this.shownAt = performance.now();
  }
}

const FADE_MS = 350;
const COLORS = RISKS.flatMap(({ color }) =>
  [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16) / 255),
);

function smoothAndClamp(gl: WebGL2RenderingContext, target: number): void {
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

function createProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Heatmap shader failed: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}

function buildScene(heatmap: Heatmap, routes: Route[]): Scene {
  const { south, west, step, rows, cols } = heatmap;
  const north = south + step * (rows - 1);
  const east = west + step * (cols - 1);
  const topLeft = MercatorCoordinate.fromLngLat([west, north]);
  const bottomRight = MercatorCoordinate.fromLngLat([east, south]);
  const bounds: Scene["bounds"] = [topLeft.x, topLeft.y, bottomRight.x, bottomRight.y];
  return {
    texture: buildHeatTexture(heatmap),
    corridor: drawCorridor(routes, bounds, heatmap.corridor_miles, (south + north) / 2),
    bounds,
    latitudes: [south, north],
  };
}

/** A white band along every route that fades to black. The shader uses it as opacity. */
function drawCorridor(
  routes: Route[],
  [left, top, right, bottom]: Scene["bounds"],
  miles: number,
  latitude: number,
): HTMLCanvasElement {
  const scale = 768 / Math.max(right - left, bottom - top);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((right - left) * scale);
  canvas.height = Math.ceil((bottom - top) * scale);
  const context = canvas.getContext("2d")!;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.lineCap = context.lineJoin = "round";

  const line = new Path2D();
  for (const route of routes) {
    route.checkpoints.forEach(({ path }, leg) =>
      path.forEach((point, i) => {
        const { x, y } = MercatorCoordinate.fromLngLat(point);
        const position = [(x - left) * scale, (y - top) * scale] as const;
        if (leg === 0 && i === 0) line.moveTo(...position);
        else line.lineTo(...position);
      }),
    );
  }

  const earthMiles = 24_901 * Math.cos((latitude * Math.PI) / 180);
  const reach = (miles / earthMiles) * scale;
  const steps = 32;
  for (let i = 1; i <= steps; i++) {
    const share = i / steps;
    const shade = Math.round(255 * share * share * (3 - 2 * share));
    context.strokeStyle = `rgb(${shade} ${shade} ${shade})`;
    context.lineWidth = 2 * reach * (1 - share * 0.6);
    context.stroke(line);
  }
  return canvas;
}
