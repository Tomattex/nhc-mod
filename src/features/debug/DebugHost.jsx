// What the log learns from the window while the app runs (see debugLog.js): the page shown, the
// GPU and screen, the settings that matter, freezes, lost GPU contexts and, in debug mode, the
// memory in use. Also shows the errors on screen in debug mode, and the crash report of the last
// run when it crashed.
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { usePlayerData } from "../../hooks/usePlayerData";
import { useDismissable } from "../../components/layerStack.js";
import { t, useT } from "../../i18n/index.js";
import { debugSession, log, setDebugInfo, subscribeTestCrash, useDebugMode } from "./debugLog.js";
import { readGpu, readScreen, settingsSummary } from "./systemInfo.js";
import { openCrashFolder, saveDebugReport } from "./debugActions.js";
import "../../assets/css/debug.css";

const FREEZE_TICK = 1000;
const FREEZE_MS = 3000; // a tick this late means the window froze
const MEMORY_EVERY = 60000;
const TOAST_MS = 8000;
const MAX_TOASTS = 3;

const megabytes = (bytes) => `${Math.round(bytes / 1048576)} MB`;

function memoryText() {
  const parts = [];
  const heap = performance.memory;
  if (heap) parts.push(`JS heap ${megabytes(heap.usedJSHeapSize)} of ${megabytes(heap.jsHeapSizeLimit)}`);
  try {
    const usage = window.process?.memoryUsage?.();
    if (usage) parts.push(`process ${megabytes(usage.rss)}`);
  } catch {
    // not in NW.js
  }
  return parts.join(", ") || null;
}

function useRunWatchers() {
  const location = useLocation();
  const { player } = usePlayerData();
  const debugMode = useDebugMode();

  useEffect(() => {
    log.info("page", `Page ${location.pathname}`);
    setDebugInfo("page", location.pathname);
  }, [location.pathname]);

  const summary = settingsSummary(player);
  useEffect(() => {
    setDebugInfo("settings", summary);
  }, [summary]);

  // The GPU is read a moment after the start, out of the way of the first screen.
  useEffect(() => {
    const timer = setTimeout(() => {
      const gpu = readGpu();
      log.info("gpu", `GPU: ${gpu}`);
      setDebugInfo("gpu", gpu);
    }, 2000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    let timer = null;
    const update = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setDebugInfo("screen", readScreen()), 500);
    };
    update();
    window.addEventListener("resize", update);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", update);
    };
  }, []);

  // A timer that runs late means nothing else could run meanwhile. Hidden windows run timers
  // late on purpose, so only visible time counts.
  useEffect(() => {
    let last = performance.now();
    let wasVisible = document.visibilityState === "visible";
    const timer = setInterval(() => {
      const now = performance.now();
      const visible = document.visibilityState === "visible";
      const late = now - last - FREEZE_TICK;
      if (visible && wasVisible && late > FREEZE_MS) {
        log.warn("freeze", `The window did not respond for ${(late / 1000).toFixed(1)} s`, memoryText());
      }
      last = now;
      wasVisible = visible;
    }, FREEZE_TICK);
    return () => clearInterval(timer);
  }, []);

  // The GPU dropping a canvas (driver crash or reset, GPU process restart). These events do not
  // bubble, so they are caught on their way down.
  useEffect(() => {
    const lost = (event) => log.error("gpu", `A canvas lost its GPU context (${event.type})${event.statusMessage ? `: ${event.statusMessage}` : ""}`);
    const restored = (event) => log.info("gpu", `A canvas got its GPU context back (${event.type})`);
    const events = [["webglcontextlost", lost], ["contextlost", lost], ["webglcontextrestored", restored], ["contextrestored", restored]];
    events.forEach(([name, handler]) => window.addEventListener(name, handler, true));
    return () => events.forEach(([name, handler]) => window.removeEventListener(name, handler, true));
  }, []);

  useEffect(() => {
    if (!debugMode) return undefined;
    const sample = () => {
      const text = memoryText();
      if (text) log.debug("memory", text);
    };
    sample();
    const timer = setInterval(sample, MEMORY_EVERY);
    return () => clearInterval(timer);
  }, [debugMode]);
}

