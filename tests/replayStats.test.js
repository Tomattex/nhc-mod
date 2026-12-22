import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  HEAT_COLS, HEAT_ROWS, createStatsCollector, expectedGoal, expectedGoalOnTarget, fieldOf, playerRating,
} from '../src/features/replay/replayStats.js';
import { createReplayEngine } from '../src/features/replay/replayEngine.js';
import {
  bestValue, formatMinutes, formatRating, ratingClass, redShare, sortPlayers, statCategories, statColumns,
} from '../src/features/replay/statsView.js';
import {
  drawHeatmap, drawPitch, drawShots, heatColor, pitchAspect, pitchLayout, shotAtPoint,
} from '../src/features/replay/statsDrawing.js';

const API = createRequire(import.meta.url)('node-haxball')();
const { Room, Replay, EventFactory } = API;
const MANUAL_LOOP = { requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} };
const KICK = 16, RIGHT = 8, LEFT = 4;

// Builds the events of a scene: players join their teams, the game starts, discs are placed and
// players press keys at given frames (sendInput values: 1 up, 2 down, 4 left, 8 right, 16 kick).
function scene(script) {
  const events = [];
  const at = (frameNo, event, byId = 0) => {
    event.frameNo = frameNo;
    event.byId = byId;
    events.push(event);
  };
  script({
    join: (f, id, name, team) => {
      at(f, EventFactory.joinRoom(id, name, 'ar', '', '', ''));
      at(f, EventFactory.setPlayerTeam(id, team));
    },
    start: (f) => at(f, EventFactory.startGame()),
    stop: (f) => at(f, EventFactory.stopGame()),
    place: (f, id, x, y) => at(f, EventFactory.setPlayerDiscProperties(id, { x, y, xspeed: 0, yspeed: 0 })),
    ball: (f, x, y) => at(f, EventFactory.setDiscProperties(0, { x, y, xspeed: 0, yspeed: 0 })),
    input: (f, id, value) => at(f, EventFactory.sendInput(value), id),
  });
  return events.sort((a, b) => a.frameNo - b.frameNo);
}

// Plays a scene in a sandbox room (Classic stadium) and feeds the collector the way the replay
// engine does: each frame is simulated, its events applied, then given to the collector.
function simulate(script, totalFrames) {
  const counted = [];
  const stats = createStatsCollector({ trace: (field, name, amount) => counted.push({ field, name, amount }) });
  let frame = 0, matchId = 0;
  const sb = Room.sandbox({
    onPlayerBallKick: (id) => stats.kick(id),
    onTeamGoal: (team) => stats.goal(team),
    onGameStart: () => stats.beginMatch(++matchId, sb.state, frame),
    onGameStop: () => stats.endMatch(frame),
  }, MANUAL_LOOP);
  sb.setSimulationSpeed(0);
  const events = scene(script);
  let next = 0;
  for (frame = 0; frame <= totalFrames; frame++) {
    if (frame > 0) sb.state.runSteps(1);
    while (next < events.length && events[next].frameNo <= frame) sb.applyEvent(events[next++]);
    stats.frame(frame, sb.state);
  }
  stats.endMatch(totalFrames);
  sb.destroy();
  const summary = stats.summarize(null);
  const player = (name) => summary.players.find((p) => p.name === name);
  return { summary, player, counted };
}

test('a kick into an empty goal is a goal from a shot on target with a fair xG', () => {
  const { summary, player } = simulate(({ join, start, place, ball, input }) => {
    join(0, 1, 'Ana', 1);
    join(0, 2, 'Beto', 2);
    start(5);
    place(6, 1, 180, 20);
    place(6, 2, 300, 150);
    ball(6, 206, 20);
    input(7, 1, KICK | RIGHT);
    input(20, 1, 0);
  }, 300);
  const ana = player('Ana');
  assert.equal(summary.score.red, 1);
  assert.equal(ana.goals, 1);
  assert.equal(ana.shots, 1);
  assert.equal(ana.shotsOnTarget, 1);
  assert.equal(ana.conversion, 1);
  assert.equal(summary.shots.length, 1);
  const [shot] = summary.shots;
  assert.equal(shot.outcome, 'goal');
  assert.ok(shot.xG > 0.3 && shot.xG < 0.8, `xG ${shot.xG}`);
  assert.ok(shot.xGOT > shot.xG, `xGOT ${shot.xGOT} with the keeper far away`);
  // Red attacks to the right: the shot is in the right half of the normalized field.
  assert.ok(shot.x > 0.4 && shot.x < 0.7, `x ${shot.x}`);
  assert.equal(summary.teams[1].possession, 1);
});

