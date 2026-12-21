import { useState } from "react";
import Popup from "../../components/Popup.jsx";
import InputDialog from "../../components/InputDialog.jsx";
import ConfirmDialog from "../../components/ConfirmDialog.jsx";
import { copyText } from "../../utils/copyText.js";
import { t, useT } from "../../i18n/index.js";
import { cleanAuthKey, isAuthKey, publicAuthOf, shortAuthOf } from "./authKey.js";
import "../../assets/css/profiles.css";

// The auth of a profile: the identity rooms know you by. Shows a short part of the public auth (safe
// to show, and enough to tell auths apart) and lets you create, paste, copy or remove the key.
// onChange(key | null) saves it; it may throw.
export default function AuthBox({ authKey, onChange }) {
  useT();
  const [message, setMessage] = useState(null); // { text, error }
  const [confirm, setConfirm] = useState(null); // "generate" | "remove"
  const [pasting, setPasting] = useState(false);
  const [busy, setBusy] = useState(false);
  const publicAuth = publicAuthOf(authKey);

  const save = (key, text) => {
    try {
      onChange(key);
      setMessage({ text });
    } catch (e) {
      setMessage({ error: true, text: t("Could not save the auth: {error}", { error: e?.message ?? e }) });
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

  const paste = async (text) => {
    setPasting(false);
    const key = cleanAuthKey(text);
    if (!key) return;
    if (!isAuthKey(key)) {
      setMessage({ error: true, text: t("That is not an auth key: it starts with \"idkey.\" and has 137 characters.") });
      return;
    }
    setBusy(true);
    try {
      // The text has the right shape; this checks that it is a real key pair.
      await window.API?.Utils?.authFromKey(key);
      save(key, t("Auth key saved."));
    } catch {
      setMessage({ error: true, text: t("That auth key is not valid.") });
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await copyText(authKey);
      setMessage({ text: t("Auth key copied. Keep it secret: whoever has it can play as you.") });
    } catch {
      setMessage({ error: true, text: t("Could not copy the auth key.") });
    }
  };

  const remove = () => {
    setConfirm(null);
    save(null, t("Auth removed. A new one is created when you join a room."));
  };

  return (
    <div className="auth-box">
      <div className="auth-box-id">
        <span>{t("Auth:")}</span>
        {publicAuth ? (
          <span className="auth-box-value" title={publicAuth}>{shortAuthOf(authKey)}…</span>
        ) : (
          <span className="auth-box-none">{t("None yet: one is created when you join a room.")}</span>
        )}
      </div>
      <div className="row">
        <button disabled={busy} onClick={() => (authKey ? setConfirm("generate") : generate())}>{t("Generate")}</button>
        <button disabled={busy} onClick={() => setPasting(true)}>{t("Paste key")}</button>
        <button disabled={busy || !authKey} onClick={copy}>{t("Copy key")}</button>
        <button disabled={busy || !authKey} onClick={() => setConfirm("remove")}>{t("Remove")}</button>
      </div>
      {message && <p className={`profiles-message${message.error ? " error" : ""}`}>{message.text}</p>}
      <p className="profiles-hint">
        <i className="icon-attention" />
        {t("Never share the auth key: whoever has it can play as you. The short id is safe to show.")}
      </p>
      <Popup
        PopupComponent={pasting ? InputDialog : null}
        popupComponentProps={{
          title: t("Paste auth key"),
          message: t("It starts with \"idkey.\". It replaces the auth this profile has now."),
          placeholder: "idkey.…",
          submitText: t("Save"),
          onSubmit: paste,
          onCancel: () => setPasting(false),
        }}
        closePopup={() => setPasting(false)}
      />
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
