import { useSyncExternalStore } from "react";
import KickBanPopup from "./KickBanPopup"
import { t, useT } from "../../../../i18n/index.js";
import { isMutedIn } from "../../playerChat.js";
import "../../../../assets/css/playerMenu.css";

const noMutes = () => null;
const subscribeNothing = () => () => {};

// The menu of a player (right click, or a tap on touch screens). Anyone can mention or mute other
// players; giving admin and kicking need admin rights.
// session: the room's chat session (mutes); onMention(name): writes the mention in the chat input.
function AdminPopup({ player, clickedPlayer, showPopup, room, session, onMention }) {
  useT();
  const mutes = useSyncExternalStore(session?.mutes?.subscribe ?? subscribeNothing, session?.mutes?.getSnapshot ?? noMutes);
  const isSelf = clickedPlayer.id === player?.id;
  const muted = isMutedIn(mutes, clickedPlayer);

    const handleKickClick = () => {
    showPopup({
        component: KickBanPopup,
        props: {
            clickedPlayer,
            room,
            showPopup
        }
    });
};

    const handleAdmin = () => {
        room.setPlayerAdmin(clickedPlayer.id, !clickedPlayer.isAdmin)
    }

    // The menu closes first, so nothing it does on its way out takes the focus from the chat input.
    const handleMention = () => {
        const name = clickedPlayer.name;
        showPopup(null);
        setTimeout(() => onMention(name), 0);
    }

    const handleMute = () => session.mutes.toggle({ id: clickedPlayer.id, name: clickedPlayer.name })

    return (
        <div className="dialog player-menu-view">
            <h1>
                {clickedPlayer.name}
                {muted && <i className="icon-volume-off player-menu-muted" title={t("Muted")} />}
            </h1>
            {!isSelf && onMention && (
                <button onClick={handleMention} data-hook="mention">
                    @ {t("Mention")}
                    <span className="tooltip">{t("Writes @name in the chat without sending it")}</span>
                </button>
            )}
            {!isSelf && session?.mutes && (
                <button onClick={handleMute} data-hook="mute">
                    <i className={muted ? "icon-volume-up" : "icon-volume-off"} />{muted ? t("Unmute") : t("Mute")}
                    <span className="tooltip">{muted ? t("Shows this player's messages again") : t("Hides this player's messages until you unmute them")}</span>
                </button>
            )}
            <button onClick={handleAdmin} disabled={!player?.isAdmin}>{clickedPlayer.isAdmin ? t("Remove admin") : t("Give admin")}</button>
            <button onClick={handleKickClick} disabled={!player?.isAdmin}>{t("Kick")}</button>
            <button onClick={()=>showPopup(null)}>{t("Close")}</button>
        </div>
    )
}

export default AdminPopup
