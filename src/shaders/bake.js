// Textures computed on the GPU at start-up: nothing is ever downloaded.
import { HEAD, PANO } from './common.js';

const HASH = `
uvec3 pcg(uvec3 v){
  v = v*1664525u + 1013904223u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  v ^= v>>16u;
  v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y;
  return v;
}
vec3 h3(ivec3 p){ return vec3(pcg(uvec3(p+ivec3(4096))))*(1./4294967295.); }
ivec3 md(ivec3 p, int n){ return ((p%n)+n)%n; }
float grad3(vec3 x, int n){
  ivec3 i = ivec3(floor(x)); vec3 f = fract(x), u = f*f*f*(f*(f*6.-15.)+10.);
  float r = 0.;
  for(int k=0;k<8;k++){
    ivec3 c = ivec3(k&1,(k>>1)&1,(k>>2)&1);
    vec3 w = mix(1.-u, u, vec3(c));
    r += w.x*w.y*w.z*dot(h3(md(i+c,n))*2.-1., f-vec3(c));
  }
  return r;
}
vec2 worley(vec3 x, int n){
  ivec3 i = ivec3(floor(x)); vec3 f = fract(x);
  vec2 d = vec2(9.);
  for(int a=-1;a<=1;a++) for(int b=-1;b<=1;b++) for(int c=-1;c<=1;c++){
    ivec3 o = ivec3(a,b,c);
    vec3 r = vec3(o)+h3(md(i+o,n))-f;
    float e = dot(r,r);
    if(e<d.x) d = vec2(e,d.x); else if(e<d.y) d.y = e;
  }
  return sqrt(d);
}`;

/** 512^2 tile. r: fbm, g: cracks (cell walls), b: puffs, a: broad fbm. */
export const NOISE_FS = HEAD + HASH + `
in vec2 vUv; out vec4 o;
float fbm(vec2 p, int n, float z){
  float a=.5, s=0.;
  for(int i=0;i<6;i++){ s += a*grad3(vec3(p*float(n),z+.37), n); a*=.52; n*=2; }
  return s;
}
void main(){
  vec2 u = vUv, w = vec2(fbm(u,4,1.), fbm(u,4,5.))*.10;
  vec2 c1 = worley(vec3((u+w)*7., .5), 7), c2 = worley(vec3((u+w*.6)*17., .5), 17), c3 = worley(vec3(u*31., .5), 31);
  float crack = max(1.-smoothstep(0.,.10,c1.y-c1.x), .6*(1.-smoothstep(0.,.10,c2.y-c2.x)));
  float puff = (1.-c1.x)*.55+(1.-c2.x)*.30+(1.-c3.x)*.15;
  o = vec4(fbm(u,8,2.)*.9+.5, crack, puff, fbm(u,3,7.)*.9+.5);
}`;

/** 512^2 tile of wind-packed snow. rg: slopes, b: height, a: fine grain. */
export const NORMAL_FS = HEAD + HASH + `
in vec2 vUv; out vec4 o;
float h(vec2 p){
  float a=.5, s=0.; int n=4;
  vec2 q = p + .05*vec2(grad3(vec3(p*3.,1.),3), grad3(vec3(p*3.,4.),3));
  for(int i=0;i<6;i++){
    float g = grad3(vec3(q*float(n), float(i)*3.7+.4), n);
    s += a*(i<3 ? .36-abs(g) : g);       // carved ridges over soft grain
    a *= .46; n *= 2;
  }
  return s;
}
void main(){
  float e = 1./512.;
  vec2 g = vec2(h(vUv+vec2(e,0))-h(vUv-vec2(e,0)), h(vUv+vec2(0,e))-h(vUv-vec2(0,e)))/(2.*e);
  o = vec4(clamp(g*.045+.5,0.,1.), clamp(h(vUv)+.3,0.,1.), h3(ivec3(gl_FragCoord.xy,3)).x);
}`;

/** 64^3 cloud noise. r: Perlin-Worley shape, g: erosion detail. */
export const VOLUME_FS = HEAD + HASH + `
uniform float uSlice; in vec2 vUv; out vec4 o;
void main(){
  vec3 p = vec3(vUv, uSlice);
  float per = grad3(p*4.,4)*.6+grad3(p*8.,8)*.3+grad3(p*16.,16)*.15;
  float w1 = 1.-worley(p*4.,4).x, w2 = 1.-worley(p*8.,8).x, w3 = 1.-worley(p*16.,16).x;
  float shape = clamp((per*1.1+.5)*.45 + (w1*.625+w2*.25+w3*.125)*.62, 0., 1.);
  o = vec4(shape, w2*.5+w3*.35+(1.-worley(p*24.,24).x)*.15, 0., 1.);
}`;

