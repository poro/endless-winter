// Names and base values for whatever just happened in the air.
import { GRABS } from './rider.js';

export function nameTrick(e, mode) {
  const ski = mode === 'ski', n = Math.abs(e.flips), held = Object.entries(e.grabs).filter(([, t]) => t > 0.18).sort((a, b) => b[1] - a[1])[0];
  const grab = held ? GRABS[mode][held[0]] : '', hold = held ? held[1] : 0;
  let name = '', pts = 0;
  if (n) {
    const many = n > 2 ? 'Triple ' : n > 1 ? 'Double ' : '';
    if (e.spin) name = `${many}${e.flips > 0 ? 'Misty' : ski ? 'Flatspin' : 'Rodeo'} ${e.spin + 360 * n}`;
    else name = `${many}${e.flips > 0 ? 'Frontflip' : 'Backflip'}`;
    pts += 420 * n * (1 + 0.35 * (n - 1));
  } else if (e.corked && e.spin >= 360) { name = `${e.spin >= 1080 ? 'Double cork' : 'Cork'} ${e.spin}`; pts += 320; }
  else if (e.spin) name = ski ? `${e.dir < 0 ? 'Left' : 'Right'} ${e.spin}` : `${(e.dir < 0) !== e.fakie ? 'Frontside' : 'Backside'} ${e.spin}`;
  pts += e.spin * 0.95 * (1 + e.spin / 2200);
  if (grab) { name = name ? `${name} ${grab}` : grab; pts += 130 + 170 * Math.min(hold, 2); }
  if (!name) {
    if (e.drop > 9 && e.airT > 1.1) name = 'Cliff drop';
    else if (e.height > 4.2) name = 'Huge air';
    else if (e.airT > 0.95) name = 'Air';
    else return null;
  } else if (e.fakie) { name = 'Switch ' + name; pts *= 1.15; }
  pts += e.height * 22 + e.airT * 70;
  return { name, pts, big: pts > 700 };
}
