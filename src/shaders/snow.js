// The slope itself, and the scrolling texture of tracks pressed into it.
import { HEAD, SKY, SHADOW, GLITTER } from './common.js';

export const TRACK_TILE = 128; // metres covered by the track texture before it repeats

export const SNOW_VS = HEAD + `
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aM; // ice, groom, shade, distance from run
uniform mat4 uVP; uniform vec3 uOff;
out vec3 vPos, vN; out vec4 vM;
void main(){ vPos = aP+uOff; vN = aN; vM = aM; gl_Position = uVP*vec4(vPos,1.); }`;

export const SNOW_FS = HEAD + SKY + SHADOW + GLITTER + `
uniform sampler2D uNoise, uNormal, uTrack;
uniform float uCamY; uniform vec2 uCamW;                 // camera x and distance, wrapped every 1024 m
uniform vec4 uTrackWin;             // valid window of tracks relative to the camera: x0, x1, d0, d1
uniform vec4 uLampP[2], uLampD[2];
in vec3 vPos, vN; in vec4 vM; out vec4 o;
void main(){
  float dist = length(vPos); vec3 V = -vPos/dist;
  vec2 rel = vec2(vPos.x, -vPos.z), w = rel + uCamW;
  vec3 N = normalize(vN);
  float n1 = texture(uNoise, w*(8./1024.)).r, n2 = texture(uNoise, w*(41./1024.)).r, broad = texture(uNoise, w*(2./1024.)).a;

  // Rock shows where snow cannot hold.
  float steep = 1.-N.y;
  float rock = smoothstep(.285,.36, steep + (n2-.5)*.20 + (n1-.5)*.14);
  float ice = clamp(vM.x*smoothstep(.30,.62, n1*.6+broad*.7), 0., 1.)*(1.-rock);

  // Wind ripples at three scales, fading before they alias.
  float nearK = smoothstep(70.,6.,dist), midK = smoothstep(260.,30.,dist);
  vec2 s1 = texture(uNormal, w*vec2(48.,32.)/1024.).rg-.5, s2 = texture(uNormal, w*vec2(150.,110.)/1024.).rg-.5, s3 = texture(uNormal, w.yx*(520./1024.)).rg-.5;
  float soft = (1.-vM.y*.8)*(1.-ice*.7);
  vec2 g = (s1*.95*midK + s2*.55*midK*nearK + s3*.30*nearK)*soft;
  // Groomer corduroy.
  float cord = sin(w.x*6.2831853*5.)*vM.y*smoothstep(34.,5.,dist)*(1.-rock);
  g.x += cord*.16;

  // Tracks: r = depth of the groove, g = displaced powder beside it.
  float inside = step(uTrackWin.x,rel.x)*step(rel.x,uTrackWin.y)*step(uTrackWin.z,rel.y)*step(rel.y,uTrackWin.w);
  float tk = inside*smoothstep(85.,40.,dist)*(1.-rock);
  vec3 t0 = vec3(0.);
  if(tk>0.){
    vec2 uv = w/${TRACK_TILE}.; float e = max(.055, dist*.0022);
    vec2 E = vec2(e/${TRACK_TILE}.,0.);
    t0 = texture(uTrack,uv).rgb;
    vec3 a=texture(uTrack,uv+E.xy).rgb, b=texture(uTrack,uv-E.xy).rgb, c=texture(uTrack,uv+E.yx).rgb, d=texture(uTrack,uv-E.yx).rgb;
    vec3 k = vec3(-.20,.12,0.);
    vec2 tg = vec2(dot(a-b,k), dot(c-d,k))/(2.*e);
    g += clamp(tg,-1.2,1.2)*tk*(1.-ice*.55);
    t0 *= tk;
  }
  N = normalize(N + vec3(-g.x, 0., g.y));

  vec3 alb = mix(vec3(.90,.925,.955), vec3(.95,.955,.96), n1);
  alb = mix(alb, vec3(.52,.74,.88), ice*(.55+.35*texture(uNoise,w*(24./1024.)).g));
  alb *= mix(vec3(1.), vec3(.70,.80,.90), t0.r);
  if(rock>0.){
    float hy = vPos.y+uCamY, side = smoothstep(.35,.65,abs(N.x)/(abs(N.x)+abs(N.z)+1e-3));
    vec4 r1 = mix(texture(uNoise,vec2(w.x,hy)*.0625), texture(uNoise,vec2(w.y,hy)*.0625), side);
    vec4 r2 = mix(texture(uNoise,vec2(w.x,hy)*.25), texture(uNoise,vec2(w.y,hy)*.25), side);
    float strata = texture(uNoise,vec2((w.x+w.y)*.0078125,hy*.1875)).r;
    vec3 rc = mix(vec3(.060,.063,.072), vec3(.20,.195,.195), smoothstep(.3,.7,r1.r*.6+r2.r*.4))*(.45+1.1*strata)*(1.-.55*r1.g)*(1.-.35*r2.g);
    N = normalize(mix(N, N+vec3(r1.r-.5+(r2.r-.5)*.8, r1.b-.5, r1.a-.5+(r2.b-.4)*.8)*1.7, rock));
    alb = mix(alb, rc, rock);
  }

  float sh = shadowAt(vPos+N*.05, .0009);
  float raw = dot(N,SUN), nl = max(mix(raw, raw*.72+.28, .35*(1.-rock)), 0.);
  float ao = vM.z*(1.-.45*t0.r);
  vec3 col = alb*(uSunCol*nl*sh*mix(1.,ao,.35) + uAmb*(.55+.45*N.y)*ao);
  // Light bleeding through snow keeps shadows blue instead of grey.
  col += (1.-rock)*uAmb*vec3(.02,.07,.16)*(1.-sh*nl)*ao;

  vec3 H = normalize(V+SUN);
  float fr = pow(1.-max(dot(N,V),0.),5.);
  float keep = (1.-rock)*(1.-uMurk);
  col += uSunCol*glitter(w, normalize(H+vec3(-g.x,0.,g.y)*.35), dist)*sh*keep*8.*(1.-ice*.7);
  col += uSunCol*pow(max(dot(N,H),0.),22.)*.10*sh*(1.-rock);              // broad sheen
  col += (uHor*.5+uGlow*.3)*fr*.22*(1.-rock);                             // rim toward the light
  if(ice>0.){
    vec3 R = reflect(-V,N); R.y = abs(R.y);
    float f = .05+.75*fr;
    col = mix(col, skyGrad(R), ice*f*.8);
    col += uSunCol*(pow(max(dot(N,H),0.),420.)*7.+pow(max(dot(N,H),0.),60.)*.35)*ice*sh;
  }
  for(int i=0;i<2;i++) if(uLampP[i].w>0.){                                // sled headlights
    vec3 L = uLampP[i].xyz-vPos; float ld = length(L); L/=ld;
    float cone = smoothstep(.80,.97,dot(-L,uLampD[i].xyz));
    col += alb*vec3(1.,.90,.70)*max(dot(N,L)*.8+.2,0.)*cone*uLampP[i].w*26./(8.+ld*ld*.28);
  }
  col = fogged(col, -V, dist);
  o = vec4(col,1.);
}`;

/** Tracks are ribbons and ellipses max-blended into a tile that wraps around with the rider. */
export const TRACK_VS = HEAD + `
layout(location=0) in vec2 aP; layout(location=1) in vec4 aS;
out vec4 vS;
void main(){
  vec2 off = vec2(gl_InstanceID%3-1, gl_InstanceID/3-1);
  vS = aS;
  gl_Position = vec4((aP/${TRACK_TILE}.+off)*2.-1., 0., 1.);
}`;
export const TRACK_FS = HEAD + `
in vec4 vS; out vec4 o;                                                    // across, along, depth, berm
void main(){
  float r = length(vS.xy);
  float groove = 1.-smoothstep(.42,.66,r), berm = smoothstep(.48,.72,r)*(1.-smoothstep(.76,1.,r));
  o = vec4(groove*vS.z, berm*vS.w, 0., 1.);
}`;
