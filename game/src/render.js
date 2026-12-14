// Emberfall Tactics — canvas renderer. Draws the whole game at a virtual 1280x720:
// textured terrain, hand-drawn unit figures per class, movement/attack overlays,
// telegraphed boss fire, the side panel (objective, unit card, damage forecast, log),
// title / help / victory screens, particles and floating combat numbers.
// Pure drawing: it reads state + ui and never mutates the rules.

import { CLASSES, COLS, ROWS, TERRAIN } from './data.js';
import { key, terrainAt, tileChar } from './engine.js';

export const VW = 1280;
export const VH = 720;
export const BOARD = { x: 18, y: 64, tile: 64 };
export const PANEL = { x: 928, w: 334 };
export const tileCX = (x) => BOARD.x + x * BOARD.tile + BOARD.tile / 2;
export const tileCY = (y) => BOARD.y + y * BOARD.tile + BOARD.tile / 2;

const SERIF = '"EmberSerif", Georgia, "Times New Roman", serif';
const SANS = '"EmberSans", "Segoe UI", Helvetica, Arial, sans-serif';
const GOLD = '#e8b34b';
const PARCH = '#f2e4c8';
const INK = '#241c16';

function hash(x, y) {
  let h = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, str, x, y, { font = `16px ${SANS}`, color = PARCH, align = 'left', bold = false } = {}) {
  ctx.font = bold && !font.includes('bold') ? `bold ${font}` : font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

function wrap(ctx, str, x, y, maxW, lineH, opts = {}) {
  const words = str.split(' ');
  let line = '';
  let cy = y;
  for (const word of words) {
    const trial = line ? line + ' ' + word : word;
    ctx.font = opts.font || `15px ${SANS}`;
    if (ctx.measureText(trial).width > maxW && line) {
      text(ctx, line, x, cy, opts);
      line = word;
      cy += lineH;
    } else line = trial;
  }
  if (line) text(ctx, line, x, cy, opts);
  return cy + lineH;
}

function panelBox(ctx, x, y, w, h, fill = 'rgba(36,28,22,0.94)') {
  rr(ctx, x, y, w, h, 10);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = 'rgba(232,179,75,0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

/** Clickable rectangles for the current screen; main.js hit-tests against these. */
export function buttons(ui) {
  const list = [];
  const add = (id, label, x, y, w, h, opts = {}) => list.push({ id, label, x, y, w, h, ...opts });
  if (ui.screen === 'title') {
    add('campaign', '⚔  Campaign — 3 Chapters', 440, 452, 400, 52, { primary: true });
    add('skirmish', '🛡  Skirmish — Hold the Line', 440, 516, 400, 46);
    add('permadeath', `Permadeath: ${ui.permadeath ? 'ON — the fallen stay fallen' : 'OFF — the fallen retreat'}`, 440, 574, 400, 40);
    add('help', 'How to Play  (H)', 440, 626, 400, 40);
  } else if (ui.screen === 'help') {
    add('closeHelp', 'Back  (Esc)', 540, 640, 200, 44, { primary: true });
  } else if (ui.screen === 'victory') {
    add('next', ui.hasNext ? 'Next Chapter  ▶' : 'Play Again', 470, 560, 340, 52, { primary: true });
    add('title', 'Title Screen', 470, 624, 340, 42);
  } else if (ui.screen === 'defeat') {
    add('retry', 'Retry Chapter', 470, 560, 340, 52, { primary: true });
    add('title', 'Title Screen', 470, 624, 340, 42);
  } else {
    const px = PANEL.x;
    if (ui.forecast) {
      add('confirmForecast', ui.forecast.heal ? '✓  Heal' : '⚔  Attack!', px + 14, 596, 148, 46, { primary: true });
      add('cancelForecast', '✕  Cancel', px + 172, 596, 148, 46);
    } else if (ui.menu) {
      ui.menu.options.forEach((opt, i) => {
        add('menu:' + opt.id, opt.label, px + 14 + (i % 2) * 158, 596 + Math.floor(i / 2) * 52, 148, 46,
          { primary: opt.id === 'attack' || opt.id === 'heal' });
      });
    } else {
      add('endTurn', 'End Turn  (E)', px + 14, 596, 196, 46, { primary: true });
      add('undo', 'Undo  (U)', px + 220, 596, 100, 46, { disabled: !ui.canUndo });
      add('help', 'Help (H)', px + 14, 652, 148, 40);
      add('mute', ui.muted ? 'Sound: Off (M)' : 'Sound: On (M)', px + 172, 652, 148, 40);
    }
  }
  return list;
}

function drawButtons(ctx, ui) {
  for (const b of buttons(ui)) {
    const hover = ui.mouse && ui.mouse.x >= b.x && ui.mouse.x <= b.x + b.w && ui.mouse.y >= b.y && ui.mouse.y <= b.y + b.h;
    rr(ctx, b.x, b.y, b.w, b.h, 9);
    ctx.fillStyle = b.disabled ? 'rgba(70,60,50,0.7)'
      : b.primary ? (hover ? '#f0c25e' : GOLD)
      : hover ? 'rgba(90,70,48,0.95)' : 'rgba(58,45,34,0.95)';
    ctx.fill();
    ctx.strokeStyle = b.primary ? '#8a5f14' : 'rgba(232,179,75,0.6)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    text(ctx, b.label, b.x + b.w / 2, b.y + b.h / 2 + 1, {
      font: `bold ${b.h > 48 ? 19 : 16}px ${SANS}`,
      color: b.disabled ? '#9a8c78' : b.primary ? INK : PARCH,
      align: 'center',
    });
  }
}

// ---------------- terrain ----------------

const TILE_FILL = {
  '.': ['#7fa653', '#74984b'], R: ['#b59a6b', '#ab9163'], F: ['#4e7d3e', '#466f37'],
  H: ['#a8a06b', '#9c945f'], W: ['#2e6da8', '#2a639c'], B: ['#8a6a44', '#7e613d'],
  T: ['#8d8578', '#817a6d'], S: ['#6f6a72', '#655f6a'], C: ['#8c2f35', '#822b31'],
  P: ['#655f6a', '#5b5560'], '#': ['#4a4550', '#423d48'], G: ['#a8894f', '#9c7d46'],
};