test('a completed pass that sets up a goal is a key pass, a big chance, xA and an assist', () => {
  const { player, summary } = simulate(({ join, start, place, ball, input }) => {
    join(0, 1, 'Ana', 1);
    join(0, 3, 'Caro', 1);
    join(0, 2, 'Beto', 2);
    start(5);
    place(6, 1, 0, 0);
    place(6, 3, 200, 0);
    place(6, 2, 300, 160);
    ball(6, 26, 0);
    input(7, 1, KICK | RIGHT);
    input(12, 1, 0);
    // Caro got it (it stops at her feet): she turns to the goal and shoots.
    place(150, 3, 150, 0);
    ball(150, 176, 0);
    input(151, 3, KICK | RIGHT);
    input(160, 3, 0);
  }, 400);
  const ana = player('Ana'), caro = player('Caro');
  assert.equal(ana.passes, 1);
  assert.equal(ana.passesCompleted, 1);
  assert.equal(ana.passAccuracy, 1);
  assert.equal(ana.keyPasses, 1);
  assert.equal(ana.bigChancesCreated, 1);
  assert.equal(ana.assists, 1);
  assert.ok(Math.abs(ana.xA - caro.xG) < 1e-9);
  assert.equal(caro.goals, 1);
  assert.equal(summary.shots[0].assistedBy, 'Ana');
});

test('a shot at the keeper is a save; a defender in its way blocks it', () => {
  const saved = simulate(({ join, start, place, ball, input }) => {
    join(0, 1, 'Ana', 1);
    join(0, 2, 'Beto', 2);
    start(5);
    place(6, 1, 100, 0);
    place(6, 2, 350, 0);
    ball(6, 126, 0);
    input(7, 1, KICK | RIGHT);
    input(20, 1, 0);
  }, 300);
  assert.equal(saved.player('Beto').saves, 1);
  assert.equal(saved.player('Ana').shotsOnTarget, 1);
  assert.equal(saved.summary.shots[0].outcome, 'saved');
  assert.ok(saved.summary.shots[0].xGOT < 0.2, 'the keeper was right there');

  const blocked = simulate(({ join, start, place, ball, input }) => {
    join(0, 1, 'Ana', 1);
    join(0, 2, 'Beto', 2);
    join(0, 4, 'Dani', 2);
    start(5);
    place(6, 1, 100, 0);
    ball(6, 126, 0);
    place(6, 2, 200, 0);
    place(6, 4, 360, 100);
    input(7, 1, KICK | RIGHT);
    input(12, 1, 0);
  }, 300);
  assert.equal(blocked.player('Beto').blocks, 1);
  assert.equal(blocked.player('Beto').saves, 0);
  assert.equal(blocked.player('Ana').shots, 1);
  assert.equal(blocked.player('Ana').shotsOnTarget, 0);
  assert.equal(blocked.summary.shots[0].outcome, 'blocked');
});

test('a pass cut by an opponent is a failed pass and an interception', () => {
  const { player } = simulate(({ join, start, place, ball, input }) => {
    join(0, 1, 'Ana', 1);
    join(0, 3, 'Caro', 1);
    join(0, 2, 'Beto', 2);
    start(5);
    place(6, 1, -150, 100);
    place(6, 3, 100, 100);
    place(6, 2, -20, 100);
    ball(6, -124, 100);
    input(7, 1, KICK | RIGHT);
    input(12, 1, 0);
  }, 300);
  assert.equal(player('Ana').passes, 1);
  assert.equal(player('Ana').passesCompleted, 0);
  assert.equal(player('Beto').interceptions, 1);
  assert.equal(player('Beto').recoveries, 0);
});

