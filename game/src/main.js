// Emberfall Tactics — entry point: canvas setup, input (mouse / touch / keyboard),
// the turn-flow state machine and combat animation. Rules live in engine.js,
// drawing in render.js, sound in audio.js.

import {
  attackTiles, bankRoster, beginEnemyPhase, checkEnd, finishEnemyPhase, forecast,
  inRange, key, loadMap, living, log, moveRange, newGame, nextEnemyAction,
  resolveAttack, resolveHeal, targetsFrom, unitAt,
} from './engine.js';
import { BOARD, VH, VW, buttons, draw, tileCX, tileCY } from './render.js';
import { CLASSES } from './data.js';
import { baseUi, stageShot } from './shots.js';
import { isMuted, setMuted, sfx } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);

let state;
let ui;
let busy = 0; // >0 while an animation / enemy phase is running: input is locked
let pendingMove = null; // {unit, path} to walk before a forecast action resolves
let lastMove = null; // {unitId, fromX, fromY} for Undo
let view = { scale: 1, ox: 0, oy: 0 };

if (params.get('shot')) {
  ({ state, ui } = stageShot(params.get('shot')));
} else {
  state = newGame({ seed: Number(params.get('seed')) || 20261214 });
  ui = baseUi();
  ui.screen = 'title';
}

// ---------------- animation helpers ----------------

const tweens = [];
function tween(dur, fn) {
  return new Promise((resolve) => tweens.push({ t: 0, dur, fn, resolve }));
}
const wait = (dur) => tween(dur, () => {});
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

function burst(cx, cy, colors, n = 22, speed = 130) {
  for (let i = 0; i < n; i++) {
    const ang = Math.random() * Math.PI * 2;
    const v = speed * (0.35 + Math.random() * 0.85);
    ui.particles.push({
      x: cx, y: cy, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v - 40,
      r: 1.8 + Math.random() * 3.2, color: colors[i % colors.length], t: 0, life: 0.55 + Math.random() * 0.4,
    });
  }
}

function floater(text, x, y, color, size = 24) {
  ui.floaters.push({ text, x, y, color, size, t: 0, life: 1.25 });
}

async function animatePath(unit, path) {
  if (!path || path.length < 2) return;
  const steps = path.length - 1;
  await tween(Math.max(0.18, steps * 0.13), (t) => {
    const pos = easeInOut(t) * steps;
    const i = Math.min(steps - 1, Math.floor(pos));
    const frac = pos - i;
    const a = path[i];
    const b = path[i + 1];
    unit.px = tileCX(a.x) + (tileCX(b.x) - tileCX(a.x)) * frac;
    unit.py = tileCY(a.y) + (tileCY(b.y) - tileCY(a.y)) * frac - Math.sin(frac * Math.PI) * 5;
  });
  unit.px = undefined;
  unit.py = undefined;
}

