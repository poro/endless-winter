// Everything built from triangles that is not the slope: riders, trees, sleds, the Yeti, wolves, buildings.
import { HEAD, SKY, SHADOW, GLITTER } from './common.js';

const XFORM = `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aC; layout(location=3) in vec4 aE;
layout(location=4) in vec4 aI;      // instance: offset, scale
layout(location=5) in vec4 aJ;      // instance: yaw, tint, seed, unused
uniform mat4 uVP, uM; uniform vec3 uOff; uniform float uSway, uClock;
vec3 yawed(vec3 p){ float c=cos(aJ.x), s=sin(aJ.x); return vec3(p.x*c-p.z*s, p.y, p.x*s+p.z*c); }
vec3 place(vec3 p){
  p = mat3(uM)*yawed(p*aI.w);
  float k = uSway*p.y*p.y*.0011;
  p.xz += k*vec2(sin(uClock*1.3+aJ.z*40.)+.6, cos(uClock*1.7+aJ.z*31.));
  return p + aI.xyz + uOff;
}`;

export const MODEL_VS = HEAD + XFORM + `
uniform float uShells;
out vec3 vPos, vN; out vec4 vC, vE; out float vShell;
void main(){
  vN = mat3(uM)*yawed(aN);
  vPos = place(aP);
  vShell = 0.;
  if(uShells>0. && aE.w>0.){                                               // fur: stacked shells, combed downward
    vShell = float(gl_InstanceID)/uShells;
    vec3 n = normalize(vN);
    vPos += (n + vec3(0.,-.75*vShell,0.))*aE.w*vShell;
  }
  vC = vec4(aC.rgb*aJ.y, aC.a); vE = aE;
  gl_Position = uVP*vec4(vPos,1.);
}`;

export const MODEL_FS = HEAD + SKY + SHADOW + GLITTER + `
uniform sampler2D uNoise, uArt; uniform float uInk, uShells, uFade, uWhite, uCamY; uniform vec2 uCamW;
in vec3 vPos, vN; in vec4 vC, vE; in float vShell; out vec4 o;
void main(){
  float dist = length(vPos); vec3 V = -vPos/dist, N = normalize(vN);
  float ign = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
  if(uFade>0. && dist < uFade && ign > (dist-uFade*.35)/(uFade*.65)) discard; // melt scenery that blocks the lens
  bool needles = vE.w<-.5 && vE.w>-1.5, glow = vE.w<=-2.;
  float gloss = vC.a, ao = 1.; vec3 c = vC.rgb;
  if(uInk>.5 && vE.w>2.5){                                                  // skis and boards up close wear a real picture
    c = texture(uArt, vE.xy).rgb*.86;                                       // ... in the colours of the swatches: undo the film curve of the post pass
    vec3 a = 2.51-2.43*c, b = .59*c-.03; c = (b+sqrt(b*b+.56*a*c))/(2.*a);
  }
  if(needles){
    float comb = fract(abs(vE.x)*3.+vE.y*11.), edge = abs(vE.x)+vE.y*.10;
    if(edge > 1.02-.42*comb && dist<130.) discard;
    ao = .45+.55*vE.y;
  }
  vec3 face = cross(dFdx(vPos), dFdy(vPos));                                // surface side actually in view
  if(dot(face,V)<0.) face = -face;
  if(!glow && uShells<=0. && dot(face,N) < -.15*length(face)){ N = -N; if(needles) ao *= .45; }
  if(vE.w>0. && uShells>0.){
    vec2 q = vE.xy*vec2(30.,42.);
    float a = texture(uNoise, q*.13).b, k = fract(sin(dot(floor(q*3.2),vec2(12.99,78.23)))*43758.5);
    float len = .35+.65*k;
    if(vShell>0. && (vShell>len || length(fract(q*3.2)-.5) > .62*(1.-vShell/len)+.10)) discard;
    c *= .42+.85*vShell+.25*(a-.5);
    ao *= .55+.45*vShell;
  }
  vec2 W = vec2(vPos.x,-vPos.z)+uCamW;
  // Settled snow on whatever faces the sky.
  float snow = 0.;
  if(vE.z>0.){
    float n = texture(uNoise, vE.w>0. ? vE.xy*1.7 : W*.125+(vPos.y+uCamY)*.0625).r;
    snow = needles ? smoothstep(.62,.88, vE.z*.72+(1.-abs(vE.x))*.24+(n-.5)*.9)*smoothstep(-.1,.35,N.y)
                   : smoothstep(1.02-.52*vE.z, 1.22-.52*vE.z, N.y+(n-.5)*.45);
  }
  snow = max(snow, uWhite*smoothstep(.25,.6,texture(uNoise,vE.xy*.9+vC.rg).r));
  c = mix(c, vec3(.90,.93,.965), snow); gloss *= 1.-snow; ao = mix(ao, max(ao,.8), snow);

  float sh = shadowAt(vPos+N*.04, .0012);
  float nl = dot(N,SUN), wrap = needles||snow>0. ? .30 : .12;
  float d = max((nl+wrap)/(1.+wrap),0.);
  vec3 bounce = (uSunCol*.30+uAmb*.35)*max(-N.y*.6+.4,0.);                  // light off the snow
  vec3 col = c*(uSunCol*d*sh + uAmb*(.62+.38*N.y)*ao + bounce*ao);
  float rim = pow(1.-max(dot(N,V),0.),3.), back = pow(max(dot(-V,SUN),0.),1.5);
  col += uSunCol*rim*(.10+back*.75)*sh*(c*.6+.12)*(needles?.6:1.);
  if(needles) col += uSunCol*vec3(.035,.055,.02)*back*sh*(1.-snow)*vE.y;
  vec3 H = normalize(V+SUN);
  col += uSunCol*pow(max(dot(N,H),0.),mix(12.,240.,gloss))*mix(.01,1.8,gloss*gloss)*sh;
  if(gloss>.3){ vec3 R = reflect(-V,N); R.y = abs(R.y); col = mix(col, skyGrad(R), gloss*gloss*(.04+.42*rim)); }
  if(snow>.3) col += uSunCol*glitter(W, H, dist)*2.5*sh*snow*(1.-uMurk);
  if(glow) col = vC.rgb*(-vE.w-1.)*mix(.35,1.,clamp(1.25-dot(uSunCol,vec3(.4)),0.,1.));
  o = vec4(fogged(col, -V, dist),1.);
}`;

export const DEPTH_VS = HEAD + XFORM + `
out vec2 vU; flat out float vCut;
void main(){ vU = aE.xy; vCut = aE.w<-.5 && aE.w>-1.5 ? 1. : 0.; gl_Position = uVP*vec4(place(aP),1.); }`;
export const DEPTH_FS = HEAD + `
in vec2 vU; flat in float vCut;
void main(){ if(vCut>.5 && abs(vU.x) > .92-.3*fract(abs(vU.x)*3.+vU.y*11.)) discard; }`;