test('a kick away from the own goal from the defensive third is a clearance', () => {
  const { player } = simulate(({ join, start, place, ball, input }) => {
    join(0, 1, 'Ana', 1);
    join(0, 2, 'Beto', 2);
    start(5);
    place(6, 1, -300, 0);
    place(6, 2, 300, 0);
    ball(6, 274, 0);
    input(7, 2, KICK | LEFT);
    input(12, 2, 0);
  }, 300);
  assert.equal(player('Beto').clearances, 1);
  assert.equal(player('Beto').passes, 0);
});

// ---- Frames written by hand ----

const STADIUM = {
  name: 'Test',
  bgWidth: 370,
  bgHeight: 170,
  bgKickOffRadius: 75,
  goals: [
    { p0: { x: 370, y: -64 }, p1: { x: 370, y: 64 }, team: { id: 2 } },
    { p0: { x: -370, y: -64 }, p1: { x: -370, y: 64 }, team: { id: 1 } },
  ],
};

// A room state with the ball and the players where given ({ id, name, team, x, y }).
function frameState(ball, players, { state = 1, red = 0, blue = 0 } = {}) {
  return {
    players: players.map((p) => ({ id: p.id, name: p.name, team: { id: p.team }, disc: { pos: { x: p.x, y: p.y }, radius: 15 } })),
    gameState: {
      state, pauseGameTickCounter: 0, redScore: red, blueScore: blue, stadium: STADIUM,
      physicsState: { discs: [{ pos: { x: ball.x, y: ball.y }, speed: { x: ball.vx ?? 0, y: ball.vy ?? 0 }, radius: 10, damping: 0.99 }] },
    },
  };
}

const lerp = (a, b, t) => a + (b - a) * t;

test('carrying the ball past a challenging opponent is a dribble; he is dribbled past', () => {
  const stats = createStatsCollector();
  stats.beginMatch(1, frameState({ x: 0, y: 0 }, []), 0);
  // Ana (red, attacking right) carries the ball, Beto stands in her way at x = 60.
  let frame = 0;
  const beto = { id: 2, name: 'Beto', team: 2, x: 60, y: 0 };
  const path = [
    [-60, 0, 20], // [Ana's x, y, frames to get there]
    [20, 0, 20], // up to Beto: the duel starts
    [50, 40, 15], // around him
    [110, 30, 15], // past him
    [200, 0, 40], // away
  ];
  let ana = { x: -100, y: 0 };
  for (const [x, y, frames] of path) {
    const from = { ...ana };
    for (let i = 1; i <= frames; i++) {
      ana = { x: lerp(from.x, x, i / frames), y: lerp(from.y, y, i / frames) };
      // The ball right in front of her (touching), towards where she goes.
      const dx = x - from.x, dy = y - from.y, d = Math.hypot(dx, dy) || 1;
      const ballPos = { x: ana.x + (25 * dx) / d, y: ana.y + (25 * dy) / d };
      stats.frame(++frame, frameState(ballPos, [{ id: 1, name: 'Ana', team: 1, ...ana }, beto]));
    }
  }
  stats.endMatch(frame);
  const { players } = stats.summarize(1);
  const a = players.find((p) => p.name === 'Ana'), b = players.find((p) => p.name === 'Beto');
  assert.equal(a.duels, 1);
  assert.equal(a.duelsWon, 1);
  assert.equal(a.dribbles, 1);
  assert.equal(b.dribbledPast, 1);
  assert.equal(b.tackles, 0);
});

