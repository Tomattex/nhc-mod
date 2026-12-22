// The log itself: entries, how they are written as text, the console and window errors that go
// into it. Shared by the desktop debug session (debug/debugSession.js, in Node, which also writes
// it to files) and the window's own log on Android and in a browser (src/features/debug/debugLog.js),
// so it uses no Node APIs, and the DOM only through the objects it is given.

export const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

const MAX_TEXT = 4000; // one logged value, once described
const MAX_DEPTH = 4;
const MAX_KEYS = 50;

const pad = (n, size = 2) => String(n).padStart(size, "0");

// "2026-12-22 17:35:04.075", local time.
export function formatTime(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

// "2026-12-22_17-35-04": file and folder names.
export function fileStamp(ms) {
  return formatTime(ms).slice(0, 19).replace(" ", "_").replace(/:/g, "-");
}

const cut = (text, max = MAX_TEXT) => (text.length > max ? `${text.slice(0, max)}… (${text.length - max} more characters)` : text);

const isErrorLike = (value) => value instanceof Error
  || (value && typeof value === "object" && typeof value.message === "string" && typeof value.stack === "string");

// An error with its stack (and the error that caused it). The stack usually starts with
// "Name: message"; when it does not, that line goes first.
export function describeError(error, depth = 0) {
  if (!isErrorLike(error)) return describe(error);
  const head = `${error.name || "Error"}: ${error.message}`;
  const stack = typeof error.stack === "string" ? error.stack.trim() : "";
  let text = !stack ? head : stack.startsWith(head) || stack.includes(error.message) ? stack : `${head}\n${stack}`;
  if (error.code != null && !text.includes(String(error.code))) text += `\n(code: ${error.code})`;
  if (error.cause != null && depth < 2) text += `\nCaused by: ${describeError(error.cause, depth + 1)}`;
  return text;
}

// A logged value as text, like the console shows it: strings as they are, errors with their stack,
// the rest as JSON (cycles, functions, depth and size cut).
export function describe(value) {
  if (typeof value === "string") return cut(value);
  if (value === undefined) return "undefined";
  if (typeof value === "function") return `[function ${value.name || "anonymous"}]`;
  if (typeof value === "symbol" || typeof value === "bigint") return value.toString();
  if (isErrorLike(value)) return cut(describeError(value));
  if (value === null || typeof value !== "object") return String(value);
  const seen = new WeakSet();
  const simplify = (v, depth) => {
    if (v === null || typeof v !== "object") {
      if (typeof v === "function") return `[function ${v.name || "anonymous"}]`;
      if (typeof v === "bigint" || typeof v === "symbol") return v.toString();
      if (typeof v === "number" && !Number.isFinite(v)) return String(v);
      return v;
    }
    if (isErrorLike(v)) return describeError(v);
    if (seen.has(v)) return "[circular]";
    if (depth >= MAX_DEPTH) return Array.isArray(v) ? `[array(${v.length})]` : "[object]";
    seen.add(v);
    if (ArrayBuffer.isView(v)) return `[${v.constructor?.name ?? "typed array"}(${v.length ?? v.byteLength})]`;
    if (Array.isArray(v)) {
      const items = v.slice(0, MAX_KEYS).map((item) => simplify(item, depth + 1));
      if (v.length > MAX_KEYS) items.push(`… ${v.length - MAX_KEYS} more`);
      return items;
    }
    const out = {};
    let keys;
    try {
      keys = Object.keys(v);
    } catch {
      return "[object]";
    }
    for (const key of keys.slice(0, MAX_KEYS)) {
      try {
        out[key] = simplify(v[key], depth + 1);
      } catch {
        out[key] = "[unreadable]";
      }
    }
    if (keys.length > MAX_KEYS) out["…"] = `${keys.length - MAX_KEYS} more keys`;
    const name = v.constructor?.name;
    return name && name !== "Object" && keys.length === 0 ? `[${name}]` : out;
  };
  try {
    return cut(JSON.stringify(simplify(value, 0)) ?? String(value));
  } catch {
    return "[unprintable]";
  }
}

// console.log("a %s", b, obj) as one text (the %s/%d/%o placeholders are not filled in, the
// values just follow, as most of the client's messages are "text", value).
export function describeArgs(args) {
  return args.map(describe).join(" ");
}

// { time, level, source, message, detail }: message is the first line, detail the rest (stacks).
// The app's files are at chrome-extension://<32 letters>/ in NW.js: "app:/" reads better in stacks.
export const shortenUrls = (text) => text.replace(/chrome-extension:\/\/[a-p]{32}\//g, "app:/");

export function makeEntry(level, source, text, detail, time = Date.now()) {
  let message = shortenUrls(String(text ?? ""));
  let rest = detail == null || detail === "" ? null : shortenUrls(String(detail));
  const newline = message.indexOf("\n");
  if (newline >= 0) {
    rest = rest ? `${message.slice(newline + 1)}\n${rest}` : message.slice(newline + 1);
    message = message.slice(0, newline);
  }
  return { time, level: LEVELS[level] ? level : "info", source: source || "app", message, detail: rest, repeats: 0 };
}

const LEVEL_TEXT = { debug: "DEBUG", info: "INFO ", warn: "WARN ", error: "ERROR" };

// One entry as lines of the log file: "2026-12-22 17:35:04.075 INFO  [room] Joined ...", the
// detail below it, indented.
export function formatEntry(entry) {
  let text = `${formatTime(entry.time)} ${LEVEL_TEXT[entry.level] ?? "INFO "} [${entry.source}] ${entry.message}`;
  if (entry.detail) text += `\n${entry.detail.split("\n").map((line) => `    ${line}`).join("\n")}`;
  return text;
}

export const repeatLine = (entry) => `    (the line above repeated ${entry.repeats} more time${entry.repeats === 1 ? "" : "s"})`;

// The same line again within REPEAT_WINDOW of the last one is counted instead of written.
const REPEAT_WINDOW = 10000;
export const isRepeat = (last, entry) => !!last && last.level === entry.level && last.source === entry.source
  && last.message === entry.message && last.detail === entry.detail && entry.time - (last.lastTime ?? last.time) < REPEAT_WINDOW;

// The newest `size` entries, oldest first.
export function createRing(size) {
  const items = [];
  return {
    push(entry) {
      items.push(entry);
      if (items.length > size) items.splice(0, items.length - size);
    },
    list: () => items.slice(),
    get length() {
      return items.length;
    },
  };
}

// The entries in memory and who follows them. write(text, urgent): where each new line goes (the
// desktop session writes it to the run's file; errors are urgent). minLevel(): the lowest level
// logged now. Listeners get { type: "entry" | "update", entry } (update: a repeat was counted)
// and whatever else the owner notifies.
export function createLogCore({ now = () => Date.now(), minLevel = () => LEVELS.info, write = () => {}, ringSize = 2000 } = {}) {
  const ring = createRing(ringSize);
  const listeners = new Set();
  let last = null;

  const notify = (event) => {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch {
        // a listener's problem
      }
    }
  };

  // The repeats of the last line not written yet.
  function writeRepeats() {
    if (last && last.repeats > (last.writtenRepeats ?? 0)) {
      write(repeatLine({ repeats: last.repeats - (last.writtenRepeats ?? 0) }), false);
      last.writtenRepeats = last.repeats;
    }
  }

  function log(level, source, message, detail) {
    if (!LEVELS[level]) level = "info";
    if (LEVELS[level] < minLevel()) return null;
    const entry = makeEntry(level, source, message, detail, now());
    if (isRepeat(last, entry)) {
      last.repeats += 1;
      last.lastTime = entry.time;
      notify({ type: "update", entry: last });
      return last;
    }
    writeRepeats();
    last = entry;
    ring.push(entry);
    write(formatEntry(entry), level === "error");
    notify({ type: "entry", entry });
    return entry;
  }

  return {
    log,
    notify,
    writeRepeats,
    entries: () => ring.list(),
    // The newest n entries as log lines.
    tail: (n) => ring.list().slice(-n).map(formatEntry),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const CONSOLE_LEVELS = { debug: "debug", log: "debug", trace: "debug", info: "info", warn: "warn", error: "error" };

// Whatever is printed to `con` also goes to the log (console.log only in debug mode, as "debug").
// A console is wrapped once.
export function captureConsole(con, log, minLevel, source = "console") {
  if (!con || con.__nhcDebug) return;
  for (const [method, level] of Object.entries(CONSOLE_LEVELS)) {
    const original = con[method];
    if (typeof original !== "function") continue;
    con[method] = function (...args) {
      try {
        if (LEVELS[level] >= minLevel()) log(level, source, describeArgs(args));
      } catch {
        // the console must keep working
      }
      return original.apply(this, args);
    };
  }
  Object.defineProperty(con, "__nhcDebug", { value: true });
}

// True the first time an error object is seen. NW.js reports an error thrown in Node's side both
// to the window and to Node's process, and it is logged once.
export function firstSighting(seen, error) {
  if (!error || (typeof error !== "object" && typeof error !== "function")) return true;
  if (seen.has(error)) return false;
  seen.add(error);
  return true;
}

// The uncaught errors and unhandled promise rejections of window `w` go to the log.
export function captureWindowErrors(w, log, seen = new WeakSet()) {
  w.addEventListener("error", (event) => {
    if (!firstSighting(seen, event.error)) return;
    const [message, detail] = describeErrorEvent(event);
    // Chromium reports this one when a resize callback takes a frame to settle: harmless.
    log(/ResizeObserver loop/.test(message) ? "debug" : "error", "window", message, detail);
  });
  w.addEventListener("unhandledrejection", (event) => {
    if (!firstSighting(seen, event.reason)) return;
    const [message, detail] = describeErrorEvent(event);
    log("error", "window", message, detail);
  });
}

// What the window's "error" and "unhandledrejection" events say, as [message, detail].
export function describeErrorEvent(event) {
  if (event?.type === "unhandledrejection") {
    const reason = event.reason;
    const text = isErrorLike(reason) ? describeError(reason) : describe(reason);
    const [first, ...rest] = text.split("\n");
    return [`Unhandled promise rejection: ${first}`, rest.join("\n") || null];
  }
  const error = event?.error;
  const where = event?.filename ? `${event.filename}:${event.lineno ?? 0}:${event.colno ?? 0}` : null;
  if (isErrorLike(error)) {
    const [first, ...rest] = describeError(error).split("\n");
    const detail = rest.join("\n") || (where ? `at ${where}` : null);
    return [`Uncaught ${first}`, detail];
  }
  const message = event?.message || describe(error ?? event);
  return [message.startsWith("Uncaught") ? message : `Uncaught ${message}`, where ? `at ${where}` : null];
}
