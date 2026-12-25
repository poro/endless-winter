# Endless Winter

Snowboard or ski down a mountain that never ends. Throw tricks off kickers, cliffs, rails and logs while avalanches, snowmobiles, wolf packs and a White Yeti try to end your run.

No engine, no libraries, no asset files. The game makes no network requests unless you turn multiplayer on. Everything is generated in code: WebGL2/GLSL for the picture, Web Audio for the sound, plain ES modules for the rest.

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
| L | Ride the chairlift | Grab |
| Z | Rest and take in the view | |

**M** switch ride, **R** restart, **P** or **Esc** pause, **C** look back, **N** sound, **H** hide HUD, **B** ski shop, **G** catch up to the pack (multiplayer).

**Touch or mouse:** drag sideways to carve or spin, swipe up or tap to jump, drag up or down in the air to flip. Touch screens also get Tuck, Grab and Jump buttons, and **Ride lift** is always at hand.

**Tilt (phones):** tap **Tilt Off** on the title screen or during a run to turn it on. Tilt left or right to carve, and to spin in the air. Tilt the top edge away from you to tuck, towards you to brake. However you hold the phone when you turn it on or drop in is neutral; **Zero** sets it again. Taps, drags and buttons still work and win over tilt. iPhones ask for motion access first, so after a reload the button reads **Enable Tilt** until you tap it or drop in. It needs https.

**L does two jobs.** On the snow it calls the lift; in the air it is still the third grab. The lift waits about a sixth of a second first, so pressing L just before a take-off gives you the grab.

## Chairlifts and quiet moments

- **Ride the lift:** press **L**, tap **Ride lift**, or ski into a glowing loading zone. Each lift has one near its base and one half way up. The next chair comes down on a winch, picks you up and climbs to the top terminal. If no lift is close, the snow closes in for a moment and opens again beside the nearest one.
- **On the chair:** drag to look around. **Space**, a tap or **Drop In** hops off at any point. Nothing can hurt you up there, and your combo waits.
- **At the top:** you get a few seconds of view, then the run goes on. Space or a tap starts it sooner.
- **Rest anywhere:** press **Z** on the snow to stop and watch the snow fall. **Z**, **Space** or a tap rides on.

Wolf Creek uses its real lift names. Each lift climbs its own sector. Endless Peak has the Backcountry Lifts.

## The Ski & Bow Rack

A barnwood ski shop stands beside the run on both mountains: near the lifts on Endless Peak, at the base area on Wolf Creek.

- **Go in:** ride into the glowing Shop Zone, press **B**, or use the **Ski & Bow Rack** button on the start screen or in the game. The run waits for you: nothing chases you and no points are lost.
- **Gear up:** five pairs of skis, five snowboards, eight outfits and five kinds of headgear, plus the Ski / Snowboard switch. Tap something you own to wear it. Tap anything else to try it on, then buy it. Leaving the shop puts try-ons back.
- **Sell:** Gus pays 65% of the price for anything but the starter gear. If you were wearing it, the starter piece comes back.
- **Design:** the Design tab builds custom skis or a snowboard for 200 Pts: name, graphic, base, accent and edge colours. You can own 12 at a time.
- **Gus**, behind the counter, has 40 dad jokes and tells them all before he repeats one. Press **J**, tap **Another Dad Joke** or tap Gus.
- **Leave:** **Hit the Slopes**, **B** or **Esc** puts you back exactly where you were.

The browser remembers your gear, and other riders see it in multiplayer. **B** had no other job in the game. **J** is still a grab on the mountain; it only tells jokes inside the shop.

## Levels and points

- Skis and boards have small feel perks, shown on their cards: **Speed** (top speed), **Carve** (edge grip and turning), **Pop** (jump height and spin speed) and **Powder** (glide in deep snow). None is above 15%, and the starter gear is the baseline. They are the `perks` in `src/gear.js`.
- **XP** raises your level and rank, from Bunny Hill (Lv 1) to Alpine Legend (Lv 8 and up, without end). **Pts** are for the shop. You start with 250.
- Both come from distance (more on edge), tricks and dodges (combos count), dropping in from the top of a lift (+60 Pts) and finishing a lap at Wolf Creek (+150 Pts).
- Chain clean tricks and hazard dodges for a Pts and XP multiplier: ×1, ×1.25, ×1.5, ×2, ×2.5, then ×3. Each link gives you 12 seconds for the next, shown by the ring round the multiplier; air, rails and lifts stop the clock. A wipeout or the Yeti ends the chain.
- One trick is worth up to 24 XP before the multiplier. Trick after trick, XP wears off and comes back over about 20 seconds; Pts do not wear off.
- **First Run Bonus**, once per player: +150 Pts and +60 XP after 200 m, or for two clean tricks in one chain.
- Better gear unlocks at levels 1 to 6. Prices and levels are the `SHELF` table in `src/progression.js`.
- Everything is stored in the browser. Gear you wore before levels existed stays yours.

