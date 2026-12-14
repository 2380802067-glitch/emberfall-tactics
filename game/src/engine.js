// Emberfall Tactics — rules engine. Pure logic, no DOM: movement (Dijkstra over terrain
// costs), combat forecasts and resolution, status effects, XP/levels, the enemy AI and
// win/lose checks. main.js drives it and render.js draws the state it produces.

import { CLASSES, COLS, HEROES, MAPS, ROWS, TERRAIN } from './data.js';

export const key = (x, y) => x + ',' + y;
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);

/** Deterministic RNG (mulberry32) so screenshot scenes and replays are stable. */
export function makeRng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let nextId = 1;
function makeUnit(cls, name, side, x, y, level, bonus = {}) {
  const c = CLASSES[cls];
  const u = {
    id: nextId++, cls, name, side, x, y, level: level || 1, xp: 0,
    maxHp: c.hp + (bonus.hp || 0), atk: c.atk + (bonus.atk || 0),
    def: c.def + (bonus.def || 0), res: c.res + (bonus.res || 0),
    spd: c.spd + (bonus.spd || 0), mov: c.mov,
    acted: false, moved: false, alive: true,
    poison: 0, stunned: false, shield: 0, heroIndex: -1,
  };
  u.hp = u.maxHp;
  return u;
}

export function newGame({ mode = 'campaign', permadeath = false, seed = 20261214 } = {}) {
  const state = {
    mode, permadeath, seed, rng: makeRng(seed),
    mapIndex: 0, map: null, tiles: [], units: [],
    turn: 1, phase: 'player', telegraph: null, log: [],
    roster: HEROES.map((h) => ({ cls: h.cls, name: h.name, level: 1, xp: 0, alive: true, bonus: {} })),
    stats: { kills: 0, falls: 0, heals: 0 },
    surviveTurns: mode === 'skirmish' ? 8 : 0,
    over: null,
  };
  if (mode === 'skirmish') loadSkirmish(state);
  else loadMap(state, 0);
  return state;
}

function spawnHeroes(state, spawns) {
  spawns.forEach(([heroIndex, x, y]) => {
    const r = state.roster[heroIndex];
    if (!r.alive && state.permadeath) return;
    const u = makeUnit(r.cls, r.name, 'player', x, y, r.level, r.bonus);
    u.xp = r.xp;
    u.heroIndex = heroIndex;
    if (u.cls === 'knight') u.shield = 6;
    state.units.push(u);
  });
}

export function loadMap(state, index) {
  const map = MAPS[index];
  state.mapIndex = index;
  state.map = map;
  state.tiles = map.tiles;
  state.units = [];
  state.turn = 1;
  state.phase = 'player';
  state.telegraph = null;
  state.over = null;
  state.log = [];
  spawnHeroes(state, map.heroes);
  // Enemies toughen a little each chapter so levelled heroes still sweat.
  const scale = { hp: index * 2, atk: 0, def: 0 };
  for (const [cls, x, y] of map.enemies) {
    const c = CLASSES[cls];
    const u = makeUnit(cls, c.name, 'enemy', x, y, 1 + index * 2, c.boss ? {} : scale);
    state.units.push(u);
  }
  log(state, map.name);
  log(state, map.objectiveText);
}

function loadSkirmish(state) {
  const rng = state.rng;
  const bag = ['.', '.', '.', '.', '.', 'F', 'F', 'H', 'R', 'T'];
  const tiles = [];
  for (let y = 0; y < ROWS; y++) {
    let row = '';
    for (let x = 0; x < COLS; x++) {
      if (x < 3 || x > COLS - 4) row += rng() < 0.15 ? 'F' : '.';
      else row += bag[Math.floor(rng() * bag.length)];
    }
    tiles.push(row);
  }
  state.map = {
    id: 'skirmish', name: 'Skirmish — Hold the Ember Line', objective: 'survive',
    objectiveText: 'Survive 8 turns — or rout the raiders', par: 8,
    intro: 'A raiding party tests the line. Hold for 8 turns, or break them first.',
  };
  state.tiles = tiles;
  state.units = [];
  state.turn = 1;
  state.phase = 'player';
  state.telegraph = null;
  state.over = null;
  state.log = [];
  spawnHeroes(state, [[0, 2, 4], [1, 1, 3], [2, 1, 6], [3, 1, 5], [4, 2, 7]]);
  const pool = ['brigand', 'wolf', 'skeleton', 'bowman', 'darkmage', 'brute', 'cultist'];
  const used = new Set();
  for (let i = 0; i < 7; i++) {
    let x = 0, y = 0, tries = 0;
    do {
      x = COLS - 1 - Math.floor(rng() * 4);
      y = Math.floor(rng() * ROWS);
      tries++;
    } while ((used.has(key(x, y)) || !isPassable(state, x, y)) && tries < 40);
    used.add(key(x, y));
    const cls = pool[Math.floor(rng() * pool.length)];
    state.units.push(makeUnit(cls, CLASSES[cls].name, 'enemy', x, y, 3, { hp: 4, atk: 1 }));
  }
  log(state, state.map.name);
  log(state, state.map.objectiveText);
}