function drawTile(ctx, state, x, y, time) {
  const ch = tileChar(state, x, y);
  const px = BOARD.x + x * BOARD.tile;
  const py = BOARD.y + y * BOARD.tile;
  const t = BOARD.tile;
  const fills = TILE_FILL[ch] || TILE_FILL['.'];
  ctx.fillStyle = fills[(x + y) % 2];
  ctx.fillRect(px, py, t, t);
  const r1 = hash(x, y), r2 = hash(y + 40, x + 9), r3 = hash(x + 77, y + 31);

  if (ch === '.' || ch === 'R') {
    ctx.strokeStyle = ch === 'R' ? 'rgba(90,70,40,0.35)' : 'rgba(50,90,35,0.5)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const gx = px + 8 + hash(x * 4 + i, y) * (t - 16);
      const gy = py + 12 + hash(x, y * 4 + i) * (t - 18);
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx - 3, gy - 7);
      ctx.moveTo(gx + 3, gy);
      ctx.lineTo(gx + 5, gy - 8);
      ctx.stroke();
    }
  } else if (ch === 'F') {
    for (const [ox, oy, s] of [[16, 40, 1], [42, 34, 1.25], [30, 50, 0.85]]) {
      const cx = px + ox + (r1 - 0.5) * 6;
      const base = py + oy;
      ctx.fillStyle = '#5a4028';
      ctx.fillRect(cx - 2.5 * s, base - 6 * s, 5 * s, 8 * s);
      for (let i = 0; i < 3; i++) {
        const w = (22 - i * 5) * s;
        const top = base - 8 * s - i * 11 * s;
        ctx.fillStyle = ['#2e5c2a', '#35702f', '#3f8438'][i];
        ctx.beginPath();
        ctx.moveTo(cx - w / 2, top);
        ctx.lineTo(cx + w / 2, top);
        ctx.lineTo(cx, top - 16 * s);
        ctx.closePath();
        ctx.fill();
      }
    }
  } else if (ch === 'H') {
    ctx.fillStyle = 'rgba(120,105,60,0.55)';
    ctx.beginPath();
    ctx.ellipse(px + t / 2, py + t - 14, 26, 15, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,246,210,0.5)';
    ctx.beginPath();
    ctx.ellipse(px + t / 2 - 6, py + t - 24, 12, 6, -0.4, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#8a7f52';
    ctx.beginPath();
    ctx.moveTo(px + 14 + r2 * 8, py + 46);
    ctx.lineTo(px + 24 + r2 * 8, py + 34);
    ctx.lineTo(px + 34 + r2 * 8, py + 46);
    ctx.closePath();
    ctx.fill();
  } else if (ch === 'W') {
    ctx.strokeStyle = 'rgba(190,225,255,0.55)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 3; i++) {
      const wy = py + 14 + i * 18 + Math.sin(time * 1.6 + x * 1.3 + i) * 2.5;
      ctx.beginPath();
      for (let s = 0; s <= 4; s++) {
        const wx = px + 6 + s * 13;
        const yy = wy + Math.sin(time * 2.2 + s * 1.6 + y) * 2;
        if (s === 0) ctx.moveTo(wx, yy); else ctx.lineTo(wx, yy);
      }
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(px, py, t, 5);
  } else if (ch === 'B') {
    ctx.fillStyle = '#6d5233';
    ctx.fillRect(px, py + 6, t, t - 12);
    ctx.fillStyle = '#96754c';
    for (let i = 0; i < 5; i++) ctx.fillRect(px + 3 + i * 13, py + 8, 10, t - 16);
    ctx.fillStyle = '#543e24';
    ctx.fillRect(px, py + 4, t, 5);
    ctx.fillRect(px, py + t - 9, t, 5);
  } else if (ch === 'T' || ch === 'G') {
    ctx.strokeStyle = 'rgba(40,36,30,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 5, py + 5, t - 10, t - 10);
    ctx.fillStyle = ch === 'G' ? '#c9a227' : '#7a7264';
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(px + 6 + i * 15, py + 3, 9, 8);
      ctx.fillRect(px + 6 + i * 15, py + t - 11, 9, 8);
    }
    if (ch === 'G') {
      ctx.fillStyle = '#5e2413';
      ctx.beginPath();
      ctx.moveTo(px + 22, py + t - 8);
      ctx.lineTo(px + 22, py + 26);
      ctx.quadraticCurveTo(px + t / 2, py + 10, px + t - 22, py + 26);
      ctx.lineTo(px + t - 22, py + t - 8);
      ctx.closePath();
      ctx.fill();
      text(ctx, '★', px + t / 2, py + 22, { font: `20px ${SANS}`, color: GOLD, align: 'center' });
    } else {
      text(ctx, '✚', px + t / 2, py + t / 2, { font: `22px ${SANS}`, color: 'rgba(242,228,200,0.75)', align: 'center' });
    }
  } else if (ch === 'S' || ch === 'P') {
    ctx.strokeStyle = 'rgba(30,28,36,0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px + t / 2, py); ctx.lineTo(px + t / 2, py + t);
    ctx.moveTo(px, py + t / 2); ctx.lineTo(px + t, py + t / 2);
    ctx.stroke();
    if (ch === 'P') {
      ctx.fillStyle = '#8d8794';
      ctx.fillRect(px + 20, py + 8, 24, t - 16);
      ctx.fillStyle = '#a49daa';
      ctx.fillRect(px + 16, py + 4, 32, 9);
      ctx.fillRect(px + 16, py + t - 13, 32, 9);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(px + 36, py + 13, 8, t - 26);
    }
  } else if (ch === 'C') {
    ctx.strokeStyle = 'rgba(232,179,75,0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 7, py + 7, t - 14, t - 14);
    ctx.fillStyle = 'rgba(232,179,75,0.35)';
    ctx.beginPath();
    ctx.arc(px + t / 2, py + t / 2, 5, 0, Math.PI * 2);
    ctx.fill();
  } else if (ch === '#') {
    ctx.strokeStyle = 'rgba(20,18,26,0.55)';
    ctx.lineWidth = 2;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(px, py + i * 16);
      ctx.lineTo(px + t, py + i * 16);
      ctx.stroke();
    }
    for (let i = 0; i < 4; i++) {
      const off = i % 2 ? 16 : 32;
      ctx.beginPath();
      ctx.moveTo(px + off, py + i * 16);
      ctx.lineTo(px + off, py + i * 16 + 16);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(px, py, t, 6);
  }
  void r3;
}

// ---------------- unit figures ----------------

/**
 * Draw one unit figure centred at (cx, cy) with feet near cy + size*0.42.
 * Each class has its own silhouette: plume + shield, hood + bow, pointed hat + staff,
 * white robe + halo, cloak + dagger; enemies get axes, skulls, horns and a wolf body.
 */