// Debug mode: every error also shows in a corner for a few seconds.
function ErrorToasts() {
  const debugMode = useDebugMode();
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  useEffect(() => {
    if (!debugMode) return undefined;
    const pending = timers.current;
    const remove = (entry) => {
      clearTimeout(pending.get(entry));
      pending.delete(entry);
      setToasts((list) => list.filter((e) => e !== entry));
    };
    const unsubscribe = debugSession.subscribe((event) => {
      if (event.entry?.level !== "error") return;
      const entry = event.entry;
      clearTimeout(pending.get(entry));
      pending.set(entry, setTimeout(() => remove(entry), TOAST_MS));
      // A repeat brings its entry back to the top with the new count.
      setToasts((list) => [...list.filter((e) => e !== entry), entry].slice(-MAX_TOASTS));
    });
    return () => {
      unsubscribe();
      pending.forEach((timer) => clearTimeout(timer));
      pending.clear();
      setToasts([]);
    };
  }, [debugMode]);

  if (!toasts.length) return null;
  return (
    <div className="debug-toasts">
      {toasts.map((entry) => (
        <div
          key={`${entry.time}-${entry.message}`}
          className="debug-toast"
          title={entry.detail ?? undefined}
          onClick={() => setToasts((list) => list.filter((e) => e !== entry))}
        >
          <span className="debug-toast-source">{entry.source}</span>
          <span className="debug-toast-message">{entry.message}</span>
          {entry.repeats > 0 && <span className="debug-toast-count">x{entry.repeats + 1}</span>}
        </div>
      ))}
    </div>
  );
}

// The last run crashed: says so once, with its report. Runs that only ended without a clean
// close and left no crash dump (the app killed, the PC shut down) are not worth the interruption
// unless the player is debugging: their report is in Settings > Debug anyway.
function PreviousCrashNotice() {
  useT();
  const debugMode = useDebugMode();
  const crash = debugSession.previousCrash;
  const [open, setOpen] = useState(() => !!crash && (crash.dumps?.length > 0 || debugMode));
  const [message, setMessage] = useState(null);
  useDismissable(() => setOpen(false), open && !!crash);
  if (!open || !crash) return null;
  // A crash's title already says what its last dump says.
  const dumps = (crash.dumps ?? []).filter((dump) => !crash.title.includes(dump.replace(/^[^:]*:\s*/, "")));

  const save = async () => {
    try {
      const result = await saveDebugReport();
      setMessage(result ? { text: t("Saved: {file}", { file: result }) } : null);
    } catch (e) {
      setMessage({ error: true, text: t("Could not save the report: {error}", { error: e?.message ?? String(e) }) });
    }
  };

  return (
    <div className="update-notice-backdrop">
      <div className="dialog basic-dialog debug-crash-notice">
        <h1>{crash.kind === "process" ? t("A part of the client crashed") : t("The client closed unexpectedly")}</h1>
        <p>{t("A crash report was saved. If it happens again, save a debug report and send it to whoever gave you the client.")}</p>
        <pre className="debug-crash-title">{[crash.title, ...dumps].join("\n")}</pre>
        {message && <p className={message.error ? "debug-error" : "debug-saved"}>{message.text}</p>}
        <div className="buttons">
          <button onClick={() => setOpen(false)}>{t("Close")}</button>
          {debugSession.filesOk && <button onClick={() => openCrashFolder(crash)}>{t("Open folder")}</button>}
          <button onClick={save}>{t("Save debug report")}</button>
        </div>
      </div>
    </div>
  );
}

export default function DebugHost() {
  useRunWatchers();
  const [testCrash, setTestCrash] = useState(false);
  useEffect(() => subscribeTestCrash(() => setTestCrash(true)), []);
  if (testCrash) throw new Error("Test crash from Settings > Debug (not a real error)");
  return (
    <>
      <ErrorToasts />
      <PreviousCrashNotice />
    </>
  );
}
