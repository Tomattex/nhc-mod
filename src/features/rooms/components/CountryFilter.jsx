import { useEffect, useMemo, useRef, useState } from "react";
import { useDismissable } from "../../../components/layerStack.js";
import { getLanguage, t, useT } from "../../../i18n/index.js";
import { flagCounts } from "../roomListView.js";
import { countryName } from "../countryNames.js";
import "../../../assets/css/flags.css";

// The country filter of the room list: the flags of the rooms listed now, with how many rooms each
// has. selected: the country codes shown ([] = all); onChange(codes).
export default function CountryFilter({ rooms, selected, onChange }) {
  useT();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const rootRef = useRef(null);
  useDismissable(() => setOpen(false), open);

  // A click anywhere else closes it.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  const language = getLanguage();
  const options = useMemo(() => {
    const counts = flagCounts(rooms);
    const listed = new Set(counts.map((option) => option.code));
    // Countries picked before that have no room now stay in the list, to be unpicked.
    const missing = selected.filter((code) => !listed.has(code)).map((code) => ({ code, count: 0 }));
    return [...counts, ...missing].map((option) => ({ ...option, name: countryName(option.code) }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rooms, selected, language]);

  const term = search.trim().toLowerCase();
  const shown = term
    ? options.filter((option) => option.name.toLowerCase().includes(term) || option.code.includes(term))
    : options;
  const toggle = (code) => onChange(selected.includes(code) ? selected.filter((c) => c !== code) : [...selected, code]);

  const label = selected.length === 0
    ? t("All countries")
    : selected.length === 1 ? countryName(selected[0]) : t("{n} countries", { n: selected.length });

  return (
    <div className="country-filter" ref={rootRef}>
      <button
        type="button"
        className={`filter-btn${selected.length ? " active" : ""}`}
        onClick={() => setOpen((value) => !value)}
        title={t("Show only the rooms of some countries")}
      >
        {selected.length === 1 && <div className={`flagico f-${selected[0]}`} />}
        <span>{label}</span>
        <i className="icon-down-dir" />
      </button>
      {open && (
        <div className="country-popover">
          <input
            type="text"
            autoFocus
            placeholder={t("Search country...")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="country-list thin-scrollbar">
            <div className={`elem${selected.length === 0 ? " selected" : ""}`} onClick={() => onChange([])}>
              <i className={`icon-${selected.length === 0 ? "ok" : "cancel"}`} />
              <span className="name">{t("All countries")}</span>
            </div>
            {shown.map((option) => {
              const on = selected.includes(option.code);
              return (
                <div key={option.code} className={`elem${on ? " selected" : ""}`} onClick={() => toggle(option.code)}>
                  <i className={`icon-${on ? "ok" : "cancel"}`} />
                  <div className={`flagico f-${option.code}`} />
                  <span className="name">{option.name}</span>
                  <span className="count">{option.count}</span>
                </div>
              );
            })}
            {shown.length === 0 && <div className="empty">{t("No country matches the search.")}</div>}
          </div>
        </div>
      )}
    </div>
  );
}
