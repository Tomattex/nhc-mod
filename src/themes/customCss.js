// The player's own CSS (Settings > Theme > Custom CSS), saved in player.customCss as
// { enabled, code, lineNumbers }. It goes in a <style id="hbclient-custom-css"> kept last in <head>,
// so it wins over the app's styles and the theme. ThemeInitializer applies the saved CSS; the
// editor (CustomCssDialog) shows its draft instead while it is open.

export const CUSTOM_CSS_STYLE_ID = "hbclient-custom-css";
export const MAX_CUSTOM_CSS_BYTES = 200 * 1024;
export const INDENT = "  ";

export function normalizeCustomCss(saved) {
  const value = typeof saved === "object" && saved !== null ? saved : {};
  return {
    enabled: typeof value.enabled === "boolean" ? value.enabled : true,
    code: typeof value.code === "string" ? value.code : "",
    lineNumbers: typeof value.lineNumbers === "boolean" ? value.lineNumbers : true,
  };
}

// The CSS to apply for the saved settings ("" for none).
export function activeCustomCss(saved) {
  const { enabled, code } = normalizeCustomCss(saved);
  return enabled ? code : "";
}

// Size in bytes as saved (UTF-8).
export function customCssSize(code) {
  return new TextEncoder().encode(code).length;
}

export function countLines(text) {
  let lines = 1;
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) lines++;
  return lines;
}

// 1-based line and column of a position in text.
export function lineAndColumn(text, position) {
  const before = text.slice(0, position);
  return { line: countLines(before), column: position - before.lastIndexOf("\n") };
}

// Tab in the editor: INDENT in place of the cursor or of a selection inside a line, or before
// every line of a selection of whole lines. Returns the new { value, start, end } (the selection).
export function indentSelection(value, start, end) {
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const lineEnd = value.indexOf("\n", start) === -1 ? value.length : value.indexOf("\n", start);
  const wholeLines = end > start && (value.slice(start, end).includes("\n") || (start === lineStart && end >= lineEnd));
  if (!wholeLines) {
    return { value: value.slice(0, start) + INDENT + value.slice(end), start: start + INDENT.length, end: start + INDENT.length };
  }
  const block = value.slice(lineStart, end);
  const indented = block.replace(/^/gm, INDENT);
  return {
    value: value.slice(0, lineStart) + indented + value.slice(end),
    start: start + INDENT.length,
    end: end + (indented.length - block.length),
  };
}

// Shift+Tab: removes up to INDENT.length leading spaces (or a tab) from each selected line.
export function unindentSelection(value, start, end) {
  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const lineEnd = value.indexOf("\n", end);
  const blockEnd = lineEnd === -1 ? value.length : lineEnd;
  const lines = value.slice(lineStart, blockEnd).split("\n");
  let removedBefore = 0, removedTotal = 0;
  const unindented = lines.map((line, i) => {
    const removed = line.startsWith("\t") ? 1 : line.match(new RegExp(`^ {0,${INDENT.length}}`))[0].length;
    if (i === 0) removedBefore = Math.min(removed, start - lineStart);
    removedTotal += removed;
    return line.slice(removed);
  });
  return {
    value: value.slice(0, lineStart) + unindented.join("\n") + value.slice(blockEnd),
    start: start - removedBefore,
    end: Math.max(start - removedBefore, end - removedTotal),
  };
}

// ── The <style> element ──

let savedCss = "";
let previewCss = null;
let observer = null;

function render() {
  if (typeof document === "undefined") return;
  const css = previewCss ?? savedCss;
  let style = document.getElementById(CUSTOM_CSS_STYLE_ID);
  if (!css) {
    style?.remove();
    observer?.disconnect();
    observer = null;
    return;
  }
  if (!style) {
    style = document.createElement("style");
    style.id = CUSTOM_CSS_STYLE_ID;
  }
  if (style.textContent !== css) style.textContent = css;
  if (document.head.lastElementChild !== style) document.head.appendChild(style);
  if (!observer && typeof MutationObserver !== "undefined") {
    // Styles added later (Vite loads a screen's CSS when it opens, plugins add theirs) would win
    // over the player's CSS: move it back to the end of <head>.
    observer = new MutationObserver(() => {
      const current = document.getElementById(CUSTOM_CSS_STYLE_ID);
      if (current && document.head.lastElementChild !== current) document.head.appendChild(current);
    });
    observer.observe(document.head, { childList: true });
  }
}

// The CSS from the player's settings ("" for none).
export function setSavedCustomCss(css) {
  savedCss = typeof css === "string" ? css : "";
  render();
}

// The editor's draft, shown instead of the saved CSS; null to show the saved one again.
export function previewCustomCss(css) {
  previewCss = typeof css === "string" ? css : null;
  render();
}