export function log(state, text) {
  state.log.push(text);
  if (state.log.length > 40) state.log.shift();
}

export const terrainAt = (state, x, y) => TERRAIN[state.tiles[y][x]] || TERRAIN['.'];
export const tileChar = (state, x, y) => state.tiles[y][x];
export const isPassable = (state, x, y) => inBounds(x, y) && terrainAt(state, x, y).cost !== Infinity;
export function unitAt(state, x, y) {
  return state.units.find((u) => u.alive && u.x === x && u.y === y) || null;
}
export const living = (state, side) => state.units.filter((u) => u.alive && u.side === side);

/**
 * Dijkstra movement range for a unit: every tile it can stop on, with cost and path.
 * Allies may be passed through but not stopped on; enemies block entirely.
 * Returns a Map key -> {x, y, cost, path:[{x,y}...]} including the start tile.
 */
export function moveRange(state, unit) {
  const best = new Map();
  const start = { x: unit.x, y: unit.y, cost: 0, path: [{ x: unit.x, y: unit.y }] };
  best.set(key(unit.x, unit.y), start);
  const queue = [start];
  while (queue.length) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    if (best.get(key(cur.x, cur.y)).cost < cur.cost) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!isPassable(state, nx, ny)) continue;
      const occupant = unitAt(state, nx, ny);
      if (occupant && occupant.side !== unit.side) continue;
      const cost = cur.cost + terrainAt(state, nx, ny).cost;
      if (cost > unit.mov) continue;
      const k = key(nx, ny);
      if (best.has(k) && best.get(k).cost <= cost) continue;
      const node = { x: nx, y: ny, cost, path: [...cur.path, { x: nx, y: ny }] };
      best.set(k, node);
      queue.push(node);
    }
  }
  // Cannot stop on a tile another unit holds (own start tile excepted).
  for (const [k, node] of [...best]) {
    const occupant = unitAt(state, node.x, node.y);
    if (occupant && occupant.id !== unit.id) best.delete(k);
  }
  return best;
}

/** Weapon range of a unit standing on (x,y); hills extend ranged weapons by 1. */
export function rangeAt(state, unit, x, y) {
  const [lo, hi] = CLASSES[unit.cls].range;
  const bonus = hi > 1 ? terrainAt(state, x, y).rangeBonus || 0 : 0;
  return [lo, hi + bonus];
}

export function inRange(state, unit, fromX, fromY, tx, ty) {
  const [lo, hi] = rangeAt(state, unit, fromX, fromY);
  const d = manhattan(fromX, fromY, tx, ty);
  return d >= lo && d <= hi;
}

/** Enemies (or, for healers, wounded allies) the unit could target from tile (x,y). */
export function targetsFrom(state, unit, x, y, heal = false) {
  return state.units.filter((u) => {
    if (!u.alive || u.id === unit.id) return false;
    if (heal ? u.side !== unit.side : u.side === unit.side) return false;
    if (heal && u.hp >= u.maxHp) return false;
    return inRange(state, unit, x, y, u.x, u.y);
  });
}

/** Every tile the unit could attack after moving (for the red threat overlay). */
export function attackTiles(state, unit, range) {
  const tiles = new Set();
  for (const node of range.values()) {
    const [lo, hi] = rangeAt(state, unit, node.x, node.y);
    for (let dx = -hi; dx <= hi; dx++) {
      for (let dy = -hi; dy <= hi; dy++) {
        const d = Math.abs(dx) + Math.abs(dy);
        if (d < lo || d > hi) continue;
        const x = node.x + dx, y = node.y + dy;
        if (inBounds(x, y)) tiles.add(key(x, y));
      }
    }
  }
  return tiles;
}

