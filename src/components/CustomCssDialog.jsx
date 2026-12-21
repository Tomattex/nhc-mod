import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDismissable } from "./layerStack.js";
import ConfirmDialog from "./ConfirmDialog.jsx";
import Toggle from "./Toggle.jsx";
import { usePlayerData } from "../hooks/usePlayerData.jsx";
import { downloadFile } from "../utils/downloadFile.js";
import { t, useT } from "../i18n/index.js";
import { wantsTouchControls } from "../platform/index.js";
import {
  MAX_CUSTOM_CSS_BYTES,
  activeCustomCss,
  countLines,
  customCssSize,
  indentSelection,
  lineAndColumn,
  normalizeCustomCss,
  previewCustomCss,
  setSavedCustomCss,
  unindentSelection,
} from "../themes/customCss.js";
import "../assets/css/customCss.css";

const PREVIEW_DELAY_MS = 120;
const toKB = (bytes) => Math.round((bytes / 1024) * 10) / 10;

// The part of before that after replaced: { from, to, text }.
function changedRange(before, after) {
  let from = 0;
  while (from < before.length && from < after.length && before[from] === after[from]) from++;
  let end = 0;
  while (end < before.length - from && end < after.length - from && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { from, to: before.length - end, text: after.slice(from, after.length - end) };
}

// Settings > Theme > Custom CSS: the player's own CSS, previewed live while typed (Cancel puts
// the saved one back). Tab indents, Shift+Tab unindents.
export default function CustomCssDialog({ onClose }) {
  useT();
  const { player, setPlayerField } = usePlayerData();
  const saved = normalizeCustomCss(player.customCss);
  const [code, setCode] = useState(saved.code);
  const [enabled, setEnabled] = useState(saved.enabled);
  const [cursor, setCursor] = useState(0);
  const [confirm, setConfirm] = useState(null); // "unsaved" | "reset"
  const [message, setMessage] = useState(null); // { error, text }
  const textareaRef = useRef(null);
  const gutterRef = useRef(null);
  const pendingSelectionRef = useRef(null);

  const size = customCssSize(code);
  const tooLarge = size > MAX_CUSTOM_CSS_BYTES;
  const dirty = code !== saved.code || enabled !== saved.enabled;
  const lines = countLines(code);
  const lineNumbers = useMemo(() => Array.from({ length: lines }, (_, i) => i + 1).join("\n"), [lines]);
  const position = lineAndColumn(code, Math.min(cursor, code.length));

  // Live preview while typing; closing the dialog shows the saved CSS again.
  useEffect(() => {
    const timer = setTimeout(() => previewCustomCss(enabled ? code : ""), PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [code, enabled]);
  useEffect(() => () => previewCustomCss(null), []);

  // Not on touch screens: it would open the on-screen keyboard over the dialog.
  useEffect(() => {
    if (!wantsTouchControls()) textareaRef.current?.focus();
  }, []);

  // A selection to restore after an edit the browser could not do itself (see applyEdit).
  useLayoutEffect(() => {
    const selection = pendingSelectionRef.current;
    if (!selection || !textareaRef.current) return;
    pendingSelectionRef.current = null;
    textareaRef.current.setSelectionRange(selection[0], selection[1]);
  }, [code]);

  const close = () => {
    previewCustomCss(null);
    onClose();
  };

  // Escape: ask first when there are unsaved changes.
  useDismissable(() => (dirty ? setConfirm("unsaved") : close()));

  const save = () => {
    if (tooLarge) return;
    const next = { ...saved, enabled, code };
    setPlayerField("customCss", next);
    setSavedCustomCss(activeCustomCss(next)); // now, not after the next render: no flash of the old CSS
    close();
  };

  // Applies an edit (from indentSelection/unindentSelection) through the browser, so Ctrl+Z can
  // undo it; falls back to setting the text when the browser cannot.
  const applyEdit = (textarea, edit) => {
    const { from, to, text } = changedRange(textarea.value, edit.value);
    textarea.setSelectionRange(from, to);
    let inserted = false;
    try {
      inserted = document.execCommand("insertText", false, text);
    } catch {
      inserted = false;
    }
    if (inserted && textarea.value === edit.value) {
      textarea.setSelectionRange(edit.start, edit.end);
    } else {
      pendingSelectionRef.current = [edit.start, edit.end];
      setCode(edit.value);
    }
    setCursor(edit.start);
  };

  const handleKeyDown = (e) => {
    if (e.key !== "Tab" || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    const { value, selectionStart, selectionEnd } = e.currentTarget;
    const edit = e.shiftKey
      ? unindentSelection(value, selectionStart, selectionEnd)
      : indentSelection(value, selectionStart, selectionEnd);
    applyEdit(e.currentTarget, edit);
  };

  const handleScroll = (e) => {
    if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop;
  };

  const setLineNumbers = (value) => setPlayerField("customCss", { ...saved, lineNumbers: value });

  const handleImport = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // the same file can be imported again
    if (!file) return;
    if (file.size > MAX_CUSTOM_CSS_BYTES) {
      setMessage({ error: true, text: t("This file is too large: custom CSS can be up to {max} KB.", { max: toKB(MAX_CUSTOM_CSS_BYTES) }) });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setCode(String(reader.result ?? ""));
      setMessage({ error: false, text: t("Imported \"{name}\".", { name: file.name }) });
    };
    reader.onerror = () => setMessage({ error: true, text: t("Could not read {name}.", { name: file.name }) });
    reader.readAsText(file);
  };

  const handleExport = () => downloadFile("custom.css", "text/css", code);

  return createPortal(
    // Clicks and typing here must not reach the game (a mouse button can be bound to kick, keys
    // move the player, P pauses, Enter opens the chat). Escape still goes to the layer stack first.
    <div
      className="custom-css-backdrop"
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="dialog custom-css-view">
        <h1>{t("Custom CSS")}</h1>
        <p className="custom-css-hint">
          {t("Your CSS goes after the app's styles and your theme, so it wins over them. Theme colors are variables: change one with !important, e.g. :root { --bg-primary: #222 !important; }")}
        </p>
        <div className="custom-css-options">
          <Toggle title={t("Enabled")} value={enabled} defaultValue={true} onChange={setEnabled} />
          <Toggle title={t("Line numbers")} value={saved.lineNumbers} defaultValue={true} onChange={setLineNumbers} />
        </div>
        <div className="custom-css-editor">
          {saved.lineNumbers && (
            <pre ref={gutterRef} className="custom-css-gutter" aria-hidden="true">{lineNumbers}</pre>
          )}
          <textarea
            ref={textareaRef}
            value={code}
            wrap="off"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            placeholder={t("/* Your CSS here */")}
            onChange={(e) => {
              setCode(e.target.value);
              setCursor(e.target.selectionStart);
            }}
            onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
            onKeyDown={handleKeyDown}
            onScroll={handleScroll}
          />
        </div>
        <div className="custom-css-status">
          <span>{t("Line {line}, column {column}", position)}</span>
          <span>{t("Lines: {lines}", { lines })}</span>
          <span>{t("Characters: {count}", { count: code.length })}</span>
          <span className={tooLarge ? "custom-css-error" : undefined}>
            {t("Size: {size} KB of {max} KB", { size: toKB(size), max: toKB(MAX_CUSTOM_CSS_BYTES) })}
          </span>
        </div>
        {tooLarge && (
          <p className="custom-css-message custom-css-error">
            {t("Too large to save: custom CSS can be up to {max} KB.", { max: toKB(MAX_CUSTOM_CSS_BYTES) })}
          </p>
        )}
        {message && !tooLarge && (
          <p className={`custom-css-message${message.error ? " custom-css-error" : ""}`}>{message.text}</p>
        )}
        <div className="custom-css-buttons">
          <div className="file-btn">
            <label htmlFor="custom-css-file">{t("Import .css")}</label>
            <input id="custom-css-file" type="file" accept=".css,text/css" onChange={handleImport} />
          </div>
          <button type="button" onClick={handleExport} disabled={!code}>{t("Export .css")}</button>
          <button type="button" onClick={() => setConfirm("reset")} disabled={!code}>{t("Reset")}</button>
          <span className="custom-css-spacer" />
          {dirty && <span className="theme-editor-unsaved">{t("Unsaved changes")}</span>}
          <button type="button" onClick={close}>{t("Cancel")}</button>
          <button type="button" className="confirm-primary" onClick={save} disabled={tooLarge}>{t("Save")}</button>
        </div>

        {confirm === "unsaved" && (
          <ConfirmDialog
            title={t("Unsaved changes")}
            message={t("Your custom CSS has changes that were not saved. Save them?")}
            onDismiss={() => setConfirm(null)}
            buttons={[
              ...(tooLarge ? [] : [{ label: t("Save"), onClick: save, className: "confirm-primary" }]),
              { label: t("Discard"), onClick: close, className: "confirm-danger" },
              { label: t("Cancel"), onClick: () => setConfirm(null) },
            ]}
          />
        )}
        {confirm === "reset" && (
          <ConfirmDialog
            title={t("Clear custom CSS?")}
            message={t("The editor will be emptied. Your saved CSS stays until you press Save.")}
            onDismiss={() => setConfirm(null)}
            buttons={[
              {
                label: t("Clear"),
                className: "confirm-danger",
                onClick: () => {
                  setCode("");
                  setMessage(null);
                  setConfirm(null);
                },
              },
              { label: t("Cancel"), onClick: () => setConfirm(null) },
            ]}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}
