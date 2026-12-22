// Settings > Debug: debug mode, the log of this run, the crash reports and the debug report to
// send (src/features/debug).
import { useEffect, useMemo, useRef, useState } from "react";
import Toggle from "../Toggle";
import ConfirmDialog from "../ConfirmDialog.jsx";
import { t, useT } from "../../i18n/index.js";
import { copyText } from "../../utils/copyText.js";
import { debugSession, formatTime, requestTestCrash, useDebugMode } from "../../features/debug/debugLog.js";
import { canOpenFolders, openCrashFolder, openDebugFolder, saveDebugReport } from "../../features/debug/debugActions.js";
import { formatEntry, repeatLine } from "../../../debug/logCore.js";
import "../../assets/css/debug.css";

const SHOWN_LINES = 300;
const LEVEL_FILTERS = { all: ["debug", "info", "warn", "error"], warn: ["warn", "error"], error: ["error"] };

const hasDevTools = () => typeof window.nw?.Window?.get?.()?.showDevTools === "function"
  && window.process?.versions?.["nw-flavor"] === "sdk";

// The newest entries, re-read at most a few times per second while the log grows.
function useLogEntries() {
  const [entries, setEntries] = useState(() => debugSession.entries());
  useEffect(() => {
    let timer = null;
    const unsubscribe = debugSession.subscribe((event) => {
      if (event.type !== "entry" && event.type !== "update") return;
      if (!timer) timer = setTimeout(() => {
        timer = null;
        setEntries(debugSession.entries());
      }, 250);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, []);
  return entries;
}

function LogViewer() {
  const entries = useLogEntries();
  const [filter, setFilter] = useState("all");
  const [copied, setCopied] = useState(false);
  const boxRef = useRef(null);
  const stickRef = useRef(true); // follows the newest line unless scrolled up

  const shown = useMemo(() => entries.filter((e) => LEVEL_FILTERS[filter].includes(e.level)).slice(-SHOWN_LINES), [entries, filter]);

  useEffect(() => {
    const box = boxRef.current;
    if (box && stickRef.current) box.scrollTop = box.scrollHeight;
  }, [shown]);

  const copy = async () => {
    const text = shown.map((e) => formatEntry(e) + (e.repeats ? `\n${repeatLine(e)}` : "")).join("\n");
    await copyText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <>
      <div className="debug-log-tools">
        <select value={filter} onChange={(e) => setFilter(e.target.value)} data-hook="log-filter">
          <option value="all">{t("Everything")}</option>
          <option value="warn">{t("Warnings and errors")}</option>
          <option value="error">{t("Errors only")}</option>
        </select>
        <span className="settings-hint">{t("{count} lines", { count: shown.length })}</span>
        <button type="button" onClick={copy} disabled={!shown.length}>{copied ? t("Copied.") : t("Copy log")}</button>
      </div>
      <div
        className="debug-log thin-scrollbar"
        ref={boxRef}
        onScroll={(e) => {
          const box = e.currentTarget;
          stickRef.current = box.scrollTop + box.clientHeight >= box.scrollHeight - 8;
        }}
        data-hook="log"
      >
        {shown.length === 0 && <div className="debug-log-empty">{t("Nothing logged yet.")}</div>}
        {shown.map((entry, i) => (
          <div key={`${entry.time}-${i}`} className={`debug-log-line ${entry.level}`} title={entry.detail ?? undefined}>
            <span className="time">{formatTime(entry.time).slice(11)}</span>
            <span className="source">{entry.source}</span>
            <span className="message">
              {entry.message}
              {entry.repeats > 0 && <span className="count"> x{entry.repeats + 1}</span>}
              {entry.detail && <span className="detail">{entry.detail}</span>}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function CrashList() {
  const [crashes, setCrashes] = useState(() => debugSession.listCrashes());
  const [confirming, setConfirming] = useState(false);
  useEffect(() => debugSession.subscribe((event) => {
    if (event.type === "crash") setCrashes(debugSession.listCrashes());
  }), []);

  if (!debugSession.filesOk) return null;
  return (
    <>
      <div className="settings-group-title">{t("Crash reports")}</div>
      {crashes.length === 0 ? (
        <div className="settings-hint">{t("No crashes so far.")}</div>
      ) : (
        <div className="debug-crashes" data-hook="crashes">
          {crashes.map((crash) => (
            <div key={crash.id} className="debug-crash">
              <span className="when">{formatTime(crash.time).slice(0, 16)}</span>
              <span className="what" title={[crash.title, crash.error, ...(crash.dumps ?? [])].filter(Boolean).join("\n")}>
                {crash.kind === "interface" ? t("Interface error") : crash.kind === "process" ? t("A part of the client crashed") : t("Closed unexpectedly")}
                {crash.error ? `: ${crash.error}` : crash.dumps?.length ? `: ${crash.dumps[0].replace(/^[^:]*:\s*/, "")}` : ""}
              </span>
              {canOpenFolders() && <button type="button" onClick={() => openCrashFolder(crash)}>{t("Open")}</button>}
            </div>
          ))}
          <div className="debug-crash-actions">
            <button type="button" className="confirm-danger" onClick={() => setConfirming(true)}>{t("Delete all")}</button>
          </div>
        </div>
      )}
      {confirming && (
        <ConfirmDialog
          title={t("Delete the crash reports?")}
          message={t("Their logs and crash dumps are deleted too.")}
          onDismiss={() => setConfirming(false)}
          buttons={[
            { label: t("Cancel"), onClick: () => setConfirming(false) },
            {
              label: t("Delete all"),
              className: "confirm-danger",
              onClick: () => {
                debugSession.deleteCrashes();
                setCrashes(debugSession.listCrashes());
                setConfirming(false);
              },
            },
          ]}
        />
      )}
    </>
  );
}

function CrashTests() {
  const [confirming, setConfirming] = useState(false);
  const canCrashClient = typeof window.nw?.App?.crashRenderer === "function";
  return (
    <>
      <div className="settings-group-title">{t("Tests")}</div>
      <div className="settings-hint">{t("To check that crashes are caught and reported on this computer.")}</div>
      <div className="debug-actions">
        <button type="button" onClick={requestTestCrash} data-hook="test-interface-crash">{t("Test the crash screen")}</button>
        {canCrashClient && <button type="button" onClick={() => setConfirming(true)} data-hook="test-client-crash">{t("Crash the client")}</button>}
        {hasDevTools() && <button type="button" onClick={() => window.nw.Window.get().showDevTools()}>{t("Open DevTools")}</button>}
      </div>
      {confirming && (
        <ConfirmDialog
          title={t("Crash the client?")}
          message={t("The client closes at once, as in a real crash. Open it again: it should say that it closed unexpectedly and have a crash report with a crash dump.")}
          onDismiss={() => setConfirming(false)}
          buttons={[
            { label: t("Cancel"), onClick: () => setConfirming(false) },
            {
              label: t("Crash the client"),
              className: "confirm-danger",
              onClick: () => {
                debugSession.log("warn", "debug", "Crashing the client on purpose (Settings > Debug)");
                debugSession.flush();
                window.nw.App.crashRenderer();
              },
            },
          ]}
        />
      )}
    </>
  );
}

export default function DebugContent() {
  useT();
  const debugMode = useDebugMode();
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const file = await saveDebugReport();
      setMessage({ text: t("Saved: {file}", { file }) });
    } catch (e) {
      setMessage({ error: true, text: t("Could not save the report: {error}", { error: e?.message ?? String(e) }) });
    } finally {
      setSaving(false);
    }
  };
  const copySystem = async () => {
    const lines = [...debugSession.describeSystem(), `Debug mode: ${debugSession.debugMode ? "on" : "off"}`];
    if (debugSession.paths) lines.push(`Log: ${debugSession.paths.logFile}`);
    await copyText(lines.join("\n"));
    setMessage({ text: t("Copied.") });
  };

  return (
    <div className="section selected debug-tab">
      <Toggle
        title={t("Debug mode")}
        help={t("Logs everything (also what plugins and the game print), shows every error in a corner of the screen and adds the tests below. The log of each run is saved with or without it.")}
        value={debugMode}
        defaultValue={false}
        onChange={(value) => debugSession.setDebugMode(value)}
      />
      {debugSession.debugModeForced && <div className="settings-hint">{t("The client was started with --debug.")}</div>}

      <div className="settings-group-title">{t("Logs and reports")}</div>
      <div className="settings-hint">
        {debugSession.filesOk
          ? t("Each run of the client is logged, and a report is saved when it crashes. To report a problem, save a debug report (a .zip) and send it.")
          : t("The log is kept while the client is open. To report a problem, save it and send it.")}
      </div>
      {debugSession.filesOk && <div className="debug-path" title={debugSession.paths.base}>{debugSession.paths.base}</div>}
      <div className="debug-actions">
        <button type="button" onClick={save} disabled={saving} data-hook="save-report">{saving ? t("Saving...") : t("Save debug report")}</button>
        {canOpenFolders() && <button type="button" onClick={openDebugFolder} data-hook="open-folder">{t("Open folder")}</button>}
        <button type="button" onClick={copySystem}>{t("Copy system info")}</button>
      </div>
      {message && <div className={`settings-hint ${message.error ? "debug-error" : "debug-saved"}`}>{message.text}</div>}

      <CrashList />

      <div className="settings-group-title">{t("Log of this run")}</div>
      <LogViewer />

      {debugMode && <CrashTests />}
    </div>
  );
}
