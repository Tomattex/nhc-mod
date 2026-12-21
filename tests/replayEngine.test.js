import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createReplayEngine, FORWARDED_EVENTS } from '../src/features/replay/replayEngine.js';
import { getRoomSession } from '../src/features/game/roomSession.js';
import { goalJumpTarget, goalsFromMarkers, matchRange } from '../src/features/replay/replayTimeline.js';

const API = createRequire(import.meta.url)('node-haxball')();
const { Room, Replay, EventFactory, Utils } = API;
// Named like the app does (main.js), for the chat notices.
API.Impl.Core.Team.red.name = 'Red';
API.Impl.Core.Team.blue.name = 'Blue';
API.Impl.Core.Team.spec.name = 'Spectators';
const MANUAL_LOOP = { requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} };
const stadium = (name) => Utils.getDefaultStadiums().find((s) => s.name === name);

// Everything that a frame shows: discs, scores, timer, players and their teams.
function signature(state) {
  const players = state.players.map((p) => `${p.id}:${p.name}:${p.team.id}`).join(',');
  const gs = state.gameState;
  if (!gs) return `no game|${state.stadium.name}|${players}`;
  const discs = gs.physicsState.discs.map((d) => `${d.pos.x},${d.pos.y},${d.speed.x},${d.speed.y}`).join(';');
  return `${gs.redScore}-${gs.blueScore}|${gs.timeElapsed}|${gs.state}|${gs.stadium.name}|${players}|${discs}`;
}

// The ball sent into the goal of `team` (1 red, 2 blue) of the given stadium, so the other team scores.
function shotAt(stadiumObj, team) {
  const goal = stadiumObj.goals.find((g) => g.team.id === team);
  const x = (goal.p0.x + goal.p1.x) / 2;
  const dir = Math.sign(x);
  return EventFactory.setDiscProperties(0, { x: x - dir * 20, y: 0, xspeed: dir * 10, yspeed: 0 });
}

// A replay written by hand: 4 matches (stopped by the admin, ended by the score limit, stopped and
// restarted in the same frame, still on at the end), a stadium change, goals, chat and inputs.
function buildReplay() {
  const base = Room.sandbox({}, MANUAL_LOOP);
  base.setSimulationSpeed(0);
  const roomData = base.takeSnapshot();
  base.destroy();
  const events = [];
  const at = (frameNo, event, byId = 0) => {
    event.frameNo = frameNo;
    event.byId = byId;
    events.push(event);
  };
  at(0, EventFactory.joinRoom(1, 'Alice', 'tr', '', '', ''));
  at(0, EventFactory.joinRoom(2, 'Bob', 'tr', '', '', ''));
  at(0, EventFactory.joinRoom(3, 'Carol', 'tr', '', '', ''));
  at(2, EventFactory.setPlayerTeam(1, 1));
  at(2, EventFactory.setPlayerTeam(2, 2));
  at(5, EventFactory.sendChat('hello'), 1);
  at(10, EventFactory.startGame());
  at(200, shotAt(stadium('Classic'), 2));
  at(600, EventFactory.sendChat('nice'), 2);
  at(700, shotAt(stadium('Classic'), 1));
  at(1100, EventFactory.stopGame());
  at(1150, EventFactory.setStadium(stadium('Big')));
  at(1150, EventFactory.setPlayerTeam(3, 2));
  at(1150, EventFactory.setScoreLimit(1));
  at(1200, EventFactory.startGame());
  at(1400, shotAt(stadium('Big'), 2));
  at(1950, EventFactory.sendChat('gg'), 3);
  at(2000, EventFactory.startGame());
  at(2300, EventFactory.stopGame());
  at(2300, EventFactory.startGame());
  // Players move around (sorted in with the rest).
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let f = 20; f < 2600; f += 7) at(f, EventFactory.sendInput((rnd() * 32) | 0), 1 + ((rnd() * 3) | 0));
  events.sort((a, b) => a.frameNo - b.frameNo);
  const data = new Replay.ReplayData();
  data.roomData = roomData;
  data.events = events;
  data.totalFrames = 2600;
  return Replay.writeAll(data);
}

// The replay played once from start to end: the signature and chat of every frame.
function playThrough(bytes) {
  const data = Replay.readAll(bytes);
  const room = {};
  const callbacks = {};
  for (const name of FORWARDED_EVENTS) callbacks[name] = (...args) => room['onAfter' + name.slice(2)]?.(...args);
  const sb = Room.sandbox(callbacks, MANUAL_LOOP);
  sb.setSimulationSpeed(0);
  room.getPlayer = (id) => sb.state.getPlayer(id);
  const session = getRoomSession(room, API, { showControls: false });
  sb.useSnapshot(data.roomData);
  const frames = [];
  let next = 0;
  for (let f = 0; f <= data.totalFrames; f++) {
    if (f > 0) sb.state.runSteps(1);
    while (next < data.events.length && data.events[next].frameNo <= f) sb.applyEvent(data.events[next++]);
    frames.push({ sig: signature(sb.state), chat: session.getSnapshot().map((row) => row.content), game: !!sb.state.gameState });
  }
  sb.destroy();
  return frames;
}

