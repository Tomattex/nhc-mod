// Autojoin: getting into a full room as soon as there is a place (playerData.autoJoin).
// Two modes:
//   "wait"   watches the room in the room list and joins once it shows a free slot (createSlotWatcher);
//   "retry"  joins again right after every "room is full" rejection, to win a slot the moment it
//            frees up (createRetryLoop). The client adds no delay between a rejection and the next
//            attempt (no timer, no waiting): the time between them is the connection to the room itself.
export const AUTO_JOIN_MODES = ["wait", "retry"];
export const AUTO_JOIN_DEFAULTS = { enabled: false, mode: "wait" };

// How often the room list is asked again while waiting (after the previous answer arrived).
export const WAIT_POLL_MS = 1500;

export function normalizeAutoJoin(value) {
  const v = value && typeof value === "object" ? value : {};
  return {
    enabled: !!v.enabled,
    mode: AUTO_JOIN_MODES.includes(v.mode) ? v.mode : AUTO_JOIN_DEFAULTS.mode,
  };
}

// The mode a join started from the room list uses, or null when autojoin is off.
export function autoJoinMode(value) {
  const settings = normalizeAutoJoin(value);
  return settings.enabled ? settings.mode : null;
}

// "1:05", "12:30", "1:02:03".
export function formatElapsed(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const s = total % 60, m = Math.floor(total / 60) % 60, h = Math.floor(total / 3600);
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/**
 * Runs join attempts one after the other, never two at once.
 * attempt(reject, n) starts attempt number n and returns its cancel function; the attempt calls
 * reject(reason) when the room turns it down. When shouldRetry(reason) says so, reject returns true
 * (the caller must then do nothing else with that rejection) and the next attempt starts as soon
 * as the caller's callback is over: in a microtask (`defer`), before any timer, network event or
 * frame. Not inside the callback itself: that is node-haxball closing the previous connection, and
 * a new one must not start in the middle of that. It returns false when the loop is over (the caller handles the
 * failure, and later closes of an attempt that got in: kicked, room closed...), and true for an
 * attempt that no longer matters (cancelled or replaced).
 * finish() once an attempt got into the room; cancel() stops the attempt in progress.
 */
export function createRetryLoop({ attempt, shouldRetry, now = () => Date.now(), defer = queueMicrotask }) {
  let current = 0;
  let cancelCurrent = null;
  let cancelled = false;
  let pending = false; // the next attempt is about to start
  const loop = {
    attempts: 0,
    startedAt: null,
    active: false,
    start() {
      if (loop.active) return;
      loop.active = true;
      cancelled = false;
      loop.startedAt = now();
      run();
    },
    finish() {
      loop.active = false;
      cancelCurrent = null;
    },
    cancel() {
      if (!loop.active) return;
      loop.active = false;
      cancelled = true;
      const cancel = cancelCurrent;
      cancelCurrent = null;
      cancel?.();
    },
  };
  function run() {
    const n = ++loop.attempts;
    current = n;
    const cancel = attempt((reason) => reject(n, reason), n);
    // A rejection inside attempt() may have started the next one already, which owns cancelCurrent.
    if (current === n) cancelCurrent = cancel;
  }
  function reject(n, reason) {
    if (n !== current || cancelled) return true;
    if (!loop.active) return false;
    if (shouldRetry(reason)) {
      if (pending) return true; // the same rejection told twice
      pending = true;
      defer(() => {
        pending = false;
        if (loop.active && !cancelled) run();
      });
      return true;
    }
    loop.active = false;
    cancelCurrent = null;
    return false;
  }
  return loop;
}

/**
 * Asks for a room in the room list again and again until it shows a free slot.
 * fetchRoom() resolves to the room (RoomData) or null when it is not listed. One request at a
 * time: the next one is asked `interval` ms after the previous answer. onUpdate(room) after every
 * answer; onFree(room) once, when it has a free slot (the watcher stops then).
 * unlistedIsFree: a room the list does not show (hidden, or joined by link: it never shows up)
 * counts as free, so it is tried again every `interval` instead of waited for forever.
 */
export function createSlotWatcher({ fetchRoom, isFree, onUpdate, onFree, unlistedIsFree = false, interval = WAIT_POLL_MS, schedule = setTimeout, unschedule = clearTimeout }) {
  let stopped = false;
  let timer = null;
  const poll = async () => {
    timer = null;
    let room = null;
    try {
      room = await fetchRoom();
    } catch (e) {
      console.warn("Could not refresh the room list", e);
    }
    if (stopped) return;
    onUpdate?.(room);
    if (room ? isFree(room) : unlistedIsFree) {
      stopped = true;
      onFree(room);
      return;
    }
    timer = schedule(poll, interval);
  };
  return {
    // delayFirst: the first question waits `interval` too (after a join was turned down: the
    // list may still show the slot someone else just took).
    start({ delayFirst = false } = {}) {
      if (delayFirst) timer = schedule(poll, interval);
      else poll();
    },
    stop() {
      stopped = true;
      if (timer != null) unschedule(timer);
      timer = null;
    },
  };
}
