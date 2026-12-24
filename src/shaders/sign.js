// Lettered boards: trail signs, lift names and the lodge. The text atlas is drawn with a 2D canvas.
import { HEAD, SKY } from './common.js';

export const SIGN_VS = HEAD + `
uniform mat4 uVP; uniform vec3 uC, uW, uH; uniform vec4 uRect;   // centre, half vectors, atlas rectangle
out vec2 vT; out vec3 vPos;
void main(){
  int v = gl_VertexID; vec2 q = vec2(v==1||v==2||v==4 ? 1. : -1., v>=2&&v!=3 ? 1. : -1.);
  vT = mix(uRect.xy, uRect.zw, vec2(q.x*.5+.5, .5-q.y*.5));
  vPos = uC + uW*q.x + uH*q.y; gl_Position = uVP*vec4(vPos,1.);
}`;
export const SIGN_FS = HEAD + SKY + `
uniform sampler2D uTex; in vec2 vT; in vec3 vPos; out vec4 o;
void main(){
  float dist = length(vPos);
  vec3 c = pow(texture(uTex, vT).rgb, vec3(2.2));
  o = vec4(fogged(c*(uAmb*1.15 + uSunCol*.42), vPos/dist, dist), 1.);
}`;

/** Lettering with its own outline: premultiplied, blended over whatever wall it hangs on. uLit keeps it readable at night. */
export const DECAL_FS = HEAD + SKY + `
uniform sampler2D uTex; uniform float uLit; in vec2 vT; in vec3 vPos; out vec4 o;
void main(){
  vec4 t = texture(uTex, vT); if(t.a<.004) discard;
  float dist = length(vPos);
  vec3 c = pow(t.rgb/t.a, vec3(2.2));
  o = vec4(fogged(c*(uAmb*.9 + uSunCol*.40 + uLit), vPos/dist, dist)*t.a, t.a);
}`;

const W = 512, H = 96, COLS = 2;
/** Draws every label once. Returns the canvas and the atlas rectangle of each text. */
export function signAtlas(texts) {
  const rows = Math.ceil(texts.length / COLS), c = document.createElement('canvas'), g = c.getContext('2d'), rect = {};
  c.width = W * COLS; c.height = H * rows;
  texts.forEach(([text, grade], i) => {
    const x = (i % COLS) * W, y = Math.floor(i / COLS) * H;
    g.save(); g.beginPath(); g.rect(x, y, W, H); g.clip(); g.translate(x, y);
    g.fillStyle = '#6b4423'; g.fillRect(0, 0, W, H);
    for (let k = 0; k < 26; k++) { g.fillStyle = k % 2 ? 'rgba(40,20,6,.16)' : 'rgba(255,205,140,.07)'; g.fillRect(0, (k * 37 + i * 13) % H, W, 1 + (k % 3)); }
    g.strokeStyle = '#f3dfae'; g.lineWidth = 4; g.strokeRect(7, 7, W - 14, H - 14);
    let left = 24;
    if (grade) {
      const diamond = (cx) => { g.beginPath(); g.moveTo(cx, 20); g.lineTo(cx + 25, 48); g.lineTo(cx, 76); g.lineTo(cx - 25, 48); g.closePath(); g.fillStyle = '#0b0c10'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke(); };
      g.strokeStyle = '#fff'; g.lineWidth = 3;
      if (grade === 'g') { g.beginPath(); g.arc(50, 48, 24, 0, 7); g.fillStyle = '#149447'; g.fill(); g.stroke(); }
      if (grade === 'b') { g.fillStyle = '#1769d2'; g.fillRect(28, 26, 44, 44); g.strokeRect(28, 26, 44, 44); }
      if (grade[0] === 'k') diamond(50);
      if (grade === 'kk') diamond(98);
      left = grade === 'kk' ? 136 : 88;
    }
    const room = W - left - 22;
    let px = 52;
    const font = () => { g.font = `700 ${px}px "Avenir Next", "Segoe UI", Roboto, sans-serif`; };
    for (font(); px > 20 && g.measureText(text).width > room; px--) font();
    g.fillStyle = '#fff6dc'; g.textBaseline = 'middle'; g.textAlign = grade ? 'left' : 'center';
    g.fillText(text, grade ? left : W / 2, H / 2 + 3);
    g.restore();
    rect[text] = [(x + 1) / c.width, (y + 1) / c.height, (x + W - 1) / c.width, (y + H - 1) / c.height];
  });
  return { canvas: c, rect };
}