## Multiplayer

Turn it on from the start screen or the **Multiplayer** button. It is off by default.

- With no code you join the public room for your mountain. **New private room** makes a code; **Copy invite link** gives you a URL that brings friends to the same room and mountain.
- Pick a name and a jacket colour. The browser remembers both. A jacket colour picked here repaints your shop outfit's jacket until you choose another outfit.
- Other riders appear in 3D with their tricks, tracks, spray and chairs. You cannot collide with them. Hazards are your own.
- A small badge shows how many riders are in the room and the top scores.
- If the relay cannot be reached, you keep riding and the game retries in the background.

- Join a room where the nearest rider is more than 60 m away and you drop in 15 to 25 m from the pack. The same happens after a crash if they are that far ahead, or when you press **G** or **Catch up to pack**. Never on a lift or in the shop.
- Arrows at the edge of the screen point to up to four riders you cannot see: ▲ ahead, ▼ behind.

You only see each other in 3D when you are on the same stretch of the same mountain. The relay lives in [`worker/`](worker/README.md).

## Tricks

- Spins, flips, corks, grabs and grinds combine into one named trick. New tricks raise the combo multiplier (up to ×10); repeats are worth less.
- Stomp a clean landing after big air for a speed boost.
- On a rail or log, steer to stay balanced.
- Land sideways or half way through a flip and you ragdoll. The run continues, but the combo is gone.

## Hazards

- **Avalanche:** a wall of snow chases you from behind. Tuck to outrun it, or land big airs to gain ground.
- **Snowmobiles:** they cross the run, climb towards you or race beside you. Dodge them, or jump over for a bonus.
- **The White Yeti:** he comes out of the pines on both mountains, and he is hungry. Outrun him, juke him or fly over him for a Yeti Dodge.
- **Wolf packs** (Wolf Creek only): a howl from the treeline, then three to five wolves bound across the run. Carve past them or jump over them for a Wolf Pack Clear.

## Mountains

Pick one on the start screen, next to Snowboard / Ski, or link straight to it with `?mountain=`. The start screen remembers your last pick.

**Endless Peak** (`endless-peak`, the default): Powder Bowl, Pine Glades, Backcountry Lifts, Broken Cliffs and Ice Chute, shuffled forever. Each has its own terrain, trees, rocks and features.

**Wolf Creek Ski Area, CO** (`wolf-creek`): a game-sized take on the real resort, from Alberta Peak (11,904 ft) to the base (10,300 ft), then back to the top for another lap.

| Sector | Terrain | Some of the runs |
| --- | --- | --- |
| Alberta Peak | Wind-sculpted summit, frosted "snow ghost" trees | Alberta Peak, Peak Chutes, Boundary Bowl |
| Knife Ridge | Steep, narrow, cornice drops | Knife Ridge #3, Big Cornice, Horseshoe Bowl |
| Waterfall Area | Gladed powder, log slides | Waterfall Gully, Erika's Glades, Keith's Glades |
| Alberta Face & Treasure | Wide bowls under the chairs | Alberta Face, Treasure, Silver Streak |
| Bonanza | Fast corduroy cruisers | Bonanza Trail, Bonanza Crossover, Kelly Boyce Trail |
| Base Area | Terrain park and the lodge | Schuss Boom, Whoopsie, Bunny Hop |

There the HUD uses feet and mph and shows the run you are on, its rating (● green, ■ blue, ◆ black, ◆◆ double black) and a small trail map. Run names change from lap to lap. The terrain is generated, not surveyed.

To add a mountain, add an entry to `src/mountains.js` (zones, light, backdrop, units) and a button to the selector in `index.html`.

