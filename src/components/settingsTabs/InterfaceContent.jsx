import Toggle from "../Toggle";
import SliderOption from "../SliderOption";
import playerDefaultValues from "../../hooks/PlayerDataDefaultValues";
import { groupChanger } from "./settingChanges.js";
import { t, useT } from "../../i18n/index.js";

// Settings > Chat & interface: the chat box and when the chat and the cursor hide during a game.
export default function InterfaceContent({ player, setPlayerField }) {
  useT();
  const chatChanged = groupChanger(player, setPlayerField, "chat");
  const cursorChanged = groupChanger(player, setPlayerField, "cursor");

  return (
    <div className="section selected">
      <div className="settings-group-title">{t("Chat")}</div>
      <SliderOption
        title={t("Chat opacity")}
        min={0.5}
        max={1}
        step={0.01}
        value={player.chat.opacity}
        defaultValue={playerDefaultValues.chat.opacity}
        onChange={(value) => chatChanged("opacity", value)}
      />
      <SliderOption
        title={t("Chat height")}
        min={0}
        max={400}
        step={1}
        value={player.chat.height}
        defaultValue={playerDefaultValues.chat.height}
        onChange={(value) => chatChanged("height", value)}
      />
      <Toggle
        title={t("Never hide chat")}
        value={player.chat.neverHide ?? playerDefaultValues.chat.neverHide}
        defaultValue={playerDefaultValues.chat.neverHide}
        onChange={(value) => chatChanged("neverHide", value)}
      />

      <div className="settings-group-title">{t("Mouse")}</div>
      <Toggle
        title={t("Always hide on mouse move")}
        value={player.chat.alwaysHide ?? playerDefaultValues.chat.alwaysHide}
        defaultValue={playerDefaultValues.chat.alwaysHide}
        onChange={(value) => chatChanged("alwaysHide", value)}
      />
      <Toggle
        title={t("Never hide cursor")}
        value={player.cursor.neverHide ?? playerDefaultValues.cursor.neverHide}
        defaultValue={playerDefaultValues.cursor.neverHide}
        onChange={(value) => cursorChanged("neverHide", value)}
      />
    </div>
  );
}