function isFlanked(state, attacker, defender, fromX, fromY) {
  // Backstab: an ally of the attacker stands on the opposite side of the defender.
  const ox = defender.x + (defender.x - fromX);
  const oy = defender.y + (defender.y - fromY);
  if (Math.abs(defender.x - fromX) + Math.abs(defender.y - fromY) !== 1) return false;
  const ally = unitAt(state, ox, oy);
  return !!ally && ally.side === attacker.side && ally.id !== attacker.id;
}

/**
 * Combat forecast for attacker striking defender from tile (fromX, fromY):
 * damage per strike, hit %, crit %, whether speed grants a second strike, backstab,
 * and the defender's counterattack if it can reach.
 */
export function forecast(state, att, def, fromX = att.x, fromY = att.y) {
  const ac = CLASSES[att.cls];
  const backstab = att.cls === 'rogue' && isFlanked(state, att, def, fromX, fromY);
  const mitigation = (ac.magic ? def.res : def.def) + terrainAt(state, def.x, def.y).def;
  const dmg = Math.max(1, att.atk - mitigation + (backstab ? 4 : 0));
  const hillAcc = terrainAt(state, fromX, fromY).accBonus || 0;
  const hit = Math.max(35, Math.min(100,
    88 + (att.spd - def.spd) * 2 + hillAcc - terrainAt(state, def.x, def.y).avo - (att.side === 'enemy' ? 4 : 0)));
  const crit = Math.max(0, Math.min(80,
    5 + (ac.critBonus || 0) + Math.max(0, att.spd - def.spd) + (backstab ? 35 : 0)));
  const dbl = att.spd - def.spd >= 4;
  let counter = null;
  if (!def.stunned && inRange(state, def, def.x, def.y, fromX, fromY)) {
    const dc = CLASSES[def.cls];
    const cMit = (dc.magic ? att.res : att.def) + terrainAt(state, fromX, fromY).def;
    counter = {
      dmg: Math.max(1, def.atk - cMit),
      hit: Math.max(35, Math.min(100, 88 + (def.spd - att.spd) * 2 - terrainAt(state, fromX, fromY).avo)),
      crit: 5,
      dbl: def.spd - att.spd >= 4,
    };
  }
  return { dmg, hit, crit, dbl, backstab, counter, splash: !!ac.splash };
}

function applyDamage(state, target, amount, events, source) {
  let remaining = amount;
  let absorbed = 0;
  if (target.shield > 0 && remaining > 0) {
    absorbed = Math.min(target.shield, remaining);
    target.shield -= absorbed;
    remaining -= absorbed;
  }
  target.hp = Math.max(0, target.hp - remaining);
  if (target.hp === 0 && target.alive) {
    target.alive = false;
    if (target.side === 'enemy') state.stats.kills++;
    else state.stats.falls++;
    events.push({ type: 'death', unitId: target.id, x: target.x, y: target.y });
    log(state, `${target.name} has fallen!`);
  }
  return { dealt: remaining, absorbed, hpAfter: target.hp };
}

function gainXp(state, unit, amount, events) {
  if (unit.side !== 'player' || !unit.alive) return;
  unit.xp += amount;
  events.push({ type: 'xp', unitId: unit.id, amount, x: unit.x, y: unit.y });
  while (unit.xp >= 100) {
    unit.xp -= 100;
    unit.level++;
    const growth = CLASSES[unit.cls].growth || {};
    const gains = {};
    const roll = (stat, apply) => {
      if (state.rng() * 100 < (growth[stat] || 0)) { apply(); gains[stat] = (gains[stat] || 0) + 1; }
    };
    roll('hp', () => { unit.maxHp += 2; unit.hp += 2; gains.hp = (gains.hp || 0) + 1; });
    roll('atk', () => unit.atk++);
    roll('def', () => unit.def++);
    roll('res', () => unit.res++);
    roll('spd', () => unit.spd++);
    events.push({ type: 'levelup', unitId: unit.id, level: unit.level, gains, x: unit.x, y: unit.y });
    log(state, `${unit.name} reached level ${unit.level}!`);
  }
}

