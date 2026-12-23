# Endless Winter

Snowboard or ski down a mountain that never ends. Throw tricks off kickers, cliffs, rails and logs while avalanches, snowmobiles and Bigfoot try to end your run.

No engine, no libraries, no asset files, no network requests. Everything is generated in code: WebGL2/GLSL for the picture, Web Audio for the sound, plain ES modules for the rest.

## Run it

ES modules need a web server, so serve the repo root with anything static:

```bash
python -m http.server 8080
# or: npx serve .
```

Open <http://localhost:8080>. There is no build step. You need a browser with WebGL2.

## Modes

Pick on the start screen, or press **M** at any time.

| | Snowboard | Ski |
| --- | --- | --- |
| Feel | Slower edge changes, deep arcs, more pop | Snappy edges, more grip, faster in a straight line |
| Grabs | Indy, Melon, Mute, Method, Stalefish, Tail grab | Mute, Safety, Japan, Daffy, Spread eagle, Tail grab |
| Trick names | Frontside / Backside, Switch, Rodeo, Misty, Cork | Left / Right, Switch, Flatspin, Misty, Cork |

## Controls

| Input | On snow | In the air |
| --- | --- | --- |
| A / D or ← / → | Carve | Spin |
| W or ↑ | Tuck | Frontflip |
| S or ↓ | Brake | Backflip |
| Space | Jump | |
| Q / E | | Cork left / right |
| J K L U I O (or 1 to 6) | | Grabs |

**M** switch ride, **R** restart, **P** or **Esc** pause, **C** look back, **N** sound, **H** hide HUD.

**Touch or mouse:** drag sideways to carve or spin, swipe up or tap to jump, drag up or down in the air to flip. Touch screens also get Tuck, Grab and Jump buttons.

## Tricks

- Spins, flips, corks, grabs and grinds combine into one named trick. New tricks raise the combo multiplier (up to ×10); repeats are worth less.
- Stomp a clean landing after big air for a speed boost.
- On a rail or log, steer to stay balanced.
- Land sideways or half way through a flip and you ragdoll. The run continues, but the combo is gone.

## Hazards

- **Avalanche:** a wall of snow chases you from behind. Tuck to outrun it, or land big airs to gain ground.
- **Snowmobiles:** they cross the run, climb towards you or race beside you. Dodge them, or jump over for a bonus.
- **Bigfoot:** he comes out of the pines and he is hungry. Outrun him, juke him or fly over him.

## The mountain

Powder Bowl, Pine Glades, Backcountry Lifts, Broken Cliffs and Ice Chute, shuffled forever. Each has its own terrain, trees, rocks and features.

## URL options

| Option | Effect |
| --- | --- |
| `?demo` | Autopilot rides on its own |
| `?mode=ski` | Start on skis (`snowboard` is the default) |
| `?zone=bowl` | Start in a zone: `bowl`, `glade`, `lifts`, `cliffs`, `chute` |
| `?force=avalanche` | Send only one hazard, often: `avalanche`, `snowmobile`, `bigfoot` |
| `?seed=42` | A different mountain |
| `?quality=0.5` | Lower the rendering quality |

Combine them: `?demo&mode=ski&zone=cliffs`.

## Code

- `src/main.js`: game loop, events, snow effects
- `src/world.js`, `src/terrain.js`: the mountain as functions of position, and its meshes
- `src/rider.js`, `src/body.js`, `src/ragdoll.js`: physics, animated rider, crashes
- `src/hazards.js`, `src/avalanche.js`, `src/sled.js`, `src/yeti.js`: things that chase you
- `src/renderer.js`, `src/shaders/`: WebGL2 renderer
- `src/audio.js`: synthesised sound
- `src/autopilot.js`: the demo rider
