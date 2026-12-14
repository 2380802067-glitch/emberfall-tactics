// Emberfall Tactics — screenshot scenes behind ?shot=title|forecast|combat|boss.
// Each scene builds a real game state through the engine (real maps, movement ranges,
// forecasts and telegraphs) and freezes one representative frame, so a screenshot is
// exactly what playing the game looks like. The Node screenshot renderer and the
// browser (?shot=...) share this staging.

import { attackTiles, forecast, loadMap, moveRange, newGame } from './engine.js';
import { tileCX, tileCY } from './render.js';

export function baseUi() {
  return {
    screen: 'play', time: 2.4, mouse: null, hover: null, cursor: null,
    selectedId: null, moveTiles: null, attackTiles: null, pathPreview: null,
    forecast: null, menu: null, targeting: null, targetIds: null,
    banner: null, particles: [], floaters: [], projectiles: [],
    shake: 0, flashIds: new Set(), hpOverride: new Map(), dying: new Map(),
    lunge: null, caption: null, permadeath: false, muted: false,
    canUndo: false, hint: null, hasNext: false, helpReturn: 'title',
  };
}

const byCls = (state, cls, side) => state.units.find((u) => u.cls === cls && (!side || u.side === side));
const place = (u, x, y, hp) => { u.x = x; u.y = y; if (hp !== undefined) u.hp = hp; };

function burst(ui, cx, cy, colors, n = 26, spread = 46) {
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2 + (i % 5) * 0.37;
    const dist = 8 + ((i * 29) % spread);
    ui.particles.push({
      x: cx + Math.cos(ang) * dist, y: cy + Math.sin(ang) * dist * 0.8,
      r: 2 + (i % 4), color: colors[i % colors.length], t: 0.12, life: 0.9,
    });
  }
}

/** Stage a named scene; returns {state, ui} ready for render.draw. */
export function stageShot(name) {
  const state = newGame({ mode: 'campaign', seed: 20261214 });
  const ui = baseUi();

  if (name === 'forecast') {
    loadMap(state, 1); // Chapter II — river crossing
    state.turn = 3;
    const archer = byCls(state, 'archer', 'player');
    const knight = byCls(state, 'knight', 'player');
    const rogue = byCls(state, 'rogue', 'player');
    const bowman = byCls(state, 'bowman', 'enemy');
    const brigand = byCls(state, 'brigand', 'enemy');
    place(knight, 5, 4, 29);
    knight.shield = 4;
    place(rogue, 4, 6, 24);
    rogue.acted = true;
    brigand.hp = 19;
    place(bowman, 8, 3); // in longbow reach from the hill
    archer.level = 2;
    const range = moveRange(state, archer);
    ui.selectedId = archer.id;
    ui.moveTiles = range;
    ui.attackTiles = attackTiles(state, archer, range);
    ui.pathPreview = range.get('4,3').path; // onto the hill: +1 range
    ui.hover = { x: bowman.x, y: bowman.y };
    ui.cursor = { x: bowman.x, y: bowman.y };
    ui.forecast = { attId: archer.id, defId: bowman.id, f: forecast(state, archer, bowman, 4, 3) };
    ui.targetIds = new Set([bowman.id]);
    ui.hint = 'Confirm the shot?';
    ui.caption = 'Blue = movement · Red = attack reach · Forecast before you commit';
    return { state, ui };
  }

  if (name === 'combat') {
    const mage = byCls(state, 'mage', 'player');
    const knight = byCls(state, 'knight', 'player');
    const rogue = byCls(state, 'rogue', 'player');
    const cleric = byCls(state, 'cleric', 'player');
    const brigands = state.units.filter((u) => u.cls === 'brigand');
    const wolves = state.units.filter((u) => u.cls === 'wolf');
    place(mage, 6, 4, 21);
    place(knight, 7, 5, 31);
    knight.shield = 6;
    place(rogue, 7, 3, 26);
    place(cleric, 5, 6, 25);
    place(brigands[0], 8, 4, 12);
    place(wolves[0], 8, 5, 9);
    state.turn = 4;
    ui.selectedId = mage.id;
    ui.lunge = { unitId: mage.id, dx: 16, dy: -4, t: 0.45 };
    ui.projectiles = [{
      kind: 'fire', t: 0.62, arc: 30,
      x1: tileCX(6) + 18, y1: tileCY(4) - 26, x2: tileCX(8), y2: tileCY(4) - 12,
    }];
    burst(ui, tileCX(8), tileCY(4) - 10, ['#ff8a3c', '#ffd76a', '#e0643c', '#fff2cc'], 30, 52);
    burst(ui, tileCX(8), tileCY(5) - 8, ['#ffab7a', '#ffd76a'], 12, 30);
    ui.flashIds = new Set([brigands[0].id]);
    ui.hpOverride = new Map([[brigands[0].id, 12], [wolves[0].id, 9]]);
    ui.floaters = [
      { text: '17', x: tileCX(8), y: tileCY(4) - 52, color: '#ffd76a', size: 34, t: 0.18, life: 1.4 },
      { text: 'SPLASH 8', x: tileCX(8), y: tileCY(5) - 46, color: '#ffab7a', size: 19, t: 0.3, life: 1.4 },
      { text: '+18 XP', x: tileCX(6), y: tileCY(4) - 56, color: '#9fd8ff', size: 16, t: 0.42, life: 1.4 },
    ];
    ui.shake = 5;
    ui.caption = 'Mage fire splashes · crits, particles, XP and screen shake';
    return { state, ui };
  }

  if (name === 'boss') {
    loadMap(state, 2); // Chapter III — Malachar
    state.turn = 4;
    const knight = byCls(state, 'knight', 'player');
    const rogue = byCls(state, 'rogue', 'player');
    const mage = byCls(state, 'mage', 'player');
    const cleric = byCls(state, 'cleric', 'player');
    const archer = byCls(state, 'archer', 'player');
    const boss = byCls(state, 'boss', 'enemy');
    place(knight, 6, 4, 30); knight.level = 4; knight.shield = 6;
    place(rogue, 6, 5, 24); rogue.level = 4;
    place(mage, 5, 4, 19); mage.level = 4;
    place(cleric, 5, 6, 23); cleric.level = 3;
    place(archer, 4, 3, 22); archer.level = 4;
    boss.hp = 41;
    const tiles = [];
    for (let x = 5; x <= 7; x++) for (let y = 4; y <= 6; y++) tiles.push([x, y]);
    state.telegraph = { tiles, dmg: 12, fire: true };
    ui.selectedId = boss.id;
    ui.hover = { x: boss.x, y: boss.y };
    ui.cursor = { x: knight.x, y: knight.y };
    ui.hint = 'Get out of the red!';
    ui.caption = 'Malachar telegraphs Emberfall — 12 damage next phase. Move!';
    return { state, ui };
  }

  // title (default): Chapter I map behind the title, hero lineup in front.
  ui.screen = 'title';
  ui.caption = 'Emberfall Tactics — 3-chapter campaign + skirmish';
  return { state, ui };
}