async function animateEvents(events) {
  for (const ev of events) {
    const att = state.units.find((u) => u.id === ev.attId);
    const def = state.units.find((u) => u.id === ev.defId);
    if (ev.type === 'strike' && att && def) {
      const ax = tileCX(att.x), ay = tileCY(att.y);
      const dx = tileCX(def.x), dy = tileCY(def.y);
      if (ev.ranged) {
        sfx[ev.magic ? 'fire' : 'bow']();
        const proj = {
          kind: ev.magic ? (att.cls === 'darkmage' ? 'hex' : 'fire') : 'arrow',
          t: 0, arc: ev.magic ? 34 : 22, x1: ax + 14, y1: ay - 24, x2: dx, y2: dy - 10,
        };
        ui.projectiles.push(proj);
        await tween(0.34, (t) => { proj.t = t; });
        ui.projectiles = ui.projectiles.filter((p) => p !== proj);
      } else {
        sfx.sword();
        const len = Math.hypot(dx - ax, dy - ay) || 1;
        ui.lunge = { unitId: att.id, dx: ((dx - ax) / len) * 22, dy: ((dy - ay) / len) * 14, t: 0 };
        await tween(0.3, (t) => { if (ui.lunge) ui.lunge.t = t; });
        ui.lunge = null;
      }
      if (ev.hit) {
        ui.flashIds.add(def.id);
        burst(dx, dy - 12, ev.magic ? ['#ff8a3c', '#ffd76a', '#e0643c'] : ['#ffe9b8', '#e8b34b', '#fff'], ev.crit ? 34 : 20);
        floater(ev.crit ? `${ev.dmg} CRIT!` : `${ev.dmg}`, dx, dy - 54,
          ev.crit ? '#ffd76a' : def.side === 'player' ? '#ff9a8a' : '#ffffff', ev.crit ? 32 : 25);
        if (ev.backstab) floater('BACKSTAB!', dx, dy - 84, '#c9a8ff', 19);
        if (ev.absorbed) floater(`🛡 ${ev.absorbed}`, dx + 30, dy - 34, '#7fc4e8', 16);
        ui.shake = ev.crit ? 9 : 4;
        sfx[ev.crit ? 'crit' : 'hit']();
      } else {
        floater('MISS', dx, dy - 54, '#b8c4d4', 21);
        sfx.miss();
      }
      ui.hpOverride.set(def.id, ev.hpAfter);
      await wait(0.34);
      ui.flashIds.delete(def.id);
    } else if (ev.type === 'splash' && def) {
      burst(tileCX(def.x), tileCY(def.y) - 10, ['#ffab7a', '#ffd76a'], 14, 90);
      floater(`SPLASH ${ev.dmg}`, tileCX(def.x), tileCY(def.y) - 50, '#ffab7a', 18);
      ui.hpOverride.set(def.id, ev.hpAfter);
      await wait(0.26);
    } else if (ev.type === 'heal' && def) {
      sfx.heal();
      burst(tileCX(def.x), tileCY(def.y) - 16, ['#7fe8a8', '#d8ffe8', '#c9a227'], 20, 70);
      floater(`+${ev.dmg} HP`, tileCX(def.x), tileCY(def.y) - 54, '#7fe8a8', 23);
      ui.hpOverride.set(def.id, ev.hpAfter);
      await wait(0.4);
    } else if (ev.type === 'poisonTick' && def) {
      floater(`☠ ${ev.dmg}`, tileCX(def.x), tileCY(def.y) - 50, '#b8e86a', 20);
      ui.hpOverride.set(def.id, ev.hpAfter);
      await wait(0.3);
    } else if (ev.type === 'status') {
      const u = state.units.find((x) => x.id === ev.unitId);
      if (u) {
        floater(ev.status === 'poison' ? '☠ POISONED' : ev.status === 'stun' ? '💫 STUNNED' : '💫 loses turn',
          tileCX(u.x), tileCY(u.y) - 56, '#ffb03c', 18);
      }
      await wait(0.3);
    } else if (ev.type === 'death') {
      const u = state.units.find((x) => x.id === ev.unitId);
      if (u) {
        sfx.death();
        burst(tileCX(u.x), tileCY(u.y) - 10, ['#d8d2c0', '#8a7f6a', '#5a5040'], 26, 100);
        ui.dying.set(u.id, 0);
        await tween(0.55, (t) => ui.dying.set(u.id, t));
        ui.dying.delete(u.id);
      }
    } else if (ev.type === 'xp') {
      const u = state.units.find((x) => x.id === ev.unitId);
      if (u && u.alive) floater(`+${ev.amount} XP`, tileCX(u.x), tileCY(u.y) - 58, '#9fd8ff', 15);
      await wait(0.18);
    } else if (ev.type === 'levelup') {
      const u = state.units.find((x) => x.id === ev.unitId);
      if (u) {
        sfx.levelup();
        burst(tileCX(u.x), tileCY(u.y) - 20, ['#ffd76a', '#fff2cc', '#e8b34b'], 34, 120);
        const gains = Object.entries(ev.gains)
          .map(([s, n]) => `${s.toUpperCase()}+${n}`).join(' ');
        floater(`LEVEL ${ev.level}!`, tileCX(u.x), tileCY(u.y) - 62, '#ffd76a', 26);
        if (gains) floater(gains, tileCX(u.x), tileCY(u.y) - 36, '#fff2cc', 16);
      }
      await wait(0.55);
    }
  }
}

function showBanner(text, sub = '', life = 1.5) {
  ui.banner = { text, sub, t: 0, life };
  sfx.banner();
}

