import React, { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useLocation, useNavigate } from "react-router-dom";
import useRoomJoin from "../../hooks/useRoomJoin.jsx";
import Game from "../game/Game.jsx";
import ConnectingState from "./components/ConnectingState.jsx";
import ErrorConnection from "./components/ErrorConnection.jsx";
import AutoJoinPanel from "./components/AutoJoinPanel.jsx";
import Popup from "../../components/Popup.jsx";
import InputDialog from "../../components/InputDialog.jsx";
import Recaptcha from "./Recaptcha.jsx";
import { isAndroid, solveCaptcha } from "../../platform/index.js";
import { t, useT } from "../../i18n/index.js";
import { emit as emitClientEvent } from "../plugins/clientPlugins.js";
import { fetchListedRoom, getCachedRoom } from "./rooms.service.js";
import { isFullRoom, roomInfoOf } from "./roomListView.js";
import { createSlotWatcher } from "./autoJoin.js";
import { recordVisit } from "./savedRooms.js";

// Why joining failed, as client plugins get it in the "joinFailed" event.
function failureReason(err) {
  const codes = window.API?.Errors?.ErrorCodes ?? {};
  switch (err?.code) {
    case codes.RoomFull: return "full";
    case codes.WrongPassword: return "password";
    case codes.BannedBefore: return "banned";
    case codes.KickedNow: return "kicked";
    case codes.RoomClosed: return "closed";
    default: return "other";
  }
}

const isRoomFullError = (err) => err?.code != null && err.code === window.API?.Errors?.ErrorCodes?.RoomFull;
const knownFull = (info) => info?.players != null && info?.maxPlayers > 0 && info.players >= info.maxPlayers;