function strike(state, att, def, events, isCounter) {
  const f = forecast(state, att, def);
  const roll = state.rng() * 100;
  const hit = roll < f.hit;
  const crit = hit && state.rng() * 100 < f.crit;
  const raw = hit ? f.dmg * (crit ? 3 : 1) : 0;
  const result = hit ? applyDamage(state, def, raw, events, att) : { dealt: 0, absorbed: 0, hpAfter: def.hp };
  events.push({
    type: 'strike', attId: att.id, defId: def.id, counter: !!isCounter,
    hit, crit, backstab: f.backstab, dmg: result.dealt, absorbed: result.absorbed,
    hpAfter: result.hpAfter, fromX: att.x, fromY: att.y, toX: def.x, toY: def.y,
    magic: !!CLASSES[att.cls].magic, ranged: CLASSES[att.cls].range[1] > 1,
  });
  if (hit) {
    log(state, `${att.name} ${crit ? 'CRITS' : 'hits'} ${def.name} for ${result.dealt}${f.backstab ? ' (Backstab!)' : ''}`);
    const ac = CLASSES[att.cls];
    if (ac.poison && def.alive) {
      def.poison = Math.max(def.poison, 3);
      events.push({ type: 'status', unitId: def.id, status: 'poison', x: def.x, y: def.y });
      log(state, `${def.name} is poisoned!`);
    }
    if (ac.stunChance && def.alive && state.rng() * 100 < ac.stunChance) {
      def.stunned = true;
      events.push({ type: 'status', unitId: def.id, status: 'stun', x: def.x, y: def.y });
      log(state, `${def.name} is stunned!`);
    }
    if (ac.splash) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const bystander = unitAt(state, def.x + dx, def.y + dy);
        if (bystander && bystander.side !== att.side && bystander.alive) {
          const splashDmg = Math.max(1, Math.floor(raw / 2));
          const r = applyDamage(state, bystander, splashDmg, events, att);
          events.push({
            type: 'splash', defId: bystander.id, dmg: r.dealt, hpAfter: r.hpAfter,
            toX: bystander.x, toY: bystander.y,
          });
        }
      }
    }
  } else {
    log(state, `${att.name} misses ${def.name}.`);
  }
  return hit;
}

/**
 * Resolve a full combat: attacker strike, defender counter (if able and alive),
 * then follow-up strikes for whoever is much faster. Returns animation events;
 * hit points are already applied (events carry hpAfter for the HP-bar animation).
 */
export function resolveAttack(state, att, def) {
  const events = [];
  const f = forecast(state, att, def);
  const attWasAlive = att.alive;
  strike(state, att, def, events, false);
  if (def.alive && f.counter) strike(state, def, att, events, true);
  if (f.dbl && att.alive && def.alive) strike(state, att, def, events, false);
  else if (f.counter && f.counter.dbl && att.alive && def.alive) strike(state, def, att, events, true);
  if (att.side === 'player') gainXp(state, att, def.alive ? 18 : 40, events);
  if (def.side === 'player' && def.alive && attWasAlive && !att.alive) gainXp(state, def, 20, events);
  att.acted = true;
  att.moved = true;
  return events;
}

export function resolveHeal(state, healer, target) {
  const amount = Math.min(target.maxHp - target.hp, 14 + Math.floor(healer.res / 2));
  target.hp += amount;
  target.shield = Math.max(target.shield, 5);
  target.poison = 0;
  state.stats.heals++;
  const events = [{
    type: 'heal', attId: healer.id, defId: target.id, dmg: amount, hpAfter: target.hp,
    fromX: healer.x, fromY: healer.y, toX: target.x, toY: target.y,
  }];
  log(state, `${healer.name} mends ${target.name} for ${amount} HP.`);
  gainXp(state, healer, 16, events);
  healer.acted = true;
  healer.moved = true;
  return events;
}