function syncStatus() {
  const last = state.log[state.log.length - 1];
  if (last && statusEl.textContent !== last) statusEl.textContent = last;
}

// ---------------- selection & actions ----------------

function clearSelection() {
  ui.selectedId = null;
  ui.moveTiles = null;
  ui.attackTiles = null;
  ui.pathPreview = null;
  ui.forecast = null;
  ui.menu = null;
  ui.targeting = null;
  ui.targetIds = null;
  ui.hint = null;
  pendingMove = null;
}

function selectUnit(unit) {
  clearSelection();
  ui.selectedId = unit.id;
  ui.cursor = { x: unit.x, y: unit.y };
  if (unit.side === 'player' && !unit.acted && state.phase === 'player') {
    const range = moveRange(state, unit);
    ui.moveTiles = range;
    ui.attackTiles = attackTiles(state, unit, range);
    const foes = new Set();
    const allies = new Set();
    for (const node of range.values()) {
      for (const t of targetsFrom(state, unit, node.x, node.y)) foes.add(t.id);
      if (CLASSES[unit.cls].healer) {
        for (const t of targetsFrom(state, unit, node.x, node.y, true)) allies.add(t.id);
      }
    }
    ui.targetIds = foes;
    ui.hint = foes.size ? 'Click a foe to preview the fight'
      : allies.size ? 'Click a wounded ally to heal'
      : 'Click a blue tile to move';
    sfx.select();
  }
}

/** Best tile to strike/heal `target` from: cheapest reachable tile in range, cover breaks ties. */
function bestFromTile(unit, target, heal = false) {
  let best = null;
  for (const node of ui.moveTiles.values()) {
    if (!inRange(state, unit, node.x, node.y, target.x, target.y)) continue;
    const score = node.cost * 10 - (node.x === unit.x && node.y === unit.y ? 5 : 0);
    if (!best || score < best.score) best = { node, score };
  }
  void heal;
  return best ? best.node : null;
}

function openForecast(unit, target, fromNode, heal = false) {
  pendingMove = fromNode && (fromNode.x !== unit.x || fromNode.y !== unit.y)
    ? { unit, path: fromNode.path } : null;
  ui.forecast = {
    attId: unit.id, defId: target.id, heal,
    f: heal ? null : forecast(state, unit, target, fromNode ? fromNode.x : unit.x, fromNode ? fromNode.y : unit.y),
  };
  ui.pathPreview = pendingMove ? pendingMove.path : null;
  ui.menu = null;
  ui.targeting = null;
  ui.targetIds = new Set([target.id]);
  ui.hint = heal ? 'Confirm the heal?' : 'Confirm the attack?';
  sfx.select();
}

function openMenu(unit) {
  const options = [];
  const foes = targetsFrom(state, unit, unit.x, unit.y);
  const allies = CLASSES[unit.cls].healer ? targetsFrom(state, unit, unit.x, unit.y, true) : [];
  if (foes.length) options.push({ id: 'attack', label: `⚔ Attack (${foes.length})` });
  if (allies.length) options.push({ id: 'heal', label: `✚ Heal (${allies.length})` });
  options.push({ id: 'wait', label: '⏳ Wait' });
  if (lastMove && lastMove.unitId === unit.id) options.push({ id: 'undo', label: '↩ Undo move' });
  ui.menu = { unitId: unit.id, options };
  ui.moveTiles = null;
  ui.attackTiles = null;
  ui.pathPreview = null;
  ui.targetIds = null;
  ui.hint = 'Choose an action (1–4)';
}

async function moveUnitTo(unit, node) {
  lastMove = { unitId: unit.id, fromX: unit.x, fromY: unit.y };
  ui.canUndo = true;
  const path = node.path;
  unit.x = node.x;
  unit.y = node.y;
  unit.moved = true;
  ui.pathPreview = null;
  busy++;
  sfx.move();
  await animatePath(unit, path);
  busy--;
}

async function afterAction() {
  ui.hpOverride.clear();
  const end = checkEnd(state);
  if (end) return finishMap(end);
  if (state.phase === 'player' && living(state, 'player').every((u) => u.acted)) {
    ui.hint = null;
    await wait(0.35);
    return endTurn();
  }
  const next = living(state, 'player').find((u) => !u.acted);
  if (next) ui.hint = `${next.name} still to act — Tab to jump`;
}