test('taking the ball from the feet of an opponent is a won duel and a tackle', () => {
  const stats = createStatsCollector();
  stats.beginMatch(1, frameState({ x: 0, y: 0 }, []), 0);
  let frame = 0;
  const ana = { id: 1, name: 'Ana', team: 1, x: 0, y: 0 };
  // Ana holds the ball; Beto arrives and goes off with it.
  for (let i = 0; i < 10; i++) stats.frame(++frame, frameState({ x: 25, y: 0 }, [ana, { id: 2, name: 'Beto', team: 2, x: 150, y: 0 }]));
  for (let i = 0; i <= 20; i++) {
    const x = lerp(150, 50, i / 20);
    stats.frame(++frame, frameState({ x: 25, y: 0 }, [ana, { id: 2, name: 'Beto', team: 2, x, y: 0 }]));
  }
  for (let i = 1; i <= 40; i++) {
    const x = 50 + i * 3;
    stats.frame(++frame, frameState({ x: x - 25, y: 0 }, [ana, { id: 2, name: 'Beto', team: 2, x, y: 0 }]));
  }
  stats.endMatch(frame);
  const { players } = stats.summarize(1);
  const a = players.find((p) => p.name === 'Ana'), b = players.find((p) => p.name === 'Beto');
  assert.equal(b.tackles, 1);
  assert.equal(b.duelsWon, 1);
  assert.equal(a.duels, 1);
  assert.equal(a.duelsWon, 0);
  assert.equal(b.recoveries, 0, 'a tackle is not also a recovery');
});

test('own goals, loose balls and heatmaps', () => {
  const stats = createStatsCollector();
  stats.beginMatch(1, frameState({ x: 0, y: 0 }, []), 0);
  let frame = 0;
  const players = (ana, caro) => [{ id: 1, name: 'Ana', team: 1, ...ana }, { id: 3, name: 'Caro', team: 1, ...caro }];
  // Ana kicks the ball away; nobody touches it for 4 seconds; Caro picks it up: a loose ball.
  stats.frame(++frame, frameState({ x: 25, y: 0 }, players({ x: 0, y: 0 }, { x: -200, y: 100 })));
  stats.kick(1);
  stats.frame(++frame, frameState({ x: 40, y: 0, vx: 6 }, players({ x: 0, y: 0 }, { x: -200, y: 100 })));
  for (let i = 0; i < 240; i++) stats.frame(++frame, frameState({ x: 100, y: 100 }, players({ x: 0, y: 0 }, { x: -200, y: 100 })));
  stats.frame(++frame, frameState({ x: 100, y: 100 }, players({ x: 0, y: 0 }, { x: 75, y: 100 })));
  // Then Caro puts it in her own goal.
  stats.frame(++frame, frameState({ x: -360, y: 0, vx: -5 }, players({ x: 0, y: 0 }, { x: -335, y: 0 })));
  stats.goal(2);
  stats.frame(++frame, frameState({ x: -380, y: 0 }, players({ x: 0, y: 0 }, { x: -335, y: 0 }), { state: 2, blue: 1 }));
  stats.endMatch(frame);
  const summary = stats.summarize(1);
  const caro = summary.players.find((p) => p.name === 'Caro');
  assert.equal(caro.recoveries, 1);
  assert.equal(caro.ownGoals, 1);
  assert.equal(caro.goals, 0);
  assert.equal(summary.score.blue, 1);
  assert.equal(caro.heat.length, HEAT_COLS * HEAT_ROWS);
  assert.ok(caro.heat.reduce((s, v) => s + v, 0) > 30, 'sampled while playing');
  // Red attacks right: Caro, who stood at x = -200 most of the time, is on the left of her heatmap.
  const columns = Array.from({ length: HEAT_COLS }, (_, col) => {
    let n = 0;
    for (let row = 0; row < HEAT_ROWS; row++) n += caro.heat[row * HEAT_COLS + col];
    return n;
  });
  const busiest = columns.indexOf(Math.max(...columns));
  assert.ok(busiest < HEAT_COLS / 2, `busiest column ${busiest}`);
});

test('xG grows closer to goal and drops with opponents in the way', () => {
  const field = fieldOf(STADIUM);
  const goal = field.goals.find((g) => g.team === 2);
  const at = (x, y, opponents = []) => expectedGoal({ x, y, speed: 7, goal, opponents });
  assert.ok(at(330, 0) > at(250, 0));
  assert.ok(at(250, 0) > at(100, 0));
  assert.ok(at(250, 0) > at(250, 150), 'a central shot beats one from a tight angle');
  const keeper = [{ x: 360, y: 0, radius: 15 }];
  assert.ok(at(250, 0, keeper) < at(250, 0) / 2);
  for (const value of [at(0, 0, keeper), at(365, 0)]) assert.ok(value > 0 && value < 1);
  assert.ok(expectedGoalOnTarget({ keeperGap: 80, placement: 0.9 }) > expectedGoalOnTarget({ keeperGap: -60, placement: 0.1 }));
  assert.equal(expectedGoalOnTarget({ keeperGap: null, placement: 0 }), 0.97);
});

