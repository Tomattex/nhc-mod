import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePlayerData } from "../../hooks/usePlayerData.jsx";
import ConfirmDialog from "../../components/ConfirmDialog.jsx";
import { downloadFile } from "../../utils/downloadFile.js";
import { copyText } from "../../utils/clipboard.js";
import { t, useT } from "../../i18n/index.js";
import KitCanvas from "./KitCanvas.jsx";
import {
  KIT_PRESETS,
  MAX_KIT_NAME,
  MAX_SAVED_KITS,
  MAX_STRIPES,
  exportKitsJson,
  formatColorsCommand,
  importKitsJson,
  isPresetId,
  kitFromTeamColors,
  kitToTeamColorsArgs,
  newKitId,
  normalizeAngle,
  normalizeColor,
  normalizeSavedKits,
  parseColorsCommand,
  sameKit,
} from "./kits.js";
import "../../assets/css/kits.css";

const MAX_IMPORT_BYTES = 1024 * 1024;

function presetName(id) {
  switch (id) {
    case "preset:classic-red": return t("Classic Red");
    case "preset:classic-blue": return t("Classic Blue");
    case "preset:white": return t("White");
    case "preset:black-white-stripes": return t("Black & White stripes");
    case "preset:green-white-hoops": return t("Green & White hoops");
    case "preset:yellow": return t("Yellow");
    default: return null;
  }
}

const kitName = (kit) => (isPresetId(kit.id) ? presetName(kit.id) : null) ?? (kit.name || t("Unnamed kit"));
// The editable copy of a kit (presets get their name in the player's language).
const toDraft = (kit) => ({ ...kit, name: kitName(kit), stripes: [...kit.stripes] });
const storable = ({ id, name, angle, text, stripes }) => ({ id, name, angle, text, stripes });
const isAdminIn = (room) => {
  try {
    return !!(room && (room.isHost || room.currentPlayer?.isAdmin));
  } catch {
    return false;
  }
};

// Keys typed in a text box must not move the player, pause the game or jump to the chat.
const keepTypingHere = (e) => {
  if (e.target.matches?.("input, select, textarea")) e.stopPropagation();
};

function ColorField({ label, value, onChange }) {
  const [text, setText] = useState("#" + value);
  useEffect(() => setText("#" + value), [value]);
  const valid = normalizeColor(text) != null;
  return (
    <div className="kit-field">
      <label>{label}</label>
      <input type="color" value={"#" + value.toLowerCase()} onChange={(e) => onChange(normalizeColor(e.target.value))} />
      <input
        type="text"
        className={valid ? "kit-hex" : "kit-hex invalid"}
        value={text}
        maxLength={8}
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value);
          const color = normalizeColor(e.target.value);
          if (color) onChange(color);
        }}
        onBlur={() => setText("#" + value)}
      />
    </div>
  );
}

function AngleField({ value, onChange }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <div className="kit-field">
      <label>{t("Angle")}</label>
      <input className="slider" type="range" min={0} max={359} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <input
        type="number"
        className="kit-angle"
        min={0}
        max={359}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const angle = normalizeAngle(e.target.value);
          if (angle != null) onChange(angle);
        }}
        onBlur={() => setText(String(value))}
      />
    </div>
  );
}