async function confirmForecast() {
  const fc = ui.forecast;
  if (!fc || busy) return;
  const unit = state.units.find((u) => u.id === fc.attId);
  const target = state.units.find((u) => u.id === fc.defId);
  const move = pendingMove;
  clearSelection();
  ui.selectedId = unit.id;
  busy++;
  if (move) {
    lastMove = { unitId: unit.id, fromX: unit.x, fromY: unit.y };
    unit.x = move.path[move.path.length - 1].x;
    unit.y = move.path[move.path.length - 1].y;
    unit.moved = true;
    sfx.move();
    await animatePath(unit, move.path);
  }
  for (const u of state.units) ui.hpOverride.set(u.id, u.hp);
  const events = fc.heal ? resolveHeal(state, unit, target) : resolveAttack(state, unit, target);
  lastMove = null;
  ui.canUndo = false;
  await animateEvents(events);
  busy--;
  clearSelection();
  syncStatus();
  await afterAction();
}

async function undoMove() {
  if (!lastMove || busy) return;
  const unit = state.units.find((u) => u.id === lastMove.unitId);
  if (!unit || unit.acted) return;
  const from = { x: unit.x, y: unit.y };
  unit.x = lastMove.fromX;
  unit.y = lastMove.fromY;
  unit.moved = false;
  lastMove = null;
  ui.canUndo = false;
  busy++;
  sfx.cancel();
  await animatePath(unit, [from, { x: unit.x, y: unit.y }]);
  busy--;
  selectUnit(unit);
}

async function endTurn() {
  if (busy || state.phase !== 'player' || ui.screen !== 'play') return;
  clearSelection();
  lastMove = null;
  ui.canUndo = false;
  busy++;
  showBanner('☠ ENEMY PHASE', state.map.objectiveText, 1.3);
  const upkeep = beginEnemyPhase(state);
  for (const u of state.units) ui.hpOverride.set(u.id, u.hp);
  await wait(0.7);
  await animateEvents(upkeep);
  ui.hpOverride.clear();

  let action;
  while ((action = nextEnemyAction(state)) !== null) {
    if (checkEnd(state) === 'defeat') break;
    if (action.kind === 'telegraph') {
      showBanner('🔥 EMBERFALL MARKED', 'The red tiles burn next enemy phase — move your heroes!', 1.6);
      sfx.emberfall();
      await wait(1.1);
    } else if (action.kind === 'emberfall') {
      showBanner('🔥 EMBERFALL!', '', 1.1);
      sfx.emberfall();
      ui.shake = 13;
      for (const [x, y] of action.tiles) {
        burst(tileCX(x), tileCY(y), ['#ff7a3c', '#ffd76a', '#e04a3c'], 16, 150);
      }
      for (const hit of action.hits) {
        const u = state.units.find((x) => x.id === hit.unitId);
        if (u) {
          floater(`${hit.dmg}`, tileCX(u.x), tileCY(u.y) - 54, '#ff9a6a', 28);
          ui.flashIds.add(u.id);
          ui.hpOverride.set(u.id, hit.hpAfter);
        }
      }
      await wait(0.8);
      ui.flashIds.clear();
      await animateEvents(action.events.filter((e) => e.type === 'death'));
      ui.hpOverride.clear();
    } else {
      const unit = action.unit;
      ui.selectedId = unit.id;
      if (action.path && action.path.length > 1) {
        sfx.move();
        await animatePath(unit, action.path);
      }
      if (action.target && action.target.alive) {
        for (const u of state.units) ui.hpOverride.set(u.id, u.hp);
        const events = action.kind === 'heal'
          ? resolveHeal(state, unit, action.target)
          : resolveAttack(state, unit, action.target);
        await animateEvents(events);
        ui.hpOverride.clear();
      } else {
        await wait(0.16);
      }
      ui.selectedId = null;
    }
    syncStatus();
    if (checkEnd(state)) break;
  }

  busy--;
  const end = checkEnd(state);
  if (end) return finishMap(end);
  const refresh = finishEnemyPhase(state);
  busy++;
  showBanner(`▶ TURN ${state.turn}`, state.map.objectiveText, 1.2);
  for (const u of state.units) ui.hpOverride.set(u.id, u.hp);
  await wait(0.6);
  await animateEvents(refresh);
  ui.hpOverride.clear();
  busy--;
  syncStatus();
  const end2 = checkEnd(state);
  if (end2) return finishMap(end2);
  const first = living(state, 'player').find((u) => !u.acted);
  if (first) selectUnit(first);
}

