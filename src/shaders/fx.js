// Powder, avalanche billows, falling snow and post-processing.
import { HEAD, SKY } from './common.js';

export const SPRAY_VS = HEAD + `
layout(location=0) in vec3 aP; layout(location=1) in vec4 aS; // size, alpha, kind, seed
uniform mat4 uVP; uniform float uPx, uMaxPt;
out vec4 vS; out vec3 vPos;
void main(){
  vS = aS; vPos = aP; gl_Position = uVP*vec4(aP,1.);
  float px = .5*uPx*aS.x/max(gl_Position.w,.1);
  vS.y *= smoothstep(.4, aS.z>.5 ? 4.5 : 1.5, gl_Position.w);
  if(px<1.5){ vS.y *= px/1.5; px = 1.5; }
  gl_PointSize = min(px,uMaxPt);
}`;
// kind 0: crystal, 1: powder puff, 2: smoke, 3: light
export const SPRAY_FS = HEAD + SKY + `
uniform sampler2D uNoise; in vec4 vS; in vec3 vPos; out vec4 o;
void main(){
  vec2 q = gl_PointCoord*2.-1.; float r = dot(q,q); if(r>1.) discard;
  float dist = length(vPos); vec3 V = vPos/dist; float s = max(dot(V,SUN),0.);
  float a; vec3 c;
  if(vS.z>2.5){ a = pow(1.-sqrt(r),2.6)*vS.y; o = vec4(vec3(1.,.86,.62)*a*2.4*exp(-dist/uFogLen), 0.); return; }
  if(vS.z>.5){
    float n = texture(uNoise, q*.13+vec2(vS.w,vS.w*7.3)).b*.8+texture(uNoise,q*.33+vS.w*3.1).r*.5;
    a = pow(1.-r,1.4)*smoothstep(.45,1.05,n+(1.-r)*.45);
    float up = clamp(.5-q.y*.42-q.x*.25,0.,1.);
    c = uAmb*(.75+.30*up) + uSunCol*(.18+.62*up*up) + uSunCol*pow(s,4.)*.65;
    if(vS.z>1.5) c = c*.42+.02;
  } else {
    a = smoothstep(1.,.3,r);
    c = uAmb*.9 + uSunCol*(.62+pow(s,5.)*1.8);
  }
  a *= vS.y;
  o = vec4(fogged(c, V, dist)*a, a);
}`;

/** Avalanche billows: large billboards lit as lumpy spheres. */
export const PUFF_VS = HEAD + `
layout(location=0) in vec4 aP; layout(location=1) in vec4 aS; // centre + radius; seed, alpha, height 0..1, spin
uniform mat4 uVP; uniform vec3 uRight, uUp;
out vec2 vQ; out vec4 vS; out vec3 vPos;
void main(){
  int v = gl_VertexID; vec2 q = vec2(v==1||v==2||v==4 ? 1. : -1., v>=2&&v!=3 ? 1. : -1.);
  vQ = q; vS = aS; vPos = aP.xyz + (uRight*q.x+uUp*q.y)*aP.w;
  gl_Position = uVP*vec4(vPos,1.);
}`;
export const PUFF_FS = HEAD + SKY + `
uniform sampler2D uNoise; uniform vec3 uRight, uUp, uFwd;
in vec2 vQ; in vec4 vS; in vec3 vPos; out vec4 o;
void main(){
  float r = dot(vQ,vQ); if(r>1.) discard;
  float dist = length(vPos); vec3 V = vPos/dist;
  float c = cos(vS.w), s = sin(vS.w); vec2 q = mat2(c,s,-s,c)*vQ;
  vec2 uv = q*.085+vec2(vS.x,vS.x*5.7);
  float n = texture(uNoise,uv).b, m = texture(uNoise,uv*2.3+.31).b;
  float d = n*.74+m*.26, e = .02;
  float nx = texture(uNoise,uv+vec2(e,0.)).b-n, ny = texture(uNoise,uv+vec2(0.,e)).b-n;
  vec2 g = mat2(c,-s,s,c)*vec2(nx,ny);
  float body = smoothstep(.30,.62, d*.75+(1.-r)*.62-.12);
  if(body<=.003) discard;
  vec3 N = normalize(uRight*(vQ.x*.9-g.x*3.6) + uUp*(vQ.y*.9-g.y*3.6) - uFwd*(sqrt(1.-r)+.15));
  float l = clamp(dot(N,SUN)*.55+.45,0.,1.), crease = smoothstep(.15,.70,d);
  vec3 col = uAmb*(.42+.42*N.y+.35*vS.z)*mix(.72,1.,crease) + uSunCol*l*l*mix(.55,1.05,crease)*(.45+.55*vS.z);
  col += uSunCol*pow(max(dot(V,SUN),0.),4.)*.4*(1.-body*.5);
  float a = body*vS.y*smoothstep(1.2,11.,dist);
  o = vec4(fogged(col,V,dist)*a, a);
}`;

