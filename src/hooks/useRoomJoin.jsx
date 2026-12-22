import { useCallback, useEffect, useRef, useState } from "react";
import { usePlayerData } from './usePlayerData';
import { getRoomSession } from '../features/game/roomSession.js';
import { getCachedAddons, getRoomAddons } from '../features/plugins/addonStore.js';
import { instantiateForRoom } from '../features/plugins/addons.js';
import { createRetryLoop } from '../features/rooms/autoJoin.js';
import { describeError, describeRoomReason, log, setRoomInfo } from '../features/debug/debugLog.js';
const ConnectionStateMessages = {
  [-1]: 'Trying reverse connection...',
  [0]: 'Connecting to master...',
  [1]: 'Connecting to peer...',
  [2]: 'Awaiting state...',
  [3]: 'Active',
  [4]: 'Connection failed'
};

const MISSING_RECAPTCHA = 38;

// Lets addon instances that will never run in a room stop what they started (some start timers
// in their constructor and only stop them in finalize, see describeAddon).
function finalizeAddons({ plugins = [], libraries = [] } = {}) {
  for (const addon of [...plugins, ...libraries]) {
    try {
      addon.finalize?.();
    } catch {
      // most finalizers expect a running room
    }
  }
}

export default function useRoomJoin() {
  const roomRef = useRef(null);
  const cancelRef = useRef(null);
  const attemptIdRef = useRef(0);
  // While joining again after each "room is full" (autojoin "retry"): { loop, stage }.
  const retryRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [connInfo, setConnInfo] = useState('');
  const API = window.API;
  const { Room, Utils } = API;
  const { player, setPlayerField } = usePlayerData();

  const clearActiveJoin = () => {
    const cancel = cancelRef.current;
    cancelRef.current = null;
    retryRef.current = null;
    if (cancel) {
      try {
        cancel();
      } catch {
        // ignore cancellation errors from older attempts
      }
    }
    attemptIdRef.current += 1;
    try {
      API.Callback.remove("Wheel");
    } catch {
      // ignore cleanup errors from older attempts
    }
  };

  // retryWhenFull: join again right away each time the room says it is full, until it lets the
  // player in, rejects them for another reason, or the join is cancelled.
  const joinRoom = async ({ id, password = null, onOpen, onError, onClose, recaptchaVal = null, recaptchaFn, retryWhenFull = false } = {}) => {
    clearActiveJoin();
    setLoading(true);
    setConnInfo('');
    roomRef.current = null;
    const attemptId = attemptIdRef.current;
    log.info("room", `Joining room ${id}${password ? " (with a password)" : ""}${retryWhenFull ? " (trying again while it is full)" : ""}`);
    let authObj = null;
    let authKey = null;

    try {
      if (player.authKey) {
        authKey = player.authKey;
        authObj = await Utils.authFromKey(authKey);
      } else {
        [authKey, authObj] = await Utils.generateAuth();
        setPlayerField('authKey', authKey);
      }
      API.Callback.add("Wheel");
      const geo = player.geo || await Utils.getGeo();
      setPlayerField('geo', geo);
      const token = recaptchaVal || null;
      let addons = await getRoomAddons("join", player.addons);
      if (attemptIdRef.current !== attemptId) return;

      // Everything an attempt needs is ready before the first one. A retry reuses the addon
      // instances of the attempt the room turned down before letting it in (they were never given
      // a room); only when that attempt had already got a room are they finalized and new ones made.
      const storage = {
        player_name: player?.name?.slice(0, 25) || "",
        avatar: player?.avatar?.slice(0, 2) || null,
        player_auth_key: authKey,
        geo: player?.geo || { lon: 0, lat: 0 }
      };
      const newAddons = () => {
        const registry = getCachedAddons();
        if (!registry) return { plugins: [], libraries: [] };
        try {
          const { plugins, libraries, failed } = instantiateForRoom(registry, API, "join", player.addons);
          failed.forEach(({ name, error }) => console.error(`Addon ${name} could not be created`, error));
          return { plugins, libraries };
        } catch (e) {
          console.error("Could not create the addons", e);
          return { plugins: [], libraries: [] };
        }
      };

      const retry = retryWhenFull ? { loop: null, stage: null } : null;
      // reject: the retry loop's, null for a single attempt. n: the attempt's number.
      const startAttempt = (reject, n = 1) => {
        const current = () => attemptIdRef.current === attemptId && (!retry || retry.loop.attempts === n);
        const own = addons ?? newAddons();
        addons = null;
        let attached = false; // preInit gave the addons this attempt's room
        let joining;
        try {
          joining = Room.join({
            id,
            password,
            authObj,
            token,
          }, {
            storage,
            renderer: null,
            plugins: own.plugins,
            libraries: own.libraries,
            onOpen: (room) => {
              if (!current()) return;
              retry?.loop.finish();
              roomRef.current = room;
              cancelRef.current = null;
              setLoading(false);
              log.info("room", `Joined "${room.name}"${retry ? ` after ${n} attempts` : ""}`);
              setRoomInfo(room, "player");
              if (onOpen) onOpen(room);
            },
            preInit: (room) => {
              attached = true;
              if (!current()) return;
              getRoomSession(room, API, player);
              roomRef.current = room;
            },
            onClose: (reason) => {
              if (attemptIdRef.current !== attemptId) return;
              // The room is full: the next attempt starts as soon as this callback is over.
              if (reject && reject(reason)) {
                if (!attached) addons = own;
                else finalizeAddons(own);
                return;
              }
              cancelRef.current = null;
              try {
                API.Callback.remove("Wheel");
              } catch {
                // not added any more
              }
              setLoading(false);
              log.info("room", `Room closed: ${describeRoomReason(reason)}`);
              setRoomInfo(null);
              if (reason && reason.code == MISSING_RECAPTCHA) {
                if (recaptchaFn) recaptchaFn(reason);
              } else {
                if (onClose) onClose(reason);
              }
            },
            onError: (err) => {
              if (!current()) return;
              retry?.loop.finish();
              cancelRef.current = null;
              try {
                API.Callback.remove("Wheel");
              } catch {
                // not added any more
              }
              setLoading(false);
              log.error("room", "Room error", describeError(err));
              if (onError) onError(err);
            },
            onConnInfo: (state) => {
              if (!current()) return;
              log.debug("room", `Connection: ${ConnectionStateMessages[state] ?? state}`);
              if (retry) retry.stage = ConnectionStateMessages[state];
              else setConnInfo((prev) => prev+"," + ConnectionStateMessages[state]);
            }
          });
        } catch (err) {
          // The first attempt is inside joinRoom's try; a retry runs from a callback of the room.
          if (!retry || n === 1) throw err;
          retry.loop.finish();
          cancelRef.current = null;
          setLoading(false);
          if (onError) onError(err);
          return null;
        }
        return joining.cancel;
      };

      if (!retry) {
        const cancel = startAttempt(null);
        cancelRef.current = cancel;
        return cancel;
      }
      retry.loop = createRetryLoop({
        attempt: startAttempt,
        shouldRetry: (reason) => reason?.code === API.Errors.ErrorCodes.RoomFull,
      });
      retryRef.current = retry;
      const cancel = () => retry.loop.cancel();
      cancelRef.current = cancel;
      retry.loop.start();
      return cancel;
    } catch (err) {
      cancelRef.current = null;
      setLoading(false);
      log.error("room", "Could not join the room", describeError(err));
      if (onError) onError(err);
    }
  }

  // The retry loop's progress, read by the autojoin panel a few times per second:
  // { attempts, startedAt, stage } or null when not retrying.
  const getRetryStatus = useCallback(() => {
    const retry = retryRef.current;
    if (!retry?.loop?.active) return null;
    return { attempts: retry.loop.attempts, startedAt: retry.loop.startedAt, stage: retry.stage };
  }, []);

  useEffect(() => {
    return () => {
      clearActiveJoin();
    };
  }, []);

  return { roomRef, loading, connInfo, joinRoom, getRetryStatus };
}