/** Start-of-phase upkeep for one side: fort healing, poison ticks, shields, stun. */
export function startPhase(state, side) {
  const events = [];
  for (const u of living(state, side)) {
    u.acted = false;
    u.moved = false;
    const heal = terrainAt(state, u.x, u.y).heal;
    if (heal > 0 && u.hp < u.maxHp) {
      u.hp = Math.min(u.maxHp, u.hp + heal);
      events.push({ type: 'heal', defId: u.id, dmg: heal, hpAfter: u.hp, toX: u.x, toY: u.y, terrain: true });
      log(state, `${u.name} recovers ${heal} HP on the ${terrainAt(state, u.x, u.y).name}.`);
    }
    if (u.poison > 0) {
      u.poison--;
      const r = applyDamage(state, u, 4, events, null);
      events.push({ type: 'poisonTick', defId: u.id, dmg: r.dealt, hpAfter: r.hpAfter, toX: u.x, toY: u.y });
      log(state, `Poison gnaws ${u.name} for ${r.dealt}.`);
    }
    if (u.cls === 'knight' && u.alive) u.shield = Math.max(u.shield, 6);
    if (u.stunned && u.alive) {
      u.acted = true;
      u.stunned = false;
      events.push({ type: 'status', unitId: u.id, status: 'stunSkip', x: u.x, y: u.y });
      log(state, `${u.name} is stunned and loses the turn!`);
    }
  }
  return events;
}

/** 'victory' | 'defeat' | null for the current map. */
export function checkEnd(state) {
  if (living(state, 'player').length === 0) return 'defeat';
  const enemies = living(state, 'enemy');
  const objective = state.map.objective;
  if (objective === 'boss' && !enemies.some((u) => CLASSES[u.cls].boss)) return 'victory';
  if (enemies.length === 0) return 'victory';
  if (objective === 'seize') {
    const seized = living(state, 'player').some((u) => tileChar(state, u.x, u.y) === 'G');
    if (seized) return 'victory';
  }
  if (objective === 'survive' && state.turn > state.surviveTurns) return 'victory';
  return null;
}

/** Persist hero progress into the roster between chapters (permadeath honoured). */
export function bankRoster(state) {
  for (const u of state.units) {
    if (u.heroIndex < 0) continue;
    const r = state.roster[u.heroIndex];
    r.level = u.level;
    r.xp = u.xp;
    const c = CLASSES[u.cls];
    r.bonus = {
      hp: u.maxHp - c.hp, atk: u.atk - c.atk, def: u.def - c.def,
      res: u.res - c.res, spd: u.spd - c.spd,
    };
    if (!u.alive && state.permadeath) r.alive = false;
  }
}

// ---------------- enemy AI ----------------

function distanceField(state, targets) {
  // Terrain-cost distance from every tile to the nearest target tile (ignores units),
  // so enemies path around rivers and through bridges instead of hugging walls.
  const dist = new Map();
  const queue = [];
  for (const t of targets) {
    dist.set(key(t.x, t.y), 0);
    queue.push({ x: t.x, y: t.y, d: 0 });
  }
  while (queue.length) {
    queue.sort((a, b) => a.d - b.d);
    const cur = queue.shift();
    if (dist.get(key(cur.x, cur.y)) < cur.d) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!isPassable(state, nx, ny)) continue;
      const d = cur.d + terrainAt(state, nx, ny).cost;
      if (dist.has(key(nx, ny)) && dist.get(key(nx, ny)) <= d) continue;
      dist.set(key(nx, ny), d);
      queue.push({ x: nx, y: ny, d });
    }
  }
  return dist;
}

function planUnit(state, unit) {
  const range = moveRange(state, unit);
  const players = living(state, 'player');
  const isHealer = CLASSES[unit.cls].healer;

  if (isHealer) {
    let best = null;
    for (const node of range.values()) {
      for (const ally of targetsFrom(state, unit, node.x, node.y, true)) {
        if (ally.hp > ally.maxHp * 0.65) continue;
        const score = (ally.maxHp - ally.hp) * 2 - node.cost;
        if (!best || score > best.score) best = { score, node, target: ally, kind: 'heal' };
      }
    }
    if (best) return best;
  }

  // Best attack: expected damage + kill pressure + finishing the wounded,
  // minus the counterattack it invites; terrain cover breaks ties.
  let best = null;
  for (const node of range.values()) {
    const cover = terrainAt(state, node.x, node.y).def * 2 + terrainAt(state, node.x, node.y).avo * 0.05;
    for (const target of targetsFrom(state, unit, node.x, node.y)) {
      const f = forecast(state, unit, target, node.x, node.y);
      const strikes = f.dbl ? 2 : 1;
      const expected = f.dmg * strikes * (f.hit / 100) * (1 + (f.crit / 100) * 2);
      let score = expected + cover - node.cost * 0.1;
      if (f.dmg * strikes >= target.hp + target.shield) score += 45; // lethal
      score += (target.maxHp - target.hp) * 0.25; // focus the wounded
      if (target.cls === 'cleric' || target.cls === 'mage') score += 4; // kill the backline
      if (f.counter) score -= f.counter.dmg * (f.counter.hit / 100) * 0.55;
      if (!best || score > best.score) best = { score, node, target, kind: 'attack' };
    }
  }
  if (best) return best;

  // No attack reachable: advance along the terrain-cost gradient toward the heroes.
  // Healers and ranged units keep a little distance instead of face-tanking.
  const field = distanceField(state, players);
  const keepAway = isHealer || CLASSES[unit.cls].range[1] > 1 ? 2 : 0;
  let bestNode = range.get(key(unit.x, unit.y));
  let bestScore = -Infinity;
  for (const node of range.values()) {
    const d = field.get(key(node.x, node.y));
    if (d === undefined) continue;
    const cover = terrainAt(state, node.x, node.y).def * 1.5;
    const score = -Math.abs(d - keepAway) * 3 - d * 0.2 + cover - node.cost * 0.05;
    if (score > bestScore) { bestScore = score; bestNode = node; }
  }
  return { node: bestNode, target: null, kind: 'wait' };
}

