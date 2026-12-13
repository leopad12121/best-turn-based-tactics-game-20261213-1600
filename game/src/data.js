// ASHEN BANNER — data: terrain, classes, encounters, blessings.
// Terrain legend for map rows: '.' plain, 'f' forest (cover, slow),
// '^' hill (elevation), '#' ruin wall (blocks), '~' river (blocks),
// '=' bridge / road (plain, drawn as planks or packed earth).

export const COLS = 12, ROWS = 8;

export const TERRAIN = {
  '.': { name: 'Open ground', cost: 1, cover: 0,  elev: 0, block: false },
  '=': { name: 'Old road',    cost: 1, cover: 0,  elev: 0, block: false },
  'f': { name: 'Pinewood',    cost: 2, cover: 20, elev: 0, block: false },
  '^': { name: 'High ground', cost: 2, cover: 0,  elev: 1, block: false },
  '#': { name: 'Ruin wall',   cost: 99, cover: 15, elev: 0, block: true },
  '~': { name: 'River',       cost: 99, cover: 0,  elev: 0, block: true },
};

// The four banner-bearers. dmg = [min, max]; range in tiles (Manhattan).
export const HEROES = [
  { id: 'knight', name: 'Ser Brann',  role: 'Knight', hp: 30, move: 4, range: 1, dmg: [7, 10],
    weapon: 'Longsword', color: '#3f6fb5', trim: '#d8b45a', skin: '#e8b98d',
    ability: { name: 'Shield Wall', cd: 3, desc: 'Brann and adjacent allies take half damage until your next turn.' },
    blurb: 'The wall the others stand behind.' },
  { id: 'ranger', name: 'Wren',       role: 'Ranger', hp: 20, move: 5, range: 4, dmg: [5, 8],
    weapon: 'Yew bow', color: '#4d7c4f', trim: '#c9a86a', skin: '#d99e6f',
    ability: { name: 'Piercing Shot', cd: 3, desc: 'Range 5. Ignores cover, +3 damage. Finds the gap in any armour.' },
    blurb: 'Counts arrows. Never wastes one.' },
  { id: 'mage',   name: 'Ilsa',       role: 'Pyromancer', hp: 17, move: 4, range: 3, dmg: [6, 9],
    weapon: 'Ember bolt', color: '#8a3b5e', trim: '#f0a24a', skin: '#f0c8a8',
    ability: { name: 'Fireball', cd: 3, desc: 'Range 4. Explodes over a tile and its neighbours — friend and foe alike.' },
    blurb: 'Polite. Precise. Slightly flammable.' },
  { id: 'cleric', name: 'Mother Odile', role: 'Cleric', hp: 22, move: 4, range: 3, dmg: [4, 7],
    weapon: 'Dawn smite', color: '#cfd6dd', trim: '#d8b45a', skin: '#c98a5e',
    ability: { name: 'Mend', cd: 2, desc: 'Range 3. Restore 11 HP to an ally (or herself).' },
    blurb: 'Has buried three banners. Not this one.' },
];

export const ENEMIES = {
  goblin: { name: 'Goblin skirmisher', hp: 13, move: 5, range: 1, dmg: [4, 6],
    color: '#6d8f3e', trim: '#8a6b3a', skin: '#93b95c', scale: 0.82 },
  orc:    { name: 'Orc brute', hp: 26, move: 4, range: 1, dmg: [6, 9],
    color: '#7a4a32', trim: '#4c4c52', skin: '#7d9b62', scale: 1.12 },
  archer: { name: 'Ash archer', hp: 15, move: 4, range: 4, dmg: [4, 7],
    color: '#4a4458', trim: '#a33b3b', skin: '#b9a58e', scale: 0.95 },
  shaman: { name: 'Hex shaman', hp: 16, move: 4, range: 3, dmg: [4, 6],
    color: '#5e3b78', trim: '#7fd4c1', skin: '#a8b08a', scale: 0.98, healer: true },
  warlord:{ name: 'Karg the Ashen', hp: 46, move: 4, range: 1, dmg: [8, 12],
    color: '#3a3238', trim: '#c93b2e', skin: '#8fae6a', scale: 1.3, boss: true },
};

// Three fights on the road north. Hero spawn is the west edge, foes the east.
export const ENCOUNTERS = [
  {
    title: 'I · The Pinewood Ambush',
    intro: 'Goblins in the trees, and something bigger moving behind them. Hold the road.',
    sky: ['#2e4460', '#7d9bb5', '#d9c9a3'],
    map: [
      '..f....f....',
      '.f...##...f.',
      '....f....f..',
      '..^....f....',
      '......##..f.',
      '.f...f......',
      '...f....^...',
      '..f......f..',
    ],
    heroes: [[0, 2], [0, 4], [1, 3], [0, 5]],
    foes: [['goblin', 9, 1], ['goblin', 10, 4], ['goblin', 8, 6], ['archer', 11, 3], ['orc', 10, 6]],
  },
  {
    title: 'II · The Broken Ford',
    intro: 'The river took the bridge. The ash-clan took the far bank. Cross anyway.',
    sky: ['#3a3550', '#8a6a7d', '#e0b48a'],
    map: [
      '..f..~..f...',
      '.....~..##..',
      '.^...~......',
      '.....=..f...',
      '..f..=....^.',
      '.....~..f...',
      '.f...~...##.',
      '.....~......',
    ],
    heroes: [[0, 2], [1, 4], [0, 3], [1, 5]],
    foes: [['orc', 8, 3], ['goblin', 7, 1], ['archer', 10, 2], ['archer', 11, 5],
           ['shaman', 10, 4], ['goblin', 8, 6]],
  },
  {
    title: 'III · The Ashen Banner',
    intro: 'Karg planted his banner in the old fort. Take it down, or join it.',
    sky: ['#241f33', '#6b3f52', '#d98a5e'],
    map: [
      '..f..##.....',
      '....#....f..',
      '.^......##..',
      '...f........',
      '......f...^.',
      '..##........',
      '....f..#....',
      '.f....##..f.',
    ],
    heroes: [[0, 2], [0, 5], [1, 3], [1, 4]],
    foes: [['warlord', 10, 3], ['orc', 9, 1], ['orc', 9, 6], ['archer', 11, 1],
           ['shaman', 11, 5], ['goblin', 8, 4], ['goblin', 8, 2]],
  },
];

// Drafted between encounters — pick one, it applies to the whole banner.
export const BLESSINGS = [
  { id: 'vigor',  name: 'Banner of Vigor',  desc: 'Every hero gains +6 max HP and heals 6.', icon: '♥' },
  { id: 'edge',   name: 'Whetted Edge',     desc: 'Every hero deals +1 damage with every attack.', icon: '⚔' },
  { id: 'swift',  name: 'Swift Boots',      desc: 'Every hero gains +1 movement.', icon: '»' },
  { id: 'focus',  name: 'Cold Focus',       desc: 'Every hero gains +8% to hit.', icon: '◎' },
  { id: 'ward',   name: 'Iron Ward',        desc: 'Every hero takes 1 less damage from every hit.', icon: '⛨' },
  { id: 'second', name: 'Second Wind',      desc: 'Heal the whole banner to full. Once, now.', icon: '✚' },
];