function finishMap(result) {
  clearSelection();
  if (result === 'victory') {
    bankRoster(state);
    sfx.victory();
    ui.hasNext = state.mode === 'campaign' && state.mapIndex < 2;
    log(state, 'Victory!');
  } else {
    sfx.defeat();
    log(state, 'Defeat…');
  }
  ui.screen = result;
  syncStatus();
}

function startGame(mode) {
  state = newGame({ mode, permadeath: ui.permadeath, seed: (Math.random() * 1e9) | 0 });
  const keepMuted = ui.muted;
  const keepPerma = ui.permadeath;
  ui = baseUi();
  ui.muted = keepMuted;
  ui.permadeath = keepPerma;
  ui.screen = 'play';
  lastMove = null;
  showBanner(state.map.name.split('—')[0].trim(), state.map.objectiveText, 1.8);
  const first = living(state, 'player')[0];
  if (first) selectUnit(first);
  syncStatus();
}

function nextChapter() {
  if (state.mode === 'skirmish' || state.mapIndex >= 2) return startGame(state.mode);
  loadMap(state, state.mapIndex + 1);
  ui.screen = 'play';
  clearSelection();
  lastMove = null;
  ui.canUndo = false;
  showBanner(state.map.name.split('—')[0].trim(), state.map.objectiveText, 1.8);
  const first = living(state, 'player')[0];
  if (first) selectUnit(first);
  syncStatus();
}

function retryChapter() {
  if (state.mode === 'skirmish') return startGame('skirmish');
  loadMap(state, state.mapIndex);
  ui.screen = 'play';
  clearSelection();
  lastMove = null;
  ui.canUndo = false;
  showBanner(state.map.name.split('—')[0].trim(), state.map.objectiveText, 1.6);
  const first = living(state, 'player')[0];
  if (first) selectUnit(first);
  syncStatus();
}

// ---------------- input ----------------

async function clickTile(x, y) {
  if (busy || ui.screen !== 'play' || state.phase !== 'player') return;
  ui.cursor = { x, y };
  const clicked = unitAt(state, x, y);
  const selected = state.units.find((u) => u.id === ui.selectedId);

  if (ui.forecast) {
    const target = state.units.find((u) => u.id === ui.forecast.defId);
    if (target && target.x === x && target.y === y) return confirmForecast();
    const unit = state.units.find((u) => u.id === ui.forecast.attId);
    clearSelection();
    if (unit && !unit.acted) selectUnit(unit);
    sfx.cancel();
    return;
  }
  if (ui.menu) return; // menu buttons / keys only
  if (ui.targeting && selected) {
    const heal = ui.targeting === 'heal';
    const valid = targetsFrom(state, selected, selected.x, selected.y, heal)
      .find((u) => u.x === x && u.y === y);
    if (valid) return openForecast(selected, valid, null, heal);
    ui.targeting = null;
    ui.targetIds = null;
    openMenu(selected);
    return;
  }

  if (selected && selected.side === 'player' && !selected.acted && ui.moveTiles) {
    if (clicked && clicked.side === 'enemy' && ui.targetIds && ui.targetIds.has(clicked.id)) {
      const node = bestFromTile(selected, clicked);
      if (node) return openForecast(selected, clicked, node, false);
    }
    if (clicked && clicked.side === 'player' && clicked.id !== selected.id
        && CLASSES[selected.cls].healer && clicked.hp < clicked.maxHp) {
      const node = bestFromTile(selected, clicked, true);
      if (node) return openForecast(selected, clicked, node, true);
    }
    if (clicked && clicked.side === 'player' && clicked.id !== selected.id && !clicked.acted) {
      return selectUnit(clicked);
    }
    const node = ui.moveTiles.get(key(x, y));
    if (node && (x !== selected.x || y !== selected.y)) {
      clearSelection();
      ui.selectedId = selected.id;
      await moveUnitTo(selected, node);
      if (checkEnd(state)) return finishMap(checkEnd(state));
      openMenu(selected);
      return;
    }
    if (x === selected.x && y === selected.y) {
      lastMove = null;
      ui.canUndo = false;
      clearSelection();
      ui.selectedId = selected.id;
      return openMenu(selected);
    }
  }

  if (clicked) return selectUnit(clicked);
  clearSelection();
}

