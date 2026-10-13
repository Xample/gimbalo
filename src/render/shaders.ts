/**
 * GLSL twin of src/core/sphere (projection.ts, fisheye.ts, scene.ts): keep both in sync.
 * The CPU version is unit-tested; this one only translates it.
 */
export const VERTEX_SHADER = /* glsl */ `#version 300 es
out vec2 vUv;
void main() {
  // one triangle covering the screen
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = corner;
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

export const FRAGMENT_SHADER = /* glsl */ `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uSource;
uniform int uMode;                 // 0 view, 1 equirectangular, 2 raw fisheye
uniform mat3 uCameraFromView;
uniform mat3 uLensFromCamera[2];
uniform vec4 uLens[2];             // centerX, centerY, radius, half fov (rad)
uniform float uBlend;              // degrees
uniform vec3 uSpin;                // rolling shutter: camera rotation per frame height (rad), see OrientationTrack.spin
uniform float uHalfWidth;
uniform float uDistortion;
uniform float uAspect;
uniform float uShowGuides;         // fisheye mode: draw lens circles

const float PI = 3.141592653589793;
const vec3 GUIDE = vec3(0.878, 0.69, 0.384);

vec3 perspectiveRay(vec2 p) {
  float px = p.x * uHalfWidth;
  float py = p.y * uHalfWidth / uAspect;
  float r = length(vec2(px, py));
  if (r < 1e-9) return vec3(1.0, 0.0, 0.0);
  float k = uDistortion + 1.0;
  float theta = atan(r, k) + asin(r * uDistortion / length(vec2(k, r)));
  float s = sin(theta) / r;
  return vec3(cos(theta), -px * s, py * s);
}

vec3 equirectangularRay(vec2 p) {
  float lon = -p.x * PI;
  float lat = p.y * PI * 0.5;
  return vec3(cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat));
}

// xy = frame uv, z = angle from the lens axis (degrees), w = 1 when the lens saw the ray
vec4 projectToLens(vec3 ray, int i) {
  vec4 lens = uLens[i];
  float theta = acos(clamp(ray.x / length(ray), -1.0, 1.0));
  float lateral = length(ray.yz);
  float r = theta / lens.w * lens.z;
  vec2 dir = lateral > 1e-9 ? vec2(-ray.y, ray.z) / lateral : vec2(0.0);
  vec2 cell = vec2(lens.x + dir.x * r, lens.y - dir.y * r);
  bool inside = theta <= lens.w && all(greaterThanEqual(cell, vec2(0.0))) && all(lessThanEqual(cell, vec2(1.0)));
  return vec4((float(i) + cell.x) * 0.5, cell.y, degrees(theta), inside ? 1.0 : 0.0);
}

// Rodrigues rotation of v by the rotation vector r.
vec3 rotateBy(vec3 v, vec3 r) {
  float angle = length(r);
  if (angle < 1e-9) return v;
  vec3 k = r / angle;
  return v * cos(angle) + cross(k, v) * sin(angle) + k * dot(k, v) * (1.0 - cos(angle));
}

// Lens lookup with rolling-shutter compensation (see sampleRig in fisheye.ts).
vec4 locate(vec3 cam, int i) {
  vec4 first = projectToLens(uLensFromCamera[i] * cam, i);
  if (dot(uSpin, uSpin) == 0.0) return first;
  vec3 turned = rotateBy(cam, uSpin * (first.y - 0.5));
  return projectToLens(uLensFromCamera[i] * turned, i);
}

float lensWeight(float theta) {
  if (uBlend <= 0.0) return theta <= 90.0 ? 1.0 : 0.0;
  float t = clamp((theta - (90.0 - uBlend)) / (2.0 * uBlend), 0.0, 1.0);
  return 1.0 - t * t * (3.0 - 2.0 * t);
}

vec4 rawFisheye(vec2 p) {
  vec2 q = p;
  if (uAspect > 2.0) q.x *= uAspect / 2.0; else q.y *= 2.0 / uAspect;
  if (abs(q.x) > 1.0 || abs(q.y) > 1.0) return vec4(0.0, 0.0, 0.0, 1.0);
  vec2 uv = vec2(q.x * 0.5 + 0.5, 0.5 - q.y * 0.5);
  vec3 color = texture(uSource, uv).rgb;
  if (uShowGuides > 0.5) {
    int i = uv.x < 0.5 ? 0 : 1;
    vec4 lens = uLens[i];
    vec2 cell = vec2(uv.x * 2.0 - float(i), uv.y);
    float d = length(cell - lens.xy);
    float px = fwidth(d) * 1.5;
    float outer = 1.0 - smoothstep(0.0, px, abs(d - lens.z));
    float seam = (1.0 - smoothstep(0.0, px, abs(d - lens.z * (0.5 * PI) / lens.w))) * 0.45;
    float cross = (1.0 - smoothstep(0.0, px, min(abs(cell.x - lens.x), abs(cell.y - lens.y)))) * step(d, 0.03);
    color = mix(color, GUIDE, max(max(outer, seam), cross));
  }
  return vec4(color, 1.0);
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  if (uMode == 2) { outColor = rawFisheye(p); return; }

  vec3 ray = uMode == 1 ? equirectangularRay(p) : perspectiveRay(p);
  vec3 cam = uCameraFromView * ray;
  vec4 a = locate(cam, 0);
  vec4 b = locate(cam, 1);
  float wa = a.w * lensWeight(a.z);
  float wb = b.w * lensWeight(b.z);
  float weightA = wa + wb > 0.0 ? wa / (wa + wb) : (a.z <= b.z ? 1.0 : 0.0);
  vec3 color = mix(texture(uSource, b.xy).rgb, texture(uSource, a.xy).rgb, weightA);
  outColor = vec4(color, 1.0);
}`;
