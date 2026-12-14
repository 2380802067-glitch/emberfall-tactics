# Emberfall Tactics

[![make.fun bounty](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/2380802067-glitch/emberfall-tactics/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/2380802067-glitch/emberfall-tactics/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)

Five heroes. Three battlefields. One Ember Tyrant.

**Emberfall Tactics** is a complete turn-based tactics game in the Fire Emblem /
Into the Breach tradition, drawn entirely with canvas code — no images, no libraries,
no network. Lead Ser Branna's squad through a forest ambush, a river crossing and a
castle assault on Malachar, the Ember Tyrant, whose telegraphed 3×3 **Emberfall**
will incinerate any hero foolish enough to stay in the red.

## How to play

- **Select a hero** — blue tiles are movement (terrain costs apply), red tiles are
  everywhere they can strike after moving. Click a tile to move, or click a foe in
  reach to see the **damage forecast** (damage, hit %, crit %, counterattack) before
  you commit. After moving, an action menu offers Attack / Heal / Wait / Undo.
- **Terrain matters** — forest +2 DEF and +20 avoid, hills extend archer range and
  aim, forts heal 6 HP a turn, rivers are impassable except at bridges.
- **Objectives** — rout the ambush, seize the gate (or rout the cult), then defeat
  Malachar. A skirmish mode asks you to survive 8 turns on a generated battlefield.
- **Keys** — arrows/WASD move the cursor, Enter confirms, Esc cancels, Tab jumps to
  the next hero, `U` undoes a move, `E` ends the turn, `H` help, `M` mute.
  Mouse and touch work throughout.

## The squad

| Hero | Class | Signature |
|---|---|---|
| Ser Branna | Knight | Armoured wall; refreshes a 6 HP Aegis shield each phase |
| Wren | Archer | Longbow strikes from 2–3 tiles (4 from a hill) |
| Cinder | Mage | Fire magic splashes half damage to adjacent foes |
| Sister Lio | Cleric | Heals 14+ HP, grants a shield, cures poison |
| Vex | Rogue | **Backstab**: +4 damage and +35 crit when an ally stands opposite the target |

Enemies include brigands, ember wolves, skeletons, cult bowmen, poison-casting dark
mages, stunning orc brutes, healing cultists — and Malachar. Their AI pathfinds over
terrain costs, focuses wounded and backline targets, weighs counterattacks, and
healers keep their distance.

## Features

- 3-chapter campaign with carry-over XP, levels and stat growths, plus a
  procedurally generated skirmish (survive 8 turns or rout)
- Damage forecasts, double strikes for speed, crits, counterattacks, flanking
- Status effects: poison, stun, shields; permadeath toggle (fallen stay fallen)
- Boss telegraphs, turn counter with par ratings (★), undo move, battle log
- Animated movement paths, lunges, projectiles, particles, floating combat numbers,
  screen shake, phase banners — and fully synthesized WebAudio sound effects
- Title, help, victory and defeat screens; keyboard, mouse and touch controls
- Zero dependencies: plain ES modules under `game/`, playable offline from any
  static server

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

Hand-in (copies `game/` + `screenshots/` to `/output` and writes `dossier.json`):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Screenshot scenes are staged by the game's own code: `?shot=title|forecast|combat|boss`.

## Layout

- `game/index.html` — page shell
- `game/src/data.js` — terrain, classes, campaign maps
- `game/src/engine.js` — rules: movement, combat, status, XP, enemy AI
- `game/src/render.js` — all canvas drawing (terrain, unit figures, UI)
- `game/src/main.js` — input, turn flow, animation
- `game/src/audio.js` — synthesized sound effects
- `game/src/shots.js` — screenshot scene staging
- `main.ts` / `serve.ts` / `vendor/makefun-game.ts` — make.fun hand-in and dev server

MIT licensed. All names, art, maps and sounds are original.