function handleButton(id) {
  if (id === 'campaign') { sfx.confirm(); return startGame('campaign'); }
  if (id === 'skirmish') { sfx.confirm(); return startGame('skirmish'); }
  if (id === 'permadeath') {
    ui.permadeath = !ui.permadeath;
    sfx.select();
    return;
  }
  if (id === 'help') {
    ui.helpReturn = ui.screen;
    ui.screen = 'help';
    sfx.select();
    return;
  }
  if (id === 'closeHelp') {
    ui.screen = ui.helpReturn || 'title';
    sfx.cancel();
    return;
  }
  if (id === 'next') { sfx.confirm(); return nextChapter(); }
  if (id === 'retry') { sfx.confirm(); return retryChapter(); }
  if (id === 'title') {
    state = newGame({ permadeath: ui.permadeath });
    const keepMuted = ui.muted;
    const keepPerma = ui.permadeath;
    ui = baseUi();
    ui.muted = keepMuted;
    ui.permadeath = keepPerma;
    ui.screen = 'title';
    sfx.cancel();
    return;
  }
  if (busy) return;
  if (id === 'endTurn') return endTurn();
  if (id === 'undo') return undoMove();
  if (id === 'mute') {
    setMuted(!isMuted());
    ui.muted = isMuted();
    return;
  }
  if (id === 'confirmForecast') return confirmForecast();
  if (id === 'cancelForecast') {
    const unit = state.units.find((u) => u.id === ui.forecast?.attId);
    const wasMoved = unit && unit.moved && !pendingMove;
    clearSelection();
    sfx.cancel();
    if (unit && !unit.acted) {
      ui.selectedId = unit.id;
      if (wasMoved) openMenu(unit);
      else selectUnit(unit);
    }
    return;
  }
  if (id.startsWith('menu:')) return menuAction(id.slice(5));
}

async function menuAction(action) {
  const unit = state.units.find((u) => u.id === ui.menu?.unitId);
  if (!unit || busy) return;
  if (action === 'attack' || action === 'heal') {
    ui.menu = null;
    ui.targeting = action;
    ui.targetIds = new Set(targetsFrom(state, unit, unit.x, unit.y, action === 'heal').map((u) => u.id));
    ui.hint = action === 'heal' ? 'Click an ally to heal' : 'Click a foe to strike';
    sfx.select();
    return;
  }
  if (action === 'undo') {
    ui.menu = null;
    return undoMove();
  }
  // wait
  unit.acted = true;
  unit.moved = true;
  lastMove = null;
  ui.canUndo = false;
  clearSelection();
  sfx.confirm();
  await afterAction();
}

function pointerPos(event) {
  const rect = canvas.getBoundingClientRect();
  const px = (event.clientX - rect.left) * (canvas.width / rect.width);
  const py = (event.clientY - rect.top) * (canvas.height / rect.height);
  return { x: (px - view.ox) / view.scale, y: (py - view.oy) / view.scale };
}

canvas.addEventListener('pointermove', (event) => {
  const p = pointerPos(event);
  ui.mouse = p;
  const tx = Math.floor((p.x - BOARD.x) / BOARD.tile);
  const ty = Math.floor((p.y - BOARD.y) / BOARD.tile);
  ui.hover = tx >= 0 && ty >= 0 && tx < 14 && ty < 10 ? { x: tx, y: ty } : null;
  // path preview while a hero is selected
  if (ui.moveTiles && ui.hover && !ui.forecast) {
    const node = ui.moveTiles.get(key(ui.hover.x, ui.hover.y));
    ui.pathPreview = node && node.path.length > 1 ? node.path : null;
  }
});