// Route state (all optional): { password, roomInfo, autoJoin }.
// roomInfo: what the room list knew about the room ({ id, name, maxPlayers, players, password,
// flag }), passed on to the room view. autoJoin: "wait" or "retry" (see autoJoin.js), or null.
export default function JoinRoom() {
  useT();
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [autoJoin] = useState(() => location.state?.autoJoin ?? null);
  const [roomInfo, setRoomInfo] = useState(() => location.state?.roomInfo ?? roomInfoOf(getCachedRoom(id)) ?? { id });
  const roomInfoRef = useRef(roomInfo);
  roomInfoRef.current = roomInfo;
  const [joined, setJoined] = useState(false);
  const [cancel, setCancel] = useState(null);
  const [disconnectedMessage, setDisconnectedMessage] = useState(null);
  const [popup, setPopup] = useState(null);
  // Autojoin "wait": since when the room list is watched, and what it said last time.
  const [waitingSince, setWaitingSince] = useState(null);
  const [watch, setWatch] = useState(null);
  const cancelRef = useRef(null);
  const passwordRef = useRef(location.state?.password || null);
  // The last captcha solved for this room, tried again by the next autojoin attempts.
  const tokenRef = useRef(null);
  // Autojoin "wait" after a rejection: the first look at the list waits too.
  const waitDelayRef = useRef(false);
  const { roomRef, loading, connInfo, joinRoom, getRetryStatus } = useRoomJoin();

  const closePopup = useCallback(() => {
    setPopup(null);
  }, []);

  /** Shows a styled password dialog, returns a Promise<string|null> */
  const askPassword = useCallback(() => {
    return new Promise((resolve) => {
      setPopup({
        component: InputDialog,
        props: {
          title: t("Incorrect password"),
          message: t("The room requires a password. Please try again:"),
          placeholder: t("Enter password…"),
          inputType: "password",
          submitText: t("Retry"),
          cancelText: t("Back"),
          onSubmit: (value) => {
            closePopup();
            resolve(value);
          },
          onCancel: () => {
            closePopup();
            resolve(null);
          },
        },
      });
    });
  }, [closePopup]);

  const startWaiting = useCallback((afterRejection = false) => {
    waitDelayRef.current = afterRejection;
    setWatch(null);
    setWaitingSince(Date.now());
  }, []);

  /** Core join logic – can be called recursively on password failure */
  const attemptJoin = useCallback((roomId, password, recaptchaVal) => {
    // ensure any previous pending join is cancelled before attempting a fresh join
    cancelRef.current?.();
    cancelRef.current = null;
    passwordRef.current = password;
    if (recaptchaVal) tokenRef.current = recaptchaVal;
    setCancel(null);
    setDisconnectedMessage(null);
    emitClientEvent("beforeJoin", { roomId });

    joinRoom({
      id: roomId,
      password,
      recaptchaVal,
      retryWhenFull: autoJoin === "retry",
      recaptchaFn: () => {
        if (isAndroid) {
          // The captcha opens in a native window that is on haxball.com, as the room requires.
          solveCaptcha(roomId)
            .then((token) => {
              cancelRef.current?.();
              attemptJoin(roomId, password, token);
            })
            .catch((err) => {
              const msg = String(err?.message ?? err);
              if (msg === "cancelled") navigate("/RoomList");
              else setDisconnectedMessage(t("Captcha failed: {error}", { error: msg }));
            });
          return;
        }
        setPopup({
          component: Recaptcha,
          props: {
            roomData: { roomId },
            onCancel: () => {
              closePopup();
              cancelRef.current?.();
              navigate("/RoomList");
            },
            onSuccess: (token) => {
              closePopup();
              // cancel any stale join and retry with the token
              cancelRef.current?.();
              attemptJoin(roomId, password, token);
            },
          },
        });
      },
      onOpen: () => {
        setJoined(true);
        // Remembered among the last visited rooms (Recent in the room list).
        const info = roomInfoRef.current ?? {};
        recordVisit({
          ...info,
          id: roomId,
          name: info.name ?? roomRef.current?.name ?? "",
          password: info.password ?? !!password,
        });
      },
      onError: (err) => {
        if (mountedRef.current) setDisconnectedMessage(String(err?.message ?? err));
      },
      onClose: async (err) => {
        const msg = err?.toString?.() ?? String(err);
        // Autojoin "wait": someone took the free slot first, so the room list is watched again.
        if (autoJoin === "wait" && isRoomFullError(err)) {
          if (mountedRef.current) startWaiting(true);
          return;
        }
        // Plugins may retry (e.g. wait for a free spot); ignored once the player left this screen.
        emitClientEvent("joinFailed", {
          roomId,
          reason: failureReason(err),
          code: err?.code ?? null,
          message: msg,
          retry: () => {
            if (mountedRef.current) attemptJoin(roomId, password, null);
          },
        });
        const isPasswordError =
          /password/i.test(msg) || /wrong/i.test(msg) || /incorrect/i.test(msg);

        if (isPasswordError) {
          const newPassword = await askPassword();
          if (newPassword === null) {
            navigate("/RoomList");
            return;
          }
          attemptJoin(roomId, newPassword, null);
        } else {
          setDisconnectedMessage(msg);
        }
      },
    }).then((cancelFn) => {
      // store cancel function both in state and ref for consistent cleanup
      setCancel(() => cancelFn);
      cancelRef.current = cancelFn;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinRoom, askPassword, navigate, closePopup, autoJoin, startWaiting]);
  const attemptJoinRef = useRef(attemptJoin);
  attemptJoinRef.current = attemptJoin;

  // cleanup pending join on unmount
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      try { cancelRef.current?.(); } catch { /* the join was already over */ }
    };
  }, []);

  useEffect(() => {
    if (!id) return;
    // Autojoin "wait" on a room the list showed full: wait for a free slot before trying.
    if (autoJoin === "wait" && knownFull(roomInfoRef.current)) startWaiting();
    else attemptJoin(id, passwordRef.current, null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Joined from a link (or the room list did not say): find the room in the room list, for the
  // room view's player limit. Joining does not wait for it.
  useEffect(() => {
    if (!id || roomInfoRef.current?.maxPlayers != null) return;
    let alive = true;
    fetchListedRoom(id)
      .then((room) => {
        if (alive && room) setRoomInfo((prev) => ({ ...prev, ...roomInfoOf(room) }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id]);

  // Autojoin "wait": asks the room list for the room until it has a free slot, then joins.
  const waiting = waitingSince != null;
  useEffect(() => {
    if (!waiting) return;
    const watcher = createSlotWatcher({
      fetchRoom: () => fetchListedRoom(id),
      isFree: (room) => !isFullRoom(room.data),
      // A hidden room, or one joined by link, never shows up in the list: try it again now and then.
      unlistedIsFree: true,
      onUpdate: (room) => {
        setWatch(room ? { listed: true, players: room.data.players, maxPlayers: room.data.maxPlayers } : { listed: false });
        if (room) setRoomInfo((prev) => ({ ...prev, ...roomInfoOf(room) }));
      },
      onFree: () => {
        setWaitingSince(null);
        attemptJoinRef.current(id, passwordRef.current, tokenRef.current);
      },
    });
    watcher.start({ delayFirst: waitDelayRef.current });
    return () => watcher.stop();
  }, [waiting, id]);

  const cancelAutoJoin = useCallback(() => {
    setWaitingSince(null);
    try { cancelRef.current?.(); } catch { /* the join was already over */ }
    navigate("/RoomList");
    window.API.Callback.remove("Wheel");
  }, [navigate]);

  const popupModal = (
    <Popup
      PopupComponent={popup?.component}
      popupComponentProps={popup?.props}
      closePopup={closePopup}
    />
  );

  // Use early returns (same pattern as original) so only one view shows at a time
  if (disconnectedMessage) return (<>{popupModal}<ErrorConnection message={disconnectedMessage} /></>);
  if (joined) return <>{popupModal}<Game roomRef={roomRef} roomInfo={roomInfo} /></>;
  if (waiting) return (<>{popupModal}<AutoJoinPanel mode="wait" roomName={roomInfo?.name} watch={watch} since={waitingSince} onCancel={cancelAutoJoin} /></>);
  if (autoJoin === "retry" && loading) return (<>{popupModal}<AutoJoinPanel mode="retry" roomName={roomInfo?.name} getStatus={getRetryStatus} onCancel={cancelAutoJoin} /></>);
  if (loading && connInfo) return (<>{popupModal}<ConnectingState cancel={cancel} connInfo={connInfo} /></>);

  // Still loading but no connInfo yet, or password popup is showing
  return popupModal;
}
