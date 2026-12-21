import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import ConfirmDialog from "../../components/ConfirmDialog.jsx";
import { setPendingReplay } from "../replay/replayStore.js";
import { formatFileSize, getClipStore, subscribeClips } from "./clipFiles.js";
import { t, useT } from "../../i18n/index.js";
import "../../assets/css/clips.css";

const MAX_LISTED = 300;

// The saved clips (desktop only: they are files in the clips folder), newest first, laid out like
// the stadium picker. Playing one opens the replay player, which leaves the room when in one.
export default function ClipBrowser({ folder, inRoom = false, children }) {
  useT();
  const navigate = useNavigate();
  const store = getClipStore();
  const [clips, setClips] = useState([]);
  const [selected, setSelected] = useState(null);
  const [confirm, setConfirm] = useState(null); // { kind: "delete" | "leave", clip }
  const [error, setError] = useState(null);

  const refresh = useCallback(() => {
    try {
      setClips(store.list(folder).slice(0, MAX_LISTED));
      setError(null);
    } catch (e) {
      setClips([]);
      setError(e?.message ?? String(e));
    }
  }, [store, folder]);

  useEffect(() => {
    refresh();
    return subscribeClips(refresh);
  }, [refresh]);

  const current = clips.find((clip) => clip.path === selected) ?? null;

  const play = (clip) => {
    setConfirm(null);
    try {
      const data = store.read(clip.path);
      window.API.Replay.readAll(data); // throws on files that are not version 3 replays
      setPendingReplay(clip.name, data);
      navigate("/Replay");
    } catch (e) {
      setError(t("\"{file}\" is not a valid .hbr2 replay ({error}).", { file: clip.name, error: e?.message ?? e }));
    }
  };
  const requestPlay = (clip) => {
    if (!clip) return;
    if (inRoom) setConfirm({ kind: "leave", clip });
    else play(clip);
  };
  const openFolder = () => {
    try {
      store.openFolder(folder);
    } catch (e) {
      setError(e?.message ?? String(e));
    }
  };
  const remove = (clip) => {
    setConfirm(null);
    try {
      store.remove(clip.path);
      setSelected(null);
    } catch (e) {
      setError(e?.message ?? String(e));
    }
  };

  return (
    <div className="clips-browser">
      <div className="clips-splitter">
        <div className="list thin-scrollbar" data-hook="clips">
          {clips.map((clip) => (
            <div
              key={clip.path}
              className={`elem${clip.path === selected ? " selected" : ""}`}
              title={clip.path}
              onClick={() => setSelected(clip.path)}
              onDoubleClick={() => requestPlay(clip)}
            >
              <span className="clip-name">{clip.name}</span>
              <span className="clip-meta">{new Date(clip.time).toLocaleString()} · {formatFileSize(clip.size)}</span>
            </div>
          ))}
          {clips.length === 0 && <div className="clips-empty">{t("No clips yet.")}</div>}
        </div>
        <div className="buttons">
          <button data-hook="play" disabled={!current} onClick={() => requestPlay(current)}>{t("Play")}</button>
          <button data-hook="delete" disabled={!current} onClick={() => setConfirm({ kind: "delete", clip: current })}>{t("Delete")}</button>
          <button data-hook="folder" onClick={openFolder}>{t("Open folder")}</button>
          <button data-hook="refresh" onClick={refresh}>{t("Refresh")}</button>
          {children && <div className="spacer" />}
          {children}
        </div>
      </div>
      {error && <div className="clips-error">{error}</div>}
      {confirm?.kind === "delete" && (
        <ConfirmDialog
          title={t("Delete {name}?", { name: confirm.clip.name })}
          onDismiss={() => setConfirm(null)}
          buttons={[
            { label: t("Cancel"), onClick: () => setConfirm(null) },
            { label: t("Delete"), onClick: () => remove(confirm.clip), className: "confirm-danger" },
          ]}
        />
      )}
      {confirm?.kind === "leave" && (
        <ConfirmDialog
          title={t("Leave room?")}
          message={t("The clip opens in the replay player, which leaves this room.")}
          onDismiss={() => setConfirm(null)}
          buttons={[
            { label: t("Cancel"), onClick: () => setConfirm(null) },
            { label: t("Leave"), onClick: () => play(confirm.clip), className: "confirm-danger" },
          ]}
        />
      )}
    </div>
  );
}