canvas.addEventListener('pointerdown', (event) => {
  const p = pointerPos(event);
  ui.mouse = p;
  for (const b of buttons(ui)) {
    if (!b.disabled && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
      handleButton(b.id);
      return;
    }
  }
  const tx = Math.floor((p.x - BOARD.x) / BOARD.tile);
  const ty = Math.floor((p.y - BOARD.y) / BOARD.tile);
  if (tx >= 0 && ty >= 0 && tx < 14 && ty < 10) clickTile(tx, ty);
});

window.addEventListener('keydown', (event) => {
  const k = event.key.toLowerCase();
  if (k === 'm') return handleButton('mute');
  if (k === 'h') return handleButton(ui.screen === 'help' ? 'closeHelp' : 'help');
  if (event.key === 'Escape') {
    if (ui.screen === 'help') return handleButton('closeHelp');
    if (ui.forecast) return handleButton('cancelForecast');
    if (ui.targeting) {
      const unit = state.units.find((u) => u.id === ui.selectedId);
      ui.targeting = null;
      ui.targetIds = null;
      if (unit) openMenu(unit);
      return;
    }
    if (ui.menu) return menuAction('undo');
    clearSelection();
    return;
  }
  if (ui.screen === 'title' && (event.key === 'Enter' || event.key === ' ')) return handleButton('campaign');
  if ((ui.screen === 'victory' || ui.screen === 'defeat') && event.key === 'Enter') {
    return handleButton(ui.screen === 'victory' ? 'next' : 'retry');
  }
  if (ui.screen !== 'play' || busy) return;
  if (ui.menu && ['1', '2', '3', '4'].includes(k)) {
    const opt = ui.menu.options[Number(k) - 1];
    if (opt) menuAction(opt.id);
    return;
  }
  if (k === 'e') return endTurn();
  if (k === 'u') return undoMove();
  if (event.key === 'Tab') {
    event.preventDefault();
    const ready = living(state, 'player').filter((u) => !u.acted);
    if (!ready.length) return;
    const idx = ready.findIndex((u) => u.id === ui.selectedId);
    selectUnit(ready[(idx + 1) % ready.length]);
    return;
  }
  const dirs = {
    arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1],
    arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0],
  };
  if (dirs[k]) {
    event.preventDefault();
    const cur = ui.cursor || { x: 0, y: 0 };
    ui.cursor = {
      x: Math.max(0, Math.min(13, cur.x + dirs[k][0])),
      y: Math.max(0, Math.min(9, cur.y + dirs[k][1])),
    };
    ui.hover = ui.cursor;
    if (ui.moveTiles && !ui.forecast) {
      const node = ui.moveTiles.get(key(ui.cursor.x, ui.cursor.y));
      ui.pathPreview = node && node.path.length > 1 ? node.path : null;
    }
    return;
  }
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    if (ui.forecast) return confirmForecast();
    if (ui.cursor) clickTile(ui.cursor.x, ui.cursor.y);
  }
});

// ---------------- main loop ----------------

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  view.scale = Math.min(canvas.width / VW, canvas.height / VH);
  view.ox = (canvas.width - VW * view.scale) / 2;
  view.oy = (canvas.height - VH * view.scale) / 2;
}
window.addEventListener('resize', resize);
resize();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  ui.time += dt;
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    tw.t += dt;
    tw.fn(Math.min(1, tw.t / tw.dur));
    if (tw.t >= tw.dur) {
      tweens.splice(i, 1);
      tw.resolve();
    }
  }
  for (const p of ui.particles) {
    p.t += dt;
    if (p.vx !== undefined) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 260 * dt;
      p.vx *= 0.96;
    }
  }
  ui.particles = ui.particles.filter((p) => p.t < p.life);
  for (const f of ui.floaters) f.t += dt;
  ui.floaters = ui.floaters.filter((f) => f.t < f.life);
  if (ui.banner) {
    ui.banner.t += dt;
    if (ui.banner.t >= ui.banner.life) ui.banner = null;
  }
  if (ui.shake > 0) ui.shake = Math.max(0, ui.shake - dt * 26);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#100c0a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(view.scale, 0, 0, view.scale, view.ox, view.oy);
  draw(ctx, state, ui);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
syncStatus();