function bossTelegraph(state, boss) {
  // Mark the 3x3 patch covering the most heroes (ties: the one nearest the boss).
  const players = living(state, 'player');
  let best = null;
  for (const p of players) {
    for (let cx = p.x - 1; cx <= p.x + 1; cx++) {
      for (let cy = p.y - 1; cy <= p.y + 1; cy++) {
        const tiles = [];
        let covered = 0;
        for (let x = cx - 1; x <= cx + 1; x++) {
          for (let y = cy - 1; y <= cy + 1; y++) {
            if (!inBounds(x, y)) continue;
            tiles.push([x, y]);
            if (players.some((u) => u.x === x && u.y === y)) covered++;
          }
        }
        const score = covered * 100 - manhattan(cx, cy, boss.x, boss.y);
        if (!best || score > best.score) best = { score, tiles, cx, cy };
      }
    }
  }
  return best;
}

/**
 * Produce the next enemy action, applying its movement immediately (the caller animates
 * along `path`, then calls resolveAttack/resolveHeal for `target`). Returns null when
 * every enemy has acted. The boss's telegraphed Emberfall fires as the first action of
 * the phase after it was marked.
 */
export function nextEnemyAction(state) {
  if (state.telegraph && state.telegraph.fire) {
    const tg = state.telegraph;
    state.telegraph = null;
    const events = [];
    const hits = [];
    for (const [x, y] of tg.tiles) {
      const u = unitAt(state, x, y);
      if (u && u.side === 'player') {
        const r = applyDamage(state, u, tg.dmg, events, null);
        hits.push({ unitId: u.id, dmg: r.dealt, hpAfter: r.hpAfter, x, y });
      }
    }
    log(state, `Emberfall rains down for ${tg.dmg} damage!`);
    return { kind: 'emberfall', tiles: tg.tiles, hits, events };
  }

  const unit = living(state, 'enemy').find((u) => !u.acted);
  if (!unit) return null;

  if (CLASSES[unit.cls].boss && !state.telegraph && state.turn % 2 === 0) {
    const tg = bossTelegraph(state, unit);
    if (tg && tg.score >= 100) {
      state.telegraph = { tiles: tg.tiles, dmg: 12, fire: false };
      unit.acted = true;
      log(state, 'Malachar marks the floor — Emberfall falls next phase!');
      return { kind: 'telegraph', unit, tiles: tg.tiles };
    }
  }

  const plan = planUnit(state, unit);
  const path = plan.node.path;
  unit.x = plan.node.x;
  unit.y = plan.node.y;
  unit.moved = true;
  if (!plan.target) unit.acted = true;
  return { kind: plan.kind, unit, path, target: plan.target };
}

/** Close the enemy phase: arm the telegraph, advance the turn, refresh the heroes. */
export function finishEnemyPhase(state) {
  if (state.telegraph) state.telegraph.fire = true;
  state.turn++;
  state.phase = 'player';
  return startPhase(state, 'player');
}

export function beginEnemyPhase(state) {
  state.phase = 'enemy';
  return startPhase(state, 'enemy');
}