/** Snowfall lives in a box that wraps around the eye; the GPU places every flake from its index. */
export const FLAKE_VS = HEAD + `
uniform mat4 uVP; uniform vec3 uEyeW, uRel, uRight, uUp; uniform float uClock, uSize;
out vec2 vQ; out float vA; out vec3 vPos;
float h(float n){ return fract(sin(n)*43758.5453); }
void main(){
  float id = float(gl_VertexID/6), a = h(id*1.17+.3), b = h(id*2.31+1.7), c = h(id*3.77+4.1), e = h(id*5.1+9.);
  const vec3 B = vec3(34.,20.,34.);
  vec3 p = vec3(a,b,c)*B + vec3(sin(uClock*.8+e*40.)*.6+uClock*1.4, -uClock*(1.3+e), cos(uClock*.7+e*30.)*.6);
  p = mod(p-uEyeW, B)-B*.5;
  int v = gl_VertexID%6; vec2 q = vec2(v==1||v==2||v==4 ? 1. : -1., v>=2&&v!=3 ? 1. : -1.);
  // Stretch each flake along its motion relative to the lens.
  vec3 t = uRel*.011; float L = length(t), sz = uSize*(.6+e);
  vec3 ax = L>1e-4 ? t/L : uUp, side = normalize(cross(ax, normalize(p)+1e-4));
  p += side*q.x*sz + ax*q.y*(sz+L);
  vPos = p; vQ = q;
  float d = length(p);
  vA = smoothstep(17.,9.,d)*smoothstep(.7,2.6,d)*sz/(sz+L*.35);
  gl_Position = uVP*vec4(p,1.);
}`;
export const FLAKE_FS = HEAD + SKY + `
uniform float uSnowfall; in vec2 vQ; in float vA; in vec3 vPos; out vec4 o;
void main(){
  float a = smoothstep(1.,.1,dot(vQ,vQ))*vA*uSnowfall;
  float s = max(dot(normalize(vPos),SUN),0.);
  o = vec4((uAmb*.8+uSunCol*(.45+pow(s,4.)*1.3))*a, a);
}`;

export const BRIGHT_FS = HEAD + `
uniform sampler2D uTex; uniform vec2 uTexel; in vec2 vUv; out vec4 o;
void main(){
  vec3 c = vec3(0.);
  for(int i=0;i<4;i++) c += min(texture(uTex,vUv+uTexel*vec2(float(i&1)*2.-1.,float(i>>1)*2.-1.)).rgb,vec3(10.));
  c *= .25; float l = max(c.r,max(c.g,c.b));
  o = vec4(c*smoothstep(1.15,2.4,l),1.);
}`;
export const DOWN_FS = HEAD + `
uniform sampler2D uTex; uniform vec2 uTexel; in vec2 vUv; out vec4 o;
void main(){
  vec3 c = texture(uTex,vUv).rgb*4.;
  for(int i=0;i<4;i++) c += texture(uTex,vUv+uTexel*vec2(float(i&1)*2.-1.,float(i>>1)*2.-1.)).rgb;
  o = vec4(c/8.,1.);
}`;
export const UP_FS = HEAD + `
uniform sampler2D uTex; uniform vec2 uTexel; in vec2 vUv; out vec4 o;
void main(){
  vec3 c = vec3(0.);
  for(int i=0;i<4;i++){
    vec2 d = vec2(float(i&1)*2.-1.,float(i>>1)*2.-1.);
    c += texture(uTex,vUv+uTexel*d).rgb*2.;
    c += texture(uTex,vUv+uTexel*2.*(i<2?vec2(d.x,0.):vec2(0.,d.x))).rgb;
  }
  o = vec4(c/12.*.92,1.);
}`;
export const POST_FS = HEAD + `
uniform sampler2D uTex, uBloom, uNoise, uClear; uniform vec2 uSunUv; uniform float uSunVis, uFrost, uVeil, uTime, uAspect, uSpeed, uExposure; uniform vec3 uShaft;
in vec2 vUv; out vec4 o;
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
float h1(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec2 uv = vUv, c = uv-.5; float r2 = dot(c,c), j = h1(gl_FragCoord.xy+fract(uTime));
  // Snow thrown on the goggles, melting inward from the frame.
  float frost = 0.;
  if(uFrost>.01){
    vec2 q = vec2(uv.x*uAspect,uv.y);
    float n = texture(uNoise,q*.9).b*.6+texture(uNoise,q*2.6+.4).b*.4, ed = smoothstep(.02,.42,r2*1.35);
    frost = smoothstep(.62,1.05, n*.75+ed*.55+uFrost*.62-.28)*min(uFrost*2.,1.);
    vec2 g = vec2(texture(uNoise,q*.9+vec2(.01,0.)).b, texture(uNoise,q*.9+vec2(0.,.01)).b)-texture(uNoise,q*.9).b;
    uv += g*frost*.35;
  }
  vec3 col;
  float sp = uSpeed*smoothstep(.06,.42,r2);
  if(sp>.01){                                                              // speed stretches the edges
    col = vec3(0.);
    for(int i=0;i<7;i++) col += texture(uTex, .5+(uv-.5)*(1.-sp*.032*(float(i)+j)/7.)).rgb;
    col /= 7.;
  } else {
    float ab = .0014*r2;
    col = vec3(texture(uTex,uv+c*ab*2.).r, texture(uTex,uv).g, texture(uTex,uv-c*ab*2.).b);
  }
  if(uVeil>.005) col = mix(col, texture(uClear,uv).rgb, uVeil);              // see through a whiteout
  col += texture(uBloom,uv).rgb*.085;
  if(uSunVis>.01){                                                         // shafts of light
    vec3 g = vec3(0.); vec2 st = (uSunUv-uv)/18., p = uv+st*j; float w = 1.;
    for(int i=0;i<16;i++){ g += texture(uBloom,p).rgb*w; w *= .92; p += st; }
    col += min(g/16.,vec3(1.4))*.055*uSunVis*uShaft;
  }
  col = mix(col, vec3(.80,.88,.97)*(.55+.5*uv.y), min(frost*.80,.5));
  col *= 1.-r2*.55;
  col = aces(col*uExposure);
  float l = dot(col,vec3(.3,.59,.11));
  col = mix(vec3(l),col,1.16);
  col = pow(max(col,0.),vec3(1./2.2));
  o = vec4(col+(j-.5)*.012,1.);
}`;
