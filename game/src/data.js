// Emberfall Tactics — static data: terrain, unit classes and the three campaign maps.
// Everything the rules and the renderer need to know about the world lives here; engine.js
// holds the mutable state and render.js only draws it.

export const COLS = 14;
export const ROWS = 10;

// Terrain keyed by the single character used in the map strings below.
// cost: movement points to enter (Infinity = impassable). def/avo: combat bonuses for the
// unit standing on it. heal: HP restored at the start of the owner's phase.
// rangeBonus/accBonus: high ground helps ranged units. passable=false blocks movement but
// not line of sight (this game has no line-of-sight blocking; range is Manhattan distance).
export const TERRAIN = {
  '.': { name: 'Plains', cost: 1, def: 0, avo: 0, heal: 0 },
  R: { name: 'Road', cost: 1, def: 0, avo: 0, heal: 0 },
  F: { name: 'Forest', cost: 2, def: 2, avo: 20, heal: 0 },
  H: { name: 'Hill', cost: 2, def: 1, avo: 10, heal: 0, rangeBonus: 1, accBonus: 10 },
  W: { name: 'River', cost: Infinity, def: 0, avo: 0, heal: 0 },
  B: { name: 'Bridge', cost: 1, def: 0, avo: 0, heal: 0 },
  T: { name: 'Fort', cost: 1, def: 3, avo: 15, heal: 6 },
  S: { name: 'Flagstones', cost: 1, def: 0, avo: 0, heal: 0 },
  C: { name: 'Carpet', cost: 1, def: 0, avo: 0, heal: 0 },
  P: { name: 'Pillar', cost: Infinity, def: 0, avo: 0, heal: 0 },
  '#': { name: 'Castle wall', cost: Infinity, def: 0, avo: 0, heal: 0 },
  G: { name: 'Gate', cost: 1, def: 2, avo: 10, heal: 4 },
};

// Unit classes. atk is physical unless magic=true (then it checks res instead of def).
// range is [min, max] Manhattan distance. growth: chance (%) each stat rises on level-up.
export const CLASSES = {
  knight: {
    name: 'Knight', title: 'Aegis of Emberfall', weapon: 'Emberbrand Sword',
    hp: 38, atk: 12, def: 9, res: 4, spd: 5, mov: 5, range: [1, 1],
    color: '#e8b34b', trim: '#7a4a1f', growth: { hp: 85, atk: 55, def: 60, res: 30, spd: 35 },
    desc: 'Armoured wall. Starts each phase with a 6 HP Aegis shield.',
  },
  archer: {
    name: 'Archer', title: 'Longbow of the Pines', weapon: 'Yew Longbow',
    hp: 25, atk: 11, def: 4, res: 5, spd: 9, mov: 5, range: [2, 3],
    color: '#58b368', trim: '#1f4d2e', growth: { hp: 70, atk: 60, def: 35, res: 40, spd: 65 },
    desc: 'Strikes from 2–3 tiles. Hills extend her range and aim.',
  },
  mage: {
    name: 'Mage', title: 'Pyromancer', weapon: 'Cinder Tome', magic: true, splash: true,
    hp: 24, atk: 14, def: 3, res: 9, spd: 7, mov: 5, range: [1, 2],
    color: '#e0643c', trim: '#5e2413', growth: { hp: 60, atk: 70, def: 25, res: 60, spd: 50 },
    desc: 'Fire magic splashes half damage onto tiles beside the target.',
  },
  cleric: {
    name: 'Cleric', title: 'Dawn Sister', weapon: 'Mend Staff', healer: true,
    hp: 25, atk: 7, def: 5, res: 10, spd: 8, mov: 5, range: [1, 2],
    color: '#f2ead8', trim: '#c9a227', growth: { hp: 70, atk: 40, def: 40, res: 65, spd: 55 },
    desc: 'Heals allies for 14+ HP and grants them a 5 HP shield.',
  },
  rogue: {
    name: 'Rogue', title: 'Knife in the Dark', weapon: 'Twin Fangs',
    hp: 28, atk: 11, def: 5, res: 6, spd: 12, mov: 6, range: [1, 1], critBonus: 15,
    color: '#8a6fd6', trim: '#35245e', growth: { hp: 70, atk: 60, def: 35, res: 45, spd: 75 },
    desc: 'Flanking an enemy (ally opposite) grants +4 dmg and +35 crit — Backstab.',
  },
  // ---- enemy classes ----
  brigand: {
    name: 'Brigand', weapon: 'Rusty Axe', enemy: true,
    hp: 29, atk: 10, def: 5, res: 2, spd: 6, mov: 5, range: [1, 1],
    color: '#b0552f', trim: '#4a2413',
  },
  wolf: {
    name: 'Ember Wolf', weapon: 'Fangs', enemy: true,
    hp: 22, atk: 9, def: 3, res: 3, spd: 11, mov: 7, range: [1, 1],
    color: '#6b7280', trim: '#2f333a',
  },
  skeleton: {
    name: 'Skeleton', weapon: 'Bone Spear', enemy: true,
    hp: 26, atk: 11, def: 6, res: 6, spd: 5, mov: 4, range: [1, 1],
    color: '#d8d2c0', trim: '#6e675a',
  },
  bowman: {
    name: 'Cult Bowman', weapon: 'Short Bow', enemy: true,
    hp: 24, atk: 10, def: 4, res: 4, spd: 8, mov: 5, range: [2, 3],
    color: '#7d8c4f', trim: '#39401f',
  },
  darkmage: {
    name: 'Dark Mage', weapon: 'Hex Tome', enemy: true, magic: true, poison: true,
    hp: 23, atk: 12, def: 3, res: 9, spd: 7, mov: 5, range: [1, 2],
    color: '#5b3a8c', trim: '#241239',
  },
  brute: {
    name: 'Orc Brute', weapon: 'War Club', enemy: true, stunChance: 25,
    hp: 40, atk: 14, def: 7, res: 2, spd: 4, mov: 4, range: [1, 1],
    color: '#4f7d3a', trim: '#22381a',
  },
  cultist: {
    name: 'Cultist', weapon: 'Ritual Staff', enemy: true, healer: true,
    hp: 24, atk: 8, def: 4, res: 8, spd: 7, mov: 5, range: [1, 2],
    color: '#93354f', trim: '#471626',
  },
  boss: {
    name: 'Malachar', title: 'the Ember Tyrant', weapon: 'Soulreaver', enemy: true, boss: true,
    hp: 56, atk: 16, def: 10, res: 8, spd: 7, mov: 4, range: [1, 2],
    color: '#d8402e', trim: '#571616',
  },
};

