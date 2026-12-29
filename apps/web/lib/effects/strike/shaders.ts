/**
 * What the graphics card is told for each layer of the scene. Colours are multiplied by their cover all through, so light is
 * a colour without cover: it is added to what lies behind. Places are in pixels of the page.
 */

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
const vec3 GREY = vec3(.35, .5, .15);
float chance(vec2 at) { return fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 at) {
  vec2 cell = floor(at), in_ = fract(at);
  in_ = in_ * in_ * (3. - 2. * in_);
  vec4 corners = fract(sin(vec4(0., 1., 57., 58.) + cell.x + cell.y * 57.) * 43758.5453);
  return mix(mix(corners.x, corners.y, in_.x), mix(corners.z, corners.w, in_.x), in_.y);
}
// Hot metal: from dark red over orange and yellow to white.
vec3 ember(float heat) { return clamp(vec3(smoothstep(0., .42, heat) * 1.05, smoothstep(.10, .92, heat) * .97, smoothstep(.42, 1.12, heat) * .86), 0., 1.); }
// Cold gold, by how much light falls on it.
vec3 gold(float light) { return mix(mix(vec3(.10, .035, .005), vec3(.70, .42, .10), smoothstep(0., .52, light)), vec3(1., .91, .64), smoothstep(.48, 1.02, light)); }
`;

/** One upright rectangle: `v_uv` runs over it, `v_at` is the place on the page. */
const PLATE = `
uniform vec2 u_screen;
uniform vec4 u_box;
out vec2 v_uv;
out vec2 v_at;
void main() {
  v_uv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  v_at = u_box.xy + v_uv * u_box.zw;
  gl_Position = vec4(v_at / u_screen * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;

/** The hall answers: its own picture, lit by what glows in front of it. Where there is none (`u_walls` 0) more of the light hangs in the air. */
const LIGHT = `
uniform sampler2D u_hall;
uniform vec4 u_hallBox;
uniform vec4 u_lamp[4];
uniform vec3 u_tone[4];
uniform vec4 u_ring[2];
uniform vec3 u_ringTone[2];
uniform vec4 u_rays;
uniform vec3 u_raysTone;
uniform float u_dim, u_time, u_side, u_walls;
in vec2 v_at;
out vec4 o;
void main() {
  vec2 uv = (v_at - u_hallBox.xy) / u_hallBox.zw, near = min(uv, 1. - uv);
  // As the page lets its picture end, or a bright wall would stop at a line.
  vec2 ends = mix(vec2(.002), vec2(.12, .10), u_walls);
  vec4 hall = texture(u_hall, uv);
  float there = hall.a * smoothstep(0., ends.x, near.x) * smoothstep(0., ends.y, near.y);
  float inAir = mix(3.4, 1., u_walls);
  vec3 light = vec3(0.), air = vec3(0.);
  for (int i = 0; i < 4; i++) {
    float far = length((v_at - u_lamp[i].xy) * vec2(1., 1.1)) / u_lamp[i].z;
    light += u_tone[i] * u_lamp[i].w / (1. + 5. * far * far);
    air += u_tone[i] * u_lamp[i].w * .035 * inAir * exp(-2.6 * far);
  }
  for (int i = 0; i < 2; i++) {
    float far = length((v_at - u_ring[i].xy) * vec2(1., 1.7)), at = (far - u_ring[i].z) / (u_side * .22);
    float body = exp(-at * at) + .5 * exp(-abs(at) * 1.2) * smoothstep(.9, -.9, at);
    light += u_ringTone[i] * u_ring[i].w * body;
    air += u_ringTone[i] * u_ring[i].w * .02 * body;
  }
  vec2 way = v_at - u_rays.xy, to = normalize(way + .001);
  float far = length(way) / u_rays.z;
  float beam = noise(to * 4.6 + 20. + u_time * .16) * noise(to * 10.5 + 40. - u_time * .21);
  beam = smoothstep(.16, .62, beam) * exp(-2.4 * far) * smoothstep(0., .16, far) * u_rays.w;
  air += u_raysTone * beam;
  light += u_raysTone * beam * 5.;
  // A green curtain under red light alone would stay black: half of what it gives back has the colour of the light.
  vec3 wall = mix(hall.rgb, vec3(dot(hall.rgb, vec3(.3, .55, .15))) * 1.25, .5) * there;
  // Soft lights have steps: they are broken up by a grain of less than one shade.
  o = vec4(wall * light + air + (chance(v_at) - .5) / 255., u_dim);
}`;

/** What is liquid, first only as thickness: round drops that are added up. Red: how thick; green: hot; blue and alpha: where in the stream. */
const DROPS_VERTEX = `
layout(location = 0) in vec4 a_box;
layout(location = 1) in vec4 a_what;
uniform vec2 u_screen;
out vec2 v_q;
out vec4 v_what;
void main() {
  v_q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  v_what = a_what;
  gl_Position = vec4((a_box.xy + v_q * a_box.zw) / u_screen * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;
const DROPS = `
in vec2 v_q;
in vec4 v_what;
out vec4 o;
void main() {
  float r = dot(v_q, v_q);
  if (r > 1.) discard;
  float thick = (1. - r) * (1. - r) * v_what.x;
  o = thick * vec4(1., v_what.y, v_what.z * v_q.x, v_what.z);
}`;

/** The outline that fills: liquid up to `u_level`, with waves. */
const FILL = `
uniform sampler2D u_outline;
uniform float u_level, u_time, u_wave;
in vec2 v_uv;
out vec4 o;
void main() {
  float middle = (v_uv.x - .5) * 9.;
  float top = u_level + u_wave * (sin(v_uv.x * 21. + u_time * 13.) * .010 + sin(v_uv.x * 9. - u_time * 17.) * .013 - .030 * exp(-middle * middle));
  float thick = texture(u_outline, v_uv).r * 1.12 * smoothstep(top - .012, top + .012, v_uv.y);
  o = vec4(thick, thick * (.86 + .14 * smoothstep(.10, 0., v_uv.y - top)), 0., 0.);
}`;

/** And then as metal: rounded by its thickness, with the mirrored folds of the stream and of the bath, glowing from inside. */
const LIQUID = `
uniform sampler2D u_field, u_bath, u_stream;
uniform vec2 u_screen, u_middle;
uniform float u_side, u_time;
in vec2 v_at;
out vec4 o;
float thickAt(vec2 uv) { return min(texture(u_field, uv).r, 1.7); }
float shine(vec3 n, vec3 from, float hard) { return pow(max(dot(n, normalize(from)), 0.), hard); }
void main() {
  vec2 uv = vec2(v_at.x, u_screen.y - v_at.y) / u_screen, e = vec2(u_side * .0055) / u_screen;
  vec4 field = texture(u_field, uv);
  float cover = smoothstep(.40, .52, field.r);
  if (cover <= 0.) discard;
  vec2 slope = vec2(thickAt(uv + vec2(e.x, 0.)) - thickAt(uv - vec2(e.x, 0.)), thickAt(uv - vec2(0., e.y)) - thickAt(uv + vec2(0., e.y)));
  vec3 n = normalize(vec3(-slope * 3.4, 1.));
  vec2 p = (v_at - u_middle) / u_side;
  float heat = field.g / field.r, runs = clamp(field.a / field.r, 0., 1.);
  vec3 bath = mix(texture(u_bath, p * 1.25 + n.xy * .22 + vec2(.05, .16) * u_time).rgb, texture(u_bath, p.yx * .9 + n.xy * .3 - vec2(.13, .04) * u_time + .4).rgb, .5);
  vec3 fold = texture(u_stream, vec2(.5 + clamp(field.b / max(field.a, 1e-3) * .62, -.49, .49), p.y * .62 - u_time * 1.9)).rgb;
  vec3 c = mix(bath * 1.12, fold * 1.05, runs);
  float edge = 1. - n.z;
  c = mix(c * c * .70 + c * .46, ember(dot(c, GREY) * .82 + heat * .16), .30 + .16 * heat) * (1. - .55 * edge) + vec3(1., .34, .03) * edge * .42;
  c += vec3(1., .90, .66) * .70 * (shine(n, vec3(-.45, .62, .65), 34.) + .6 * shine(n, vec3(.62, .30, .55), 50.));
  o = vec4(min(c, 1.) * cover, cover);
}`;

/** Pieces of the sheet: each goes over into another one, is turned, tinted and heated, and is a thing or only a light. */
const PIECES_VERTEX = `
layout(location = 0) in vec4 a_box;
layout(location = 1) in vec4 a_piece;
layout(location = 2) in vec4 a_next;
layout(location = 3) in vec4 a_tone;
layout(location = 4) in vec4 a_more;
uniform vec2 u_screen, u_sheetSize;
out vec2 v_piece, v_next;
out vec4 v_tone;
out vec3 v_more;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1), p = (q - .5) * a_box.zw;
  float s = sin(a_more.x), k = cos(a_more.x);
  v_piece = (a_piece.xy + q * a_piece.zw) / u_sheetSize;
  v_next = (a_next.xy + q * a_next.zw) / u_sheetSize;
  v_tone = a_tone;
  v_more = a_more.yzw;
  gl_Position = vec4((a_box.xy + vec2(p.x * k - p.y * s, p.x * s + p.y * k)) / u_screen * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}`;
const PIECES = `
uniform sampler2D u_sheet;
in vec2 v_piece, v_next;
in vec4 v_tone;
in vec3 v_more;
out vec4 o;
void main() {
  vec4 c = mix(texture(u_sheet, v_piece), texture(u_sheet, v_next), v_more.x);
  float light = dot(c.rgb, GREY);
  c.rgb = mix(c.rgb * v_tone.rgb, ember(.24 + light / max(c.a, .01) * .62) * c.a, v_more.z * .78);
  c *= v_tone.a;
  o = vec4(c.rgb, c.a * (1. - v_more.y));
}`;

/** On the marble: the shadow, the mark of the blow, a ring of gold dust, and the crest once more in the polish. */
const FLOOR = `
uniform sampler2D u_mark, u_crest;
uniform vec4 u_disc;
uniform vec3 u_mirror, u_tone;
uniform float u_foot, u_hot, u_open, u_ring, u_shade, u_glow;
in vec2 v_at;
out vec4 o;
void main() {
  vec2 q = (v_at - u_disc.xy) / u_disc.zw;
  float r = length(q);
  vec4 mark = r < u_open * .98 ? texture(u_mark, q / max(u_open, .01) * .5 + .5) : vec4(0.);
  float light = dot(mark.rgb, GREY);
  vec3 c = mix(gold(light * .85 + .12) * mark.a * .75, ember(light * .95 + u_hot * .35) * mark.a * 1.5, u_hot);
  float at = (r - u_ring) * 9., dust = exp(-at * at) * step(.001, u_ring) * (1. - smoothstep(.5, 1.12, u_ring));
  c += vec3(1., .74, .32) * dust * (.55 + .9 * noise(vec2(atan(q.y, q.x) * 26., u_ring * 7.)));
  c += (u_tone * .55 + vec3(.5, .28, .08)) * u_glow * exp(-r * r * 3.2);
  vec2 uv = (vec2(v_at.x, 2. * u_foot - v_at.y) - u_mirror.xy) / u_mirror.z;
  vec4 again = clamp(uv, 0., 1.) == uv ? texture(u_crest, uv) : vec4(0.);
  c += again.rgb * .34 * u_shade * (1. - smoothstep(0., 1.1, r));
  vec2 under = q * vec2(2.6, 1.7);
  float shade = u_shade * exp(-dot(under, under)) * .8;
  o = vec4(c, max(max(shade, mark.a * .7), .72 * u_hot * smoothstep(1.05, .2, r))) * smoothstep(1., .96, r);
}`;

/** The crest hangs in space: it turns round its upright axis and leans, and what is nearer is larger. `u_deep`: so far behind its face. */
const CREST_VERTEX = `
uniform vec2 u_screen, u_pose;
uniform vec3 u_place;
uniform float u_deep;
out vec2 v_uv;
void main() {
  v_uv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec3 p = vec3((v_uv - .5) * u_place.z, -u_deep * u_place.z);
  float s = sin(u_pose.x), k = cos(u_pose.x), h = sin(u_pose.y), j = cos(u_pose.y);
  p = vec3(p.x * k + p.z * s, p.y, -p.x * s + p.z * k);
  p = vec3(p.x, p.y * j - p.z * h, p.y * h + p.z * j);
  float w = 1. - p.z / (u_place.z * 3.1);
  gl_Position = vec4(((u_place.xy + p.xy / w) / u_screen * vec2(2., -2.) + vec2(-1., 1.)) * w, 0., w);
}`;

/** The finished picture, as it is. */
const WHOLE = `
uniform sampler2D u_crest;
uniform float u_seen;
in vec2 v_uv;
out vec4 o;
void main() { o = texture(u_crest, v_uv) * u_seen; }`;

/** Its thickness: one of the slices behind its face. */
const RIM = `
uniform sampler2D u_outline;
uniform float u_heat, u_seen;
in vec2 v_uv;
out vec4 o;
void main() {
  float cover = smoothstep(.42, .58, texture(u_outline, v_uv).g);
  vec3 cold = gold(.26 + .34 * noise(vec2(v_uv.y * 60., 2.)) * smoothstep(.2, .8, v_uv.y));
  o = vec4(mix(cold, ember(u_heat * .9), smoothstep(.05, .5, u_heat)) * cover, cover) * u_seen;
}`;

/** What its face and its back have in common: how hot metal looks that is `lum` light. */
const HEATED = `
uniform sampler2D u_relief, u_cover, u_outline, u_bath;
uniform float u_heat, u_seen, u_time;
in vec2 v_uv;
out vec4 o;
float bathAt(vec2 at) { return dot(texture(u_bath, at).rgb, GREY); }
float farFromMiddle(vec2 uv) { return length((uv - .5) * vec2(1.15, 1.)); }
float swirlAt(vec2 uv) { return noise(uv * 9. + u_time * .4); }
vec3 heated(vec3 metal, float lum, float warm, vec2 uv) {
  float heat = clamp(u_heat * 1.55 - lum * .42 * (1. - u_heat * .4) - farFromMiddle(uv) * .45 * (1. - u_heat) + (swirlAt(uv) - .5) * .25 + warm * .55, 0., 1.35);
  float glows = smoothstep(0., .75, heat);
  return mix(metal, ember(heat * .26 + lum * .62), glows * .9) + vec3(.55, .13, 0.) * glows * (1. - lum) * .55;
}`;

/** The face: a blank of metal, four parts struck into it one after another, and its colours, which spread from the middle. */
const FACE = `${HEATED}
uniform sampler2D u_crest;
uniform vec4 u_in, u_warm;
uniform float u_paint, u_sweep;
uniform vec3 u_tone;
void main() {
  vec4 light, cover;
  for (int i = 0; i < 4; i++) {
    // A part that is not in yet is nearer to the eye.
    vec2 at = (v_uv - .5) / (1.5 - .5 * u_in[i]) + .5;
    light[i] = texture(u_relief, at)[i];
    cover[i] = texture(u_cover, at)[i] * smoothstep(0., .5, u_in[i]);
  }
  float bath = bathAt(v_uv * 1.25 + vec2(.05, .16) * u_time), lum = .30 + .45 * bath, warm = 0.;
  for (int i = 0; i < 4; i++) {
    lum = mix(lum, light[i], cover[i]);
    warm = mix(warm, u_warm[i], cover[i]);
  }
  lum = mix(lum, .10 + .66 * bath, texture(u_cover, v_uv).a * (1. - smoothstep(0., .5, u_in[3])));
  vec4 paint = texture(u_crest, v_uv);
  float painted = smoothstep(0., .16, u_paint * 1.25 - farFromMiddle(v_uv) * 1.5 - swirlAt(v_uv) * .12);
  vec3 metal = mix(gold(lum), paint.rgb / max(paint.a, .01), painted * step(.02, paint.a));
  metal += (u_tone * .7 + vec3(.6, .4, .15)) * painted * (1. - painted) * 3.2 * step(.001, u_paint);
  vec3 c = heated(metal, lum, warm, v_uv);
  float band = (v_uv.x * .8 + v_uv.y * .55 - u_sweep) * 7., sweep = exp(-band * band);
  c += c * sweep * 1.5 + vec3(1., .92, .72) * sweep * .30 * smoothstep(.35, .9, lum);
  float all = max(texture(u_outline, v_uv).g, max(cover[2], cover[3]));
  o = vec4(min(c, 1.) * all, all) * u_seen;
}`;

/** The back: beaten metal, with the frame seen from behind. */
const BACK = `${HEATED}
void main() {
  vec2 uv = vec2(1. - v_uv.x, v_uv.y);
  float beaten = .12 + .62 * bathAt(uv * 1.9 + .3) + .26 * (1. - uv.y);
  float lum = mix(beaten, texture(u_relief, uv).a, texture(u_cover, uv).a), all = texture(u_outline, uv).g;
  o = vec4(min(heated(gold(lum), lum, 0., uv), 1.) * all, all) * u_seen;
}`;

/** Light round the crest, in its own shape. */
const HALO = `
uniform sampler2D u_glow;
uniform vec3 u_tone;
in vec2 v_uv;
out vec4 o;
void main() {
  float light = texture(u_glow, v_uv).b;
  o = vec4(u_tone * light * light, 0.);
}`;

/** The empty outline that waits for the gold: a light runs round it. */
const WAITING = `
uniform sampler2D u_outline;
uniform float u_line, u_glass, u_time;
in vec2 v_uv;
out vec4 o;
void main() {
  vec4 outline = texture(u_outline, v_uv);
  float at = (outline.r - .5) * 7., runs = .55 + .45 * sin(atan(v_uv.y - .5, v_uv.x - .5) * 3. - u_time * 9.);
  o = vec4(vec3(1., .70, .28) * exp(-at * at) * u_line * runs, u_glass * smoothstep(.45, .6, outline.g));
}`;

const PROGRAMS = {
  light: [PLATE, LIGHT],
  drops: [DROPS_VERTEX, DROPS],
  fill: [PLATE, FILL],
  liquid: [PLATE, LIQUID],
  pieces: [PIECES_VERTEX, PIECES],
  floor: [PLATE, FLOOR],
  whole: [CREST_VERTEX, WHOLE],
  rim: [CREST_VERTEX, RIM],
  face: [CREST_VERTEX, FACE],
  back: [CREST_VERTEX, BACK],
  halo: [PLATE, HALO],
  waiting: [PLATE, WAITING]
} as const;
export type Layer = keyof typeof PROGRAMS;

/** The two programs of each layer, whole. */
export const SHADERS = Object.entries(PROGRAMS).map(([layer, codes]) => [layer as Layer, codes.map((code) => HEAD + code) as unknown as readonly [vertex: string, fragment: string]] as const);