test('the field knows which way each team attacks', () => {
  const field = fieldOf(STADIUM);
  assert.equal(field.direction[1], 1);
  assert.equal(field.direction[2], -1);
  assert.equal(field.goalLine, 1);
  assert.ok(Math.abs(field.goalHalf - 64 / 170) < 1e-9);
  const swapped = fieldOf({ ...STADIUM, goals: STADIUM.goals.map((g) => ({ ...g, team: { id: 3 - g.team.id } })) });
  assert.equal(swapped.direction[1], -1);
});

test('ratings go from 1 to 10, need some playing time and reward goals', () => {
  const base = Object.fromEntries(['goals', 'ownGoals', 'assists', 'shots', 'shotsOnTarget', 'xG', 'xA', 'keyPasses',
    'bigChancesCreated', 'passes', 'passesCompleted', 'recoveries', 'interceptions', 'clearances', 'blocks', 'tackles',
    'saves', 'duels', 'duelsWon', 'dribbles', 'dribbledPast'].map((k) => [k, 0]));
  assert.equal(playerRating({ ...base, frames: 60 * 20 }, 0), null);
  const minutes = 60 * 60 * 3;
  const quiet = playerRating({ ...base, frames: minutes }, 0);
  assert.equal(quiet, 6);
  const scorer = playerRating({ ...base, frames: minutes, goals: 2, shots: 3, shotsOnTarget: 2, xG: 1.1 }, 1);
  assert.ok(scorer > 8 && scorer <= 10, `scorer ${scorer}`);
  const awful = playerRating({ ...base, frames: minutes, ownGoals: 4, passes: 10, dribbledPast: 8, duels: 8 }, -1);
  assert.ok(awful >= 1 && awful < 4, `awful ${awful}`);
});

test('the replay engine collects the stats of each match and of the whole replay', () => {
  const events = scene(({ join, start, stop, place, ball, input }) => {
    join(0, 1, 'Ana', 1);
    join(0, 2, 'Beto', 2);
    // Match 1: Ana scores.
    start(5);
    place(6, 1, 180, 20);
    place(6, 2, 300, 150);
    ball(6, 206, 20);
    input(7, 1, KICK | RIGHT);
    input(20, 1, 0);
    stop(2400);
    // Match 2: Ana scores again, then plays a while.
    start(2500);
    place(2501, 1, 180, 20);
    place(2501, 2, 300, 150);
    ball(2501, 206, 20);
    input(2502, 1, KICK | RIGHT);
    input(2515, 1, 0);
    stop(5000);
  });
  const base = Room.sandbox({}, MANUAL_LOOP);
  base.setSimulationSpeed(0);
  const data = new Replay.ReplayData();
  data.roomData = base.takeSnapshot();
  base.destroy();
  data.events = events;
  data.totalFrames = 5100;
  let task = null;
  let time = 0;
  const engine = createReplayEngine(API, Replay.writeAll(data), {
    now: () => (time += 2),
    scheduler: { schedule: (fn) => { task = fn; }, close: () => { task = null; } },
  });
  try {
    assert.equal(engine.getStats(null).players.length, 0, 'nothing analyzed yet');
    while (task) {
      const run = task;
      task = null;
      run();
    }
    const index = engine.getIndex();
    assert.equal(index.matches.length, 2);
    const first = engine.getStats(1), all = engine.getStats(null);
    assert.equal(engine.getStats(null), all, 'kept until the analysis changes');
    assert.deepEqual(first.matchIds, [1]);
    assert.deepEqual(all.matchIds, [1, 2]);
    const ana1 = first.players.find((p) => p.name === 'Ana');
    const anaAll = all.players.find((p) => p.name === 'Ana');
    assert.equal(ana1.goals, 1);
    assert.equal(anaAll.goals, 2);
    assert.equal(all.score.red, 2);
    assert.equal(all.shots.length, 2);
    assert.deepEqual(all.shots.map((s) => s.matchId), [1, 2]);
    assert.ok(ana1.rating > 6, `rating ${ana1.rating}`);
    assert.ok(anaAll.minutes > ana1.minutes);
    assert.equal(first.field.name, 'Classic');
  } finally {
    engine.destroy();
  }
});