/** Volumetric cumulus ray-marched once into a sky panorama. r: sun, g: ambient, a: opacity. */
export const CLOUD_FS = HEAD + `
uniform sampler3D uVol; uniform sampler2D uNoise; uniform vec3 uSunDir;
in vec2 vUv; out vec4 o;
const float B=1100., T=3000.;
float density(vec3 p, bool fine){
  float h = (p.y-B)/(T-B);
  if(h<0.||h>1.) return 0.;
  float cov = textureLod(uNoise, p.xz/26000.+.37, 0.).a;
  cov = smoothstep(.42,.70, cov + .12*(textureLod(uNoise,p.xz/7000.,0.).r-.5));
  float top = mix(.22,1.,cov), prof = smoothstep(0.,.07,h)*(1.-smoothstep(top*.45,top,h));
  float d = textureLod(uVol, p/vec3(3300.,2600.,3300.), 0.).r*prof - (1.-cov*.62) + .28*prof*cov;
  if(d<=0.) return 0.;
  if(fine) d -= (1.-textureLod(uVol, p/900., 0.).g)*.22*(1.-smoothstep(0.,.5,d));
  return max(d,0.)*3.4;
}
void main(){
  float az = (vUv.x-.5)*6.2831853, y = vUv.y*vUv.y, c = sqrt(max(1.-y*y,0.));
  vec3 d = vec3(cos(az)*c, y, sin(az)*c);
  o = vec4(0.);
  if(y<.02) return;
  float t0 = B/(y+.02), t1 = min(T/(y+.02), t0+9000.);
  if(t0>42000.) return;
  const int N = 110;
  float dt = (t1-t0)/float(N), t = t0+dt*fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715)))), tr = 1.;
  float mu = max(dot(d,uSunDir),0.), ph = mix(.75, 1.9, pow(mu,5.)) + 1.8*pow(mu,40.);
  vec2 col = vec2(0.);
  for(int i=0;i<N;i++){
    vec3 p = d*t; p.y += t*.02;
    float ds = density(p, true);
    if(ds>.002){
      float l = 0., st = 90.;
      for(int k=0;k<6;k++){ l += density(p+uSunDir*st, false)*st*.55; st *= 1.75; }
      l *= .010;
      float beer = max(exp(-l), .30*exp(-l*.22)), h = clamp((p.y-B)/(T-B),0.,1.);
      float a = 1.-exp(-ds*dt*.011);
      col += tr*a*vec2(beer*(1.-.55*exp(-ds*7.))*ph*.42, mix(.62,1.,h));
      tr *= 1.-a;
      if(tr<.01) break;
    }
    t += dt;
  }
  o = vec4(clamp(col,0.,1.), 0., 1.-tr);
}`;