// Runs the analysis by hand: each call to step() is one slice, `now` moves 2 ms per read.
function manualClock() {
  let time = 0;
  let task = null;
  return {
    now: () => (time += 2),
    scheduler: { schedule: (fn) => { task = fn; }, close: () => { task = null; } },
    step: () => {
      const run = task;
      task = null;
      run?.();
      return !!run;
    },
  };
}

const bytes = buildReplay();
const truth = playThrough(bytes);

test('seeking anywhere, forward and backward, gives the same frame as playing the replay through', () => {
  const clock = manualClock();
  const engine = createReplayEngine(API, bytes, { now: clock.now, scheduler: clock.scheduler, keyframeInterval: 30 });
  try {
    assert.equal(engine.totalFrames, 2600);
    assert.equal(signature(engine.state), truth[0].sig, 'frame 0');

    // Before the analysis gets there: frames already analyzed are reached at once, the others wait.
    assert.equal(engine.seek(0), true);
    assert.equal(engine.seek(1500), false, 'not analyzed yet');
    assert.equal(engine.seeking, true);
    assert.equal(engine.displayFrame, 1500);
    let slices = 0;
    while (engine.seeking && clock.step()) slices++;
    assert.ok(slices > 1, `the analysis yields between slices (${slices})`);
    assert.equal(engine.frame, 1500);
    assert.equal(signature(engine.state), truth[1500].sig, 'pending seek');
    assert.ok(!engine.getIndex().done, 'seeked before the analysis finished');
    assert.equal(engine.seek(700), true, 'analyzed: at once');
    assert.equal(signature(engine.state), truth[700].sig);

    while (clock.step()) slices++;
    assert.ok(engine.getIndex().done);
    assert.ok(slices >= 4, `analysis ran in ${slices} slices`);

    let seed = 5;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const targets = [2600, 0, 1, 29, 30, 31, 1099, 1100, 1101, 2299, 2300, 2301];
    for (let i = 0; i < 60; i++) targets.push((rnd() * 2601) | 0);
    for (const target of targets) {
      engine.seek(target);
      assert.equal(engine.frame, target);
      assert.equal(signature(engine.state), truth[target].sig, `frame ${target}`);
      assert.deepEqual(engine.chatAt(target).map((row) => row.content), truth[target].chat.slice(-200), `chat at ${target}`);
    }
    // Playing on from a seek keeps matching.
    engine.seek(1650);
    for (let i = 0; i < 40; i++) engine.stepForward();
    assert.equal(signature(engine.state), truth[1690].sig);
    assert.ok(engine.keyframeCount >= 2600 / 30);
  } finally {
    engine.destroy();
  }
});

test('keyframes are thinned out to stay within the memory budget, and seeking stays exact', () => {
  const clock = manualClock();
  // Room for about 20 snapshots of this small room.
  const engine = createReplayEngine(API, bytes, { now: clock.now, scheduler: clock.scheduler, keyframeInterval: 30, memoryBudget: 20 * 20000 });
  try {
    while (clock.step());
    assert.ok(engine.keyframeCount <= 20, `${engine.keyframeCount} keyframes`);
    assert.ok(engine.keyframeInterval >= 120, `every ${engine.keyframeInterval} frames`);
    for (const target of [2599, 15, 1333, 400, 2000, 1999]) {
      engine.seek(target);
      assert.equal(signature(engine.state), truth[target].sig, `frame ${target}`);
    }
  } finally {
    engine.destroy();
  }
});

