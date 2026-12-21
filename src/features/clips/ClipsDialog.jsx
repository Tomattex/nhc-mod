import { usePlayerData } from "../../hooks/usePlayerData.jsx";
import ClipBrowser from "./ClipBrowser.jsx";
import { normalizeClipSettings } from "./clipSettings.js";
import { t, useT } from "../../i18n/index.js";
import "../../assets/css/clips.css";

// The saved clips, from the room list (desktop only), shown in a Popup.
export default function ClipsDialog({ onClose }) {
  useT();
  const { player } = usePlayerData();
  const { folder } = normalizeClipSettings(player.clips);
  return (
    <div className="dialog clips-view">
      <h1>{t("Clips")}</h1>
      <ClipBrowser folder={folder}>
        <button data-hook="close" onClick={onClose}>{t("Close")}</button>
      </ClipBrowser>
    </div>
  );
}
