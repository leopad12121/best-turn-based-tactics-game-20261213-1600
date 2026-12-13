// ASHEN BANNER — a turn-based squad tactics game.
// Four heroes, three fights on the road north: pinewood ambush, a broken
// ford, and Karg the Ashen in his fort. Two action points a turn — move,
// strike, or spend one on a signature ability. Forest and ruin walls give
// cover, high ground gives aim, flanking gives courage, and between fights
// the banner drafts a blessing. Canvas 2D, synthesized audio, no library,
// no network. ?seed=N is deterministic; ?shot=title|battle|ability|blessing
// poses the screenshots.

import { COLS, ROWS, TERRAIN, HEROES, ENEMIES, ENCOUNTERS, BLESSINGS } from './data.js';
import { sfx, setMuted, isMuted } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1280, H = 720;
const TW = 80, TH = 40, OX = 396, OY = 168; // isometric tile metrics
const PANEL_X = 884;

const params = new URLSearchParams(location.search);
let seed = Number(params.get('seed') || 7) >>> 0;
function rng() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function ri(a, b) { return a + Math.floor(rng() * (b - a + 1)); }
function hash(x, y) { let h = (x * 374761393 + y * 668265263) ^ 0x5bf03635; h = (h ^ (h >> 13)) * 1274126177; return ((h ^ (h >> 16)) >>> 0) / 4294967295; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const key = (x, y) => x + ',' + y;

const G = {
  screen: 'title', // title | help | battle | blessing | victory | defeat
  enc: 0, turn: 1, phase: 'player', units: [], sel: null, mode: 'move',
  hover: null, mouse: { x: 0, y: 0 }, log: [], busy: 0, timers: [], now: 0,
  particles: [], floaters: [], projectiles: [], shake: 0, banner: null,
  mods: { hp: 0, dmg: 0, move: 0, hit: 0, ward: 0 }, choices: [],
  stats: { kills: 0, turns: 0, taken: 0 }, buttons: [], heroHp: null,
};

function iso(x, y) { return { x: OX + (x - y) * TW / 2, y: OY + (x + y) * TH / 2 }; }
function tileAt(mx, my) {
  const dx = (mx - OX) / (TW / 2), dy = (my - OY) / (TH / 2);
  const x = Math.round((dx + dy) / 2), y = Math.round((dy - dx) / 2);
  return (x >= 0 && x < COLS && y >= 0 && y < ROWS) ? { x, y } : null;
}
function terrainAt(x, y) { return TERRAIN[ENCOUNTERS[G.enc].map[y][x]]; }
function unitAt(x, y) { return G.units.find(u => !u.dead && u.x === x && u.y === y) || null; }
function alive(side) { return G.units.filter(u => !u.dead && u.side === side); }
function say(text, color = '#e8ddc4') { G.log.push({ text, color }); if (G.log.length > 30) G.log.shift(); }
function delay(sec, fn) { G.timers.push({ at: G.now + sec, fn }); }
function showBanner(text, sub = '') { G.banner = { text, sub, t: 0 }; }

// ---------- setup ----------
function makeUnit(side, def, x, y, kind) {
  const p = iso(x, y);
  const bonusHp = side === 'hero' ? G.mods.hp : 0;
  return {
    id: kind + '-' + x + '-' + y, side, kind, name: def.name, role: def.role || def.name,
    x, y, px: p.x, py: p.y, hp: def.hp + bonusHp, maxhp: def.hp + bonusHp,
    move: def.move + (side === 'hero' ? G.mods.move : 0), range: def.range,
    dmg: def.dmg, weapon: def.weapon || '', color: def.color, trim: def.trim,
    skin: def.skin, scale: def.scale || 1, ability: def.ability || null,
    healer: !!def.healer, boss: !!def.boss, ap: 2, cd: 0, shielded: false,
    dead: false, flash: 0, lunge: null, anim: null, face: side === 'hero' ? 1 : -1,
    blurb: def.blurb || '',
  };
}
function startEncounter(idx, keepHp) {
  G.enc = idx; G.turn = 1; G.phase = 'player'; G.mode = 'move'; G.busy = 0;
  G.timers = []; G.projectiles = []; G.floaters = []; G.particles = [];
  const enc = ENCOUNTERS[idx];
  G.units = [];
  HEROES.forEach((h, i) => {
    const [x, y] = enc.heroes[i];
    const u = makeUnit('hero', h, x, y, h.id);
    if (keepHp && G.heroHp) u.hp = clamp(G.heroHp[i], Math.ceil(u.maxhp * 0.4), u.maxhp);
    G.units.push(u);
  });
  for (const [kind, x, y] of enc.foes) G.units.push(makeUnit('foe', ENEMIES[kind], x, y, kind));
  G.sel = G.units[0];
  G.log = [];
  say(enc.title, '#f0c96a');
  say(enc.intro);
  say('Your move. Click a hero, then a blue tile — or an enemy in range.');
  G.screen = 'battle';
  showBanner(enc.title, enc.intro);
}
function newGame() {
  G.mods = { hp: 0, dmg: 0, move: 0, hit: 0, ward: 0 };
  G.stats = { kills: 0, turns: 0, taken: 0 };
  G.heroHp = null;
  startEncounter(0, false);
}

// ---------- movement ----------
function reachable(u) {
  // Dijkstra over terrain costs; allies may be passed, foes block, nobody
  // may end on an occupied tile.
  const best = new Map([[key(u.x, u.y), { x: u.x, y: u.y, cost: 0, prev: null }]]);
  const open = [best.get(key(u.x, u.y))];
  while (open.length) {
    open.sort((a, b) => a.cost - b.cost);
    const cur = open.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = cur.x + dx, y = cur.y + dy;
      if (x < 0 || x >= COLS || y < 0 || y >= ROWS) continue;
      const t = terrainAt(x, y);
      if (t.block) continue;
      const occ = unitAt(x, y);
      if (occ && occ.side !== u.side) continue;
      const cost = cur.cost + t.cost;
      if (cost > u.move) continue;
      const k = key(x, y);
      if (!best.has(k) || cost < best.get(k).cost) {
        const node = { x, y, cost, prev: cur };
        best.set(k, node); open.push(node);
      }
    }
  }
  const out = new Map();
  for (const [k, n] of best) {
    if (n.cost === 0) continue;
    if (unitAt(n.x, n.y)) continue;
    const path = [];
    for (let c = n; c; c = c.prev) path.unshift({ x: c.x, y: c.y });
    out.set(k, { x: n.x, y: n.y, cost: n.cost, path });
  }
  return out;
}
function moveUnit(u, dest, done) {
  u.ap -= 1;
  u.face = dest.x >= u.x ? 1 : -1;
  u.x = dest.x; u.y = dest.y;
  u.anim = { path: dest.path.map(p => iso(p.x, p.y)), seg: 0, t: 0 };
  G.busy++;
  sfx.move();
  const step = () => {
    if (!u.anim) { G.busy--; if (done) done(); return; }
    delay(0.05, step);
  };
  delay(0.05, step);
}

