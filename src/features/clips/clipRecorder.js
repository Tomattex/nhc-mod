// Keeps the last seconds of a room in memory so they can be saved as a replay (.hbr2) clip.
//
// node-haxball has one replay recorder per room. While the buffer runs it owns that recorder and
// splits it into segments of `seconds` each: every segment is a full replay (the room state at its
// start + the events after it), so one complete segment and the one in progress always hold at
// least `seconds` of history. A clip merges the kept segments and trims them to the wanted length.
//
// The room's startRecording/stopRecording/isRecording (the Rec button) keep working: they are
// served from the same segments while the buffer runs, and given back when it stops.
export const FPS = 60;

const METHODS = ["startRecording", "stopRecording", "isRecording"];

// Appends consecutive replays: each one starts exactly where the previous one ended.
function mergeReplays(Replay, list) {
  const merged = Replay.readAll(list[0]);
  for (let i = 1; i < list.length; i++) {
    const next = Replay.readAll(list[i]);
    const offset = merged.totalFrames;
    next.events.forEach((e) => {
      e.frameNo += offset;
      merged.events.push(e);
    });
    next.goalMarkers.forEach((g) => merged.goalMarkers.push({ teamId: g.teamId, frameNo: g.frameNo + offset }));
    merged.totalFrames += next.totalFrames;
  }
  return merged;
}

/**
 * room: a node-haxball room (or sandbox); Replay: API.Replay.
 * options: { seconds, goalDelay, autoGoal } (see configure) and onGoalClip(goalFrame), called
 * from tick() once a goal clip is due (goalDelay seconds after onGoal()).
 */
