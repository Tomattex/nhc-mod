// Changes one field of a settings group (renderer, chat, cursor...) of the player data. Renderer
// fields the renderer knows also go to the renderer of the room the settings are open in (roomRef
// is that room), so they apply right away.
export function groupChanger(player, setPlayerField, group, roomRef) {
  return (field, value) => {
    setPlayerField(group, { ...player[group], [field]: value });
    if (group === "renderer" && roomRef?.renderer && field in roomRef.renderer) roomRef.renderer[field] = value;
  };
}