// ---------- combat ----------
function coverOf(u) {
  let c = terrainAt(u.x, u.y).cover;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = u.x + dx, y = u.y + dy;
    if (x >= 0 && x < COLS && y >= 0 && y < ROWS && ENCOUNTERS[G.enc].map[y][x] === '#')
      c = Math.max(c, 15);
  }
  return c;
}
function flanked(attacker, defender) {
  return G.units.some(u => !u.dead && u !== attacker && u.side === attacker.side && dist(u, defender) === 1);
}
function hitChance(a, d, opts = {}) {
  let c = a.range === 1 && !opts.ranged ? 88 : 82;
  if (!opts.ignoreCover) c -= coverOf(d);
  if (terrainAt(a.x, a.y).elev > terrainAt(d.x, d.y).elev) c += 10;
  if (terrainAt(d.x, d.y).elev > terrainAt(a.x, a.y).elev) c -= 8;
  if (flanked(a, d)) c += 15;
  if (a.side === 'hero') c += G.mods.hit;
  return clamp(c, 35, 97);
}
function floater(x, y, text, color, big = false) {
  const p = iso(x, y);
  G.floaters.push({ x: p.x, y: p.y - 74, text, color, t: 0, big });
}
function burst(x, y, color, n = 14, speed = 130) {
  const p = iso(x, y);
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, v = speed * (0.3 + rng() * 0.7);
    G.particles.push({ x: p.x, y: p.y - 30, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 70,
      life: 0.45 + rng() * 0.4, t: 0, color, r: 2 + rng() * 3 });
  }
}
function hurt(d, amount, source) {
  let dmg = amount;
  if (d.shielded) dmg = Math.ceil(dmg / 2);
  if (d.side === 'hero') dmg = Math.max(1, dmg - G.mods.ward);
  d.hp -= dmg; d.flash = 0.25;
  if (d.side === 'hero') G.stats.taken += dmg;
  floater(d.x, d.y, '-' + dmg, d.side === 'hero' ? '#ff8a7a' : '#ffd76a', dmg >= 10);
  burst(d.x, d.y, d.side === 'hero' ? '#c93b2e' : '#e8a33d', 10);
  if (d.hp <= 0 && !d.dead) {
    d.hp = 0; d.dead = true; d.deathT = 0;
    if (d.side === 'foe') G.stats.kills++;
    say(`${d.name} falls${source ? ' to ' + source : ''}.`, d.side === 'hero' ? '#ff8a7a' : '#a8d08a');
    sfx.die();
    burst(d.x, d.y, '#e8ddc4', 22, 170);
  }
  return dmg;
}
function resolveHit(a, d, opts = {}) {
  const chance = hitChance(a, d, opts);
  if (rng() * 100 >= chance) {
    floater(d.x, d.y, 'MISS', '#cfd6dd');
    say(`${a.name} misses ${d.name} (${chance}%).`);
    sfx.miss();
    return;
  }
  const crit = rng() < 0.1;
  let dmg = ri(a.dmg[0], a.dmg[1]) + (opts.bonus || 0) + (a.side === 'hero' ? G.mods.dmg : 0);
  if (crit) dmg = Math.round(dmg * 1.5);
  const dealt = hurt(d, dmg, a.name);
  say(`${a.name} hits ${d.name} for ${dealt}${crit ? ' — CRITICAL!' : ''}.`,
      crit ? '#ffd76a' : '#e8ddc4');
  if (crit) sfx.crit(); else sfx.hit();
}
function attack(a, d, opts = {}, done) {
  a.ap -= 1;
  a.face = d.x >= a.x ? 1 : -1;
  G.busy++;
  const finish = () => { G.busy--; checkEnd(); if (done) done(); };
  if (dist(a, d) === 1 && !opts.ranged) {
    const pa = iso(a.x, a.y), pd = iso(d.x, d.y);
    a.lunge = { dx: (pd.x - pa.x) * 0.45, dy: (pd.y - pa.y) * 0.45 - 6, t: 0 };
    sfx.swing();
    delay(0.22, () => { resolveHit(a, d, opts); delay(0.3, finish); });
  } else {
    sfx.bow();
    const pa = iso(a.x, a.y), pd = iso(d.x, d.y);
    G.projectiles.push({ x: pa.x, y: pa.y - 46, tx: pd.x, ty: pd.y - 34, t: 0,
      dur: 0.32 + dist(a, d) * 0.05, kind: opts.kind || (a.kind === 'mage' ? 'bolt' : 'arrow') });
    delay(0.34 + dist(a, d) * 0.05, () => { resolveHit(a, d, opts); delay(0.28, finish); });
  }
}
function useAbility(u, targetTile, done) {
  const ab = u.ability;
  u.ap -= 1; u.cd = ab.cd;
  G.busy++;
  const finish = () => { G.busy--; checkEnd(); if (done) done(); };
  if (u.kind === 'knight') {
    u.shielded = true;
    for (const ally of alive('hero')) if (dist(u, ally) <= 1) ally.shielded = true;
    say('Ser Brann raises the Shield Wall — half damage until your next turn.', '#9fc3e8');
    sfx.shield(); burst(u.x, u.y, '#9fc3e8', 18, 90);
    delay(0.45, finish);
  } else if (u.kind === 'ranger') {
    const d = unitAt(targetTile.x, targetTile.y);
    say('Wren looses a Piercing Shot, cover be damned.', '#a8d08a');
    G.busy--; // attack() re-takes the busy count and the AP — refund both
    u.ap += 1;
    attack(u, d, { ranged: true, ignoreCover: true, bonus: 3 }, done);
  } else if (u.kind === 'mage') {
    const pa = iso(u.x, u.y), pd = iso(targetTile.x, targetTile.y);
    G.projectiles.push({ x: pa.x, y: pa.y - 50, tx: pd.x, ty: pd.y - 16, t: 0, dur: 0.5, kind: 'fireball' });
    sfx.bow();
    delay(0.52, () => {
      sfx.boom(); G.shake = 9;
      burst(targetTile.x, targetTile.y, '#f07830', 42, 240);
      burst(targetTile.x, targetTile.y, '#ffd76a', 24, 160);
      say('Ilsa\'s fireball blooms over the field.', '#f0a24a');
      const victims = G.units.filter(v => !v.dead && dist(v, targetTile) <= 1);
      for (const v of victims) {
        if (rng() * 100 < 88) hurt(v, ri(6, 9) + G.mods.dmg, 'the fireball');
        else floater(v.x, v.y, 'MISS', '#cfd6dd');
      }
      delay(0.5, finish);
    });
  } else if (u.kind === 'cleric') {
    const d = unitAt(targetTile.x, targetTile.y);
    const healed = Math.min(11, d.maxhp - d.hp);
    d.hp += healed;
    floater(d.x, d.y, '+' + healed, '#8fe3a8', true);
    burst(d.x, d.y, '#8fe3a8', 18, 80);
    say(`Mother Odile mends ${d.name} for ${healed}.`, '#8fe3a8');
    sfx.heal();
    delay(0.5, finish);
  }
}
function abilityTargets(u) {
  // Returns a Set of tile keys the ability may be aimed at.
  const out = new Set();
  if (u.kind === 'knight') { out.add(key(u.x, u.y)); return out; }
  const range = u.kind === 'ranger' ? 5 : u.kind === 'mage' ? 4 : 3;
  for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) {
    if (dist(u, { x, y }) > range || dist(u, { x, y }) === 0 && u.kind !== 'cleric') continue;
    const occ = unitAt(x, y);
    if (u.kind === 'ranger' && !(occ && occ.side === 'foe')) continue;
    if (u.kind === 'cleric' && !(occ && occ.side === 'hero' && occ.hp < occ.maxhp)) continue;
    if (u.kind === 'mage' && terrainAt(x, y).block) continue;
    out.add(key(x, y));
  }
  if (u.kind === 'cleric' && u.hp < u.maxhp) out.add(key(u.x, u.y));
  return out;
}

// ---------- enemy AI ----------
function foeAct(u, done) {
  if (u.dead || alive('hero').length === 0) return done();
  const heroes = alive('hero');
  // Shamans mend the most wounded ally in reach before anything else.
  if (u.healer && u.ap > 0) {
    const hurtAlly = alive('foe').filter(f => f !== u && f.hp < f.maxhp * 0.65 && dist(u, f) <= 3)
      .sort((a, b) => a.hp / a.maxhp - b.hp / b.maxhp)[0];
    if (hurtAlly) {
      u.ap -= 1;
      const healed = Math.min(9, hurtAlly.maxhp - hurtAlly.hp);
      hurtAlly.hp += healed;
      floater(hurtAlly.x, hurtAlly.y, '+' + healed, '#7fd4c1', true);
      burst(hurtAlly.x, hurtAlly.y, '#7fd4c1', 14, 80);
      say(`The hex shaman stitches ${hurtAlly.name} back together (+${healed}).`, '#7fd4c1');
      sfx.heal();
      return delay(0.55, () => foeAct(u, done));
    }
  }
  // Karg cleaves everyone standing next to him.
  if (u.boss && u.ap > 0) {
    const adj = heroes.filter(h => dist(u, h) === 1);
    if (adj.length) {
      u.ap -= 1; G.busy++;
      sfx.swing(); G.shake = 5;
      say('Karg sweeps his greatsword in a terrible arc!', '#ff8a7a');
      delay(0.3, () => {
        for (const h of adj) resolveHit(u, h, { bonus: adj.length > 1 ? -2 : 0 });
        delay(0.4, () => { G.busy--; checkEnd(); foeAct(u, done); });
      });
      return;
    }
  }
  const inRange = heroes.filter(h => dist(u, h) <= u.range)
    .sort((a, b) => (a.hp - b.hp) || (hitChance(u, b) - hitChance(u, a)));
  if (inRange.length && u.ap > 0) {
    // Archers step back from a hero in their face if they still have AP to shoot after.
    if (u.range > 1 && dist(u, inRange[0]) === 1 && u.ap >= 2) return foeMove(u, () => foeAct(u, done));
    return attack(u, inRange[0], {}, () => foeAct(u, done));
  }
  if (u.ap > 0) return foeMove(u, () => foeAct(u, done));
  done();
}
function foeMove(u, done) {
  const reach = reachable(u);
  const heroes = alive('hero');
  let bestTile = null, bestScore = -1e9;
  const consider = (x, y, tile) => {
    const nearest = Math.min(...heroes.map(h => dist({ x, y }, h)));
    const canHit = heroes.some(h => dist({ x, y }, h) <= u.range);
    let score = -nearest * 10 + coverOf({ x, y }) * 0.35 + terrainAt(x, y).elev * 6;
    if (canHit) score += 60;
    if (u.range > 1 && nearest === 1) score -= 45;         // archers keep their distance
    if (u.range > 1 && nearest >= 3 && canHit) score += 18;
    if (u.healer) score -= Math.abs(nearest - 4) * 4;       // shamans hover behind the line
    score += hash(x * 7 + G.turn, y * 13) * 3;
    if (score > bestScore) { bestScore = score; bestTile = tile; }
  };
  consider(u.x, u.y, null);
  for (const t of reach.values()) consider(t.x, t.y, t);
  if (!bestTile) { u.ap -= 1; return delay(0.15, done); }
  moveUnit(u, bestTile, done);
}
function enemyTurn() {
  G.phase = 'enemy'; G.mode = 'move';
  showBanner('Enemy turn', 'The ash-clan moves.');
  sfx.foeTurn();
  const foes = alive('foe');
  let i = 0;
  const next = () => {
    if (G.screen !== 'battle') return;
    if (i >= foes.length) return playerTurn();
    const u = foes[i++];
    if (u.dead) return next();
    u.ap = 2;
    delay(0.32, () => foeAct(u, next));
  };
  delay(0.7, next);
}
function playerTurn() {
  G.phase = 'player'; G.turn++; G.stats.turns++;
  for (const u of alive('hero')) {
    u.ap = 2; u.shielded = false;
    if (u.cd > 0) u.cd--;
  }
  G.sel = alive('hero').find(u => u.ap > 0) || alive('hero')[0] || null;
  G.mode = 'move';
  showBanner('Your turn', `Turn ${G.turn} — ${alive('foe').length} foes remain.`);
  sfx.turn();
  say(`— Turn ${G.turn}. The banner is yours. —`, '#f0c96a');
}
function endPlayerTurn() {
  if (G.phase !== 'player' || G.busy > 0 || G.screen !== 'battle') return;
  for (const u of alive('hero')) u.ap = 0;
  enemyTurn();
}

