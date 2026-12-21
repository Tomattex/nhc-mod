import { usePlayerData } from "../../../hooks/usePlayerData";
import { useState } from "react";
import { createPortal } from "react-dom";
import { t, useT } from "../../../i18n/index.js";
import Popup from "../../Popup.jsx";
import AuthBox from "../../../features/profiles/AuthBox.jsx";
import ProfilesDialog from "../../../features/profiles/ProfilesDialog.jsx";
import "../../../assets/css/profiles.css";

// The profile in use and its auth. Profiles are changed outside rooms only: a room keeps the
// settings it started with.
export default function AuthSetter({ inRoom }) {
  useT();
  const { player, setPlayerField, profiles } = usePlayerData();
  const [showProfiles, setShowProfiles] = useState(false);
  const current = profiles.list.find((p) => p.id === profiles.currentId);

  return (
    <div className="profile-settings">
      <div className="profile-current">
        <span className="profile-current-name">{t("Profile: {name}", { name: current?.name ?? "" })}</span>
        <button
          onClick={() => setShowProfiles(true)}
          disabled={inRoom}
          title={inRoom ? t("Leave the room to change profiles.") : undefined}
          data-hook="profiles"
        >
          {t("Manage profiles")}
        </button>
      </div>
      {inRoom && <p className="profiles-hint">{t("Leave the room to change profiles.")}</p>}
      <AuthBox authKey={player.authKey} onChange={(key) => setPlayerField("authKey", key)} />
      {/* On the page, not inside the settings window: it is as big as the settings. */}
      {showProfiles && createPortal(
        <Popup PopupComponent={ProfilesDialog} closePopup={() => setShowProfiles(false)} />,
        document.body
      )}
    </div>
  );
}