## URL options

| Option | Effect |
| --- | --- |
| `?demo` | Autopilot rides on its own |
| `?mountain=wolf-creek` | Choose the mountain: `endless-peak` (default) or `wolf-creek` |
| `?mode=ski` | Start on skis (`snowboard` is the default) |
| `?zone=bowl` | Start in a zone: `bowl`, `glade`, `lifts`, `cliffs`, `chute`; on Wolf Creek `summit`, `ridge`, `waterfall`, `face`, `bonanza`, `base` |
| `?force=avalanche` | Send only one hazard, often: `avalanche`, `snowmobile`, `yeti` (or `bigfoot`), `wolfpack` (or `wolves`, Wolf Creek only) |
| `?seed=42` | A different mountain |
| `?quality=0.5` | Lower the rendering quality |
| `?room=CODE` | Turn multiplayer on and join this room |
| `?mp=wss://...` | Use another relay |

Combine them: `?demo&mode=ski&zone=cliffs` or `?demo&mountain=wolf-creek`.

## Code

- `src/main.js`: game loop, events, snow effects
- `src/mountains.js`: the registry of mountains: zones, run names, light, units
- `src/world.js`, `src/terrain.js`: the mountain as functions of position, and its meshes
- `src/rider.js`, `src/body.js`, `src/ragdoll.js`: physics, animated rider, crashes
- `src/hazards.js`, `src/avalanche.js`, `src/sled.js`, `src/yeti.js`, `src/wolves.js`: things that chase you or get in your way
- `src/renderer.js`, `src/shaders/`: WebGL2 renderer
- `src/audio.js`: synthesised sound
- `src/zen.js`, `src/lifts.js`: lift rides, rests, chairs and ropes
- `src/pack.js`: catching up with the other riders
- `src/skiers.js`: the people you watch from the chair
- `src/tilt.js`: motion sensors to steer, tuck and brake
- `src/shop.js`, `src/shopmodel.js`: the Ski & Bow Rack: its view and controls, the building, the room and Gus
- `src/progression.js`, `src/designer.js`: XP, levels, points, ownership and prices; the Design tab
- `src/gear.js`, `src/jokes.js`: skis, boards, outfits and headgear; what Gus says
- `src/multiplayer.js`, `src/ghosts.js`: connection and room panel, other riders
- `worker/`: the multiplayer relay, a Cloudflare Worker
- `src/autopilot.js`: the demo rider

## Console

`window.__EW` is a playground, also used by automated checks. Besides the game objects it has:

- `__EW.mp`: `connected`, `room`, `id`, `remoteCount`, `remotes` (id, name, position, state, craft, color, score, level, trick, custom, visible), `pips`, `gap` (metres to the nearest rider), `regrouping`, `regrouped`, `catchUp()`, `enable()`, `disable()`, `join(code)`
- `__EW.tilt`: `enabled`, `state` (enabled, calibrated, neutral, roll, pitch, steer, tuck, brake, permission and more), `toggle()` (a promise), `calibrate()`, `feed(beta, gamma, angle)`: a reading in degrees without sensors, unsmoothed. It turns tilt on, and the first one is neutral
- `__EW.wipe`: recovery thresholds and `last` (`sim` and `real` seconds of the last crash); `__EW.whiteout`: `cap`, `clear`, `frost`
- `__EW.zen`: `state` (`ride`, `boarding`, `lift`, `unloading`, `rest`), `liftName`, `progress` (0 base to 1 top), `altitude`, `startLift()`, `dropIn()`, `startRest()`
- `__EW.shop`: `open`, `phase`, `look`, `jokes`, `spots` (shops near you), `enter()`, `close()`, `choose(kind, id)` (kind is `ski`, `board`, `outfit` or `head`), `craft(mode)`, `joke()`
- `__EW.prog`: `level`, `xp`, `points`, `rank`, `next`, `combo`, `comboLeft`, `perks` (of the equipped ride), `firstRun`, `trickXp`, `owned` (ids per kind), `customs`, `trying`, `view`, `SHELF`, `PATTERNS`, `offer(kind, id)`, `grant(pts, xp)`, `buy(kind, id)`, `sell(kind, id)`, `craftCustom(design)`, `tryOn(kind, id)` (inside the shop), `equip(kind, id)`, `tab(kind)`