// ---------- encounter end / blessings ----------
function checkEnd() {
  if (G.screen !== 'battle') return;
  if (alive('hero').length === 0) {
    G.screen = 'defeat'; sfx.lose();
    showBanner('The banner falls', '');
    return;
  }
  if (alive('foe').length === 0) {
    if (G.enc >= ENCOUNTERS.length - 1) {
      G.screen = 'victory'; sfx.win();
    } else {
      G.heroHp = HEROES.map(h => {
        const u = G.units.find(v => v.kind === h.id);
        return u.dead ? 0 : u.hp;
      });
      const pool = [...BLESSINGS];
      G.choices = [];
      while (G.choices.length < 3) G.choices.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
      G.screen = 'blessing'; sfx.bless();
    }
  }
}
function applyBlessing(b) {
  if (b.id === 'vigor') { G.mods.hp += 6; G.heroHp = G.heroHp.map(h => h + 6); }
  if (b.id === 'edge') G.mods.dmg += 1;
  if (b.id === 'swift') G.mods.move += 1;
  if (b.id === 'focus') G.mods.hit += 8;
  if (b.id === 'ward') G.mods.ward += 1;
  if (b.id === 'second') G.heroHp = G.heroHp.map(() => 999);
  say(`Blessing taken: ${b.name}.`, '#f0c96a');
  startEncounter(G.enc + 1, true);
}

// ---------- input ----------
function selectUnit(u) {
  G.sel = u; G.mode = 'move'; sfx.select();
}
function clickTile(t) {
  if (G.screen !== 'battle' || G.phase !== 'player' || G.busy > 0) return;
  const occ = unitAt(t.x, t.y);
  const u = G.sel;
  if (u && !u.dead && u.ap > 0 && G.mode === 'ability' && u.cd === 0) {
    if (abilityTargets(u).has(key(t.x, t.y))) {
      G.mode = 'move';
      return useAbility(u, t, () => afterAction(u));
    }
    G.mode = 'move'; // clicked elsewhere: cancel targeting, fall through
  }
  if (occ && occ.side === 'hero') return selectUnit(occ);
  if (!u || u.dead || u.ap <= 0) return;
  if (occ && occ.side === 'foe' && dist(u, occ) <= u.range)
    return attack(u, occ, {}, () => afterAction(u));
  const dest = reachable(u).get(key(t.x, t.y));
  if (dest) return moveUnit(u, dest, () => afterAction(u));
  if (occ && occ.side === 'foe') say(`${occ.name} is out of ${u.name}'s range (${u.range}). Move closer first.`, '#c9b48a');
}
function afterAction(u) {
  if (G.screen !== 'battle' || G.phase !== 'player') return;
  if (u.dead || u.ap <= 0) {
    const next = alive('hero').find(h => h.ap > 0);
    if (next) G.sel = next;
  }
  G.mode = 'move';
}
canvas.addEventListener('mousemove', (e) => {
  const r = canvas.getBoundingClientRect();
  G.mouse.x = (e.clientX - r.left) * W / r.width;
  G.mouse.y = (e.clientY - r.top) * H / r.height;
  G.hover = tileAt(G.mouse.x, G.mouse.y);
});
canvas.addEventListener('click', (e) => {
  const r = canvas.getBoundingClientRect();
  const mx = (e.clientX - r.left) * W / r.width;
  const my = (e.clientY - r.top) * H / r.height;
  for (const b of G.buttons) {
    if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
      if (!b.disabled) b.fn();
      return;
    }
  }
  const t = tileAt(mx, my);
  if (t) clickTile(t);
});
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'm') { setMuted(!isMuted()); return; }
  if (G.screen === 'title' && (k === 'enter' || k === ' ')) return newGame();
  if (G.screen === 'help' && (k === 'escape' || k === 'h')) { G.screen = G.returnTo || 'title'; return; }
  if (G.screen !== 'battle') return;
  if (k === 'h') { G.returnTo = 'battle'; G.screen = 'help'; return; }
  if (G.phase !== 'player' || G.busy > 0) return;
  if (k === 'tab') {
    e.preventDefault();
    const ready = alive('hero').filter(h => h.ap > 0);
    if (ready.length) selectUnit(ready[(ready.indexOf(G.sel) + 1) % ready.length]);
  } else if (k === ' ' || k === 'enter') { e.preventDefault(); endPlayerTurn(); }
  else if (k === 'escape') G.mode = 'move';
  else if (k === '2' || k === 'q') toggleAbility();
  else if (['1', '3', '4', '5'].includes(k)) {
    const idx = ['1', '3', '4', '5'].indexOf(k);
    const hero = G.units[idx];
    if (hero && !hero.dead) selectUnit(hero);
  }
});
function toggleAbility() {
  const u = G.sel;
  if (!u || u.dead || u.ap <= 0 || u.cd > 0 || G.phase !== 'player' || G.busy > 0) return;
  if (u.kind === 'knight') return useAbility(u, { x: u.x, y: u.y }, () => afterAction(u));
  G.mode = G.mode === 'ability' ? 'move' : 'ability';
  sfx.select();
  if (G.mode === 'ability') say(`Choose a target for ${u.ability.name}. Esc cancels.`, '#f0c96a');
}