export function createClipRecorder(room, Replay, options = {}) {
  const { onGoalClip } = options;
  const settings = { seconds: 15, goalDelay: 2, autoGoal: false };
  let owner = null;      // the room's own recorder while we hold it (see start)
  let segments = [];     // completed segments: { bytes, startFrame, endFrame }
  let current = null;    // segment being recorded: { startFrame }
  let manualFrom = null; // frame where startRecording (the Rec button) started a recording
  let pendingGoal = null; // { goalFrame, dueFrame }
  let releasing = false; // stop() was asked during a manual recording: give the recorder back after it

  const now = () => room.currentFrameNo;
  const clipFrames = () => Math.max(1, Math.round(settings.seconds * FPS));

  // { seconds, goalDelay, autoGoal }: any of them, applied right away.
  function configure(next = {}) {
    for (const key of Object.keys(settings)) {
      if (next[key] != null) settings[key] = next[key];
    }
    if (!settings.autoGoal) pendingGoal = null;
  }
  configure(options);

  // Closes the segment in progress and starts the next one in the same tick.
  function rotate() {
    const bytes = owner.stop.call(room);
    owner.start.call(room);
    const frame = now();
    if (bytes) segments.push({ bytes, startFrame: current.startFrame, endFrame: frame });
    current = { startFrame: frame };
    prune();
  }

  // Keeps only what a clip (or the manual recording) can still need.
  function prune() {
    let keepFrom = now() - clipFrames();
    if (manualFrom != null) keepFrom = Math.min(keepFrom, manualFrom);
    segments = segments.filter((s) => s.endFrame > keepFrom);
  }

  // Replay of everything from `fromFrame` until now.
  function buildReplay(fromFrame) {
    rotate();
    const list = segments.filter((s) => s.endFrame > fromFrame);
    if (!list.length) return null;
    const merged = mergeReplays(Replay, list.map((s) => s.bytes));
    const wanted = now() - fromFrame;
    // Measured from the end, which is now. Keep at least one frame.
    const begin = wanted > 0 ? Math.min(Math.max(0, merged.totalFrames - wanted), merged.totalFrames - 1) : 0;
    if (begin > 0) Replay.trim(merged, { beginFrameNo: begin });
    return Replay.writeAll(merged);
  }

  function restoreMethods(held) {
    METHODS.forEach((k) => {
      // Someone wrapped our method after us (e.g. a plugin): leave theirs. Ours stays below it
      // and, since it is no longer live, just calls the room's own method.
      if (room[k] !== held.wrappers[k]) return;
      if (held.saved[k]) Object.defineProperty(room, k, held.saved[k]);
      else delete room[k];
    });
  }

  function release() {
    const held = owner;
    if (!held) return;
    owner = null;
    segments = [];
    current = null;
    manualFrom = null;
    pendingGoal = null;
    releasing = false;
    try {
      restoreMethods(held);
    } catch (e) {
      console.error("clips: could not restore the room recorder", e);
    }
    try {
      held.stop.call(room);
    } catch {
      // the room may be gone already (left or destroyed)
    }
  }

  // Takes the room's recorder. Returns whether the buffer is running.
  function start() {
    if (owner) {
      releasing = false;
      return true;
    }
    const held = {
      start: room.startRecording,
      stop: room.stopRecording,
      isRecording: room.isRecording,
      // own property descriptors to restore later (undefined: it came from the prototype)
      saved: Object.fromEntries(METHODS.map((k) => [k, Object.getOwnPropertyDescriptor(room, k)])),
    };
    if (typeof held.start !== "function" || typeof held.stop !== "function" || typeof held.isRecording !== "function") return false;
    const live = () => owner === held;
    held.wrappers = {
      startRecording: (...args) => {
        if (!live()) return held.start.apply(room, args);
        if (manualFrom != null) return false;
        manualFrom = now();
        return true;
      },
      stopRecording: (...args) => {
        if (!live()) return held.stop.apply(room, args);
        if (manualFrom == null) return null;
        const from = manualFrom;
        try {
          return buildReplay(from);
        } finally {
          manualFrom = null;
          if (releasing) release();
          else if (owner) prune();
        }
      },
      isRecording: (...args) => (live() ? manualFrom != null : held.isRecording.apply(room, args)),
    };
    try {
      owner = held;
      segments = [];
      manualFrom = null;
      releasing = false;
      // Rec was already on: what it recorded becomes the start of the manual recording.
      if (held.isRecording.call(room)) {
        const bytes = held.stop.call(room);
        if (bytes) {
          const frames = Replay.readAll(bytes).totalFrames;
          segments.push({ bytes, startFrame: now() - frames, endFrame: now() });
          manualFrom = now() - frames;
        }
      }
      if (held.start.call(room) === false) throw new Error("the room did not start recording");
      current = { startFrame: now() };
      // defineProperty also works if the original methods are not writable.
      METHODS.forEach((k) => Object.defineProperty(room, k, { value: held.wrappers[k], configurable: true, writable: true }));
      return true;
    } catch (e) {
      console.error("clips: could not start the buffer", e);
      release();
      return false;
    }
  }

  // Gives the recorder back. A manual recording in progress would be lost, so the buffer keeps
  // running until it is stopped; returns false in that case.
  function stop() {
    if (!owner) return true;
    pendingGoal = null;
    if (manualFrom != null) {
      releasing = true;
      return false;
    }
    release();
    return true;
  }

  // Call it often (every game tick): starts new segments and saves goal clips when due.
  function tick() {
    if (!owner) return;
    if (now() - current.startFrame >= clipFrames()) rotate();
    if (pendingGoal && now() >= pendingGoal.dueFrame) {
      const { goalFrame } = pendingGoal;
      pendingGoal = null;
      onGoalClip?.(goalFrame);
    }
  }

  function onGoal() {
    if (owner && !releasing && settings.autoGoal) {
      const goalFrame = now();
      pendingGoal = { goalFrame, dueFrame: goalFrame + Math.max(0, Math.round(settings.goalDelay * FPS)) };
    }
  }

  // Saves a goal clip that is still waiting for its delay. Call it when the game stops: no more
  // ticks come after that (a winning goal stops the game 7.5 s later, room bots often sooner), and
  // waiting for the next game would save its kickoff instead of the goal.
  function flushGoal() {
    if (!owner || !pendingGoal) return;
    const { goalFrame } = pendingGoal;
    pendingGoal = null;
    onGoalClip?.(goalFrame);
  }

  return {
    configure,
    start,
    stop,
    // Gives the recorder back now, dropping a manual recording in progress (leaving the room).
    destroy: release,
    tick,
    onGoal,
    flushGoal,
    // The buffer runs and clips can be taken (not just waiting for a manual recording to end).
    isActive: () => !!owner && !releasing,
    isHolding: () => !!owner,
    // The last `seconds` (default: the configured length) as .hbr2 bytes; null without a buffer.
    buildClip(seconds) {
      if (!owner) return null;
      const frames = seconds ? Math.round(seconds * FPS) : clipFrames();
      return buildReplay(now() - frames);
    },
    // For tests and diagnostics: how much is kept in memory.
    bufferInfo: () => ({
      segments: segments.length,
      fromFrame: segments.length ? segments[0].startFrame : current?.startFrame ?? null,
    }),
  };
}