// The team kits manager: the saved kits and some presets on the left, the selected kit's editor
// (with a preview drawn like the game draws players) in the middle, and in a room, buttons to put
// a kit on a team or save the kit a team wears.
// room: the current room, or null outside rooms (only the library is managed then).
export default function KitManagerPopup({ room = null, showPopup, onClose, setCloseGuard }) {
  useT();
  const { player, setPlayerField } = usePlayerData();
  const saved = useMemo(() => normalizeSavedKits(player.kits), [player.kits]);
  // The latest list, also right after a write in the same event (setPlayerField takes a value).
  const kitsRef = useRef(saved);
  useEffect(() => {
    kitsRef.current = saved;
  }, [saved]);

  const [selectedId, setSelectedId] = useState(() => saved[0]?.id ?? KIT_PRESETS[0].id);
  const [draft, setDraft] = useState(() => toDraft(saved[0] ?? KIT_PRESETS[0]));
  const [background, setBackground] = useState("grass");
  const [commandTeam, setCommandTeam] = useState(1);
  const [commandText, setCommandText] = useState(null); // null: shows the draft's command
  const [confirm, setConfirm] = useState(null);
  const [note, setNote] = useState(null);
  const [isAdmin, setIsAdmin] = useState(() => isAdminIn(room));
  const noteTimer = useRef(null);

  const selected = saved.find((kit) => kit.id === selectedId) ?? KIT_PRESETS.find((kit) => kit.id === selectedId) ?? null;
  const selectedIsSaved = !!selected && !isPresetId(selected.id);
  const dirty = selected ? !sameKit(draft, toDraft(selected)) : true;
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  });

  useEffect(() => () => clearTimeout(noteTimer.current), []);
  const notify = (text, error = false) => {
    setNote({ text, error });
    clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), 5000);
  };

  // Admin rights can change while the window is open.
  useEffect(() => {
    if (!room) return undefined;
    const timer = setInterval(() => setIsAdmin(isAdminIn(room)), 1000);
    return () => clearInterval(timer);
  }, [room]);

  const close = useCallback(() => (onClose ? onClose() : showPopup?.(null)), [onClose, showPopup]);
  useEffect(() => {
    if (!setCloseGuard) return undefined;
    setCloseGuard(() => {
      if (dirtyRef.current) setConfirm({ type: "leave", action: close });
      else close();
    });
    return () => setCloseGuard(null);
  }, [setCloseGuard, close]);

  // Runs `action` (it changes the kit being edited) right away, or after asking about unsaved changes.
  const requestLeave = (action) => {
    if (dirty) setConfirm({ type: "leave", action });
    else action();
  };

  const writeKits = (list) => {
    kitsRef.current = list;
    setPlayerField("kits", list.map(storable));
  };

  const select = (kit) => {
    setSelectedId(kit.id);
    setDraft(toDraft(kit));
    setCommandText(null);
  };

  // Adds a kit to the library and selects it; returns its id, or null when the library is full.
  const addKit = (kit, message) => {
    if (kitsRef.current.length >= MAX_SAVED_KITS) {
      notify(t("You can save up to {count} kits.", { count: MAX_SAVED_KITS }), true);
      return null;
    }
    const added = { ...storable(kit), id: newKitId(), name: kit.name.slice(0, MAX_KIT_NAME) };
    writeKits([...kitsRef.current, added]);
    select(added);
    notify(message);
    return added.id;
  };

  // Saves the draft over the selected kit, or as a new kit when it is new or a preset.
  const save = () => {
    const kit = { ...draft, name: draft.name.trim() || t("New kit") };
    if (selectedIsSaved && kitsRef.current.some((k) => k.id === selected.id)) {
      const updated = { ...storable(kit), id: selected.id };
      writeKits(kitsRef.current.map((k) => (k.id === selected.id ? updated : k)));
      select(updated);
      notify(t("Kit saved."));
      return updated.id;
    }
    return addKit(kit, t("Kit saved."));
  };

  const createNew = () => requestLeave(() => {
    setSelectedId(null);
    setDraft({ id: null, name: t("New kit"), angle: 0, text: "FFFFFF", stripes: ["E56E56"] });
    setCommandText(null);
  });

  const duplicate = () => {
    addKit({ ...draft, name: t("{name} (copy)", { name: draft.name.trim() || t("New kit") }) }, t("Kit duplicated."));
  };

  const remove = () => {
    const list = kitsRef.current;
    const index = list.findIndex((kit) => kit.id === selectedId);
    setConfirm(null);
    if (index < 0) return;
    const next = list.filter((kit) => kit.id !== selectedId);
    writeKits(next);
    select(next[Math.min(index, next.length - 1)] ?? KIT_PRESETS[0]);
    notify(t("Kit deleted."));
  };

  const edit = (fields) => {
    setDraft((d) => ({ ...d, ...fields }));
    setCommandText(null);
  };

  const setStripe = (index, color) => {
    if (!color) return;
    setDraft((d) => ({ ...d, stripes: d.stripes.map((stripe, i) => (i === index ? color : stripe)) }));
    setCommandText(null);
  };

  const setStripeCount = (count) => {
    setDraft((d) => ({
      ...d,
      // A new second stripe contrasts with the first; a third one repeats the first (A-B-A).
      stripes: Array.from({ length: count }, (_, i) => d.stripes[i] ?? (i === 2 ? d.stripes[0] : d.stripes[0] === "FFFFFF" ? "000000" : "FFFFFF")),
    }));
    setCommandText(null);
  };

  const formatted = formatColorsCommand(draft, commandTeam);
  const importCommand = () => {
    const parsed = parseColorsCommand(commandText ?? "");
    if (!parsed.ok || parsed.clear) {
      notify(t("That is not a valid /colors command."), true);
      return;
    }
    if (parsed.team) setCommandTeam(parsed.team);
    setDraft((d) => ({ ...d, ...parsed.kit }));
    setCommandText(null);
    notify(t("Colors imported. Save the kit to keep them."));
  };

  const copyCommand = () => {
    copyText(formatted).then(
      () => notify(t("Copied to the clipboard.")),
      () => notify(t("Could not copy to the clipboard."), true),
    );
  };

  const importJson = async (e) => {
    const file = e.target.files[0];
    e.target.value = ""; // picking the same file again still fires change
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      notify(t("That file is not a kits file."), true);
      return;
    }
    const result = importKitsJson(await file.text());
    if (!result.ok) {
      notify(t("That file is not a kits file."), true);
      return;
    }
    const space = MAX_SAVED_KITS - kitsRef.current.length;
    const added = result.kits.slice(0, Math.max(0, space));
    if (added.length === 0) {
      notify(t("You can save up to {count} kits.", { count: MAX_SAVED_KITS }), true);
      return;
    }
    writeKits([...kitsRef.current, ...added]);
    notify(t("Kits imported: {count}.", { count: added.length }));
  };

  const exportJson = () => {
    downloadFile("kits.json", "application/json", exportKitsJson(kitsRef.current));
  };

  const applyTo = (team) => {
    if (!isAdminIn(room)) {
      setIsAdmin(false);
      notify(t("Only room admins can change the team colors."), true);
      return;
    }
    try {
      room.setTeamColors(team, ...kitToTeamColorsArgs(draft));
      notify(team === 1 ? t("Kit applied to Red.") : t("Kit applied to Blue."));
    } catch (err) {
      console.warn("Could not set the team colors", err);
      notify(t("Could not change the team colors."), true);
    }
  };

  const saveFromRoom = (team) => {
    const kit = kitFromTeamColors(room?.state?.teamColors?.[team]);
    if (!kit) {
      notify(t("Could not read the team colors."), true);
      return;
    }
    const roomName = String(room.name ?? "").trim() || "HaxBall";
    const name = team === 1 ? t("Red kit ({room})", { room: roomName }) : t("Blue kit ({room})", { room: roomName });
    requestLeave(() => addKit({ ...kit, name }, t("Kit saved.")));
  };

  const label = player.avatar || "10";

  const renderRow = (kit) => (
    <div
      key={kit.id}
      className={`elem${isPresetId(kit.id) ? "" : " custom"}${kit.id === selectedId ? " selected" : ""}`}
      onClick={() => kit.id !== selectedId && requestLeave(() => select(kit))}
    >
      <KitCanvas kit={kit} size={18} className="kit-dot" />
      <span className="kit-name">{kitName(kit)}</span>
    </div>
  );

  return (
    <div className="dialog kit-manager-view" onKeyDown={keepTypingHere}>
      <h1>{t("Kits")}</h1>
      <div className="splitter">
        <div className="list thin-scrollbar">
          {KIT_PRESETS.map(renderRow)}
          {saved.map(renderRow)}
          {selectedId === null && (
            <div className="elem custom selected">
              <KitCanvas kit={draft} size={18} className="kit-dot" />
              <span className="kit-name">{draft.name || t("New kit")}</span>
            </div>
          )}
        </div>

        <div className="kit-editor thin-scrollbar">
          <div className="kit-preview">
            <KitCanvas kit={draft} size={132} label={label} background={background} zoom={2.6} />
            <div className="kit-preview-side">
              <div className="kit-segmented">
                <button className={background === "grass" ? "selected" : ""} onClick={() => setBackground("grass")}>{t("Grass")}</button>
                <button className={background === "hockey" ? "selected" : ""} onClick={() => setBackground("hockey")}>{t("Hockey")}</button>
              </div>
              <div className="label-input">
                <label>{t("Name")}</label>
                <input type="text" value={draft.name} maxLength={MAX_KIT_NAME} onChange={(e) => edit({ name: e.target.value })} />
              </div>
              <div className="kit-field">
                <label>{t("Stripes")}</label>
                <div className="kit-segmented">
                  {Array.from({ length: MAX_STRIPES }, (_, i) => i + 1).map((count) => (
                    <button key={count} className={draft.stripes.length === count ? "selected" : ""} onClick={() => setStripeCount(count)}>{count}</button>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <AngleField value={draft.angle} onChange={(angle) => edit({ angle })} />
          <ColorField label={t("Text")} value={draft.text} onChange={(text) => text && edit({ text })} />
          {draft.stripes.map((stripe, i) => (
            <ColorField key={i} label={t("Stripe {number}", { number: i + 1 })} value={stripe} onChange={(color) => setStripe(i, color)} />
          ))}
          <div className="kit-command">
            <select value={commandTeam} onChange={(e) => { setCommandTeam(Number(e.target.value)); setCommandText(null); }}>
              <option value={1}>{t("Red")}</option>
              <option value={2}>{t("Blue")}</option>
            </select>
            <input
              type="text"
              value={commandText ?? formatted}
              spellCheck={false}
              placeholder="/colors red 60 FFFFFF 000000"
              onChange={(e) => setCommandText(e.target.value)}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => e.key === "Enter" && commandText != null && importCommand()}
            />
          </div>
          <div className="row">
            <button disabled={commandText == null || commandText.trim() === formatted} onClick={importCommand}>{t("Import /colors")}</button>
            <button onClick={copyCommand}>{t("Copy as /colors")}</button>
          </div>
        </div>

        <div className="buttons">
          <button className={dirty ? "confirm-primary" : ""} disabled={!dirty} onClick={save}>{t("Save")}</button>
          <button onClick={createNew}>{t("New")}</button>
          <button onClick={duplicate}>{t("Duplicate")}</button>
          <button disabled={!selectedIsSaved} onClick={() => setConfirm({ type: "delete" })}>{t("Delete")}</button>
          <div className="file-btn">
            <label htmlFor="kits-file">{t("Import")}</label>
            <input id="kits-file" type="file" accept=".json,application/json" onChange={importJson} />
          </div>
          <button disabled={saved.length === 0} onClick={exportJson}>{t("Export")}</button>
          <div className="spacer" />
          <button onClick={() => requestLeave(close)}>{t("Close")}</button>
        </div>
      </div>

      {room && (
        <div className="kit-room">
          <div className="kit-room-buttons">
            <button className="t-red" disabled={!isAdmin} onClick={() => applyTo(1)}>{t("Apply to Red")}</button>
            <button className="t-blue" disabled={!isAdmin} onClick={() => applyTo(2)}>{t("Apply to Blue")}</button>
            <button onClick={() => saveFromRoom(1)}>{t("Save Red's kit")}</button>
            <button onClick={() => saveFromRoom(2)}>{t("Save Blue's kit")}</button>
          </div>
          {!isAdmin && <div className="kit-hint">{t("Only room admins can put a kit on a team. You can still save the kits the teams wear.")}</div>}
        </div>
      )}

      <div className={`kit-note${note?.error ? " error" : ""}`}>{note?.text ?? ""}</div>

      {confirm?.type === "delete" && (
        <ConfirmDialog
          title={t("Delete kit?")}
          message={t("\"{name}\" will be deleted.", { name: kitName(selected ?? draft) })}
          onDismiss={() => setConfirm(null)}
          buttons={[
            { label: t("Delete"), onClick: remove, className: "confirm-danger" },
            { label: t("Cancel"), onClick: () => setConfirm(null) },
          ]}
        />
      )}
      {confirm?.type === "leave" && (
        <ConfirmDialog
          title={t("Unsaved changes")}
          message={t("This kit has changes that were not saved. Save them?")}
          onDismiss={() => setConfirm(null)}
          buttons={[
            {
              label: t("Save"),
              className: "confirm-primary",
              onClick: () => {
                const { action } = confirm;
                setConfirm(null);
                if (save()) action();
              },
            },
            {
              label: t("Discard"),
              className: "confirm-danger",
              onClick: () => {
                const { action } = confirm;
                setConfirm(null);
                action();
              },
            },
            { label: t("Cancel"), onClick: () => setConfirm(null) },
          ]}
        />
      )}
    </div>
  );
}
