[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/atu098/flight-game-dec19/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/atu098/flight-game-dec19/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

# Skylark Courier — Ring Run over Gullwater Bay

You are the mail pilot for a small island in a bright bay: a harbour town,
a lighthouse, pine forests, wind turbines, a mountain lake and snow-capped
peaks in the north-west. Take off from the south strip, thread **ten glowing
gates** around the island before the clock and the fuel run out, then put
the aeroplane back on the runway to finish the delivery.

![Banking toward gate 3 over the island](screenshots/1-flight.jpg)

## How it plays

- **Take off** from runway 36, climb over the bay and follow the gold gate
  marker. Gates must be threaded in order; each one adds **12 seconds**,
  and dead-centre passes pay an accuracy bonus on top of the combo
  multiplier.
- **Mind the aeroplane.** Throttle, drag, gravity and bank all behave:
  steep turns bleed speed, slow flight below ~95 km/h stalls, and the
  terrain, stall, low-fuel and low-time warnings are not decorative.
- **Come home.** After the last gate — which lines up with the runway —
  land gently on the strip for the landing, time and fuel bonuses. Land
  early and you still score; crash or ditch and the run ends there.
- A full glass-cockpit HUD: compass tape, airspeed and altitude tapes,
  attitude indicator, fuel and throttle gauges, moving map, and a gate
  marker that clamps to the screen edge with a turn arrow.
- Engine, chimes, warnings and the crash are synthesized with WebAudio —
  no audio files, no images, no fonts, no network requests. The whole
  island is one seeded heightfield rendered as a flat-shaded low-poly mesh
  by a small software 3D pipeline on Canvas 2D.

## Controls

| Input | Action |
|---|---|
| ↑ / W · ↓ / S | Pull up · push down |
| ← → · A / D | Bank left · right (banking turns you) |
| Shift / Ctrl (or R / F) | Throttle up · down |
| Mouse move + wheel | Steer · throttle |
| B or Space | Brakes |
| P · H · M · R | Pause · help · mute · restart |
| Enter | Take off / fly again |

## Run it

Static files, no build step. Either open `game/index.html` in a desktop
browser, or serve it locally:

```sh
node serve.ts          # http://127.0.0.1:8124/
```

`node main.ts` is the make.fun packager: it copies `game/` and
`screenshots/` to `/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes
`dossier.json` via the vendored `vendor/makefun-game.ts`.

## Screenshot staging

The screenshots are real renders of the game, staged deterministically
with URL parameters (fixed seed, frozen clock):

- `?shot=flight&seed=20261219` — banking toward gate 3, peaks and lake ahead
- `?shot=runway&seed=20261219` — final approach through gate 10 to the strip
- `?shot=title&seed=20261219` — title screen over the bay
- `?shot=end&seed=20261219` — delivery-complete results

`shots.json` lists the same captures. Change `seed` and the island,
town, forest and clouds rebuild themselves from the new seed.

## Layout

- `game/src/world.js` — seeded heightfield island, town, forest, gate course
- `game/src/aircraft.js` — flight model and touchdown judging
- `game/src/render.js` — software 3D pipeline, scenery, aeroplane sprite
- `game/src/hud.js` — instruments, tapes, attitude, map, gate marker
- `game/src/input.js` — keyboard and mouse controls
- `game/src/audio.js` — synthesized engine and effects
- `game/src/main.js` — game flow, scoring, screens, staging
- `game/src/rng.js` — deterministic randomness and value noise

MIT licensed. An original game: island, aeroplane, art and sounds are all
generated in code for this entry.
