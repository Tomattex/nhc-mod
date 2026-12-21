import { useState } from "react";
import { isLongText } from "../../../features/plugins/pluginManager.js";
import { t, useT } from "../../../i18n/index.js";

// A plugin's description on its card: the first lines, with a button to read the rest.
export default function AddonDescription({ text }) {
  useT();
  const [open, setOpen] = useState(false);
  const value = String(text ?? "").trim();
  if (!value) return null;
  const long = isLongText(value);
  return (
    <div className="addon-description-wrap">
      <div className={`addon-description${long && !open ? " clamped" : ""}`}>{value}</div>
      {long && (
        <button type="button" className="addon-link" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? t("Less") : t("More")}
        </button>
      )}
    </div>
  );
}
