// Shared GLSL: header, light, sky, distant peaks, fog, shadows.
import { norm } from '../math.js';

/** The light sits ahead and to the left, so snow glitters and shadows reach toward the camera. */
export const SUN = norm([-0.56, 0.43, -0.74]);
const f = (x) => x.toFixed(5);

export const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
precision highp sampler2DShadow;
`;

// Mountain panorama rows cover these elevations in radians.
export const PANO = `
const float EL0 = -.62, EL1 = .42;
`;

export const SKY = PANO + `
const vec3 SUN = vec3(${SUN.map(f).join(',')});
uniform vec3 uSunCol, uAmb, uZen, uHor, uGlow;
uniform sampler2D uPanoC, uPanoM;
uniform float uCloudRot, uCloudAmt, uStars, uFogLen, uMurk, uTime;
vec3 skyGrad(vec3 d){
  float h = max(d.y, 0.), s = max(dot(d, SUN), 0.);
  vec3 c = mix(uHor, uZen, 1.-exp(-h*4.2));
  c = mix(c, uZen*.62, smoothstep(.35,1.,h));
  return c + uGlow*(pow(s,5.)*.20 + pow(s,40.)*.38)*(1.-.4*h);
}
float starHash(vec3 p){ p = fract(p*.3183099+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
vec3 stars(vec3 d){
  vec3 q = d*190., i = floor(q), g = fract(q)-.5;
  float h = starHash(i);
  return vec3(.85,.92,1.)*step(.9965,h)*smoothstep(.34,.0,length(g))*(1.2+.8*sin(uTime*3.+h*900.))*smoothstep(.02,.25,d.y);
}
vec3 sunDisk(vec3 d){
  float s = max(dot(d, SUN), 0.);
  return uSunCol*(smoothstep(.99955,.9998,s)*14. + pow(s,1100.)*1.8);
}
// Baked cumulus: r = direct light, g = ambient light (both premultiplied), a = opacity.
vec4 cloudsAt(vec3 d, float lod){
  vec4 c = textureLod(uPanoC, vec2(atan(d.z,d.x)/6.2831853+.5+uCloudRot, sqrt(clamp(d.y,0.,1.))), max(lod,.7));
  c *= smoothstep(.0,.05,d.y)*uCloudAmt;
  return vec4(uSunCol*c.r*2.1 + (uAmb*.8+uHor*.25)*c.g*1.15, c.a);
}
// Peaks and the sea of cloud below: r = sun, g = ambient, b = haze, a = cover.
vec3 backdrop(vec3 d, float lod){
  vec4 c = cloudsAt(d, lod);
  vec3 col = (skyGrad(d)+uStars*stars(d)+sunDisk(d))*(1.-c.a) + c.rgb;
  vec4 m = textureLod(uPanoM, vec2(atan(d.z,d.x)/6.2831853+.5, (asin(clamp(d.y,-1.,1.))-EL0)/(EL1-EL0)), lod);
  if(m.a>.001){
    vec3 p = (uSunCol*m.r*1.9 + (uAmb*.85+uHor*.10)*m.g)/m.a;
    vec3 hz = mix(uHor, skyGrad(normalize(vec3(d.x,.10,d.z))), .6);
    p = mix(p, hz, clamp(m.b/m.a,0.,1.));
    col = mix(col, p, m.a);
  }
  return mix(col, uHor*.94+uGlow*.05, uMurk);
}
vec3 fogColor(vec3 d){ return backdrop(normalize(vec3(d.x, min(d.y,.02), d.z)), 4.); }
vec3 fogged(vec3 col, vec3 d, float dist){
  float x = dist/uFogLen;
  return mix(fogColor(d), col, exp(-x*x-x*.18));
}
`;

export const SHADOW = `
uniform sampler2DShadow uShadow;
uniform mat4 uShadowM;
uniform float uShadowTexel;
float shadowAt(vec3 rel, float bias){
  vec3 s = (uShadowM*vec4(rel,1.)).xyz*.5+.5;
  vec2 e = abs(s.xy-.5);
  float edge = smoothstep(.5,.42,max(e.x,e.y));
  if(edge<=0.) return 1.;
  s.z -= bias;
  float r = 0., a = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))))*6.2831;
  mat2 m = mat2(cos(a),sin(a),-sin(a),cos(a));
  for(int i=0;i<8;i++){
    float t = (float(i)+.5)/8., g = float(i)*2.39996;
    r += texture(uShadow, vec3(s.xy + m*vec2(cos(g),sin(g))*sqrt(t)*uShadowTexel*2.2, s.z));
  }
  return mix(1., r/8., edge);
}`;

/** Snow sparkle: tiny mirror facets in world-anchored cells, two octaves cross-faded by distance. */
export const GLITTER = `
uvec3 pcg(uvec3 v){
  v = v*1664525u + 1013904223u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  v ^= v>>16u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  return v;
}
float glint(vec2 w, vec3 H, float size){
  vec2 q = w/size, id = floor(q), g = fract(q)-.5;
  vec3 h = vec3(pcg(uvec3(ivec3(id, int(size*4000.)))))*(1./4294967295.);
  vec3 n = normalize(vec3((h.x-.5)*1.7, 1., (h.y-.5)*1.7));
  return smoothstep(.9965,.9999,dot(n,H))*smoothstep(.42,.08,length(g-(h.yz-.5)*.4));
}
float glitter(vec2 w, vec3 H, float dist){
  float l = log2(max(dist*.16,1.)), i = floor(l), s = .014*exp2(i);
  return mix(glint(w,H,s), glint(w,H,s*2.), l-i)*smoothstep(170.,40.,dist);
}`;

export const FULL_VS = HEAD + `
out vec2 vUv;
void main(){
  vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2);
  vUv = p;
  gl_Position = vec4(p*2.-1., 1., 1.);
}`;

export const SKY_FS = HEAD + SKY + `
uniform vec3 uRight, uUp, uFwd;
uniform vec2 uTan;
in vec2 vUv;
out vec4 o;
void main(){
  vec2 q = (vUv*2.-1.)*uTan;
  o = vec4(backdrop(normalize(uFwd + uRight*q.x + uUp*q.y), 0.), 1.);
}`;
