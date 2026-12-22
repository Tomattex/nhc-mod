import { useState } from "react";
import { NATIVE, resolutionValue } from "../../../utils/resolutions.js";
import { t, useT } from "../../../i18n/index.js";

const CUSTOM = "custom";

function commitOnEnter(apply) {
  return (e) => {
    e.stopPropagation(); // keep game keys from firing while typing
    if (e.key === "Enter") apply();
  };
}

// A resolution setting: `nativeLabel` for "native", the choices (resolutionChoices) grouped in
// the screen's own and the usual ones, and "Custom..." to type any WIDTHxHEIGHT.
export default function ResolutionSelect({ title, help, value, nativeLabel, choices, defaultValue = NATIVE, disabled, onChange }) {
  useT();
  const current = value || NATIVE;
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState(current === NATIVE ? "" : current);
  const [error, setError] = useState(null);
  const screen = choices.filter((c) => c.system);
  const usual = choices.filter((c) => !c.system);
  const label = (c) => `${c.width} x ${c.height} (${c.aspect})`;

  const select = (e) => {
    const next = e.target.value;
    if (next === CUSTOM) {
      setTyping(true);
      setError(null);
      return;
    }
    setTyping(false);
    onChange(next);
  };
  const apply = () => {
    const next = resolutionValue(text);
    if (!next) {
      setError(t("Write it as WIDTHxHEIGHT, e.g. 1280x720."));
      return;
    }
    setError(null);
    setTyping(false);
    onChange(next);
  };

  return (
    <>
      <div className="option-row resolution-option">
        <div style={{ flex: 1 }}>
          {title}
          {help && <div className="settings-hint">{help}</div>}
        </div>
        <select
          className="input"
          value={typing ? CUSTOM : current}
          disabled={disabled}
          onChange={select}
          style={{
            background: '#1a1a1a',
            color: '#fff',
            border: '1px solid #444',
            borderRadius: '4px',
            padding: '2px 5px',
            fontSize: '13px',
            outline: 'none',
            cursor: 'pointer'
          }}
        >
          <option value={NATIVE}>{nativeLabel}</option>
          {screen.length > 0 && (
            <optgroup label={t("Your screen")}>
              {screen.map((c) => <option key={c.value} value={c.value}>{label(c)}</option>)}
            </optgroup>
          )}
          <optgroup label={screen.length > 0 ? t("Other sizes") : t("Sizes")}>
            {usual.map((c) => <option key={c.value} value={c.value}>{label(c)}</option>)}
          </optgroup>
          <option value={CUSTOM}>{t("Custom...")}</option>
        </select>
        {current !== defaultValue && !disabled && (
          <a
            onClick={() => { setTyping(false); onChange(defaultValue); }}
            style={{ marginLeft: '10px', cursor: 'pointer', fontSize: '12px', color: '#888' }}
          >
            {t("Reset")}
          </a>
        )}
      </div>
      {typing && (
        <div className="resolution-custom">
          {error && <span className="error">{error}</span>}
          <input
            type="text"
            autoFocus
            value={text}
            placeholder="1280x720"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={commitOnEnter(apply)}
          />
          <button type="button" onClick={apply}>{t("Apply")}</button>
          <button type="button" onClick={() => { setTyping(false); setError(null); }}>{t("Cancel")}</button>
        </div>
      )}
    </>
  );
}
