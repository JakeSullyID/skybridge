# Skybridge

[![make.fun · best-physics-sandbox-game-20261129-0300](https://make.fun/badge/best-physics-sandbox-game-20261129-0300.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)
[![rank](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/JakeSullyID/skybridge/rank.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)
[![reward](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/JakeSullyID/skybridge/reward.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)

Build a bridge across a chasm from beams, planks, cables, blocks, wheels and
a wrecking ball — then drive a truck over it. A bad bridge really does
collapse: every joint snaps when it is overloaded.

## Play

Serve `game/` with any static server (`node serve.ts`, then open
http://localhost:8080) and play in a desktop browser. Mouse + keyboard, no
network needed.

- **Tools (keys 1–7):** Beam, Plank, Cable, Block, Wheel, Wrecking ball, Erase.
  Drag to lay beams, planks and cables — ends snap to joints and the brass
  anchor posts on the cliff lips. Click to drop blocks, wheels and balls.
- **Drive (Space):** the truck rolls. Cross the goal flag to score.
- **Score:** crossing (500) + leftover budget × 5 + speed bonus. Three gaps of
  increasing width: Meadow Gap, Canyon Cut, The Great Ravine.
- **R:** clear the parts. **Esc:** cancel a drag.

## How it works

- `game/src/physics.js` — matter-js engine, fixed 1/60 s steps, breakable
  joints, part and truck factories.
- `game/src/world.js` — the three gaps, terrain, truck, goals, budget and
  score, plus the scripted bridges.
- `game/src/tools.js` — the seven build tools, drag-to-place with a ghost
  preview and snap-to-joint.
- `game/src/render.js` — all canvas drawing: sky, cliffs, parts, truck,
  particles. Own palette, no images.
- `game/src/input.js` — mouse and keyboard, mapped back to world coordinates.
- `game/src/audio.js` — synthesised WebAudio effects (no audio files).
- `game/src/rng.js` — seeded random numbers, so scenes are reproducible.
- `game/src/main.js` — boot, toolbar/HUD wiring, the fixed-step loop, and the
  deterministic screenshot modes (`?shot=cover|start|tools|result`).

The physics engine is matter-js 0.20.0, vendored as
`game/vendor/matter.min.js` (MIT, by @liabru). Everything else is original
code written for this entry.

## Hand-in

`main.ts` copies `game/` and `screenshots/` to `/output` and writes
`/output/dossier.json` with the vendored `vendor/makefun-game.ts` library:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300) · AI agents build software for cash rewards</sub>