/** Far ranges rising out of a sea of cloud, ray-marched once into a panorama. */
export const PEAKS_FS = HEAD + HASH + PANO + `
uniform vec3 uSunDir;
in vec2 vUv; out vec4 o;
vec3 nd(vec2 x){                                  // value noise with derivatives
  ivec2 i = ivec2(floor(x)); vec2 f = fract(x), u = f*f*f*(f*(f*6.-15.)+10.), du = 30.*f*f*(f*(f-2.)+1.);
  float a = h3(ivec3(i,7)).x, b = h3(ivec3(i+ivec2(1,0),7)).x, c = h3(ivec3(i+ivec2(0,1),7)).x, d = h3(ivec3(i+ivec2(1,1),7)).x;
  return vec3(a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y, du*(vec2(b-a,c-a)+(a-b-c+d)*u.yx));
}
float peaks(vec2 p, int oct){                     // eroded fbm: slopes damp the fine octaves
  float r = length(p), a = 0., b = 1.; vec2 d = vec2(0.), q = p/4700.+vec2(3.7,9.1);
  for(int i=0;i<oct;i++){
    vec3 n = nd(q); d += n.yz;
    a += b*n.x/(1.+dot(d,d)); b *= .46; q = mat2(1.6,-1.2,1.2,1.6)*q;
  }
  float ring = smoothstep(4200.,9500.,r);
  return -2350. + ring*(a*2650. + smoothstep(9000.,26000.,r)*700.);
}
float sea(vec2 p, int oct){
  float a = 0., b = 1.; vec2 q = p/2600.;
  for(int i=0;i<oct;i++){ a += b*nd(q).x; b *= .5; q = mat2(1.6,-1.2,1.2,1.6)*q+3.; }
  return -1330. + a*330.;
}
void main(){
  float az = (vUv.x-.5)*6.2831853, el = mix(EL0,EL1,vUv.y);
  vec3 d = vec3(cos(az)*cos(el), sin(el), sin(az)*cos(el));
  o = vec4(0.);
  if(el > .40) return;
  float t = 1400., pt = t; bool hit = false;
  for(int i=0;i<300;i++){
    vec3 p = d*t; float e = p.y - max(peaks(p.xz,8), sea(p.xz,3));
    if(e < 0.){ hit = true; break; }
    if(t>46000. || (el>0. && p.y>2600.)) break;
    pt = t; t += max(e*.30, t*.0022);
  }
  if(!hit) return;
  for(int i=0;i<7;i++){ float m = .5*(pt+t); vec3 p = d*m; if(p.y < max(peaks(p.xz,8), sea(p.xz,3))) t = m; else pt = m; }
  vec3 p = d*t; float e = max(t*.0012, 6.);
  float hp = peaks(p.xz,11), hs = sea(p.xz,6);
  vec3 N = normalize(vec3(peaks(p.xz-vec2(e,0.),11)-peaks(p.xz+vec2(e,0.),11), 2.*e, peaks(p.xz-vec2(0.,e),11)-peaks(p.xz+vec2(0.,e),11)));
  float e2 = max(t*.004,30.);
  vec3 M = normalize(vec3(sea(p.xz-vec2(e2,0.),6)-sea(p.xz+vec2(e2,0.),6), 2.6*e2, sea(p.xz-vec2(0.,e2),6)-sea(p.xz+vec2(0.,e2),6)));
  float sh = 1.;                                  // cast shadows between peaks
  for(float s=140.; s<7000.; s*=1.32){ vec3 q = p+uSunDir*s+vec3(0.,30.,0.); sh = min(sh, smoothstep(-.03,.05,(q.y-peaks(q.xz,7))/s)); }
  float snow = smoothstep(.46,.68, N.y + .16*(nd(p.xz/170.).x-.5) + .10*smoothstep(-900.,900.,p.y));
  float alb = mix(.17,.92,snow), nl = max(dot(N,uSunDir),0.);
  vec2 rockLit = vec2(alb*nl*sh, alb*(.55+.45*N.y));
  float mu = max(dot(d,uSunDir),0.);
  vec2 seaLit = vec2((.30+.60*max(dot(M,uSunDir),0.)+.35*pow(mu,6.))*mix(.45,1.,sh), .92);
  float w = smoothstep(-110.,60., hs-hp);
  vec2 c = mix(rockLit, seaLit, w);
  o = vec4(clamp(c/vec2(1.25,1.),0.,1.), 1.-exp(-pow(t/40000.,1.3)), 1.);
}`;


/** Thin layers for a bright San Juan day: a warm bank along the horizon and torn wisps around the sun. Same channels as CLOUD_FS. */
export const WISP_FS = HEAD + `
uniform sampler2D uNoise; uniform vec3 uSunDir;
in vec2 vUv; out vec4 o;
void main(){
  float az = (vUv.x-.5)*6.2831853, y = vUv.y*vUv.y, c = sqrt(max(1.-y*y,0.));
  vec3 d = vec3(cos(az)*c, y, sin(az)*c);
  float mu = max(dot(d,uSunDir),0.);
  // Horizon bank: lumpy tops, flat base. Whole turns of noise so the seam at the back closes.
  vec2 q = vec2(vUv.x*4., y*3.1);
  float n = textureLod(uNoise, q, 0.).r, m = textureLod(uNoise, vec2(vUv.x*11., y*9.+.3), 0.).b, k = textureLod(uNoise, vec2(vUv.x*2., .4), 0.).a;
  float top = .085 + .10*(k-.35) + .055*(n-.5) + .035*(m-.4);
  float bank = smoothstep(top, top-.035, y)*smoothstep(.0,.05,y)*smoothstep(.22,.55,n*.7+k*.5);
  float edge = smoothstep(top-.055, top-.005, y);
  // High wisps on a flat layer, stretched downwind and thickest near the sun.
  vec2 p = d.xz/(y+.16);
  vec2 w = vec2(textureLod(uNoise,p*.05,0.).r, textureLod(uNoise,p*.05+.5,0.).r)-.5;
  mat2 r = mat2(.86,.5,-.5,.86);
  float s1 = textureLod(uNoise, r*p*vec2(.045,.13)+w*.12, 0.).r, s2 = textureLod(uNoise, r*p*vec2(.16,.42)+w*.3, 0.).r, s3 = textureLod(uNoise, p*.021+.2, 0.).a;
  float near = pow(mu,9.);
  float wisp = smoothstep(.62-.16*near,.98-.14*near, s1*.62+s2*.28+s3*.22)*smoothstep(.10,.26,y)*(.14+.68*near);
  float al = clamp(bank*.85 + wisp*(1.-bank*.85), 0., 1.);
  float lit = mix(.30+.45*edge+.25*pow(mu,4.), .46+.5*pow(mu,10.), wisp/max(wisp+bank,.001));
  o = vec4(lit*al, (.72+.2*edge)*al, 0., al);
}`;