export function drawFigure(ctx, cls, side, cx, cy, size, facing = 1, opts = {}) {
  const c = CLASSES[cls];
  const s = size / 64;
  const dim = opts.acted;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(facing * s, s);
  if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;
  const main = opts.flash ? '#ffffff' : c.color;
  const trim = opts.flash ? '#ffd9d9' : c.trim;
  const skin = opts.flash ? '#ffffff' : '#e8b98d';
  const dark = 'rgba(20,14,10,0.85)';

  // ground shadow
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath();
  ctx.ellipse(0, 26, 17, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (cls === 'wolf') {
    ctx.fillStyle = main;
    ctx.beginPath(); // body
    ctx.ellipse(-1, 8, 19, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath(); // head
    ctx.ellipse(17, 0, 9, 7.5, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath(); // snout
    ctx.moveTo(22, 1); ctx.lineTo(31, 5); ctx.lineTo(21, 8);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = trim; // ears + tail
    ctx.beginPath();
    ctx.moveTo(11, -6); ctx.lineTo(14, -14); ctx.lineTo(17, -6);
    ctx.moveTo(-18, 2); ctx.lineTo(-30, -6); ctx.lineTo(-19, 10);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = main; // legs
    for (const lx of [-14, -6, 8, 15]) ctx.fillRect(lx, 14, 5, 12);
    ctx.fillStyle = '#ff7a3c'; // ember eye + mane glow
    ctx.beginPath(); ctx.arc(19, -2, 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,110,40,0.8)';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(-12 + i * 7, -1);
      ctx.lineTo(-9 + i * 7, -9 - (i % 2) * 3);
      ctx.lineTo(-5 + i * 7, -1);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    return;
  }

  const big = cls === 'boss' || cls === 'brute';
  const bw = big ? 15 : 11; // half body width

  // cape / cloak behind
  if (cls === 'boss' || cls === 'rogue' || cls === 'darkmage' || cls === 'cultist') {
    ctx.fillStyle = trim;
    ctx.beginPath();
    ctx.moveTo(-bw - 2, -8);
    ctx.quadraticCurveTo(-bw - 9, 12, -bw - 3, 27);
    ctx.lineTo(bw + 3, 27);
    ctx.quadraticCurveTo(bw + 6, 10, bw, -8);
    ctx.closePath();
    ctx.fill();
  }
  // legs / robe skirt
  if (cls === 'mage' || cls === 'cleric' || cls === 'darkmage' || cls === 'cultist') {
    ctx.fillStyle = main;
    ctx.beginPath();
    ctx.moveTo(-bw + 2, -2);
    ctx.lineTo(bw - 2, -2);
    ctx.lineTo(bw + 4, 27);
    ctx.lineTo(-bw - 4, 27);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = trim;
    ctx.fillRect(-bw - 4, 23, (bw + 4) * 2, 4);
  } else {
    ctx.fillStyle = trim;
    ctx.fillRect(-bw + 1, 8, 8, 18);
    ctx.fillRect(bw - 9, 8, 8, 18);
    ctx.fillStyle = dark;
    ctx.fillRect(-bw, 24, 10, 4);
    ctx.fillRect(bw - 10, 24, 10, 4);
  }
  // torso
  ctx.fillStyle = main;
  rr(ctx, -bw, -14, bw * 2, 26, 6);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // belt / sash
  ctx.fillStyle = trim;
  ctx.fillRect(-bw, 6, bw * 2, 5);
  if (cls === 'knight' || cls === 'boss' || cls === 'skeleton') {
    ctx.fillStyle = cls === 'skeleton' ? trim : GOLD;
    ctx.beginPath();
    ctx.arc(0, -4, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (cls === 'skeleton') {
    ctx.strokeStyle = trim;
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(-8, -10 + i * 6);
      ctx.quadraticCurveTo(0, -6 + i * 6, 8, -10 + i * 6);
      ctx.stroke();
    }
  }
  // arms
  ctx.strokeStyle = main;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-bw + 2, -10);
  ctx.lineTo(-bw - 5, 4);
  ctx.moveTo(bw - 2, -10);
  ctx.lineTo(bw + 6, 2);
  ctx.stroke();

  // head
  const hy = -24;
  if (cls === 'skeleton') {
    ctx.fillStyle = main;
    ctx.beginPath(); ctx.arc(0, hy, 9.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(-5, hy + 6, 10, 6);
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.arc(-3.5, hy - 1, 2.6, 0, Math.PI * 2);
    ctx.arc(3.5, hy - 1, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff5a3c';
    ctx.beginPath();
    ctx.arc(-3.5, hy - 1, 1.1, 0, Math.PI * 2);
    ctx.arc(3.5, hy - 1, 1.1, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = skin;
    ctx.beginPath(); ctx.arc(0, hy, 9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.arc(3, hy - 1, 1.4, 0, Math.PI * 2);
    ctx.arc(-3, hy - 1, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // headgear + weapons per class
  ctx.lineCap = 'round';
  if (cls === 'knight') {
    ctx.fillStyle = '#c8ccd4'; // helmet
    ctx.beginPath(); ctx.arc(0, hy - 1, 10.5, Math.PI, 0); ctx.fill();
    ctx.fillRect(-10.5, hy - 2, 21, 4);
    ctx.fillStyle = '#c22e2e'; // plume
    ctx.beginPath();
    ctx.moveTo(0, hy - 11);
    ctx.quadraticCurveTo(-14, hy - 16, -16, hy - 4);
    ctx.quadraticCurveTo(-7, hy - 8, 0, hy - 7);
    ctx.closePath(); ctx.fill();
    // shield
    ctx.fillStyle = '#8a5f14';
    ctx.beginPath();
    ctx.moveTo(-bw - 11, -12);
    ctx.lineTo(-bw + 1, -12);
    ctx.lineTo(-bw + 1, 6);
    ctx.quadraticCurveTo(-bw - 5, 14, -bw - 11, 6);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = GOLD;
    ctx.beginPath(); ctx.arc(-bw - 5, -2, 3.4, 0, Math.PI * 2); ctx.fill();
    // sword
    ctx.strokeStyle = '#e8ecf2'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(bw + 6, 2); ctx.lineTo(bw + 15, -16); ctx.stroke();
    ctx.strokeStyle = '#8a5f14'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(bw + 2, -1); ctx.lineTo(bw + 10, 5); ctx.stroke();
  } else if (cls === 'archer' || cls === 'bowman') {
    ctx.strokeStyle = trim; // hood ring, face visible
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(0, hy - 1, 10, Math.PI * 0.72, Math.PI * 2.28); ctx.stroke();
    ctx.fillStyle = trim;
    ctx.beginPath();
    ctx.moveTo(-9, hy - 8); ctx.lineTo(-17, hy + 4); ctx.lineTo(-7, hy + 2);
    ctx.closePath(); ctx.fill();
    // bow
    ctx.strokeStyle = '#6d4a26'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(bw + 8, -4, 17, -1.15, 1.15); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.2;
    const bx = bw + 8 + Math.cos(1.15) * 17, by = Math.sin(1.15) * 17;
    ctx.beginPath(); ctx.moveTo(bx, -4 - by); ctx.lineTo(bx, -4 + by); ctx.stroke();
    // quiver
    ctx.fillStyle = trim;
    ctx.save();
    ctx.translate(-bw - 3, -6);
    ctx.rotate(0.35);
    ctx.fillRect(-3, -8, 6, 18);
    ctx.restore();
  } else if (cls === 'mage' || cls === 'darkmage') {
    ctx.fillStyle = trim; // pointed hat
    ctx.beginPath();
    ctx.moveTo(-13, hy - 4);
    ctx.lineTo(13, hy - 4);
    ctx.lineTo(3, hy - 30);
    ctx.quadraticCurveTo(-2, hy - 18, -6, hy - 6);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = main;
    ctx.fillRect(-13, hy - 7, 26, 4);
    // staff with orb
    ctx.strokeStyle = '#6d4a26'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(bw + 7, 16); ctx.lineTo(bw + 10, -22); ctx.stroke();
    const orb = cls === 'mage' ? '#ff8a3c' : '#b07fe8';
    ctx.fillStyle = orb;
    ctx.beginPath(); ctx.arc(bw + 10, -26, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.arc(bw + 8, -28, 2.2, 0, Math.PI * 2); ctx.fill();
  } else if (cls === 'cleric' || cls === 'cultist') {
    if (cls === 'cleric') {
      ctx.strokeStyle = GOLD; ctx.lineWidth = 3; // halo
      ctx.beginPath(); ctx.ellipse(0, hy - 14, 9, 3.2, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#c9a227'; // hair band
      ctx.beginPath(); ctx.arc(0, hy - 2, 9.5, Math.PI, 0); ctx.fill();
    } else {
      ctx.fillStyle = trim; // cult hood + mask
      ctx.beginPath(); ctx.arc(0, hy - 1, 11, Math.PI * 0.9, Math.PI * 2.1); ctx.fill();
      ctx.fillStyle = '#e8e0cc';
      ctx.beginPath(); ctx.ellipse(0, hy + 1, 6.5, 7.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.arc(-2.5, hy - 1, 1.5, 0, Math.PI * 2);
      ctx.arc(2.5, hy - 1, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // staff with cross / crescent
    ctx.strokeStyle = '#8a6a3a'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(bw + 7, 16); ctx.lineTo(bw + 9, -20); ctx.stroke();
    ctx.strokeStyle = cls === 'cleric' ? GOLD : '#c9b8e8';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(bw + 9, -30); ctx.lineTo(bw + 9, -16);
    ctx.moveTo(bw + 3, -25); ctx.lineTo(bw + 15, -25);
    ctx.stroke();
  } else if (cls === 'rogue') {
    ctx.strokeStyle = trim; // hood ring + mask
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(0, hy - 1, 10, Math.PI * 0.72, Math.PI * 2.28); ctx.stroke();
    ctx.fillStyle = '#2c2145';
    ctx.fillRect(-8, hy + 1, 16, 6);
    // daggers
    ctx.strokeStyle = '#dfe6f0'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bw + 6, 2); ctx.lineTo(bw + 14, -8);
    ctx.moveTo(-bw - 5, 4); ctx.lineTo(-bw - 13, -4);
    ctx.stroke();
  } else if (cls === 'brigand') {
    ctx.fillStyle = '#8c2f35'; // bandana
    ctx.beginPath(); ctx.arc(0, hy - 2, 10, Math.PI, 0); ctx.fill();
    ctx.fillRect(-10, hy - 4, 20, 4);
    // axe
    ctx.strokeStyle = '#6d4a26'; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.moveTo(bw + 5, 8); ctx.lineTo(bw + 13, -14); ctx.stroke();
    ctx.fillStyle = '#b9c0ca';
    ctx.beginPath();
    ctx.moveTo(bw + 13, -16);
    ctx.quadraticCurveTo(bw + 24, -12, bw + 21, -2);
    ctx.quadraticCurveTo(bw + 15, -6, bw + 12, -6);
    ctx.closePath(); ctx.fill();
  } else if (cls === 'brute') {
    ctx.fillStyle = main; // heavy brow + tusks
    ctx.fillRect(-10, hy - 8, 20, 6);
    ctx.fillStyle = '#f2ead8';
    ctx.beginPath();
    ctx.moveTo(-6, hy + 7); ctx.lineTo(-4, hy + 1); ctx.lineTo(-2, hy + 7);
    ctx.moveTo(6, hy + 7); ctx.lineTo(4, hy + 1); ctx.lineTo(2, hy + 7);
    ctx.closePath(); ctx.fill();
    // club
    ctx.strokeStyle = '#6d4a26'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(bw + 6, 4); ctx.lineTo(bw + 15, -16); ctx.stroke();
    ctx.fillStyle = '#7d5a34';
    ctx.beginPath(); ctx.arc(bw + 16, -18, 7, 0, Math.PI * 2); ctx.fill();
  } else if (cls === 'boss') {
    // horned crown
    ctx.fillStyle = '#2b0d0d';
    ctx.beginPath();
    ctx.moveTo(-9, hy - 6);
    ctx.quadraticCurveTo(-20, hy - 18, -17, hy - 28);
    ctx.quadraticCurveTo(-11, hy - 16, -5, hy - 12);
    ctx.moveTo(9, hy - 6);
    ctx.quadraticCurveTo(20, hy - 18, 17, hy - 28);
    ctx.quadraticCurveTo(11, hy - 16, 5, hy - 12);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#571616';
    ctx.beginPath(); ctx.arc(0, hy - 3, 10.5, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#ff5a3c'; // ember eyes
    ctx.beginPath();
    ctx.arc(-3.5, hy - 1, 1.7, 0, Math.PI * 2);
    ctx.arc(3.5, hy - 1, 1.7, 0, Math.PI * 2);
    ctx.fill();
    // greatsword, ember-edged
    ctx.strokeStyle = '#3a3f47'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(bw + 6, 8); ctx.lineTo(bw + 20, -30); ctx.stroke();
    ctx.strokeStyle = '#ff7a3c'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(bw + 9, 3); ctx.lineTo(bw + 20, -28); ctx.stroke();
    // spiked pauldrons
    ctx.fillStyle = trim;
    for (const sx of [-bw - 2, bw + 2]) {
      ctx.beginPath(); ctx.arc(sx, -13, 8, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(sx - 3, -19); ctx.lineTo(sx, -27); ctx.lineTo(sx + 3, -19);
      ctx.closePath(); ctx.fill();
    }
  } else if (cls === 'skeleton') {
    ctx.strokeStyle = '#cfc8b2'; ctx.lineWidth = 3.5; // spear
    ctx.beginPath(); ctx.moveTo(bw + 7, 14); ctx.lineTo(bw + 11, -24); ctx.stroke();
    ctx.fillStyle = '#b9c0ca';
    ctx.beginPath();
    ctx.moveTo(bw + 11, -32); ctx.lineTo(bw + 7, -22); ctx.lineTo(bw + 15, -22);
    ctx.closePath(); ctx.fill();
  }

  if (dim) {
    ctx.fillStyle = 'rgba(24,20,28,0.45)';
    ctx.beginPath();
    ctx.ellipse(0, -2, 24, 34, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  void side;
  ctx.restore();
}

// ---------------- board + overlays ----------------

function drawBoard(ctx, state, ui) {
  const time = ui.time || 0;
  // frame
  rr(ctx, BOARD.x - 6, BOARD.y - 6, COLS * BOARD.tile + 12, ROWS * BOARD.tile + 12, 12);
  ctx.fillStyle = '#2c2118';
  ctx.fill();
  ctx.strokeStyle = 'rgba(232,179,75,0.7)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.save();
  if (ui.shake > 0) {
    ctx.translate((Math.random() - 0.5) * ui.shake, (Math.random() - 0.5) * ui.shake);
  }
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) drawTile(ctx, state, x, y, time);
  }
  // grid
  ctx.strokeStyle = 'rgba(20,26,18,0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= COLS; x++) {
    ctx.moveTo(BOARD.x + x * BOARD.tile, BOARD.y);
    ctx.lineTo(BOARD.x + x * BOARD.tile, BOARD.y + ROWS * BOARD.tile);
  }
  for (let y = 0; y <= ROWS; y++) {
    ctx.moveTo(BOARD.x, BOARD.y + y * BOARD.tile);
    ctx.lineTo(BOARD.x + COLS * BOARD.tile, BOARD.y + y * BOARD.tile);
  }
  ctx.stroke();

  const t = BOARD.tile;
  const pulse = 0.5 + 0.5 * Math.sin(time * 5);
  // attack-range overlay (red) under movement overlay (blue)
  if (ui.attackTiles) {
    for (const k of ui.attackTiles) {
      if (ui.moveTiles && ui.moveTiles.has(k)) continue;
      const [x, y] = k.split(',').map(Number);
      ctx.fillStyle = `rgba(235,60,40,${0.34 + pulse * 0.14})`;
      ctx.fillRect(BOARD.x + x * t + 1, BOARD.y + y * t + 1, t - 2, t - 2);
    }
  }
  if (ui.moveTiles) {
    for (const node of ui.moveTiles.values()) {
      ctx.fillStyle = `rgba(70,150,255,${0.34 + pulse * 0.12})`;
      ctx.fillRect(BOARD.x + node.x * t + 1, BOARD.y + node.y * t + 1, t - 2, t - 2);
      ctx.strokeStyle = 'rgba(180,220,255,0.75)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(BOARD.x + node.x * t + 2, BOARD.y + node.y * t + 2, t - 4, t - 4);
    }
  }
  // telegraphed Emberfall
  if (state.telegraph) {
    for (const [x, y] of state.telegraph.tiles) {
      ctx.fillStyle = `rgba(255,60,20,${0.34 + pulse * 0.22})`;
      ctx.fillRect(BOARD.x + x * t + 1, BOARD.y + y * t + 1, t - 2, t - 2);
      ctx.strokeStyle = '#ffb03c';
      ctx.lineWidth = 2;
      ctx.strokeRect(BOARD.x + x * t + 3, BOARD.y + y * t + 3, t - 6, t - 6);
      text(ctx, '🔥', tileCX(x), tileCY(y) - 18, { font: `17px ${SANS}`, align: 'center' });
    }
  }
  // path preview
  if (ui.pathPreview && ui.pathPreview.length > 1) {
    ctx.strokeStyle = 'rgba(255,240,200,0.95)';
    ctx.lineWidth = 4;
    ctx.setLineDash([2, 9]);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ui.pathPreview.forEach((p, i) => {
      const cx = tileCX(p.x), cy = tileCY(p.y);
      if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // target markers
  if (ui.targetIds) {
    for (const u of state.units) {
      if (!u.alive || !ui.targetIds.has(u.id)) continue;
      const cx = tileCX(u.x), cy = tileCY(u.y);
      ctx.strokeStyle = ui.targeting === 'heal' ? '#7fe8a8' : '#ff5040';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 27 + pulse * 3, 0, Math.PI * 2);
      ctx.stroke();
      text(ctx, ui.targeting === 'heal' ? '✚' : '⚔', cx + 24, cy - 24,
        { font: `bold 17px ${SANS}`, color: ui.targeting === 'heal' ? '#7fe8a8' : '#ff7a6a', align: 'center' });
    }
  }
  // hover + keyboard cursor
  if (ui.hover) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(BOARD.x + ui.hover.x * t + 2, BOARD.y + ui.hover.y * t + 2, t - 4, t - 4);
  }
  if (ui.cursor && ui.screen === 'play') {
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([7, 5]);
    ctx.strokeRect(BOARD.x + ui.cursor.x * t + 4, BOARD.y + ui.cursor.y * t + 4, t - 8, t - 8);
    ctx.setLineDash([]);
  }

  drawUnits(ctx, state, ui);

  // projectiles
  for (const p of ui.projectiles || []) {
    const x = p.x1 + (p.x2 - p.x1) * p.t;
    const y = p.y1 + (p.y2 - p.y1) * p.t - Math.sin(p.t * Math.PI) * (p.arc || 26);
    if (p.kind === 'arrow') {
      const ang = Math.atan2(p.y2 - p.y1, p.x2 - p.x1);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(ang);
      ctx.strokeStyle = '#e8dcc0';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(11, 0); ctx.stroke();
      ctx.fillStyle = '#dfe6f0';
      ctx.beginPath();
      ctx.moveTo(17, 0); ctx.lineTo(9, -4); ctx.lineTo(9, 4);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    } else {
      const grad = ctx.createRadialGradient(x, y, 1, x, y, 15);
      grad.addColorStop(0, 'rgba(255,240,200,0.95)');
      grad.addColorStop(0.45, p.kind === 'hex' ? 'rgba(176,127,232,0.85)' : 'rgba(255,122,60,0.9)');
      grad.addColorStop(1, 'rgba(255,60,20,0)');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2); ctx.fill();
    }
  }

  // particles
  for (const p of ui.particles || []) {
    ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // floating combat numbers
  for (const f of ui.floaters || []) {
    const rise = f.t * 46;
    ctx.globalAlpha = Math.max(0, 1 - f.t / f.life);
    ctx.font = `bold ${f.size || 24}px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(20,12,8,0.9)';
    ctx.strokeText(f.text, f.x, f.y - rise);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y - rise);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawUnits(ctx, state, ui) {
  const sorted = [...state.units].sort((a, b) => a.y - b.y);
  for (const u of sorted) {
    if (!u.alive && !(ui.dying && ui.dying.has(u.id))) continue;
    let cx = u.px !== undefined ? u.px : tileCX(u.x);
    let cy = u.py !== undefined ? u.py : tileCY(u.y);
    if (ui.lunge && ui.lunge.unitId === u.id) {
      const k = Math.sin(Math.min(1, ui.lunge.t) * Math.PI);
      cx += ui.lunge.dx * k;
      cy += ui.lunge.dy * k;
    }
    const bob = u.alive && !u.acted ? Math.sin((ui.time || 0) * 3 + u.id * 1.7) * 1.6 : 0;
    const alpha = ui.dying && ui.dying.has(u.id) ? Math.max(0, 1 - ui.dying.get(u.id)) : 1;
    // selection ring
    if (ui.selectedId === u.id) {
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 26, 25, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (u.side === 'enemy') {
      ctx.fillStyle = 'rgba(220,50,40,0.85)';
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy + 30);
      ctx.lineTo(cx + 7, cy + 30);
      ctx.lineTo(cx, cy + 21);
      ctx.closePath();
      ctx.fill();
    }
    const size = CLASSES[u.cls].boss ? 84 : u.cls === 'brute' ? 72 : 62;
    drawFigure(ctx, u.cls, u.side, cx, cy + bob, size, u.side === 'player' ? 1 : -1, {
      acted: u.acted && u.side === 'player' && state.phase === 'player',
      flash: ui.flashIds && ui.flashIds.has(u.id),
      alpha,
    });
    if (!u.alive && !(ui.dying && ui.dying.has(u.id))) continue;
    // HP bar
    const hp = ui.hpOverride && ui.hpOverride.has(u.id) ? ui.hpOverride.get(u.id) : u.hp;
    const bw = 46;
    const bx = cx - bw / 2;
    const by = cy - (CLASSES[u.cls].boss ? 52 : 42);
    ctx.fillStyle = 'rgba(15,12,10,0.82)';
    rr(ctx, bx - 1.5, by - 1.5, bw + 3, 9, 3);
    ctx.fill();
    const frac = Math.max(0, hp / u.maxHp);
    ctx.fillStyle = frac > 0.5 ? '#5ec95e' : frac > 0.25 ? '#e8b34b' : '#e04a3c';
    if (frac > 0) ctx.fillRect(bx, by, bw * frac, 6);
    if (u.shield > 0) {
      ctx.fillStyle = '#7fc4e8';
      ctx.fillRect(bx, by, Math.min(bw, bw * (u.shield / u.maxHp)), 2.5);
    }
    // status + level pips
    let icons = '';
    if (u.poison > 0) icons += '☠';
    if (u.stunned) icons += '💫';
    if (u.shield > 0) icons += '🛡';
    if (icons) text(ctx, icons, cx + bw / 2 + 4, by + 3, { font: `12px ${SANS}` });
    if (u.side === 'player') {
      ctx.font = `bold 10px ${SANS}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(15,12,10,0.9)';
      ctx.strokeText('Lv' + u.level, bx + 2, by + 3.5);
      ctx.fillStyle = '#ffe9b8';
      ctx.fillText('Lv' + u.level, bx + 2, by + 3.5);
    }
    if (u.acted && u.side === 'player' && state.phase === 'player') {
      text(ctx, '✓', cx + 22, cy - 30, { font: `bold 18px ${SANS}`, color: '#9fd89f', align: 'center' });
    }
  }
}

// ---------------- side panel ----------------

function hpBar(ctx, x, y, w, hp, maxHp, shield = 0) {
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  rr(ctx, x, y, w, 13, 4);
  ctx.fill();
  const frac = Math.max(0, Math.min(1, hp / maxHp));
  ctx.fillStyle = frac > 0.5 ? '#5ec95e' : frac > 0.25 ? '#e8b34b' : '#e04a3c';
  if (frac > 0) {
    rr(ctx, x + 1, y + 1, (w - 2) * frac, 11, 3);
    ctx.fill();
  }
  if (shield > 0) {
    ctx.fillStyle = '#7fc4e8';
    ctx.fillRect(x + 1, y + 1, Math.min(w - 2, (w - 2) * (shield / maxHp)), 4);
  }
  text(ctx, `${Math.ceil(hp)} / ${maxHp}${shield ? `  (+${shield} shield)` : ''}`, x + w / 2, y + 7, {
    font: `bold 12px ${SANS}`, color: '#fff', align: 'center',
  });
}

function unitCard(ctx, state, ui, unit, x, y, w) {
  const c = CLASSES[unit.cls];
  panelBox(ctx, x, y, w, 232);
  // portrait
  ctx.save();
  rr(ctx, x + 10, y + 10, 76, 92, 8);
  ctx.clip();
  const grad = ctx.createLinearGradient(x, y, x, y + 102);
  grad.addColorStop(0, unit.side === 'player' ? '#3d4a2e' : '#4a2a2e');
  grad.addColorStop(1, '#241c16');
  ctx.fillStyle = grad;
  ctx.fillRect(x + 10, y + 10, 76, 92);
  drawFigure(ctx, unit.cls, unit.side, x + 48, y + 62, 78, unit.side === 'player' ? 1 : -1);
  ctx.restore();
  ctx.strokeStyle = 'rgba(232,179,75,0.6)';
  rr(ctx, x + 10, y + 10, 76, 92, 8);
  ctx.stroke();

  text(ctx, unit.name, x + 96, y + 24, { font: `bold 20px ${SERIF}`, color: PARCH });
  text(ctx, `${c.name}${c.title ? ' — ' + c.title : ''}`, x + 96, y + 46, { font: `13px ${SANS}`, color: '#cbb894' });
  text(ctx, `Lv ${unit.level}${unit.side === 'player' ? `   XP ${unit.xp}/100` : ''}`, x + 96, y + 66,
    { font: `bold 14px ${SANS}`, color: GOLD });
  const hp = ui.hpOverride && ui.hpOverride.has(unit.id) ? ui.hpOverride.get(unit.id) : unit.hp;
  hpBar(ctx, x + 96, y + 78, w - 110, hp, unit.maxHp, unit.shield);

  const range = c.range[0] === c.range[1] ? `${c.range[0]}` : `${c.range[0]}–${c.range[1]}`;
  const stats = [
    ['ATK', unit.atk + (c.magic ? ' ✦' : '')], ['DEF', unit.def], ['RES', unit.res],
    ['SPD', unit.spd], ['MOV', unit.mov], ['RNG', range],
  ];
  stats.forEach(([label, value], i) => {
    const sx = x + 14 + (i % 3) * 104;
    const sy = y + 122 + Math.floor(i / 3) * 26;
    text(ctx, label, sx, sy, { font: `bold 12px ${SANS}`, color: '#a89372' });
    text(ctx, String(value), sx + 40, sy, { font: `bold 16px ${SANS}`, color: PARCH });
  });
  text(ctx, `⚔ ${c.weapon}`, x + 14, y + 178, { font: `14px ${SANS}`, color: '#e8d9b8' });
  const status = [
    unit.poison > 0 ? `☠ Poison ${unit.poison}` : '',
    unit.stunned ? '💫 Stunned' : '',
    unit.shield > 0 ? `🛡 Shield ${unit.shield}` : '',
  ].filter(Boolean).join('   ');
  if (status) text(ctx, status, x + w - 14, y + 178, { font: `bold 13px ${SANS}`, color: '#ffb03c', align: 'right' });
  if (c.desc) wrap(ctx, c.desc, x + 14, y + 202, w - 28, 18, { font: `italic 13.5px ${SANS}`, color: '#a89372' });
  return y + 232;
}

function forecastCard(ctx, state, ui, x, y, w) {
  const fc = ui.forecast;
  const att = state.units.find((u) => u.id === fc.attId);
  const def = state.units.find((u) => u.id === fc.defId);
  if (!att || !def) return y;
  panelBox(ctx, x, y, w, 232, 'rgba(52,34,24,0.97)');
  text(ctx, fc.heal ? '✚  HEAL FORECAST' : '⚔  COMBAT FORECAST', x + w / 2, y + 20, {
    font: `bold 16px ${SANS}`, color: GOLD, align: 'center',
  });
  drawFigure(ctx, att.cls, att.side, x + 52, y + 72, 62, 1);
  drawFigure(ctx, def.cls, def.side, x + w - 52, y + 72, 62, -1);
  text(ctx, att.name, x + 52, y + 112, { font: `bold 13px ${SANS}`, color: PARCH, align: 'center' });
  text(ctx, def.name, x + w - 52, y + 112, { font: `bold 13px ${SANS}`, color: '#f0b8a8', align: 'center' });
  hpBar(ctx, x + 14, y + 124, 108, att.hp, att.maxHp, att.shield);
  hpBar(ctx, x + w - 122, y + 124, 108, def.hp, def.maxHp, def.shield);
  text(ctx, 'VS', x + w / 2, y + 66, { font: `bold 20px ${SERIF}`, color: GOLD, align: 'center' });

  if (fc.heal) {
    const amount = Math.min(def.maxHp - def.hp, 14 + Math.floor(att.res / 2));
    text(ctx, `Mends ${amount} HP`, x + w / 2, y + 168, { font: `bold 19px ${SANS}`, color: '#7fe8a8', align: 'center' });
    text(ctx, '+5 shield · cures poison', x + w / 2, y + 198, { font: `14px ${SANS}`, color: '#cbb894', align: 'center' });
    return y + 232;
  }
  const f = fc.f;
  const strikes = f.dbl ? ' ×2' : '';
  const lines = [
    [`DMG  ${f.dmg}${strikes}${f.backstab ? '  BACKSTAB!' : ''}`, f.backstab ? '#c9a8ff' : '#ffd9a8'],
    [`HIT  ${f.hit}%      CRIT  ${f.crit}%`, PARCH],
    f.splash ? ['Splash: half dmg to adjacent foes', '#ffab7a'] : null,
    f.counter
      ? [`Counter: ${f.counter.dmg}${f.counter.dbl ? ' ×2' : ''} dmg · ${f.counter.hit}% hit`, '#f0a898']
      : ['No counterattack', '#9fd89f'],
  ].filter(Boolean);
  lines.forEach(([line, color], i) => {
    text(ctx, line, x + w / 2, y + 158 + i * 21, {
      font: `${i === 0 ? 'bold 19px' : '15px'} ${SANS}`, color, align: 'center',
    });
  });
  return y + 232;
}

function drawPanel(ctx, state, ui) {
  const x = PANEL.x;
  const w = PANEL.w;
  // objective box
  panelBox(ctx, x, 64, w, 104);
  text(ctx, '🎯 OBJECTIVE', x + 14, 84, { font: `bold 13px ${SANS}`, color: GOLD });
  wrap(ctx, state.map.objectiveText, x + 14, 106, w - 28, 19, { font: `bold 15px ${SANS}`, color: PARCH });
  const enemies = state.units.filter((u) => u.alive && u.side === 'enemy').length;
  const heroes = state.units.filter((u) => u.alive && u.side === 'player').length;
  if (state.telegraph) {
    text(ctx, '🔥 Emberfall next phase — move!', x + 14, 150, {
      font: `bold 14px ${SANS}`, color: '#ff9a6a',
    });
  } else {
    text(ctx, `Turn ${state.turn}  ·  Par ${state.map.par}  ·  Heroes ${heroes}  ·  Foes ${enemies}`,
      x + 14, 150, { font: `14px ${SANS}`, color: '#cbb894' });
  }

  // focus card: forecast, else selected / hovered unit, else chapter intro
  let y = 178;
  const focus = ui.forecast ? null
    : state.units.find((u) => u.id === ui.selectedId && u.alive)
      || (ui.hover && state.units.find((u) => u.alive && u.x === ui.hover.x && u.y === ui.hover.y));
  if (ui.forecast) y = forecastCard(ctx, state, ui, x, y, w);
  else if (focus) y = unitCard(ctx, state, ui, focus, x, y, w);
  else {
    panelBox(ctx, x, y, w, 232);
    text(ctx, '📜 WAR COUNCIL', x + 14, y + 22, { font: `bold 13px ${SANS}`, color: GOLD });
    wrap(ctx, state.map.intro, x + 14, y + 48, w - 28, 20, { font: `15px ${SANS}`, color: PARCH });
    text(ctx, 'Select a hero to move and strike.', x + 14, y + 176, { font: `italic 14px ${SANS}`, color: '#a89372' });
    text(ctx, 'Blue = move · Red = attack reach', x + 14, y + 200, { font: `14px ${SANS}`, color: '#a89372' });
    y += 232;
  }

  // terrain / hint line
  const hintTile = ui.hover || (focus ? { x: focus.x, y: focus.y } : null);
  y += 10;
  panelBox(ctx, x, y, w, 54);
  if (hintTile) {
    const terr = terrainAt(state, hintTile.x, hintTile.y);
    const bits = [];
    if (terr.cost === Infinity) bits.push('impassable');
    else if (terr.cost > 1) bits.push(`move cost ${terr.cost}`);
    if (terr.def) bits.push(`+${terr.def} DEF`);
    if (terr.avo) bits.push(`+${terr.avo} avoid`);
    if (terr.heal) bits.push(`heals ${terr.heal}/turn`);
    if (terr.rangeBonus) bits.push('+1 range, +10 hit (ranged)');
    text(ctx, `🌲 ${terr.name}`, x + 14, y + 18, { font: `bold 15px ${SANS}`, color: PARCH });
    text(ctx, bits.join(' · ') || 'no bonus', x + 14, y + 39, { font: `13px ${SANS}`, color: '#cbb894' });
  } else {
    text(ctx, ui.hint || 'Click a hero · Tab cycles · E ends turn', x + 14, y + 27,
      { font: `14px ${SANS}`, color: '#cbb894' });
  }
  if (ui.hint && hintTile) {
    text(ctx, ui.hint, x + w - 14, y + 18, { font: `bold 13px ${SANS}`, color: GOLD, align: 'right' });
  }

  // battle log
  y += 64;
  panelBox(ctx, x, y, w, 92);
  text(ctx, '⚔ BATTLE LOG', x + 14, y + 16, { font: `bold 12px ${SANS}`, color: GOLD });
  state.log.slice(-4).forEach((line, i) => {
    const shown = line.length > 40 ? line.slice(0, 39) + '…' : line;
    text(ctx, shown, x + 14, y + 34 + i * 16, { font: `13px ${SANS}`, color: '#d8c8a8' });
  });
}

function drawTopBar(ctx, state, ui) {
  ctx.fillStyle = 'rgba(28,21,16,0.96)';
  ctx.fillRect(0, 0, VW, 52);
  ctx.fillStyle = GOLD;
  ctx.fillRect(0, 52, VW, 2);
  text(ctx, '🔥 EMBERFALL TACTICS', 18, 27, { font: `bold 21px ${SERIF}`, color: GOLD });
  text(ctx, state.map.name, 330, 27, { font: `16px ${SANS}`, color: PARCH });
  const phaseText = state.phase === 'player' ? '▶ PLAYER PHASE' : '☠ ENEMY PHASE';
  const phaseColor = state.phase === 'player' ? '#7fe8a8' : '#ff8a7a';
  rr(ctx, 928, 9, 200, 34, 8);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fill();
  ctx.strokeStyle = phaseColor;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  text(ctx, phaseText, 1028, 27, { font: `bold 16px ${SANS}`, color: phaseColor, align: 'center' });
  text(ctx, `Turn ${state.turn}`, 1195, 27, { font: `bold 18px ${SANS}`, color: PARCH, align: 'center' });
  void ui;
}

// ---------------- screens ----------------

function drawTitle(ctx, state, ui) {
  const grad = ctx.createLinearGradient(0, 0, 0, VH);
  grad.addColorStop(0, 'rgba(16,10,14,0.62)');
  grad.addColorStop(0.55, 'rgba(24,12,10,0.78)');
  grad.addColorStop(1, 'rgba(12,8,10,0.92)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VW, VH);
  // drifting embers
  for (let i = 0; i < 46; i++) {
    const ex = (hash(i, 3) * VW + ui.time * (8 + hash(i, 5) * 22)) % VW;
    const ey = VH - ((hash(i, 7) * VH + ui.time * (16 + hash(i, 11) * 34)) % VH);
    ctx.globalAlpha = 0.35 + hash(i, 13) * 0.6;
    ctx.fillStyle = i % 3 ? '#ff9a3c' : '#ffd76a';
    ctx.beginPath();
    ctx.arc(ex, ey, 1.4 + hash(i, 17) * 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  text(ctx, 'EMBERFALL', VW / 2, 118, { font: `bold 92px ${SERIF}`, color: GOLD, align: 'center' });
  text(ctx, 'T A C T I C S', VW / 2, 182, { font: `bold 40px ${SERIF}`, color: PARCH, align: 'center' });
  text(ctx, 'Five heroes. Three battlefields. One Ember Tyrant.', VW / 2, 226, {
    font: `italic 19px ${SERIF}`, color: '#d8c8a8', align: 'center',
  });

  // hero lineup
  const heroes = state.units.filter((u) => u.side === 'player');
  heroes.forEach((u, i) => {
    const cx = VW / 2 + (i - (heroes.length - 1) / 2) * 128;
    const bob = Math.sin(ui.time * 2.4 + i * 1.3) * 3;
    drawFigure(ctx, u.cls, u.side, cx, 322 + bob, 104, 1);
    text(ctx, u.name, cx, 388, { font: `bold 16px ${SANS}`, color: PARCH, align: 'center' });
    text(ctx, CLASSES[u.cls].name, cx, 408, { font: `13px ${SANS}`, color: '#a89372', align: 'center' });
  });
  // the tyrant looms on the right
  ctx.save();
  ctx.globalAlpha = 0.92;
  drawFigure(ctx, 'boss', 'enemy', 1092, 368, 300, -1);
  ctx.restore();
  text(ctx, 'Malachar awaits…', 1092, 540, { font: `italic 17px ${SERIF}`, color: '#e8a898', align: 'center' });
  text(ctx, 'Grid tactics · terrain, flanking & forecasts · boss telegraphs · permadeath optional',
    VW / 2, 436, { font: `14px ${SANS}`, color: '#cbb894', align: 'center' });
}

function drawHelp(ctx, ui) {
  ctx.fillStyle = 'rgba(10,8,10,0.78)';
  ctx.fillRect(0, 0, VW, VH);
  panelBox(ctx, 190, 56, 900, 560, 'rgba(34,26,20,0.98)');
  text(ctx, '📖 HOW TO PLAY', VW / 2, 96, { font: `bold 32px ${SERIF}`, color: GOLD, align: 'center' });
  const left = [
    ['Goal', 'Win each chapter: rout the foe, seize the gate, or slay Malachar. Heroes level up between chapters.'],
    ['Your turn', 'Click a hero: blue tiles are movement, red tiles are where they can strike after moving. Click a tile to move, or click a foe in reach to preview the fight, then confirm.'],
    ['Forecast', 'Every attack shows damage, hit %, crit % and the counterattack before you commit. Speed 4+ higher strikes twice.'],
    ['Terrain', 'Forest +2 DEF/+20 avoid · Hill +1 range & aim for archers · Fort heals 6/turn · Rivers block all but bridges.'],
  ];
  const right = [
    ['Heroes', 'Knight shields himself · Archer snipes 2–3 tiles · Mage fire splashes · Cleric heals + shields · Rogue Backstabs when an ally stands opposite the target (+4 dmg, +35 crit).'],
    ['Status', '☠ Poison drains 4 HP/turn · 💫 Stun skips a turn · 🛡 Shields absorb damage first.'],
    ['Boss', 'Malachar paints a 3×3 patch red, then Emberfall burns it for 12 next enemy phase. Get out of the fire!'],
    ['Keys', 'Arrows/WASD cursor · Enter confirm · Esc cancel · Tab next hero · U undo move · E end turn · H help · M mute. Mouse & touch work too.'],
  ];
  const column = (items, x) => {
    let y = 140;
    for (const [head, body] of items) {
      text(ctx, head, x, y, { font: `bold 17px ${SANS}`, color: GOLD });
      y = wrap(ctx, body, x, y + 24, 400, 20, { font: `15px ${SANS}`, color: PARCH }) + 14;
    }
  };
  column(left, 230);
  column(right, 680);
  void ui;
}

function drawEnd(ctx, state, ui) {
  ctx.fillStyle = 'rgba(10,8,10,0.72)';
  ctx.fillRect(0, 0, VW, VH);
  panelBox(ctx, 340, 92, 600, 452, 'rgba(34,26,20,0.98)');
  const victory = ui.screen === 'victory';
  text(ctx, victory ? '🏆 VICTORY' : '☠ DEFEAT', VW / 2, 152, {
    font: `bold 54px ${SERIF}`, color: victory ? GOLD : '#ff8a7a', align: 'center',
  });
  text(ctx, state.map.name, VW / 2, 198, { font: `16px ${SANS}`, color: '#cbb894', align: 'center' });
  if (victory) {
    const stars = state.turn <= state.map.par ? 3 : state.turn <= state.map.par + 3 ? 2 : 1;
    text(ctx, '★'.repeat(stars) + '☆'.repeat(3 - stars), VW / 2, 240, {
      font: `44px ${SANS}`, color: GOLD, align: 'center',
    });
    text(ctx, `Cleared in ${state.turn} turns (par ${state.map.par})`, VW / 2, 282, {
      font: `16px ${SANS}`, color: PARCH, align: 'center',
    });
  } else {
    text(ctx, 'The ember line breaks… but legends retry.', VW / 2, 246, {
      font: `italic 17px ${SERIF}`, color: PARCH, align: 'center',
    });
  }
  text(ctx, `Foes felled ${state.stats.kills}   ·   Heroes fallen ${state.stats.falls}   ·   Heals ${state.stats.heals}`,
    VW / 2, 322, { font: `15px ${SANS}`, color: '#d8c8a8', align: 'center' });
  // roster recap
  const heroes = state.units.filter((u) => u.heroIndex >= 0);
  heroes.forEach((u, i) => {
    const cx = VW / 2 + (i - (heroes.length - 1) / 2) * 104;
    drawFigure(ctx, u.cls, u.side, cx, 408, 76, 1, { alpha: u.alive ? 1 : 0.35, acted: !u.alive });
    text(ctx, u.name, cx, 462, { font: `bold 13px ${SANS}`, color: PARCH, align: 'center' });
    text(ctx, u.alive ? `Lv ${u.level} · ${Math.ceil(u.hp)} HP` : (state.permadeath ? 'Fallen forever' : 'Retreated'),
      cx, 482, { font: `12px ${SANS}`, color: u.alive ? '#a89372' : '#ff8a7a', align: 'center' });
  });
  if (victory && ui.hasNext) {
    text(ctx, 'The squad marches on — levels and wounds carry over.', VW / 2, 520, {
      font: `italic 15px ${SERIF}`, color: '#cbb894', align: 'center',
    });
  }
  if (victory && !ui.hasNext && state.mode === 'campaign') {
    text(ctx, 'Malachar is ash. Emberfall is free — thank you for playing!', VW / 2, 520, {
      font: `italic 15px ${SERIF}`, color: GOLD, align: 'center',
    });
  }
}

/** Draw one full frame. ui carries screen, overlays, animation state and the caption. */
export function draw(ctx, state, ui) {
  ctx.fillStyle = '#171310';
  ctx.fillRect(0, 0, VW, VH);
  drawBoard(ctx, state, ui);
  if (ui.screen === 'play') {
    drawPanel(ctx, state, ui);
    drawTopBar(ctx, state, ui);
  }

  if (ui.banner) {
    const a = Math.max(0, Math.min(1, ui.banner.t / 0.25, (ui.banner.life - ui.banner.t) / 0.35));
    ctx.globalAlpha = a;
    const bw = 560;
    rr(ctx, VW / 2 - bw / 2, 300, bw, 104, 14);
    ctx.fillStyle = 'rgba(24,17,12,0.92)';
    ctx.fill();
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 2;
    ctx.stroke();
    text(ctx, ui.banner.text, VW / 2, 340, { font: `bold 38px ${SERIF}`, color: GOLD, align: 'center' });
    if (ui.banner.sub) {
      text(ctx, ui.banner.sub, VW / 2, 378, { font: `16px ${SANS}`, color: PARCH, align: 'center' });
    }
    ctx.globalAlpha = 1;
  }

  if (ui.screen === 'title') drawTitle(ctx, state, ui);
  else if (ui.screen === 'help') drawHelp(ctx, ui);
  else if (ui.screen === 'victory' || ui.screen === 'defeat') drawEnd(ctx, state, ui);
  drawButtons(ctx, ui);

  if (ui.caption) {
    ctx.font = `bold 15px ${SANS}`;
    const w = ctx.measureText(ui.caption).width + 28;
    rr(ctx, 14, VH - 42, w, 30, 8);
    ctx.fillStyle = 'rgba(16,12,10,0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(232,179,75,0.65)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    text(ctx, ui.caption, 28, VH - 26, { font: `bold 15px ${SANS}`, color: PARCH });
  }
}

export { TERRAIN, key };
