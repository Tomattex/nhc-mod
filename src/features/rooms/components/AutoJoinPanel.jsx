import { useEffect, useState } from "react";
import { t, useT } from "../../../i18n/index.js";
import { formatElapsed } from "../autoJoin.js";
import "../../../assets/css/roomList.css";

const REFRESH_MS = 250;

// Autojoin in progress, shown instead of the connecting log.
// mode "wait": the room list is watched for a free slot (watch: { listed, players, maxPlayers } of
// the last answer, null before it, and since: when the wait started).
// mode "retry": joins again after each rejection; getStatus() reads the retry loop
// ({ attempts, startedAt, stage }) and is polled here, so the attempts never wait for React.
export default function AutoJoinPanel({ mode, roomName, watch, since, getStatus, onCancel }) {
  useT();
  const [now, setNow] = useState(() => Date.now());
  const [status, setStatus] = useState(() => getStatus?.() ?? null);
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
      if (getStatus) setStatus(getStatus());
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [getStatus]);

  const startedAt = mode === "retry" ? status?.startedAt : since;
  const elapsed = startedAt ? formatElapsed(now - startedAt) : formatElapsed(0);

  return (
    <div className="connecting-view">
      <div className="dialog autojoin-view">
        <h1>{mode === "retry" ? t("Autojoin: joining again") : t("Autojoin: waiting for a free slot")}</h1>
        {roomName ? <p className="autojoin-room">{roomName}</p> : null}
        <div className="autojoin-stats">
          {mode === "retry" ? (
            <>
              <div><span>{t("Attempts")}</span><b>{status?.attempts ?? 0}</b></div>
              <div><span>{t("Time")}</span><b>{elapsed}</b></div>
            </>
          ) : (
            <>
              <div>
                <span>{t("Players")}</span>
                <b>{watch?.listed ? `${watch.players}/${watch.maxPlayers}` : "–"}</b>
              </div>
              <div><span>{t("Time")}</span><b>{elapsed}</b></div>
            </>
          )}
        </div>
        <p className="autojoin-note">
          {mode === "retry"
            ? (status?.stage ? t(status.stage) : t("Connecting..."))
            : watch && !watch.listed
              ? t("The room is not in the room list (a hidden room, or joined by link): you try to join it again every few seconds.")
              : t("You join as soon as the room list shows a free slot.")}
        </p>
        {mode === "retry" ? (
          <p className="autojoin-note">{t("The room is full: each time it says so, you try again at once.")}</p>
        ) : null}
        <button onClick={onCancel}>{t("Cancel")}</button>
      </div>
    </div>
  );
}
