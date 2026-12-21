import StadiumManager from "../../../stadiums/StadiumManager.jsx";

// Room header → Pick: the stadium manager, picking for this room.
export default function StadiumPickPopup({ room, showPopup, onClose }) {
  return <StadiumManager room={room} onClose={() => (showPopup ? showPopup(null) : onClose?.())} />;
}
