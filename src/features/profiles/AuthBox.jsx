import { useState } from "react";
import ConfirmDialog from "../../components/ConfirmDialog.jsx";
import { useDismissable } from "../../components/layerStack.js";
import { copyText } from "../../utils/copyText.js";
import { t, useT } from "../../i18n/index.js";
import { cleanAuthKey, isAuthKey, maskAuthKey, publicAuthOf } from "./authKey.js";
import "../../assets/css/profiles.css";

// The auth of a profile: the identity rooms know you by.
// - The public auth (what rooms see) is shown whole and can be copied: it is safe to show.
// - The private key (the auth key, "idkey.…") stays hidden unless shown on purpose; it can be
//   copied, and replaced by typing or pasting another one (it is checked first). Generate makes a
//   new one and Remove takes it away.
// onChange(key | null) saves it; it may throw.
export default function AuthBox({ authKey, onChange }) {
  useT();
  const [message, setMessage] = useState(null); // { text, error }
  const [confirm, setConfirm] = useState(null); // "generate" | "remove"
  const [showKey, setShowKey] = useState(false);
  const [editing, setEditing] = useState(null); // the key being typed, or null
  const [busy, setBusy] = useState(false);
  const publicAuth = publicAuthOf(authKey);
  // Escape stops typing a key (and nothing else: it is the topmost layer meanwhile).
  useDismissable(() => setEditing(null), editing != null);

  const save = (key, text) => {
    try {
      onChange(key);
      setMessage({ text });
      return true;
    } catch (e) {
      setMessage({ error: true, text: t("Could not save the auth: {error}", { error: e?.message ?? e }) });
      return false;
    }
  };

  const generate = async () => {
    setConfirm(null);
    setBusy(true);
    try {
      const [key] = await window.API.Utils.generateAuth();
      save(key, t("New auth created."));
    } catch (e) {
      setMessage({ error: true, text: t("Could not create an auth: {error}", { error: e?.message ?? e }) });
    } finally {
      setBusy(false);
    }
  };

  // The key typed or pasted in the private key field.
  const saveTyped = async () => {
    const key = cleanAuthKey(editing);
    if (!key) {
      setEditing(null);
      return;
    }
    if (key === authKey) {
      setEditing(null);
      return;
    }
    if (!isAuthKey(key)) {
      setMessage({ error: true, text: t("That is not an auth key: it starts with \"idkey.\" and has 137 characters.") });
      return;
    }
    setBusy(true);
    try {
      // The text has the right shape; this checks that it is a real key pair.
      await window.API?.Utils?.authFromKey(key);
      if (save(key, t("Auth key saved."))) setEditing(null);
    } catch {
      setMessage({ error: true, text: t("That auth key is not valid.") });
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text, done) => {
    try {
      await copyText(text);
      setMessage({ text: done });
    } catch {
      setMessage({ error: true, text: t("Could not copy it.") });
    }
  };

  const remove = () => {
    setConfirm(null);
    save(null, t("Auth removed. A new one is created when you join a room."));
  };

  const keyHidden = !showKey;
  const keyField = editing ?? (authKey ? (keyHidden ? maskAuthKey(authKey) : authKey) : "");

  return (
    <div className="auth-box">
      <div className="auth-box-part">
        <div className="auth-box-label">
          {t("Public auth")}
          <span className="auth-box-sub">{t("What rooms see. Safe to share.")}</span>
        </div>
        {publicAuth ? (
          <div className="auth-box-line">
            <code className="auth-box-value" data-hook="public-auth">{publicAuth}</code>
            <button
              type="button"
              className="auth-box-small"
              onClick={() => copy(publicAuth, t("Public auth copied."))}
            >
              {t("Copy")}
            </button>
          </div>
        ) : (
          <span className="auth-box-none">{t("None yet: one is created when you join a room.")}</span>
        )}
      </div>

      <div className="auth-box-part">
        <div className="auth-box-label">
          {t("Private auth key")}
          <span className="auth-box-sub">{t("Secret: whoever has it can play as you.")}</span>
        </div>
        <div className="auth-box-line">
          <input
            className={`auth-box-key${editing == null ? " readonly" : ""}`}
            data-hook="private-key"
            type={editing != null && keyHidden ? "password" : "text"}
            value={keyField}
            readOnly={editing == null}
            placeholder={editing != null ? "idkey.…" : t("No auth key")}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setEditing(e.target.value)}
            onFocus={(e) => { if (editing == null) e.target.select(); }}
            onKeyDown={(e) => {
              e.stopPropagation(); // keep game keys from firing while typing
              if (editing != null && e.key === "Enter") saveTyped();
            }}
          />
          <button
            type="button"
            className="auth-box-small"
            onClick={() => setShowKey((v) => !v)}
            title={showKey ? t("Hide the key") : t("Show the key")}
          >
            {showKey ? t("Hide") : t("Show")}
          </button>
        </div>
        {editing != null ? (
          <div className="row">
            <button disabled={busy} onClick={saveTyped} data-hook="save-key">{t("Save")}</button>
            <button disabled={busy} onClick={() => setEditing(null)}>{t("Cancel")}</button>
          </div>
        ) : (
          <div className="row">
            <button disabled={busy || !authKey} onClick={() => copy(authKey, t("Auth key copied. Keep it secret: whoever has it can play as you."))}>{t("Copy key")}</button>
            <button disabled={busy} onClick={() => setEditing("")} title={t("Type or paste another auth key")}>{t("Change key")}</button>
            <button disabled={busy} onClick={() => (authKey ? setConfirm("generate") : generate())}>{t("Generate")}</button>
            <button disabled={busy || !authKey} onClick={() => setConfirm("remove")}>{t("Remove")}</button>
          </div>
        )}
      </div>
      {message && <p className={`profiles-message${message.error ? " error" : ""}`}>{message.text}</p>}
      <p className="profiles-hint">
        <i className="icon-attention" />
        {t("Never share the auth key: whoever has it can play as you. The public auth is safe to show.")}
      </p>
      {confirm === "generate" && (
        <ConfirmDialog
          title={t("Create a new auth?")}
          message={t("The auth this profile has now is lost unless you copied or exported it, and rooms will not recognize you as before.")}
          onDismiss={() => setConfirm(null)}
          buttons={[
            { label: t("Create"), onClick: generate, className: "confirm-danger" },
            { label: t("Cancel"), onClick: () => setConfirm(null) },
          ]}
        />
      )}
      {confirm === "remove" && (
        <ConfirmDialog
          title={t("Remove the auth?")}
          message={t("The auth this profile has now is lost unless you copied or exported it. A new one is created when you join a room.")}
          onDismiss={() => setConfirm(null)}
          buttons={[
            { label: t("Remove"), onClick: remove, className: "confirm-danger" },
            { label: t("Cancel"), onClick: () => setConfirm(null) },
          ]}
        />
      )}
    </div>
  );
}