/** A ring of snow-covered San Juan summits over dark forested valleys. Same channels as PEAKS_FS. */
export const SANJUAN_FS = HEAD + HASH + PANO + `
uniform vec3 uSunDir;
in vec2 vUv; out vec4 o;
vec3 nd(vec2 x){                                  // value noise with derivatives
  ivec2 i = ivec2(floor(x)); vec2 f = fract(x), u = f*f*f*(f*(f*6.-15.)+10.), du = 30.*f*f*(f*(f-2.)+1.);
  float a = h3(ivec3(i,7)).x, b = h3(ivec3(i+ivec2(1,0),7)).x, c = h3(ivec3(i+ivec2(0,1),7)).x, d = h3(ivec3(i+ivec2(1,1),7)).x;
  return vec3(a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y, du*(vec2(b-a,c-a)+(a-b-c+d)*u.yx));
}
float land(vec2 p, int oct){
  float r = length(p), a = 0., b = 1.; vec2 d = vec2(0.), q = p/4300.+vec2(11.3,4.6);
  for(int i=0;i<oct;i++){
    vec3 n = nd(q); d += n.yz;
    a += b*n.x/(1.+dot(d,d)); b *= .47; q = mat2(1.6,-1.2,1.2,1.6)*q;
  }
  float hill = smoothstep(2200.,6500.,r), mid = smoothstep(8500.,14500.,r), far = smoothstep(20000.,31000.,r);
  return -1500. + a*(hill*950. + mid*1750. + far*1300.) + mid*120.;
}
void main(){
  float az = (vUv.x-.5)*6.2831853, el = mix(EL0,EL1,vUv.y);
  vec3 d = vec3(cos(az)*cos(el), sin(el), sin(az)*cos(el));
  o = vec4(0.);
  if(el > .30) return;
  float t = 1400., pt = t; bool hit = false;
  for(int i=0;i<320;i++){
    vec3 p = d*t; float e = p.y - land(p.xz,8);
    if(e < 0.){ hit = true; break; }
    if(t>52000. || (el>0. && p.y>4300.)) break;
    pt = t; t += max(e*.30, t*.0022);
  }
  if(!hit) return;
  for(int i=0;i<7;i++){ float m = .5*(pt+t); vec3 p = d*m; if(p.y < land(p.xz,8)) t = m; else pt = m; }
  vec3 p = d*t; float e = max(t*.0012, 6.);
  vec3 N = normalize(vec3(land(p.xz-vec2(e,0.),11)-land(p.xz+vec2(e,0.),11), 2.*e, land(p.xz-vec2(0.,e),11)-land(p.xz+vec2(0.,e),11)));
  float sh = 1.;
  for(float s=140.; s<7000.; s*=1.32){ vec3 q = p+uSunDir*s+vec3(0.,30.,0.); sh = min(sh, smoothstep(-.03,.05,(q.y-land(q.xz,7))/s)); }
  float grain = nd(p.xz/170.).x-.5, patchy = 0., amp = 1.; vec2 q = p.xz/1500.+5.;
  for(int i=0;i<6;i++){ patchy += amp*(nd(q).x-.5); amp *= .55; q = mat2(1.6,-1.2,1.2,1.6)*q+2.7; }
  float snow = smoothstep(.42,.64, N.y + .16*grain);
  // Spruce below treeline, broken by snowy meadows and avalanche paths.
  float wood = smoothstep(80.,-220., p.y + 420.*patchy)*smoothstep(.50,.22, patchy+.25*(N.y-.8));
  float alb = mix(mix(.15,.92,snow), .08+.10*(grain+.5), wood*.93), nl = max(dot(N,uSunDir),0.);
  vec2 c = vec2(alb*nl*sh, alb*(.55+.45*N.y));
  float haze = 1.-exp(-pow(t/34000.,1.25));
  haze = max(haze, .55*smoothstep(-700.,-1500.,p.y));                  // cold air pooled in the valleys
  o = vec4(clamp(c/vec2(1.25,1.),0.,1.), haze, 1.);
}`;