// ---------- drawing helpers ----------
function diamond(cx, cy, w = TW, h = TH) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - h / 2); ctx.lineTo(cx + w / 2, cy);
  ctx.lineTo(cx, cy + h / 2); ctx.lineTo(cx - w / 2, cy);
  ctx.closePath();
}
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size = 16, color = '#e8ddc4', align = 'left', font = 'Georgia, serif', bold = false) {
  ctx.font = `${bold ? 'bold ' : ''}${size}px ${font}`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
function wrap(str, x, y, maxW, size = 15, color = '#e8ddc4', lh = 21, align = 'left') {
  ctx.font = `${size}px Georgia, serif`;
  const words = str.split(' ');
  let line = '', yy = y;
  for (const w of words) {
    if (ctx.measureText(line + ' ' + w).width > maxW && line) {
      text(line, x, yy, size, color, align); yy += lh; line = w;
    } else line = line ? line + ' ' + w : w;
  }
  if (line) text(line, x, yy, size, color, align);
  return yy + lh;
}
function button(x, y, w, h, label, fn, opts = {}) {
  const hov = G.mouse.x >= x && G.mouse.x <= x + w && G.mouse.y >= y && G.mouse.y <= y + h;
  ctx.save();
  rr(x, y, w, h, 8);
  ctx.fillStyle = opts.disabled ? 'rgba(70,64,58,0.85)'
    : opts.primary ? (hov ? '#b84a32' : '#9c3a28')
    : (hov ? 'rgba(90,76,58,0.95)' : 'rgba(52,46,40,0.92)');
  ctx.fill();
  ctx.strokeStyle = opts.primary ? '#e8a33d' : '#8a7a5c'; ctx.lineWidth = 1.5; ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, opts.size || 17,
       opts.disabled ? '#9a9186' : '#f4ead2', 'center', 'Georgia, serif', true);
  ctx.restore();
  G.buttons.push({ x, y, w, h, fn, disabled: !!opts.disabled });
}
function drawBackdrop(encIdx) {
  const sky = ENCOUNTERS[encIdx].sky;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, sky[0]); g.addColorStop(0.55, sky[1]); g.addColorStop(1, sky[2]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // low sun + drifting ash
  const sun = ctx.createRadialGradient(1186, 96, 8, 1186, 96, 170);
  sun.addColorStop(0, 'rgba(255,214,150,0.95)'); sun.addColorStop(0.25, 'rgba(244,164,90,0.55)');
  sun.addColorStop(1, 'rgba(244,164,90,0)');
  ctx.fillStyle = sun; ctx.fillRect(980, 0, 300, 300);
  ctx.fillStyle = '#ffe3ae'; ctx.beginPath(); ctx.arc(1186, 96, 25, 0, 7); ctx.fill();
  // far hills + ruined towers, two silhouette layers
  for (const [base, amp, col] of [[330, 90, 'rgba(52,58,78,0.55)'], [420, 70, 'rgba(38,44,54,0.75)']]) {
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 40)
      ctx.lineTo(x, base - Math.abs(Math.sin(x * 0.004 + base)) * amp - hash(x, base) * 26);
    ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = 'rgba(30,32,42,0.8)';
  for (const [x, h] of [[26, 120], [1180, 150], [1090, 90]]) {
    ctx.fillRect(x, 400 - h, 34, h + 190);
    ctx.fillRect(x - 5, 400 - h, 44, 12);
    ctx.fillRect(x + 12, 400 - h + 26, 9, 16);
  }
  // foreground meadow
  ctx.fillStyle = 'rgba(38,48,34,0.92)';
  ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(0, 618);
  for (let x = 0; x <= W; x += 64) ctx.lineTo(x, 606 + Math.sin(x * 0.006) * 16 + hash(x, 9) * 10);
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(24,34,24,0.95)';
  for (let i = 0; i < 16; i++) {
    const tx = hash(i, 21) * W, ty = 648 + hash(i, 22) * 60, s2 = 0.7 + hash(i, 23) * 0.9;
    for (let j = 0; j < 3; j++) {
      const wdt = (20 - j * 5) * s2, yy = ty - j * 15 * s2;
      ctx.beginPath(); ctx.moveTo(tx - wdt, yy); ctx.lineTo(tx + wdt, yy); ctx.lineTo(tx, yy - 22 * s2);
      ctx.closePath(); ctx.fill();
    }
  }
  // ash motes
  ctx.fillStyle = 'rgba(240,230,210,0.5)';
  for (let i = 0; i < 42; i++) {
    const x = (hash(i, 3) * W + G.now * (6 + hash(i, 4) * 12)) % W;
    const y = (hash(i, 5) * H + Math.sin(G.now * 0.7 + i) * 14 + H) % H;
    ctx.beginPath(); ctx.arc(x, y, 1.4, 0, 7); ctx.fill();
  }
}
function drawTile(x, y) {
  const ch = ENCOUNTERS[G.enc].map[y][x];
  const p = iso(x, y);
  const v = hash(x, y);
  const lift = ch === '^' ? 12 : 0;
  // side face for raised / sunken tiles
  if (lift || ch === '~') {
    ctx.fillStyle = ch === '~' ? '#2c4a5e' : '#5d4f38';
    ctx.beginPath();
    ctx.moveTo(p.x - TW / 2, p.y - lift); ctx.lineTo(p.x, p.y + TH / 2 - lift);
    ctx.lineTo(p.x + TW / 2, p.y - lift); ctx.lineTo(p.x + TW / 2, p.y);
    ctx.lineTo(p.x, p.y + TH / 2); ctx.lineTo(p.x - TW / 2, p.y);
    ctx.closePath(); ctx.fill();
  }
  diamond(p.x, p.y - lift);
  const fills = {
    '.': ['#7d8f57', '#86985e', '#74854f'], '=': ['#a98f63', '#b2986c', '#9f8559'],
    'f': ['#5f7a48', '#66824e', '#576f42'], '^': ['#9a8a5e', '#a39268', '#8f7f56'],
    '#': ['#8b8578', '#948d7e', '#807a6e'], '~': ['#3f6d8a', '#477791', '#38637d'],
  };
  ctx.fillStyle = fills[ch][Math.floor(v * 3)];
  ctx.fill();
  ctx.strokeStyle = 'rgba(30,36,26,0.35)'; ctx.lineWidth = 1; ctx.stroke();
  const cy = p.y - lift;
  if (ch === '=') { // road stones / bridge planks over the ford row
    ctx.strokeStyle = 'rgba(90,70,44,0.55)'; ctx.lineWidth = 2;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath(); ctx.moveTo(p.x - 20, cy + i * 7); ctx.lineTo(p.x + 20, cy + i * 7); ctx.stroke();
    }
  } else if (ch === '~') {
    ctx.strokeStyle = `rgba(190,225,240,${0.35 + 0.25 * Math.sin(G.now * 2 + x + y)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.x - 22, cy + Math.sin(G.now * 2 + x) * 2);
    ctx.quadraticCurveTo(p.x, cy - 5, p.x + 22, cy + Math.cos(G.now * 2 + y) * 2);
    ctx.stroke();
  } else if (ch === '^') {
    ctx.strokeStyle = 'rgba(70,58,36,0.6)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(p.x - 16, cy + 4); ctx.lineTo(p.x - 4, cy - 8); ctx.lineTo(p.x + 8, cy + 2); ctx.stroke();
    text('▲', p.x + 22, cy - 2, 11, 'rgba(60,48,28,0.8)', 'center');
  } else if (ch === '.') {
    ctx.strokeStyle = 'rgba(52,68,38,0.7)'; ctx.lineWidth = 1.6;
    for (let i = 0; i < 3; i++) {
      const gx = p.x + (hash(x * 3 + i, y) - 0.5) * 44, gy = cy + (hash(x, y * 3 + i) - 0.5) * 16;
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx - 2, gy - 6); ctx.moveTo(gx + 3, gy); ctx.lineTo(gx + 5, gy - 7); ctx.stroke();
    }
  }
  if (ch === 'f') {
    for (const [ox, oy, s] of [[-16, 2, 0.8], [8, -4, 1], [20, 6, 0.7]]) {
      const tx = p.x + ox, ty = cy + oy;
      ctx.fillStyle = '#5a4230'; ctx.fillRect(tx - 2, ty - 8 * s, 4, 9 * s);
      for (let i = 0; i < 3; i++) {
        const wdt = (17 - i * 4) * s, yy = ty - 8 * s - i * 11 * s;
        ctx.fillStyle = ['#33512f', '#3c5f36', '#466c3d'][i];
        ctx.beginPath(); ctx.moveTo(tx - wdt, yy); ctx.lineTo(tx + wdt, yy); ctx.lineTo(tx, yy - 16 * s);
        ctx.closePath(); ctx.fill();
      }
    }
  }
  if (ch === '#') {
    const hgt = 34 + v * 16, wdt = 30;
    ctx.fillStyle = '#6f6a5e';
    ctx.beginPath(); // left face
    ctx.moveTo(p.x - wdt, cy); ctx.lineTo(p.x, cy + TH / 4); ctx.lineTo(p.x, cy + TH / 4 - hgt);
    ctx.lineTo(p.x - wdt, cy - hgt); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#7e786a';
    ctx.beginPath(); // right face
    ctx.moveTo(p.x + wdt, cy); ctx.lineTo(p.x, cy + TH / 4); ctx.lineTo(p.x, cy + TH / 4 - hgt);
    ctx.lineTo(p.x + wdt, cy - hgt); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#9a9484';
    diamond(p.x, cy - hgt, wdt * 2, TH / 2); ctx.fill();
    ctx.strokeStyle = 'rgba(40,38,32,0.5)'; ctx.lineWidth = 1;
    for (let i = 1; i < 3; i++) {
      ctx.beginPath(); ctx.moveTo(p.x - wdt, cy - hgt * i / 3); ctx.lineTo(p.x, cy + TH / 4 - hgt * i / 3);
      ctx.lineTo(p.x + wdt, cy - hgt * i / 3); ctx.stroke();
    }
    ctx.fillStyle = '#5f7a48'; // moss
    ctx.beginPath(); ctx.ellipse(p.x - 12, cy - hgt + 3, 9, 4, 0.4, 0, 7); ctx.fill();
  }
}
function drawHighlights() {
  const u = G.sel;
  if (G.screen !== 'battle' || G.phase !== 'player' || !u || u.dead) return;
  if (u.ap > 0 && G.mode === 'move' && G.busy === 0) {
    for (const t of reachable(u).values()) {
      const p = iso(t.x, t.y), lift = ENCOUNTERS[G.enc].map[t.y][t.x] === '^' ? 12 : 0;
      diamond(p.x, p.y - lift, TW - 6, TH - 3);
      ctx.fillStyle = 'rgba(90,160,240,0.25)'; ctx.fill();
      ctx.strokeStyle = 'rgba(160,205,255,0.75)'; ctx.lineWidth = 1.4; ctx.stroke();
    }
    for (const f of alive('foe')) {
      if (dist(u, f) > u.range) continue;
      const p = iso(f.x, f.y);
      diamond(p.x, p.y, TW - 4, TH - 2);
      ctx.strokeStyle = '#ff6a55'; ctx.lineWidth = 2.4; ctx.stroke();
    }
  }
  if (u.ap > 0 && G.mode === 'ability') {
    for (const k of abilityTargets(u)) {
      const [x, y] = k.split(',').map(Number);
      const p = iso(x, y);
      diamond(p.x, p.y, TW - 6, TH - 3);
      ctx.fillStyle = 'rgba(240,160,60,0.36)'; ctx.fill();
      ctx.strokeStyle = '#ffb35c'; ctx.lineWidth = 1.6; ctx.stroke();
    }
    if (u.kind === 'mage' && G.hover && abilityTargets(u).has(key(G.hover.x, G.hover.y))) {
      for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) {
        if (dist(G.hover, { x, y }) > 1) continue;
        const p = iso(x, y);
        diamond(p.x, p.y, TW - 2, TH - 1);
        ctx.fillStyle = 'rgba(240,90,40,0.42)'; ctx.fill();
      }
    }
  }
  if (G.hover) {
    const p = iso(G.hover.x, G.hover.y);
    diamond(p.x, p.y, TW - 2, TH - 1);
    ctx.strokeStyle = 'rgba(255,244,210,0.9)'; ctx.lineWidth = 2; ctx.stroke();
  }
}

function drawUnit(u, px, py, big = false) {
  const s = u.scale * (big ? 1.9 : 1);
  const bob = u.dead ? 0 : Math.sin(G.now * 2.4 + u.x * 1.7 + u.y) * 1.6;
  const lift = terrainAt(u.x, u.y).elev ? 12 : 0;
  let ox = 0, oy = 0;
  if (u.lunge) { const t = u.lunge.t; const k = Math.sin(Math.min(1, t / 0.36) * Math.PI); ox = u.lunge.dx * k; oy = u.lunge.dy * k; }
  const x = px + ox, y = py - lift + oy;
  ctx.save();
  if (u.dead) ctx.globalAlpha = Math.max(0.25, 1 - (u.deathT || 0) * 0.8);
  // shadow + team ring
  ctx.fillStyle = 'rgba(20,24,18,0.4)';
  ctx.beginPath(); ctx.ellipse(px, py - lift + 4, 21 * s, 8 * s, 0, 0, 7); ctx.fill();
  if (!big) {
    ctx.strokeStyle = u.side === 'hero' ? '#6ab0f0' : '#e05545';
    ctx.lineWidth = G.sel === u && G.phase === 'player' ? 3 : 2;
    if (G.sel === u && G.phase === 'player') ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.ellipse(px, py - lift + 4, 24 * s, 10 * s, 0, 0, 7); ctx.stroke();
    ctx.setLineDash([]);
  }
  const f = u.face;
  const baseY = y + 2 + bob * 0.3, topY = y - 52 * s + bob;
  // cloak / body
  ctx.fillStyle = u.flash > 0 ? '#ffffff' : u.color;
  ctx.beginPath();
  ctx.moveTo(x - 15 * s, baseY);
  ctx.quadraticCurveTo(x - 13 * s, topY + 16 * s, x - 7 * s, topY + 12 * s);
  ctx.lineTo(x + 7 * s, topY + 12 * s);
  ctx.quadraticCurveTo(x + 13 * s, topY + 16 * s, x + 15 * s, baseY);
  ctx.quadraticCurveTo(x, baseY + 5 * s, x - 15 * s, baseY);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(24,20,16,0.55)'; ctx.lineWidth = 1.4; ctx.stroke();
  // trim sash + belt
  ctx.strokeStyle = u.trim; ctx.lineWidth = 3.4 * s;
  ctx.beginPath(); ctx.moveTo(x - 8 * s, topY + 20 * s); ctx.lineTo(x + 9 * s, baseY - 12 * s); ctx.stroke();
  ctx.fillStyle = '#3a2e22'; ctx.fillRect(x - 11 * s, baseY - 15 * s, 22 * s, 4.4 * s);
  ctx.fillStyle = u.trim; ctx.fillRect(x - 2.6 * s, baseY - 15.4 * s, 5.2 * s, 5.2 * s);
  // head
  const hy = topY + 4 * s;
  ctx.fillStyle = u.flash > 0 ? '#fff' : u.skin;
  ctx.beginPath(); ctx.arc(x, hy, 9.4 * s, 0, 7); ctx.fill();
  ctx.strokeStyle = 'rgba(24,20,16,0.5)'; ctx.lineWidth = 1.2; ctx.stroke();
  // eyes
  ctx.fillStyle = '#26221e';
  ctx.beginPath(); ctx.arc(x + f * 3.4 * s, hy, 1.4 * s, 0, 7); ctx.arc(x + f * 7 * s, hy, 1.4 * s, 0, 7); ctx.fill();
  const kind = u.kind;
  ctx.lineWidth = 2.6 * s; ctx.lineCap = 'round';
  if (kind === 'knight') {
    ctx.fillStyle = '#b9c4cf'; // helm dome + plume
    ctx.beginPath(); ctx.arc(x, hy - 1.6 * s, 10 * s, Math.PI, 0); ctx.fill();
    ctx.fillRect(x - 10 * s, hy - 2.4 * s, 20 * s, 3 * s);
    ctx.strokeStyle = '#c93b2e'; ctx.lineWidth = 4 * s;
    ctx.beginPath(); ctx.moveTo(x, hy - 11 * s); ctx.quadraticCurveTo(x - f * 10 * s, hy - 16 * s, x - f * 15 * s, hy - 6 * s); ctx.stroke();
    // shield
    ctx.fillStyle = '#3f6fb5'; ctx.strokeStyle = '#d8b45a'; ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.moveTo(x + f * 12 * s, topY + 18 * s); ctx.lineTo(x + f * 24 * s, topY + 20 * s);
    ctx.lineTo(x + f * 23 * s, baseY - 8 * s); ctx.lineTo(x + f * 17 * s, baseY - 2 * s);
    ctx.lineTo(x + f * 11 * s, baseY - 8 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
    text('✦', x + f * 17.4 * s, topY + 32 * s, 13 * s, '#f4d98a', 'center');
    // sword
    ctx.strokeStyle = '#dfe6ec'; ctx.lineWidth = 3.2 * s;
    ctx.beginPath(); ctx.moveTo(x - f * 12 * s, topY + 30 * s); ctx.lineTo(x - f * 24 * s, topY + 8 * s); ctx.stroke();
    ctx.strokeStyle = '#8a6b3a'; ctx.lineWidth = 2.6 * s;
    ctx.beginPath(); ctx.moveTo(x - f * 16 * s, topY + 22 * s); ctx.lineTo(x - f * 9 * s, topY + 27 * s); ctx.stroke();
  } else if (kind === 'ranger' || kind === 'archer') {
    ctx.fillStyle = u.color; // hood: crown + side drapes, face stays visible
    ctx.beginPath(); ctx.arc(x, hy - 4.2 * s, 11 * s, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
    ctx.fillRect(x - 11.4 * s, hy - 5 * s, 3.6 * s, 17 * s);
    ctx.fillRect(x + 7.8 * s, hy - 5 * s, 3.6 * s, 17 * s);
    // bow
    ctx.strokeStyle = '#7a5636'; ctx.lineWidth = 3 * s;
    ctx.beginPath(); ctx.arc(x + f * 15 * s, topY + 28 * s, 17 * s, -1.25, 1.25, f < 0); ctx.stroke();
    ctx.strokeStyle = 'rgba(240,235,220,0.85)'; ctx.lineWidth = 1.1 * s;
    const bx = x + f * 15 * s + Math.cos(1.25) * 17 * s * f;
    ctx.beginPath(); ctx.moveTo(bx, topY + 28 * s - Math.sin(1.25) * 17 * s);
    ctx.lineTo(bx, topY + 28 * s + Math.sin(1.25) * 17 * s); ctx.stroke();
    ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = 2.2 * s; // quiver
    ctx.beginPath(); ctx.moveTo(x - f * 10 * s, topY + 16 * s); ctx.lineTo(x - f * 15 * s, topY + 34 * s); ctx.stroke();
  } else if (kind === 'mage') {
    ctx.fillStyle = '#5e2a44'; // pointed hat
    ctx.beginPath(); ctx.moveTo(x - 13 * s, hy - 4 * s); ctx.lineTo(x + 13 * s, hy - 4 * s);
    ctx.lineTo(x + f * 4 * s, hy - 30 * s); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#f0a24a'; ctx.lineWidth = 2.4 * s;
    ctx.beginPath(); ctx.moveTo(x - 12 * s, hy - 5 * s); ctx.lineTo(x + 12 * s, hy - 5 * s); ctx.stroke();
    // staff with ember orb
    ctx.strokeStyle = '#6b4a2e'; ctx.lineWidth = 3 * s;
    ctx.beginPath(); ctx.moveTo(x + f * 14 * s, baseY); ctx.lineTo(x + f * 17 * s, topY - 8 * s); ctx.stroke();
    const glow = ctx.createRadialGradient(x + f * 17 * s, topY - 13 * s, 1, x + f * 17 * s, topY - 13 * s, 16 * s);
    glow.addColorStop(0, 'rgba(255,190,90,0.95)'); glow.addColorStop(1, 'rgba(240,110,40,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x + f * 17 * s, topY - 13 * s, 16 * s, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffb35c'; ctx.beginPath(); ctx.arc(x + f * 17 * s, topY - 13 * s, 5 * s, 0, 7); ctx.fill();
  } else if (kind === 'cleric') {
    ctx.fillStyle = '#f0ead8'; // wimple + circlet
    ctx.beginPath(); ctx.arc(x, hy - 1 * s, 11 * s, Math.PI, 0); ctx.fill();
    ctx.fillRect(x - 11 * s, hy - 2 * s, 4.6 * s, 17 * s); ctx.fillRect(x + 6.4 * s, hy - 2 * s, 4.6 * s, 17 * s);
    ctx.strokeStyle = '#d8b45a'; ctx.lineWidth = 2.6 * s;
    ctx.beginPath(); ctx.arc(x, hy - 2.4 * s, 9.6 * s, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    text('☀', x, topY + 30 * s, 17 * s, '#d8a83d', 'center');
    ctx.strokeStyle = '#8a6b3a'; ctx.lineWidth = 3 * s; // mace
    ctx.beginPath(); ctx.moveTo(x + f * 13 * s, topY + 36 * s); ctx.lineTo(x + f * 20 * s, topY + 14 * s); ctx.stroke();
    ctx.fillStyle = '#d8b45a'; ctx.beginPath(); ctx.arc(x + f * 21 * s, topY + 11 * s, 6 * s, 0, 7); ctx.fill();
  } else if (kind === 'goblin') {
    ctx.fillStyle = u.skin; // long ears
    for (const d of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(x + d * 8 * s, hy - 3 * s); ctx.lineTo(x + d * 20 * s, hy - 10 * s);
      ctx.lineTo(x + d * 9 * s, hy + 3 * s); ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#cfd6dd'; ctx.lineWidth = 2.8 * s; // dagger
    ctx.beginPath(); ctx.moveTo(x + f * 12 * s, topY + 32 * s); ctx.lineTo(x + f * 22 * s, topY + 18 * s); ctx.stroke();
  } else if (kind === 'orc' || kind === 'warlord') {
    ctx.fillStyle = '#e8e2d2'; // tusks
    for (const d of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(x + d * 5 * s, hy + 7 * s); ctx.lineTo(x + d * 7.4 * s, hy + 1 * s);
      ctx.lineTo(x + d * 8.6 * s, hy + 7 * s); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#4c4c52'; // pauldrons
    for (const d of [-1, 1]) { ctx.beginPath(); ctx.arc(x + d * 13 * s, topY + 17 * s, 8 * s, 0, 7); ctx.fill(); }
    if (kind === 'warlord') {
      ctx.strokeStyle = '#d8cfb8'; ctx.lineWidth = 4.4 * s; // horns
      for (const d of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(x + d * 8 * s, hy - 6 * s);
        ctx.quadraticCurveTo(x + d * 19 * s, hy - 14 * s, x + d * 21 * s, hy - 26 * s); ctx.stroke();
      }
      ctx.fillStyle = '#c93b2e'; // cape
      ctx.beginPath(); ctx.moveTo(x - f * 8 * s, topY + 14 * s); ctx.lineTo(x - f * 24 * s, baseY + 2 * s);
      ctx.lineTo(x - f * 6 * s, baseY); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#dfe6ec'; ctx.lineWidth = 4.4 * s; // greatsword
      ctx.beginPath(); ctx.moveTo(x + f * 13 * s, topY + 38 * s); ctx.lineTo(x + f * 27 * s, topY + 2 * s); ctx.stroke();
    } else {
      ctx.strokeStyle = '#7a5636'; ctx.lineWidth = 3.4 * s; // axe haft
      ctx.beginPath(); ctx.moveTo(x + f * 12 * s, topY + 40 * s); ctx.lineTo(x + f * 21 * s, topY + 10 * s); ctx.stroke();
      ctx.fillStyle = '#9aa4ae';
      ctx.beginPath(); ctx.moveTo(x + f * 21 * s, topY + 6 * s); ctx.lineTo(x + f * 31 * s, topY + 12 * s);
      ctx.lineTo(x + f * 29 * s, topY + 24 * s); ctx.lineTo(x + f * 20 * s, topY + 20 * s); ctx.closePath(); ctx.fill();
    }
  } else if (kind === 'shaman') {
    ctx.fillStyle = '#e8e2d2'; // bone mask
    ctx.beginPath(); ctx.ellipse(x, hy, 9.6 * s, 11 * s, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#26221e';
    ctx.beginPath(); ctx.arc(x - 3.6 * s, hy - 1 * s, 2 * s, 0, 7); ctx.arc(x + 3.6 * s, hy - 1 * s, 2 * s, 0, 7); ctx.fill();
    ctx.strokeStyle = '#26221e'; ctx.lineWidth = 1.6 * s;
    ctx.beginPath(); ctx.moveTo(x - 4 * s, hy + 6 * s); ctx.lineTo(x + 4 * s, hy + 6 * s); ctx.stroke();
    ctx.strokeStyle = '#7fd4c1'; ctx.lineWidth = 3 * s; // feathers
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath(); ctx.moveTo(x + i * 5 * s, hy - 10 * s);
      ctx.quadraticCurveTo(x + i * 9 * s, hy - 20 * s, x + i * 11 * s, hy - 27 * s); ctx.stroke();
    }
    ctx.strokeStyle = '#6b4a2e'; ctx.lineWidth = 3 * s; // totem staff
    ctx.beginPath(); ctx.moveTo(x + f * 14 * s, baseY); ctx.lineTo(x + f * 16 * s, topY - 6 * s); ctx.stroke();
    ctx.fillStyle = '#7fd4c1'; ctx.beginPath(); ctx.arc(x + f * 16 * s, topY - 11 * s, 5.4 * s, 0, 7); ctx.fill();
  }
  if (u.shielded && !u.dead) {
    ctx.strokeStyle = 'rgba(140,195,245,0.85)'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(x, y - 26 * s, 27 * s, 36 * s, 0, 0, 7); ctx.stroke();
  }
  ctx.restore();
  if (big || u.dead) return;
  // HP bar + AP pips
  const bw = 44, bx = px - bw / 2, by = py - lift - 84 * u.scale;
  ctx.fillStyle = 'rgba(18,16,14,0.72)'; rr(bx - 1.5, by - 1.5, bw + 3, 9, 3); ctx.fill();
  const frac = clamp(u.hp / u.maxhp, 0, 1);
  ctx.fillStyle = frac > 0.5 ? '#7fc25e' : frac > 0.25 ? '#e8b13d' : '#e05545';
  if (frac > 0) { rr(bx, by, bw * frac, 6, 3); ctx.fill(); }
  text(u.hp, px, by + 3.4, 10, '#fff', 'center', 'Georgia, serif', true);
  if (u.side === 'hero') {
    for (let i = 0; i < 2; i++) {
      ctx.fillStyle = i < u.ap ? '#ffd76a' : 'rgba(120,110,95,0.7)';
      ctx.beginPath(); ctx.arc(px - 8 + i * 16, by - 9, 4.6, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(30,24,16,0.7)'; ctx.lineWidth = 1; ctx.stroke();
    }
  }
  if (u.boss) text('♛', px, by - 18, 17, '#ffd76a', 'center');
}
function drawBoard() {
  // ground shadow under the whole board
  const corners = [iso(-0.7, -0.7), iso(COLS - 0.3, -0.7), iso(COLS - 0.3, ROWS - 0.3), iso(-0.7, ROWS - 0.3)];
  ctx.fillStyle = 'rgba(34,42,30,0.55)';
  ctx.beginPath(); ctx.moveTo(corners[0].x, corners[0].y + 16);
  for (const c of corners.slice(1)) ctx.lineTo(c.x, c.y + 16);
  ctx.closePath(); ctx.fill();
  const tiles = [];
  for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) tiles.push([x, y]);
  tiles.sort((a, b) => (a[0] + a[1]) - (b[0] + b[1]));
  for (const [x, y] of tiles) drawTile(x, y);
  drawHighlights();
  const sorted = [...G.units].sort((a, b) => (a.x + a.y) - (b.x + b.y));
  for (const u of sorted) drawUnit(u, u.px, u.py);
  // projectiles
  for (const p of G.projectiles) {
    const t = clamp(p.t / p.dur, 0, 1);
    const x = p.x + (p.tx - p.x) * t;
    const y = p.y + (p.ty - p.y) * t - Math.sin(t * Math.PI) * 46;
    if (p.kind === 'arrow') {
      const ang = Math.atan2(p.ty - p.y - Math.cos(t * Math.PI) * 46, p.tx - p.x);
      ctx.strokeStyle = '#e8ddc4'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(x - Math.cos(ang) * 13, y - Math.sin(ang) * 13);
      ctx.lineTo(x + Math.cos(ang) * 6, y + Math.sin(ang) * 6); ctx.stroke();
    } else {
      const col = p.kind === 'fireball' ? '#f07830' : '#c98af0';
      const glow = ctx.createRadialGradient(x, y, 1, x, y, p.kind === 'fireball' ? 26 : 15);
      glow.addColorStop(0, 'rgba(255,220,160,0.95)'); glow.addColorStop(1, 'rgba(240,110,40,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y, p.kind === 'fireball' ? 26 : 15, 0, 7); ctx.fill();
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, p.kind === 'fireball' ? 9 : 5.4, 0, 7); ctx.fill();
      if (rng() < 0.7) G.particles.push({ x, y, vx: (rng() - 0.5) * 40, vy: 30, life: 0.35, t: 0, color: col, r: 3 });
    }
  }
  for (const p of G.particles) {
    ctx.globalAlpha = clamp(1 - p.t / p.life, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of G.floaters) {
    ctx.globalAlpha = clamp(1.4 - f.t, 0, 1);
    ctx.font = `bold ${f.big ? 27 : 21}px Georgia, serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(20,16,12,0.85)'; ctx.lineWidth = 4;
    ctx.strokeText(f.text, f.x, f.y - f.t * 42);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y - f.t * 42);
  }
  ctx.globalAlpha = 1;
}

