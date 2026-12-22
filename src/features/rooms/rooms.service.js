const { Utils } = window.API;

// The last room list loaded, so screens opened from it (joining a room) know its rooms at once.
let lastList = [];

export async function getRooms(geo) {
  const roomList = await Utils.getRoomList();
  Utils.calculateAllRoomDistances(geo, roomList);
  lastList = roomList;
  return roomList.sort((a, b) => a.dist - b.dist);
}

// The room with this id in the last list loaded, or null.
export function getCachedRoom(id) {
  return lastList.find((room) => room.id === id) ?? null;
}

// The room with this id in a fresh room list, or null when it is not listed (closed or hidden).
export async function fetchListedRoom(id) {
  const roomList = await Utils.getRoomList();
  return roomList.find((room) => room.id === id) ?? null;
}
