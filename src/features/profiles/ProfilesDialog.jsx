import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { usePlayerData } from "../../hooks/usePlayerData.jsx";
import Popup from "../../components/Popup.jsx";
import InputDialog from "../../components/InputDialog.jsx";
import ConfirmDialog from "../../components/ConfirmDialog.jsx";
import { downloadFile } from "../../utils/downloadFile.js";
import { t, useT } from "../../i18n/index.js";
import { parseProfileFile, serializeProfile } from "./profileStore.js";
import { embedAvatar, profileFileName, storeAvatar } from "./profileFiles.js";
import { publicAuthOf } from "./authKey.js";
import AuthBox from "./AuthBox.jsx";
import "../../assets/css/flags.css";
import "../../assets/css/profiles.css";

function errorText(e) {
  switch (e?.code) {
    case "lastProfile": return t("The last profile cannot be deleted.");
    case "emptyName": return t("The name cannot be empty.");
    case "badJson": return t("That file is not a profile (it is not valid JSON).");
    case "notProfile": return t("That file is not an exported profile.");
    default: return t("Something went wrong: {error}", { error: e?.message ?? e });
  }
}

// The profiles: each one keeps its own settings (nick, auth, flag, avatar, language, theme, keys,
// video, sound, plugins...). Opened from outside rooms only: a room keeps the profile it started with.
// Popup content: onClose comes from <Popup />.
export default function ProfilesDialog({ onClose }) {
  useT();
  const { player, profiles, profileActions } = usePlayerData();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Read on every render: a few small entries, and the dialog only renders when something changes.
  const entries = profileActions.entries(player);
  const [selectedId, setSelectedId] = useState(profiles.currentId);
  const selected = entries.find((e) => e.id === selectedId) ?? entries.find((e) => e.current) ?? null;
  const [message, setMessage] = useState(null); // { text, error }
  const [naming, setNaming] = useState(null); // { mode: "new" | "rename" }
  const [confirm, setConfirm] = useState(null); // "delete" | "export"

  // Runs a profile operation; an error is shown instead of thrown.
  const attempt = async (action) => {
    setMessage(null);
    try {
      await action();
    } catch (e) {
      console.error("Profile operation failed", e);
      setMessage({ error: true, text: errorText(e) });
    }
  };

  const use = (entry = selected) => attempt(() => {
    if (!entry || entry.current) return;
    const data = profileActions.switchTo(entry.id);
    setMessage({ text: t("Now using \"{name}\".", { name: entry.name }) });
    // A profile without a nick goes to the nick screen first.
    if (!data?.name && pathname !== "/") navigate("/");
  });

  const submitName = (value) => {
    const mode = naming?.mode;
    setNaming(null);
    if (value == null || !value.trim()) return;
    attempt(() => {
      if (mode === "new") {
        const profile = profileActions.create(value);
        setSelectedId(profile.id);
        setMessage({ text: t("Created \"{name}\". Press \"Use\" to play with it.", { name: profile.name }) });
      } else if (selected) {
        profileActions.rename(selected.id, value);
      }
    });
  };

  const duplicate = () => attempt(() => {
    const profile = profileActions.duplicate(selected.id);
    setSelectedId(profile.id);
    setMessage({ text: t("Created \"{name}\".", { name: profile.name }) });
  });

  const remove = () => {
    setConfirm(null);
    attempt(() => {
      const name = selected.name;
      const switched = profileActions.remove(selected.id);
      setSelectedId(switched ? switched.id : profiles.currentId);
      setMessage({ text: t("Deleted \"{name}\".", { name }) });
      if (switched && !switched.data?.name && pathname !== "/") navigate("/");
    });
  };

  const exportSelected = () => {
    setConfirm(null);
    const entry = selected;
    attempt(async () => {
      const text = serializeProfile(entry, await embedAvatar(entry.data));
      downloadFile(profileFileName(entry.name), "application/json", text);
    });
  };

  const importFile = (e) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = ""; // lets the same file be picked again
    if (!file) return;
    attempt(async () => {
      const parsed = parseProfileFile(await file.text());
      const profile = profileActions.importFile({ ...parsed, data: await storeAvatar(parsed.data) });
      setSelectedId(profile.id);
      setMessage({ text: t("Imported \"{name}\".", { name: profile.name }) });
    });
  };

  const setAuth = (key) => profileActions.setField(selected.id, "authKey", key);

  return (
    <div className="dialog pick-stadium-view profiles-view">
      <h1>{t("Profiles")}</h1>
      <div className="splitter">
        <div className="list thin-scrollbar" data-hook="profiles">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className={`elem${entry.id === selected?.id ? " selected" : ""}${entry.current ? " current" : ""}`}
              onClick={() => setSelectedId(entry.id)}
              onDoubleClick={() => use(entry)}
              title={entry.current ? t("In use") : t("Double click to use it")}
            >
              <span className={`flagico f-${entry.data?.geo?.flag || "none"}`} />
              <span className="profile-name">{entry.name}</span>
              <span className="profile-nick">{entry.data?.name || t("(no nick)")}</span>
              {entry.current && <i className="icon-ok" />}
              {/* The whole public auth, on a line of its own */}
              {publicAuthOf(entry.data?.authKey) && <code className="profile-auth">{publicAuthOf(entry.data.authKey)}</code>}
            </div>
          ))}
        </div>
        <div className="buttons">
          <button onClick={() => use()} disabled={!selected || selected.current} data-hook="use">{t("Use")}</button>
          <button onClick={() => setNaming({ mode: "new" })} data-hook="new">{t("New")}</button>
          <button onClick={duplicate} disabled={!selected} data-hook="duplicate">{t("Duplicate")}</button>
          <button onClick={() => setNaming({ mode: "rename" })} disabled={!selected} data-hook="rename">{t("Rename")}</button>
          <button onClick={() => setConfirm("delete")} disabled={!selected || entries.length <= 1} data-hook="delete">{t("Delete")}</button>
          <button onClick={() => (selected?.data?.authKey ? setConfirm("export") : exportSelected())} disabled={!selected} data-hook="export">{t("Export")}</button>
          <div className="file-btn">
            <label htmlFor="profile-import-file">{t("Import")}</label>
            <input id="profile-import-file" type="file" accept=".json,application/json" onChange={importFile} />
          </div>
          <div className="spacer"></div>
          <button onClick={onClose} data-hook="close">{t("Close")}</button>
        </div>
      </div>
      {message && <p className={`profiles-message${message.error ? " error" : ""}`}>{message.text}</p>}
      {selected && (
        <div className="profiles-auth">
          <h2>{t("Auth of \"{name}\"", { name: selected.name })}</h2>
          <AuthBox key={selected.id} authKey={selected.data?.authKey ?? null} onChange={setAuth} />
        </div>
      )}
      <Popup
        PopupComponent={naming ? InputDialog : null}
        popupComponentProps={naming?.mode === "rename" ? {
          title: t("Rename profile"),
          initialValue: selected?.name ?? "",
          submitText: t("Rename"),
          onSubmit: submitName,
          onCancel: () => setNaming(null),
        } : {
          title: t("New profile"),
          message: t("A profile with the default settings. Name:"),
          submitText: t("Create"),
          onSubmit: submitName,
          onCancel: () => setNaming(null),
        }}
        closePopup={() => setNaming(null)}
      />
      {confirm === "delete" && selected && (
        <ConfirmDialog
          title={t("Delete \"{name}\"?", { name: selected.name })}
          message={t("Its settings and its auth are lost unless you exported them.")}
          onDismiss={() => setConfirm(null)}
          buttons={[
            { label: t("Delete"), onClick: remove, className: "confirm-danger" },
            { label: t("Cancel"), onClick: () => setConfirm(null) },
          ]}
        />
      )}
      {confirm === "export" && selected && (
        <ConfirmDialog
          title={t("Export \"{name}\"?", { name: selected.name })}
          message={t("The file has the auth key of this profile: never share it, whoever has it can play as you.")}
          onDismiss={() => setConfirm(null)}
          buttons={[
            { label: t("Export"), onClick: exportSelected, className: "confirm-primary" },
            { label: t("Cancel"), onClick: () => setConfirm(null) },
          ]}
        />
      )}
    </div>
  );
}