function drawPanel() {
  const x = PANEL_X, w = W - PANEL_X - 16;
  ctx.fillStyle = 'rgba(26,24,28,0.88)'; rr(x, 76, w, 628, 12); ctx.fill();
  ctx.strokeStyle = '#8a7a5c'; ctx.lineWidth = 1.6; ctx.stroke();
  const u = G.sel;
  if (u) {
    text(u.name, x + 18, 104, 24, '#f4ead2', 'left', 'Georgia, serif', true);
    text(u.side === 'hero' ? u.role : 'Enemy', x + w - 18, 104, 15, u.side === 'hero' ? '#9fc3e8' : '#ff9a8a', 'right');
    // portrait: the unit itself, large, on a plinth
    ctx.fillStyle = 'rgba(240,220,180,0.08)'; rr(x + 18, 124, 104, 128, 9); ctx.fill();
    const savedFace = u.face; u.face = 1;
    const savedSel = G.sel; G.sel = null;
    drawUnit(u, x + 70, 238, true);
    G.sel = savedSel; u.face = savedFace;
    const sx = x + 138;
    text(`HP  ${u.hp} / ${u.maxhp}`, sx, 140, 17, '#e8ddc4', 'left', 'Georgia, serif', true);
    ctx.fillStyle = 'rgba(255,255,255,0.14)'; rr(sx, 152, w - 156, 10, 4); ctx.fill();
    ctx.fillStyle = u.hp / u.maxhp > 0.35 ? '#7fc25e' : '#e05545';
    rr(sx, 152, (w - 156) * clamp(u.hp / u.maxhp, 0, 1), 10, 4); ctx.fill();
    text(`Move ${u.move}    Range ${u.range}`, sx, 182, 16, '#cbbfa4');
    text(`Damage ${u.dmg[0]}–${u.dmg[1]}${u.side === 'hero' && G.mods.dmg ? ' (+' + G.mods.dmg + ')' : ''}`, sx, 206, 16, '#cbbfa4');
    text(`Action points  ${'●'.repeat(u.ap)}${'○'.repeat(2 - u.ap)}`, sx, 230, 16, '#ffd76a');
    if (u.blurb) wrap(u.blurb, x + 18, 272, w - 36, 14.5, '#b8ab90', 19);
    if (u.side === 'hero' && u.ability) {
      const ready = u.ap > 0 && u.cd === 0 && G.phase === 'player' && G.busy === 0 && !u.dead;
      button(x + 18, 306, w - 36, 44,
        u.cd > 0 ? `${u.ability.name}  (ready in ${u.cd})`
          : G.mode === 'ability' ? `${u.ability.name} — pick a target…`
          : `⚡ ${u.ability.name}  [Q]`,
        toggleAbility, { disabled: !ready, primary: G.mode === 'ability', size: 18 });
      wrap(u.ability.desc, x + 18, 368, w - 36, 14.5, '#cbbfa4', 19);
    }
  }
  // forecast / tile readout
  let fy = 436;
  ctx.strokeStyle = 'rgba(138,122,92,0.6)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x + 18, fy - 14); ctx.lineTo(x + w - 18, fy - 14); ctx.stroke();
  const hov = G.hover ? unitAt(G.hover.x, G.hover.y) : null;
  if (u && hov && hov.side === 'foe' && u.side === 'hero' && G.phase === 'player') {
    const inRange = dist(u, hov) <= u.range;
    const pierce = G.mode === 'ability' && u.kind === 'ranger';
    text(`${u.name} → ${hov.name}`, x + 18, fy + 4, 17, '#f4ead2', 'left', 'Georgia, serif', true);
    if (inRange || pierce) {
      const chance = hitChance(u, hov, { ignoreCover: pierce, ranged: pierce });
      text(`Hit ${chance}%   ·   damage ${u.dmg[0] + G.mods.dmg + (pierce ? 3 : 0)}–${u.dmg[1] + G.mods.dmg + (pierce ? 3 : 0)}`,
           x + 18, fy + 30, 16, '#ffd76a');
      const notes = [];
      if (!pierce && coverOf(hov)) notes.push(`cover −${coverOf(hov)}%`);
      if (terrainAt(u.x, u.y).elev > terrainAt(hov.x, hov.y).elev) notes.push('high ground +10%');
      if (flanked(u, hov)) notes.push('flanking +15%');
      if (hov.shielded) notes.push('shielded: half damage');
      text(notes.length ? notes.join('  ·  ') : 'a clean shot', x + 18, fy + 54, 14.5, '#b8ab90');
    } else text(`Out of range — ${dist(u, hov)} tiles away, range ${u.range}.`, x + 18, fy + 30, 15.5, '#c9b48a');
  } else if (G.hover) {
    const t = terrainAt(G.hover.x, G.hover.y);
    text(t.name, x + 18, fy + 4, 17, '#f4ead2', 'left', 'Georgia, serif', true);
    const bits = [];
    if (t.cover) bits.push(`cover ${t.cover}%`);
    if (t.elev) bits.push('+10% to hit from here');
    if (t.cost === 2) bits.push('slow going (2 move)');
    if (t.block) bits.push('impassable');
    text(bits.length ? bits.join('  ·  ') : 'nothing to hide behind', x + 18, fy + 30, 15, '#b8ab90');
    if (hov) text(`${hov.name} — HP ${hov.hp}/${hov.maxhp}`, x + 18, fy + 54, 15, hov.side === 'hero' ? '#9fc3e8' : '#ff9a8a');
  } else {
    text('Hover a tile or foe for the odds.', x + 18, fy + 4, 15.5, '#b8ab90');
  }
  // log
  const lines = G.log.slice(-3);
  lines.forEach((l, i) => wrap(l.text, x + 18, 524 + i * 40, w - 36, 14, l.color, 17));
  button(x + 18, 648, w - 36, 46,
    G.phase === 'player' ? 'End Turn  [Space]' : 'Enemy is moving…',
    endPlayerTurn, { primary: true, disabled: G.phase !== 'player' || G.busy > 0, size: 19 });
}
function drawHud() {
  ctx.fillStyle = 'rgba(20,19,24,0.82)'; ctx.fillRect(0, 0, W, 60);
  ctx.fillStyle = '#8a7a5c'; ctx.fillRect(0, 60, W, 2);
  text('⚑ ASHEN BANNER', 22, 31, 23, '#f0c96a', 'left', 'Georgia, serif', true);
  text(ENCOUNTERS[G.enc].title, 300, 31, 19, '#e8ddc4');
  text(`Turn ${G.turn}`, 640, 31, 18, '#cbbfa4');
  text(`Foes left ${alive('foe').length}`, 740, 31, 18, '#ff9a8a');
  text(G.phase === 'player' ? '● Your move' : '● Enemy move', 880, 31, 18,
       G.phase === 'player' ? '#8fe3a8' : '#ff8a7a');
  button(1136, 12, 56, 36, '?', () => { G.returnTo = 'battle'; G.screen = 'help'; }, { size: 19 });
  button(1202, 12, 56, 36, isMuted() ? '🔇' : '🔊', () => setMuted(!isMuted()), { size: 16 });
  // hint strip under the board
  ctx.fillStyle = 'rgba(20,19,24,0.72)'; rr(22, 664, 836, 40, 9); ctx.fill();
  text('Click hero → blue tile to move · click foe in range to strike · Q ability · Tab next hero · Space end turn',
       440, 685, 15.5, '#d8cbb0', 'center');
  if (G.banner && G.banner.t < 2.4) {
    const a = clamp(Math.min(G.banner.t / 0.3, (2.4 - G.banner.t) / 0.5), 0, 1);
    ctx.save(); ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(18,16,22,0.78)'; rr(190, 238, 500, G.banner.sub ? 104 : 76, 14); ctx.fill();
    ctx.strokeStyle = '#d8b45a'; ctx.lineWidth = 2; ctx.stroke();
    text(G.banner.text, 440, 272, 34, '#f4ead2', 'center', 'Georgia, serif', true);
    if (G.banner.sub) wrap(G.banner.sub, 440, 306, 460, 16, '#cbbfa4', 21, 'center');
    ctx.restore();
  }
}
function drawTitle() {
  drawBackdrop(2);
  // the banner itself: pole, crossbar, waving ash-red cloth
  const bx = 300;
  ctx.strokeStyle = '#3a2e22'; ctx.lineWidth = 9;
  ctx.beginPath(); ctx.moveTo(bx, 660); ctx.lineTo(bx, 120); ctx.stroke();
  ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(bx - 66, 138); ctx.lineTo(bx + 66, 138); ctx.stroke();
  ctx.fillStyle = '#d8b45a'; ctx.beginPath(); ctx.arc(bx, 112, 9, 0, 7); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(bx - 60, 140);
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    ctx.lineTo(bx - 60 + t * 120, 140 + Math.sin(G.now * 2 + t * 5) * 5);
  }
  for (let i = 10; i >= 0; i--) {
    const t = i / 10;
    ctx.lineTo(bx - 60 + t * 120, 330 + Math.sin(G.now * 2 + t * 5 + 1) * 9 - Math.abs(t - 0.5) * 26);
  }
  ctx.closePath();
  const cg = ctx.createLinearGradient(bx - 60, 140, bx + 60, 340);
  cg.addColorStop(0, '#a83a2c'); cg.addColorStop(1, '#7c2a20');
  ctx.fillStyle = cg; ctx.fill();
  ctx.strokeStyle = '#d8b45a'; ctx.lineWidth = 3; ctx.stroke();
  text('✦', bx, 228, 74, '#f4d98a', 'center');
  // the four heroes, silhouetted on the ridge
  const ridge = [[548, 672], [652, 682], [756, 674], [860, 684]];
  HEROES.forEach((h, i) => {
    const u = makeUnit('hero', h, i, 0, h.id);
    u.face = 1;
    drawUnit(u, ridge[i][0], ridge[i][1], true);
  });
  text('ASHEN BANNER', 820, 168, 84, '#f7efdb', 'center', 'Georgia, serif', true);
  text('a turn-based tactics game', 820, 224, 27, '#f0c96a', 'center', 'Georgia, serif', false);
  wrap('Four heroes. Three fights on the road north. Two action points a turn — ' +
       'spend them on ground, steel, fire, or mercy. Cover, high ground and a friend ' +
       'at the enemy\'s back decide who is still standing at dusk.',
       820, 282, 620, 19, '#efe4cc', 27, 'center');
  button(650, 392, 340, 60, '⚔  Begin the March', newGame, { primary: true, size: 24 });
  button(690, 470, 260, 50, 'How to Play', () => { G.returnTo = 'title'; G.screen = 'help'; }, { size: 20 });
  text('Mouse + keyboard · sound on for the full toll · M mutes', 820, 548, 15.5, '#d8cbb0', 'center');
}
function drawHelp() {
  drawBackdrop(G.enc);
  if (G.returnTo === 'battle') drawBoard();
  ctx.fillStyle = 'rgba(14,13,18,0.72)'; ctx.fillRect(0, 0, W, H);
  const x = 240, w = 800;
  ctx.fillStyle = 'rgba(30,27,32,0.97)'; rr(x, 52, w, 616, 14); ctx.fill();
  ctx.strokeStyle = '#d8b45a'; ctx.lineWidth = 2; ctx.stroke();
  text('How to Play', W / 2, 96, 38, '#f4ead2', 'center', 'Georgia, serif', true);
  const rows = [
    ['Your turn', 'Each hero has 2 action points (the gold pips). Moving, attacking and abilities each cost 1 — move then strike, strike then retreat, or move twice.'],
    ['Move & strike', 'Click a hero: blue tiles are reachable (forest and hills cost 2). Click a foe ringed in red to attack it. Hover any foe to see the exact odds before you commit.'],
    ['The odds', 'Base 88% melee / 82% ranged. Forest cover −20%, ruin walls −15%, high ground +10%, flanking (an ally beside your target) +15%. Criticals (10%) deal half again.'],
    ['Abilities [Q]', 'Ser Brann: Shield Wall halves damage to him and neighbours. Wren: Piercing Shot ignores cover. Ilsa: Fireball splashes a tile and its neighbours — friends included. Odile: Mend restores 11 HP.'],
    ['The enemy', 'Goblins swarm, brutes lumber, archers keep their distance, shamans stitch their kin back together — and Karg cleaves everyone standing next to him.'],
    ['Between fights', 'Win a fight and draft one of three blessings for the whole banner. Fallen heroes are carried to the next fight at 40% health. Lose everyone, and the banner falls.'],
    ['Keys', 'Tab next hero · 1/3/4/5 pick a hero · Q ability · Space end turn · H help · M mute · Esc cancel targeting.'],
  ];
  let y = 140;
  for (const [head, body] of rows) {
    text(head, x + 36, y + 8, 18, '#f0c96a', 'left', 'Georgia, serif', true);
    y = wrap(body, x + 190, y, w - 226, 16.5, '#e8ddc4', 22) + 12;
  }
  button(W / 2 - 110, 596, 220, 50, 'Back', () => { G.screen = G.returnTo || 'title'; }, { primary: true, size: 20 });
}
function drawBlessing() {
  drawBackdrop(G.enc);
  drawBoard();
  ctx.fillStyle = 'rgba(14,13,18,0.8)'; ctx.fillRect(0, 0, W, H);
  text('The field is yours.', W / 2, 118, 46, '#f7efdb', 'center', 'Georgia, serif', true);
  text('The banner takes a blessing before the next fight — choose one.', W / 2, 162, 20, '#f0c96a', 'center');
  G.choices.forEach((b, i) => {
    const x = 190 + i * 310, y = 220, w = 280, h = 330;
    const hov = G.mouse.x >= x && G.mouse.x <= x + w && G.mouse.y >= y && G.mouse.y <= y + h;
    ctx.fillStyle = hov ? 'rgba(64,52,40,0.98)' : 'rgba(34,30,36,0.97)';
    rr(x, y, w, h, 14); ctx.fill();
    ctx.strokeStyle = hov ? '#ffd76a' : '#8a7a5c'; ctx.lineWidth = hov ? 3 : 1.8; ctx.stroke();
    text(b.icon, x + w / 2, y + 84, 72, '#f0c96a', 'center');
    wrap(b.name, x + w / 2, y + 160, w - 44, 25, '#f4ead2', 30, 'center');
    wrap(b.desc, x + w / 2, y + 222, w - 52, 17.5, '#cbbfa4', 24, 'center');
    G.buttons.push({ x, y, w, h, fn: () => applyBlessing(b), disabled: false });
  });
  text(`Next: ${ENCOUNTERS[G.enc + 1].title}`, W / 2, 606, 19, '#d8cbb0', 'center');
}
function drawEnd(win) {
  drawBackdrop(win ? 0 : 2);
  drawBoard();
  ctx.fillStyle = 'rgba(14,13,18,0.66)'; ctx.fillRect(0, 0, W, H);
  text(win ? '⚑ The banner stands.' : 'The banner falls.', W / 2, 196, 58,
       win ? '#f7efdb' : '#e8b0a4', 'center', 'Georgia, serif', true);
  wrap(win ? 'Karg\'s ash-clan breaks and runs. The road north is open, and four tired heroes ' +
             'plant their banner where his stood. The crows will have to wait.'
           : 'The ash takes another banner. But banners, like stories, are only ever borrowed — ' +
             'march again, and spend your action points wiser.',
       W / 2, 262, 640, 20, '#efe4cc', 29, 'center');
  const standing = alive('hero').map(u => u.name).join(', ') || 'no one';
  text(`Foes felled ${G.stats.kills}   ·   turns taken ${G.stats.turns}   ·   damage weathered ${G.stats.taken}`,
       W / 2, 356, 19, '#f0c96a', 'center');
  text(win ? `Still standing: ${standing}` : 'The road remembers them.', W / 2, 392, 17.5, '#cbbfa4', 'center');
  button(W / 2 - 170, 448, 340, 60, win ? 'March Again' : 'Try Again', newGame, { primary: true, size: 24 });
  button(W / 2 - 130, 528, 260, 50, 'Title Screen', () => { G.screen = 'title'; }, { size: 20 });
}

