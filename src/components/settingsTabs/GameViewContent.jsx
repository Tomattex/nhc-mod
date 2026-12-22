import { useState } from "react";
import Toggle from "../Toggle";
import NumericInput from "../NumericInput";
import playerDefaultValues from "../../hooks/PlayerDataDefaultValues";
import HudLayoutEditor from "../../features/game/components/HudLayoutEditor.jsx";
import { defaultHudElement, hudToggles, resolveHudLayout, savedHudLayout, updateSavedHudElement } from "../../features/game/hudLayout.js";
import FieldBackgroundSelector from "./VideoComponents/FieldBackgroundSelector.jsx";
import { groupChanger } from "./settingChanges.js";
import { t, useT } from "../../i18n/index.js";

const defaults = playerDefaultValues.renderer;

// Settings > Game view: how the field and the players are drawn, and the HUD over the game.
export default function GameViewContent({ player, setPlayerField, roomRef }) {
  useT();
  const renderer = player.renderer;
  const rendererChanged = groupChanger(player, setPlayerField, "renderer", roomRef);

  // HUD: the scoreboard, timer and packet loss are shown or hidden in player.hud; the FPS, input
  // lag and network graph keep their renderer toggles (see hudLayout.js).
  const [editingHud, setEditingHud] = useState(false);
  const hudLayout = resolveHudLayout(player.hud, renderer);
  const hudVisibleChanged = (id, value) => setPlayerField("hud", updateSavedHudElement(player.hud, id, { visible: value }));
  const saveHud = (layout) => {
    const toggles = hudToggles(layout);
    setPlayerField("hud", savedHudLayout(layout));
    setPlayerField("renderer", { ...renderer, ...toggles });
    if (roomRef?.renderer) Object.assign(roomRef.renderer, toggles);
  };

  return (
    <div className="section selected">
      <div className="settings-group-title">{t("Players and lines")}</div>
      <Toggle
        title={t("Custom team colors enabled")}
        value={renderer.showTeamColors}
        defaultValue={defaults.showTeamColors}
        onChange={(value) => rendererChanged("showTeamColors", value)}
      />
      <Toggle
        title={t("Show player avatars")}
        value={renderer.showAvatars}
        defaultValue={defaults.showAvatars}
        onChange={(value) => rendererChanged("showAvatars", value)}
      />
      <Toggle
        title={t("Show chat indicators")}
        value={renderer.showChatIndicators}
        defaultValue={defaults.showChatIndicators}
        onChange={(value) => rendererChanged("showChatIndicators", value)}
      />
      <NumericInput
        title={t("Disc line width")}
        min={0}
        max={100}
        step={1}
        value={renderer.discLineWidth}
        defaultValue={defaults.discLineWidth}
        onChange={(value) => rendererChanged("discLineWidth", value)}
      />
      <NumericInput
        title={t("General line width")}
        min={0}
        max={100}
        step={1}
        value={renderer.generalLineWidth}
        defaultValue={defaults.generalLineWidth}
        onChange={(value) => rendererChanged("generalLineWidth", value)}
      />

      <FieldBackgroundSelector player={player} setPlayerField={setPlayerField} roomRef={roomRef} />

      <div className="settings-group-title">{t("HUD")}</div>
      <div className="option-row">
        <div style={{ flex: 1 }}>{t("Position, size and color of each element")}</div>
        <button type="button" onClick={() => setEditingHud(true)}>{t("Edit HUD")}</button>
      </div>
      <Toggle
        title={t("Show scoreboard")}
        value={hudLayout.scoreboard.visible}
        defaultValue={defaultHudElement("scoreboard").visible}
        onChange={(value) => hudVisibleChanged("scoreboard", value)}
      />
      <Toggle
        title={t("Show timer")}
        value={hudLayout.timer.visible}
        defaultValue={defaultHudElement("timer").visible}
        onChange={(value) => hudVisibleChanged("timer", value)}
      />
      <Toggle
        title={t("Show FPS counter")}
        value={renderer.showFPS ?? defaults.showFPS}
        defaultValue={defaults.showFPS}
        onChange={(value) => rendererChanged("showFPS", value)}
      />
      <Toggle
        title={t("Show Input Lag")}
        value={renderer.showInputLag ?? defaults.showInputLag}
        defaultValue={defaults.showInputLag}
        onChange={(value) => rendererChanged("showInputLag", value)}
      />
      <Toggle
        title={t("Show Network Graph (ping)")}
        value={renderer.showNetGraph ?? defaults.showNetGraph}
        defaultValue={defaults.showNetGraph}
        onChange={(value) => rendererChanged("showNetGraph", value)}
      />
      <Toggle
        title={t("Show packet loss")}
        value={hudLayout.packetLoss.visible}
        defaultValue={defaultHudElement("packetLoss").visible}
        onChange={(value) => hudVisibleChanged("packetLoss", value)}
      />
      {editingHud && (
        <HudLayoutEditor
          hud={player.hud}
          renderer={renderer}
          room={roomRef}
          onSave={saveHud}
          onClose={() => setEditingHud(false)}
        />
      )}
    </div>
  );
}