test('the analysis finds each match with its frames, score, stadium, players and goals', async () => {
  const engine = createReplayEngine(API, bytes);
  try {
    await new Promise((resolve) => {
      const unsubscribe = engine.subscribeIndex(() => {
        if (!engine.getIndex().done) return;
        unsubscribe();
        resolve();
      });
    });
    const { matches, goals } = engine.getIndex();
    const naturalStop = truth.findIndex((frame, f) => f > 1200 && !frame.game);
    assert.ok(naturalStop > 1400 && naturalStop < 2000, `the score limit ended match 2 (${naturalStop})`);
    assert.deepEqual(matches.map(({ id, start, end, redScore, blueScore, stadium }) => ({ id, start, end, redScore, blueScore, stadium })), [
      { id: 1, start: 10, end: 1100, redScore: 1, blueScore: 1, stadium: 'Classic' },
      { id: 2, start: 1200, end: naturalStop, redScore: 1, blueScore: 0, stadium: 'Big' },
      { id: 3, start: 2000, end: 2300, redScore: 0, blueScore: 0, stadium: 'Big' },
      { id: 4, start: 2300, end: 2601, redScore: 0, blueScore: 0, stadium: 'Big' },
    ]);
    assert.deepEqual(matches[0].red, ['Alice']);
    assert.deepEqual(matches[0].blue, ['Bob']);
    assert.deepEqual(matches[1].blue.sort(), ['Bob', 'Carol']);
    // Every match range shows the game on its whole length, and the frame after it does not.
    for (const match of matches) {
      const { start, end } = matchRange(match);
      assert.ok(truth[start].game && truth[end].game, `match ${match.id} is on in its range`);
      if (match.end <= 2600 && match.id !== 3) assert.equal(truth[match.end].game, false);
    }
    assert.deepEqual(goals.map((g) => g.team), [1, 2, 1]);
    assert.deepEqual(matches[0].goals.map((g) => g.team), [1, 2]);
    // The goal frame is the first frame with the new score.
    for (const goal of goals) {
      assert.notEqual(truth[goal.frame].sig.split('|')[0], truth[goal.frame - 1].sig.split('|')[0], `goal at ${goal.frame}`);
    }
    const chat = engine.chatAt(2600).map((row) => row.content);
    assert.deepEqual(chat.filter((line) => line.includes(': ')), ['Alice: hello', 'Bob: nice', 'Carol: gg']);
    assert.deepEqual(engine.chatAt(4).map((row) => row.content), ['Alice has joined', 'Bob has joined', 'Carol has joined', 'Alice was moved to Red', 'Bob was moved to Blue']);
    assert.ok(engine.chatAt(5).some((row) => row.content === 'Alice: hello'));
  } finally {
    engine.destroy();
  }
});

test('a match exported alone plays exactly like it does inside the whole replay', () => {
  const clock = manualClock();
  const engine = createReplayEngine(API, bytes, { now: clock.now, scheduler: clock.scheduler });
  while (clock.step());
  const match = engine.getIndex().matches[1];
  const { start, end } = matchRange(match);
  const exported = engine.exportRange(start, end);
  engine.destroy();

  const data = Replay.readAll(exported);
  assert.equal(data.totalFrames, end - start + 1);
  const clock2 = manualClock();
  const alone = createReplayEngine(API, exported, { now: clock2.now, scheduler: clock2.scheduler });
  try {
    while (clock2.step());
    for (const k of [0, 1, 2, 100, 207, 208, 500, end - start, end - start + 1]) {
      alone.seek(k);
      assert.equal(signature(alone.state), truth[start + k].sig, `exported frame ${k}`);
    }
    const { matches } = alone.getIndex();
    assert.equal(matches.length, 1);
    assert.equal(matches[0].start, 0);
    assert.equal(matches[0].redScore, 1);
    assert.deepEqual(matches[0].goals.map((g) => g.frame), match.goals.map((g) => g.frame - start));
  } finally {
    alone.destroy();
  }
});

test('playback follows real time and speed, forwards the events and stops at the end of the range', () => {
  const clock = manualClock();
  const events = [];
  const playingChanges = [];
  const seeks = [];
  const listener = { onPlayerChat: (id, message) => events.push(`${id}:${message}`), onGameStart: () => events.push('start') };
  const engine = createReplayEngine(API, bytes, {
    now: clock.now, scheduler: clock.scheduler, listener,
    onPlayingChange: (playing) => playingChanges.push(playing),
    onSeek: (info) => seeks.push(info),
  });
  try {
    engine.play();
    assert.equal(engine.playing, true);
    engine.tick(1000);
    engine.tick(1050); // 50 ms: 3 frames
    assert.equal(engine.frame, 3);
    engine.setSpeed(2);
    engine.tick(1100); // 50 ms at 2x: 6 frames
    assert.equal(engine.frame, 9);
    engine.tick(1100.5, true); // held: stays
    engine.tick(5000); // a long pause counts as 100 ms at most
    assert.equal(engine.frame, 21);
    assert.deepEqual(events, ['1:hello', 'start'], 'events of the frames played');

    while (clock.step());
    engine.setRange(1200, 1210);
    engine.seek(0);
    assert.equal(engine.frame, 1200, 'seeks stay in the range');
    assert.equal(seeks.at(-1).layoutChanged, true, 'other game: the renderer must rebuild');
    assert.equal(seeks.at(-1).chatChanged, true);
    engine.tick(2000);
    engine.tick(2100);
    engine.tick(2200);
    assert.equal(engine.frame, 1210);
    assert.equal(engine.playing, false, 'stopped at the end of the range');
    engine.play(); // from the end: starts over
    assert.equal(engine.frame, 1200);
    engine.pause();
    engine.stepForward();
    assert.equal(engine.frame, 1201);
    engine.stepBackward();
    assert.equal(engine.frame, 1200);
    assert.equal(seeks.at(-1).layoutChanged, false, 'same game: nothing to rebuild');
    assert.deepEqual(playingChanges, [true, false, true, false]);
  } finally {
    engine.destroy();
  }
});

