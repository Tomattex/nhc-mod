import { useRef, useState } from "react";
import { getRoomSession } from '../features/game/roomSession.js';
import { usePlayerData } from './usePlayerData.jsx';
import { getRoomAddons } from '../features/plugins/addonStore.js';
import { describeError, describeRoomReason, log, setRoomInfo } from '../features/debug/debugLog.js';

export default function useRoomCreate() {
  const { player } = usePlayerData();
  const API = window.API;
  const { Room } = API;
  const roomRef = useRef(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // geo: where the room shows in the room list ({ lat, lon, flag }; without it, storage.geo's).
  // extraPlugins: plugin instances added to the player's own (a room script's, see
  // features/rooms/create/headlessScript.js).
  const createRoom = async ({ name, password = null, maxPlayerCount = 10, storage, showInRoomList = true, token = null, geo = null, extraPlugins = [], onOpen, onError, onClose } = {}) => {
    setLoading(true);
    setError(null);
    log.info("room", `Creating a room (max ${maxPlayerCount} players${password ? ", with a password" : ""}${showInRoomList ? "" : ", hidden"}${extraPlugins.length ? ", with a script" : ""})`);

    try {
      const { plugins, libraries } = await getRoomAddons("create", player.addons);
      API.Callback.add("Wheel");
      Room.create({
        name,
        password: password || null,
        showInRoomList: !!showInRoomList,
        maxPlayerCount: Number(maxPlayerCount),
        token,
        ...(geo ? { geo } : {}),
      }, {
        storage,
        renderer: null,
        plugins: [...plugins, ...extraPlugins],
        libraries,
        onOpen: (room) => {
          roomRef.current = room;
          setLoading(false);
          log.info("room", `Room "${room.name}" created`);
          setRoomInfo(room, "host");
          if (onOpen) onOpen(room);
        },
        preInit: (room) => {
          getRoomSession(room, API, player);
          roomRef.current = room;
        },
        onClose: (reason) => {
          log.info("room", `Room closed: ${describeRoomReason(reason)}`);
          setRoomInfo(null);
          if (onClose) onClose(reason);
        },
        onError: (err) => {
          log.error("room", "Room error", describeError(err));
          setError(err);
          setLoading(false);
          if (onError) onError(err);
        }
      });
    } catch (err) {
      log.error("room", "Could not create the room", describeError(err));
      setError(err);
      setLoading(false);
      if (onError) onError(err);
    }
  };

  const leaveRoom = () => {
    if (roomRef.current) {
      roomRef.current.leave();
      roomRef.current = null;
    }
  };

  return { roomRef, loading, error, createRoom, leaveRoom };
}