// ---------- update / loop ----------
let last = performance.now();
function frame(tms) {
  const dt = Math.min(0.05, (tms - last) / 1000);
  last = tms;
  G.now += dt;
  G.buttons = [];
  // timers
  const due = G.timers.filter(t => t.at <= G.now);
  G.timers = G.timers.filter(t => t.at > G.now);
  for (const t of due) t.fn();
  // unit movement animation
  for (const u of G.units) {
    if (u.flash > 0) u.flash -= dt;
    if (u.dead) u.deathT = (u.deathT || 0) + dt;
    if (u.lunge) { u.lunge.t += dt; if (u.lunge.t > 0.4) u.lunge = null; }
    if (u.anim) {
      const a = u.anim;
      const from = a.path[a.seg], to = a.path[a.seg + 1];
      if (!to) { u.anim = null; const p = iso(u.x, u.y); u.px = p.x; u.py = p.y; }
      else {
        a.t += dt / 0.16;
        if (a.t >= 1) { a.seg++; a.t = 0; u.px = to.x; u.py = to.y; }
        else { u.px = from.x + (to.x - from.x) * a.t; u.py = from.y + (to.y - from.y) * a.t - Math.sin(a.t * Math.PI) * 7; }
      }
    }
  }
  for (const p of G.projectiles) p.t += dt;
  G.projectiles = G.projectiles.filter(p => p.t <= p.dur + 0.05);
  for (const p of G.particles) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; }
  G.particles = G.particles.filter(p => p.t < p.life);
  for (const f of G.floaters) f.t += dt;
  G.floaters = G.floaters.filter(f => f.t < 1.5);
  if (G.banner) G.banner.t += dt;
  G.shake = Math.max(0, G.shake - dt * 26);

  ctx.save();
  if (G.shake > 0) ctx.translate((rng() - 0.5) * G.shake, (rng() - 0.5) * G.shake);
  if (G.screen === 'title') drawTitle();
  else if (G.screen === 'help') drawHelp();
  else if (G.screen === 'blessing') drawBlessing();
  else if (G.screen === 'victory') drawEnd(true);
  else if (G.screen === 'defeat') drawEnd(false);
  else {
    drawBackdrop(G.enc);
    drawBoard();
    drawPanel();
    drawHud();
  }
  ctx.restore();
  requestAnimationFrame(frame);
}