// The five heroes, in squad order. Names are original to Emberfall.
export const HEROES = [
  { cls: 'knight', name: 'Ser Branna' },
  { cls: 'archer', name: 'Wren' },
  { cls: 'mage', name: 'Cinder' },
  { cls: 'cleric', name: 'Sister Lio' },
  { cls: 'rogue', name: 'Vex' },
];

// Campaign maps. tiles: ROWS strings of COLS terrain characters.
// heroes/enemies: [classOrHeroIndex, x, y] spawn lists (heroes by HEROES index).
export const MAPS = [
  {
    id: 'forest',
    name: 'Chapter I — Ambush in the Ashen Pines',
    objective: 'rout',
    objectiveText: 'Rout the ambush — defeat every enemy',
    par: 7,
    intro: 'Brigands and ember wolves spring from the pines. Forest cover is your friend: +2 DEF, +20 avoid.',
    tiles: [
      '..............',
      '..FF....FF....',
      '.FFF..HH..FF..',
      '..F...HH...F..',
      '....FF........',
      '..TT....FF....',
      '....FF...FFF..',
      '.F....HH..F...',
      '.FF...HH...FF.',
      '..............',
    ],
    heroes: [[0, 2, 4], [1, 1, 3], [2, 1, 6], [3, 1, 5], [4, 2, 7]],
    enemies: [
      ['brigand', 10, 4], ['brigand', 11, 6], ['wolf', 9, 2],
      ['wolf', 9, 8], ['darkmage', 12, 5], ['skeleton', 11, 3],
    ],
  },
  {
    id: 'river',
    name: 'Chapter II — The Ford of Thorns',
    objective: 'seize',
    objectiveText: 'Seize the gate (south-east) — or rout the cult',
    par: 9,
    intro: 'The river can only be crossed at the bridges. Hold a bridgehead, then take the gate. Forts heal 6 HP a turn.',
    tiles: [
      '.....FFWW..FF.',
      '..F...WW.HH...',
      '.F....WW..F.T.',
      '....H.WW......',
      '..FF..BB..FF..',
      '......BB...F..',
      '.F....WW......',
      '....F.WW..HH..',
      '..FF..BB..F...',
      '......WW...G..',
    ],
    heroes: [[0, 2, 4], [1, 1, 3], [2, 1, 6], [3, 1, 5], [4, 2, 7]],
    enemies: [
      ['brigand', 8, 4], ['bowman', 9, 3], ['skeleton', 10, 7],
      ['cultist', 11, 5], ['wolf', 9, 8], ['brute', 11, 8], ['darkmage', 12, 2],
    ],
  },
  {
    id: 'castle',
    name: 'Chapter III — Malachar, the Ember Tyrant',
    objective: 'boss',
    objectiveText: 'Defeat Malachar — beware his telegraphed Emberfall',
    par: 10,
    intro: 'Malachar marks a 3×3 patch of floor in red, then burns it next phase for 12 damage. Move out of the fire!',
    tiles: [
      '##############',
      '#SSSSSSSSSSSS#',
      '#SSPSCCCSSPSS#',
      '#SSSSCCCCSSSS#',
      '#SSSSCCCCSSSS#',
      '#SSSSCCCCSSSS#',
      '#SSPSCCCSSPSS#',
      '#SSSSSSSSSSSS#',
      '#TSSSSSSSSSST#',
      '##############',
    ],
    heroes: [[0, 2, 4], [1, 1, 3], [2, 1, 6], [3, 2, 5], [4, 1, 4]],
    enemies: [
      ['boss', 11, 4], ['brute', 10, 3], ['darkmage', 12, 6],
      ['skeleton', 9, 5], ['bowman', 12, 2], ['cultist', 10, 7],
    ],
  },
];
