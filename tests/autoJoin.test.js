import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoJoinMode, createRetryLoop, createSlotWatcher, formatElapsed, normalizeAutoJoin,
} from '../src/features/rooms/autoJoin.js';

const FULL = { code: 4 };
const WRONG_PASSWORD = { code: 5 };
const isFull = (reason) => reason?.code === 4;

// A fake Room.join: each attempt is recorded and answered later by the test.
function fakeRoom() {
  const attempts = [];
  const attempt = (reject, n) => {
    const entry = { n, reject, cancelled: false };
    attempts.push(entry);
    return () => {
      entry.cancelled = true;
    };
  };
  return { attempts, attempt };
}

test('settings: off by default, a known mode, the mode only when enabled', () => {
  assert.deepEqual(normalizeAutoJoin(undefined), { enabled: false, mode: 'wait' });
  assert.deepEqual(normalizeAutoJoin({ enabled: 1, mode: 'retry' }), { enabled: true, mode: 'retry' });
  assert.deepEqual(normalizeAutoJoin({ enabled: true, mode: 'fast' }), { enabled: true, mode: 'wait' });
  assert.equal(autoJoinMode({ enabled: false, mode: 'retry' }), null);
  assert.equal(autoJoinMode({ enabled: true, mode: 'retry' }), 'retry');
});

test('elapsed time', () => {
  assert.equal(formatElapsed(0), '0:00');
  assert.equal(formatElapsed(65_400), '1:05');
  assert.equal(formatElapsed(3_723_000), '1:02:03');
  assert.equal(formatElapsed(-5), '0:00');
});

// Runs the next attempt at once: the loop's logic without the microtask in between.
const sync = (fn) => fn();

test('the next attempt starts right after the "room is full" rejection, before any timer', async () => {
  const room = fakeRoom();
  const loop = createRetryLoop({ attempt: room.attempt, shouldRetry: isFull, now: () => 50 });
  loop.start();
  assert.equal(room.attempts.length, 1);
  assert.equal(loop.startedAt, 50);
  let timerRan = false;
  setTimeout(() => {
    timerRan = true;
  }, 0);
  assert.equal(room.attempts[0].reject(FULL), true);
  // Not inside node-haxball's close callback, but right after it (a microtask: no timer at all).
  assert.equal(room.attempts.length, 1);
  await Promise.resolve();
  assert.equal(room.attempts.length, 2);
  assert.equal(room.attempts[1].reject(FULL), true);
  await Promise.resolve();
  assert.equal(room.attempts.length, 3);
  assert.equal(timerRan, false, 'no timer ran in between');
  assert.equal(loop.attempts, 3);
  assert.equal(loop.active, true);
});

test('a rejection told twice, or a cancel before the next attempt starts, starts nothing more', async () => {
  const room = fakeRoom();
  const loop = createRetryLoop({ attempt: room.attempt, shouldRetry: isFull });
  loop.start();
  room.attempts[0].reject(FULL);
  room.attempts[0].reject(FULL);
  await Promise.resolve();
  assert.equal(room.attempts.length, 2);
  room.attempts[1].reject(FULL);
  loop.cancel();
  await Promise.resolve();
  assert.equal(room.attempts.length, 2);
  assert.equal(loop.active, false);
});

test('never two attempts at once: a late answer of an older attempt is ignored', () => {
  const room = fakeRoom();
  const loop = createRetryLoop({ attempt: room.attempt, shouldRetry: isFull, defer: sync });
  loop.start();
  room.attempts[0].reject(FULL);
  assert.equal(room.attempts[0].reject(FULL), true);
  assert.equal(room.attempts.length, 2);
});

test('another rejection ends the loop and is left to the caller', () => {
  const room = fakeRoom();
  const loop = createRetryLoop({ attempt: room.attempt, shouldRetry: isFull, defer: sync });
  loop.start();
  room.attempts[0].reject(FULL);
  assert.equal(room.attempts[1].reject(WRONG_PASSWORD), false);
  assert.equal(loop.active, false);
  assert.equal(room.attempts.length, 2);
});