// ---------- screenshot poses ----------
function pose(shot) {
  if (shot === 'title') { G.screen = 'title'; return; }
  if (shot === 'battle') {
    startEncounter(1, false);
    const [knight, ranger, mage, cleric] = G.units;
    const place = (u, x, y, hp) => { u.x = x; u.y = y; const p = iso(x, y); u.px = p.x; u.py = p.y; if (hp) u.hp = hp; };
    place(knight, 4, 3, 22); place(ranger, 3, 2, 20); place(mage, 2, 4, 14); place(cleric, 3, 5, 19);
    knight.ap = 1;
    const orc = G.units.find(u => u.kind === 'orc'); place(orc, 6, 3, 17);
    G.turn = 3; G.sel = ranger; G.hover = { x: 6, y: 3 }; G.banner = null;
    G.log = [
      { text: 'II · The Broken Ford', color: '#f0c96a' },
      { text: 'Ser Brann hits Orc brute for 9.', color: '#e8ddc4' },
      { text: 'Ash archer misses Wren (62%) — pinewood cover.', color: '#e8ddc4' },
      { text: '— Turn 3. The banner is yours. —', color: '#f0c96a' },
    ];
    return;
  }
  if (shot === 'ability') {
    startEncounter(2, false);
    const [knight, ranger, mage, cleric] = G.units;
    const place = (u, x, y, hp) => { u.x = x; u.y = y; const p = iso(x, y); u.px = p.x; u.py = p.y; if (hp) u.hp = hp; };
    place(knight, 5, 4, 18); place(ranger, 4, 2, 15); place(mage, 5, 3, 17); place(cleric, 4, 5, 20);
    knight.shielded = true;
    const warlord = G.units.find(u => u.kind === 'warlord'); place(warlord, 8, 3, 31);
    const gob = G.units.find(u => u.kind === 'goblin'); place(gob, 8, 4, 13);
    G.turn = 4; G.sel = mage; G.mode = 'ability'; G.hover = { x: 8, y: 3 }; G.banner = null;
    G.log = [
      { text: 'III · The Ashen Banner', color: '#f0c96a' },
      { text: 'Karg sweeps his greatsword in a terrible arc!', color: '#ff8a7a' },
      { text: 'Choose a target for Fireball. Esc cancels.', color: '#f0c96a' },
    ];
    return;
  }
  if (shot === 'blessing') {
    startEncounter(0, false);
    for (const u of G.units) if (u.side === 'foe') { u.dead = true; u.hp = 0; u.deathT = 2; }
    G.choices = [BLESSINGS[0], BLESSINGS[1], BLESSINGS[4]];
    G.screen = 'blessing'; G.banner = null;
    return;
  }
}
pose(params.get('shot') || 'title');
requestAnimationFrame(frame);