test('goal jumps land a little before each goal of the range', () => {
  const goals = [{ frame: 1000, team: 1 }, { frame: 5000, team: 2 }];
  const range = { start: 0, end: 9000 };
  assert.equal(goalJumpTarget(goals, 0, 1, range), 820);
  assert.equal(goalJumpTarget(goals, 820, 1, range), 4820);
  assert.equal(goalJumpTarget(goals, 4820, 1, range), null);
  assert.equal(goalJumpTarget(goals, 4820, -1, range), 820);
  assert.equal(goalJumpTarget(goals, 4850, -1, range), 820, 'just jumped: the goal before');
  assert.equal(goalJumpTarget(goals, 4900, -1, range), 4820, 'watching it: back to its start');
  assert.equal(goalJumpTarget(goals, 5000, -1, range), 4820);
  assert.equal(goalJumpTarget(goals, 820, -1, range), null);
  assert.equal(goalJumpTarget(goals, 0, 1, { start: 2000, end: 9000 }), 4820);
  assert.deepEqual(goalsFromMarkers([{ frameNo: 211, teamId: 2 }]), [{ frame: 211, team: 1 }]);
});

test('a recorded replay plays the same in the engine as in the library reader', async () => {
  // Record a real game in a sandbox running 30 times faster than real time.
  const gen = Room.sandbox({}, {});
  gen.playerJoin(1, 'a', 'tr', '', 'c1', 'x');
  gen.playerJoin(2, 'b', 'tr', '', 'c2', 'y');
  gen.setPlayerTeam(1, 1, 0);
  gen.setPlayerTeam(2, 2, 0);
  gen.startGame(0);
  gen.startRecording();
  gen.setSimulationSpeed(30);
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let shot = false;
  await new Promise((resolve) => {
    const iv = setInterval(() => {
      if (rnd() < 0.5) gen.playerInput((rnd() * 32) | 0, 1 + ((rnd() * 2) | 0));
      if (!shot && gen.currentFrameNo > 300) {
        shot = true;
        const e = shotAt(gen.state.stadium, 2);
        e.byId = 0;
        gen.executeEvent(e);
      }
      if (gen.currentFrameNo > 1200) {
        clearInterval(iv);
        resolve();
      }
    }, 2);
  });
  gen.setSimulationSpeed(0);
  const recorded = gen.stopRecording();
  gen.destroy();

  const data = Replay.readAll(recorded);
  const eventFrames = new Set(data.events.map((e) => e.frameNo));
  // The library's own reader, driven frame by frame.
  let pendingFrame = null;
  const reader = Replay.read(recorded, {}, { requestAnimationFrame: (fn) => { pendingFrame = fn; return 1; }, cancelAnimationFrame: () => {} });
  const readerAt = (frame) => {
    let reached = false;
    reader.onDestinationTimeReached = () => { reached = true; };
    reader.setCurrentFrameNo(frame);
    for (let i = 0; i < 10000 && !reached; i++) pendingFrame?.();
    return signature(reader.state);
  };
  const clock = manualClock();
  const engine = createReplayEngine(API, recorded, { now: clock.now, scheduler: clock.scheduler });
  try {
    while (clock.step());
    // Frames whose events would only show after the next step in the reader are left out.
    const frames = [];
    for (let f = 1; f < data.totalFrames && frames.length < 25; f += 47) if (!eventFrames.has(f)) frames.push(f);
    for (const f of [...frames].reverse().concat(frames)) {
      engine.seek(f);
      assert.equal(signature(engine.state), readerAt(f), `frame ${f}`);
    }
    assert.deepEqual(goalsFromMarkers(data.goalMarkers).map((g) => [g.frame, g.team]), engine.getIndex().goals.map((g) => [g.frame, g.team]));
    assert.equal(data.goalMarkers.length, 1);
    // The goal marker moves with the exported part.
    const goalFrame = data.goalMarkers[0].frameNo;
    const part = Replay.readAll(engine.exportRange(goalFrame - 100, goalFrame + 100));
    assert.equal(part.totalFrames, 201);
    assert.deepEqual(part.goalMarkers.map((m) => [m.frameNo, m.teamId]), [[100, data.goalMarkers[0].teamId]]);
  } finally {
    engine.destroy();
    reader.destroy();
  }
});