// ---- What the dialog shows ----

test('the players table sorts, highlights the best values and writes values readably', () => {
  const columns = statColumns();
  const players = [
    { name: 'A', rating: 7.1, goals: 1, passes: 4, passesCompleted: 3, dribbledPast: 2, minutes: 3.5 },
    { name: 'B', rating: null, goals: 3, passes: 0, passesCompleted: 0, dribbledPast: 0, minutes: 0.2 },
    { name: 'C', rating: 8.4, goals: 0, passes: 5, passesCompleted: 5, dribbledPast: 1, minutes: 3.5 },
  ];
  assert.deepEqual(sortPlayers(players, columns.rating).map((p) => p.name), ['C', 'A', 'B'], 'no rating goes last');
  assert.deepEqual(sortPlayers(players, columns.goals, false).map((p) => p.name), ['C', 'A', 'B']);
  assert.equal(bestValue(columns.goals, players), 3);
  assert.equal(bestValue(columns.dribbledPast, players), null, 'less is better: never highlighted');
  assert.equal(bestValue(columns.goals, [{ goals: 0 }]), null, 'nobody did it');
  assert.equal(columns.passes.format(players[0]), '3/4');
  assert.equal(formatMinutes(3.5), '3:30');
  assert.equal(formatRating(null), '-');
  assert.equal(ratingClass(8.4), 'rating great');
  assert.equal(ratingClass(5.5), 'rating poor');
  assert.equal(redShare(0, 0), 0.5);
  assert.equal(redShare(3, 1), 0.75);
  for (const category of statCategories()) {
    for (const id of category.columns) assert.ok(columns[id], `${category.id}: ${id}`);
  }
});

// A 2D context that accepts every drawing call, to run the drawing code without a browser.
function fakeContext() {
  const target = { calls: 0, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) };
  return new Proxy(target, {
    get: (obj, key) => (key in obj ? obj[key] : () => { obj.calls++; }),
    set: (obj, key, value) => { obj[key] = value; return true; },
  });
}

test('the field, heatmaps and shot maps are drawn where the normalized coordinates say', () => {
  const field = fieldOf(STADIUM);
  const layout = pitchLayout(800, field);
  assert.ok(Math.abs(layout.height / layout.width - pitchAspect(field)) < 1e-9);
  assert.equal(layout.toX(0), 400);
  assert.ok(layout.toX(1) < 800 && layout.toX(-1) > 0, 'room for the goals');
  assert.ok(layout.toY(-1) > 0 && layout.toY(1) < layout.height);
  const shots = [
    { x: 0.8, y: 0, xG: 0.6, team: 1, outcome: 'goal' },
    { x: 0.3, y: 0.5, xG: 0.05, team: 2, outcome: 'off' },
  ];
  assert.equal(shotAtPoint(layout, shots, layout.toX(0.8) + 3, layout.toY(0)), shots[0]);
  assert.equal(shotAtPoint(layout, shots, layout.toX(-0.5), layout.toY(0)), null);
  assert.deepEqual(heatColor(0), [0, 0, 0, 0]);
  assert.ok(heatColor(1)[3] > heatColor(0.2)[3], 'busier cells are more opaque');

  const ctx = fakeContext();
  globalThis.document = { createElement: () => ({ getContext: () => fakeContext() }) };
  try {
    drawPitch(ctx, layout, field);
    const heat = new Uint16Array(HEAT_COLS * HEAT_ROWS);
    heat[5] = 10;
    drawHeatmap(ctx, layout, heat, HEAT_COLS, HEAT_ROWS);
    drawShots(ctx, layout, shots, { 1: '#e56e56', 2: '#5689e5' }, shots[1]);
  } finally {
    delete globalThis.document;
  }
  assert.ok(ctx.calls > 20);
});
