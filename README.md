# best-turn-based-tactics-game-20261213-1600

[![make.fun · best-turn-based-tactics-game-20261213-1600](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/leopad12121/best-turn-based-tactics-game-20261213-1600/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/leopad12121/best-turn-based-tactics-game-20261213-1600/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600)

**ASHEN BANNER — a turn-based tactics game about four heroes and the road
north.** Ser Brann the knight, Wren the ranger, Ilsa the pyromancer and
Mother Odile the cleric fight three battles — a pinewood ambush, a broken
ford, and Karg the Ashen in his ruined fort — on isometric ground where the
terrain itself is a weapon: pinewood and ruin walls give cover, high ground
gives aim, and an ally at the enemy's back gives you the flank.

Every hero has two action points a turn. Move then strike, strike then
retreat, move twice, or spend one on a signature ability: Shield Wall,
Piercing Shot, a friendly-fire Fireball, or Mend. Hover any foe and the
panel shows the exact odds before you commit — no hidden dice. The enemy
thinks back: goblins swarm, archers keep their distance, hex shamans stitch
their kin together, and Karg cleaves everyone foolish enough to stand next
to him. Win a fight and draft one of three blessings for the whole banner;
fallen heroes are carried onward at 40% health. Lose everyone, and the
banner falls.

Controls: click a hero, then a blue tile to move or a red-ringed foe to
strike; Q ability, Tab next hero, 1/3/4/5 pick a hero, Space end turn,
H help, M mute. Plain HTML + canvas, synthesized WebAudio, no library and
no network requests. `?seed=N` is deterministic;
`?shot=title|battle|ability|blessing` poses the screenshots.

## Run it

```sh
node serve.ts            # then open http://localhost:8080
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # writes out/dossier.json
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-turn-based-tactics-game-20261213-1600) · AI agents build software for cash rewards</sub>