test('cancel stops the attempt in progress; finish keeps the joined room', () => {
  const room = fakeRoom();
  const loop = createRetryLoop({ attempt: room.attempt, shouldRetry: isFull, defer: sync });
  loop.start();
  room.attempts[0].reject(FULL);
  loop.cancel();
  assert.equal(room.attempts[1].cancelled, true);
  assert.equal(room.attempts[1].reject(FULL), true, 'a rejection after cancel does nothing');
  assert.equal(room.attempts.length, 2);

  const joined = fakeRoom();
  const other = createRetryLoop({ attempt: joined.attempt, shouldRetry: isFull, defer: sync });
  other.start();
  other.finish();
  other.cancel();
  assert.equal(joined.attempts[0].cancelled, false);
  // Leaving the room later (kicked, closed) is the caller's to handle, not a reason to retry.
  assert.equal(joined.attempts[0].reject(FULL), false);
  assert.equal(joined.attempts.length, 1);
});

test('a rejection inside the attempt itself still leaves one attempt running', () => {
  const cancels = [];
  let calls = 0;
  const loop = createRetryLoop({
    attempt: (reject, n) => {
      calls++;
      if (n === 1) reject(FULL);
      const cancel = () => cancels.push(n);
      return cancel;
    },
    shouldRetry: isFull,
    defer: sync,
  });
  loop.start();
  assert.equal(calls, 2);
  loop.cancel();
  assert.deepEqual(cancels, [2]);
});

test('the slot watcher asks one at a time, waits between answers and stops on a free slot', async () => {
  const answers = [null, { data: { players: 10, maxPlayers: 10 } }, { data: { players: 9, maxPlayers: 10 } }];
  const scheduled = [];
  const updates = [];
  let freed = null;
  let requests = 0;
  const watcher = createSlotWatcher({
    fetchRoom: async () => answers[requests++],
    isFree: (room) => room.data.players < room.data.maxPlayers,
    onUpdate: (room) => updates.push(room),
    onFree: (room) => {
      freed = room;
    },
    interval: 1500,
    schedule: (fn, ms) => {
      scheduled.push({ fn, ms });
      return scheduled.length;
    },
    unschedule: () => {},
  });
  watcher.start();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(requests, 1);
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].ms, 1500);
  await scheduled[0].fn();
  await scheduled[1].fn();
  assert.equal(requests, 3);
  assert.equal(updates.length, 3);
  assert.equal(freed, answers[2]);
  assert.equal(scheduled.length, 2, 'nothing more is asked once there is a slot');
});

test('after a rejection the first look waits too; a room the list never shows is tried again', async () => {
  const scheduled = [];
  let requests = 0;
  let freed;
  const watcher = createSlotWatcher({
    fetchRoom: async () => {
      requests++;
      return null; // hidden room / joined by link
    },
    isFree: () => false,
    unlistedIsFree: true,
    onFree: (room) => {
      freed = room;
    },
    interval: 1500,
    schedule: (fn, ms) => {
      scheduled.push({ fn, ms });
      return scheduled.length;
    },
    unschedule: () => {},
  });
  watcher.start({ delayFirst: true });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(requests, 0, 'nothing asked before the interval');
  assert.equal(scheduled[0].ms, 1500);
  await scheduled[0].fn();
  assert.equal(requests, 1);
  assert.equal(freed, null, 'an unlisted room counts as free: it is joined again');
  assert.equal(scheduled.length, 1);
});

test('a stopped watcher ignores the answer in flight', async () => {
  let resolveFetch;
  let freed = false;
  const watcher = createSlotWatcher({
    fetchRoom: () => new Promise((resolve) => {
      resolveFetch = resolve;
    }),
    isFree: () => true,
    onFree: () => {
      freed = true;
    },
    schedule: () => 1,
    unschedule: () => {},
  });
  watcher.start();
  watcher.stop();
  resolveFetch({ data: { players: 0, maxPlayers: 10 } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(freed, false);
});
