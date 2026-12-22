// Settings > Discord: the Discord Rich Presence options (src/features/discord).
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import Toggle from "../Toggle";
import { buildActivity, DISCORD_DEFAULTS, normalizeDiscordSettings } from "../../features/discord/activity.js";
import { getDiscordClient, getRoomPresence } from "../../features/discord/discordPresence.js";
import { isNW } from "../../platform/index.js";
import { t, useT } from "../../i18n/index.js";
import "../../assets/css/discord.css";

const DEVELOPER_PORTAL = "https://discord.com/developers/applications";

// Always the same object: useSyncExternalStore re-renders forever when the snapshot is a new one each time.
const OFF = { code: "off" };
const noStatus = () => OFF;
const subscribeNothing = () => () => {};

// What the preview shows when the player is not in a room: an example room.
const EXAMPLE_ROOM = { name: "Futsal x4", players: 7, max: 12, isHost: false, team: 1, score: { red: 2, blue: 1 }, id: "example", password: false, joinedAt: null };

function openExternal(e) {
  e.preventDefault();
  if (window.nw?.Shell) window.nw.Shell.openExternal(DEVELOPER_PORTAL);
  else window.open(DEVELOPER_PORTAL, "_blank");
}

function statusText(status) {
  switch (status.code) {
    case "connected": return status.user ? t("Connected to Discord as {user}.", { user: status.user }) : t("Connected to Discord.");
    case "connecting": return t("Looking for Discord...");
    case "not-found": return t("Discord was not found. Open the Discord app (the desktop one): the client keeps looking for it.");
    case "invalid-id": return t("Discord does not know this application ID. Check that you copied the Application ID.");
    case "no-id": return t("Write your application ID to show the presence.");
    case "error": return t("Discord closed the connection: {error}", { error: status.message || "?" });
    default: return t("Off.");
  }
}

// A text setting: saved when it loses the focus or with Enter, so the presence is not sent while
// typing; also when the settings close while typing in it (Escape closes them without a blur).
function TextSetting({ label, value, placeholder, help, onChange }) {
  const draftRef = useRef(null); // what was typed and not saved yet
  const latestRef = useRef({ value, onChange });
  latestRef.current = { value, onChange };
  const save = (text) => {
    draftRef.current = null;
    const next = text.trim();
    if (next !== latestRef.current.value) latestRef.current.onChange(next);
  };
  const commit = (e) => save(e.target.value);
  useEffect(() => () => {
    if (draftRef.current != null) save(draftRef.current);
  }, []);
  return (
    <div className="discord-text">
      <div className="label-input">
        <label>{label}</label>
        <input
          key={value}
          type="text"
          defaultValue={value}
          placeholder={placeholder}
          spellCheck={false}
          onChange={(e) => {
            draftRef.current = e.target.value;
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            e.stopPropagation(); // keep game keys from firing while typing
          }}
        />
      </div>
      {help && <div className="discord-help">{help}</div>}
    </div>
  );
}

export default function DiscordContent({ player, setPlayerField }) {
  useT();
  const settings = useMemo(() => normalizeDiscordSettings(player.discord), [player.discord]);
  const client = getDiscordClient();
  const status = useSyncExternalStore(client?.subscribe ?? subscribeNothing, client?.getStatus ?? noStatus);
  const change = (field, value) => setPlayerField("discord", { ...settings, [field]: value });

  if (!isNW) {
    return (
      <div className="section selected discord-tab">
        <div className="discord-note">{t("Discord Rich Presence works in the desktop app only.")}</div>
      </div>
    );
  }

  const toggle = (field, title, help) => (
    <Toggle
      title={title}
      help={help}
      value={settings[field]}
      defaultValue={DISCORD_DEFAULTS[field]}
      onChange={(value) => change(field, value)}
    />
  );

  // What Discord shows now, or in an example room outside rooms.
  const room = getRoomPresence() ?? EXAMPLE_ROOM;
  const preview = buildActivity({ screen: "room", since: null, room }, { ...settings, showElapsed: false });

  return (
    <div className="section selected discord-tab">
      {toggle("enabled", t("Show what I'm doing on Discord"), t("Your Discord profile shows the room you are in, the players and the time played (Rich Presence). Needs the Discord desktop app open."))}
      <div className={`discord-status ${status.code}`} data-hook="discord-status">
        <i className={status.code === "connected" ? "icon-ok" : status.code === "off" ? "icon-cancel" : "icon-attention"} />
        <span>{statusText(status)}</span>
        {status.code === "connected" && status.error && (
          <span className="discord-error">{t("Discord refused the presence: {error}", { error: status.error })}</span>
        )}
      </div>

      <div className="discord-group-title">{t("Application")}</div>
      <TextSetting
        label={t("Application ID")}
        value={settings.clientId}
        placeholder="123456789012345678"
        onChange={(value) => change("clientId", value)}
        help={
          <>
            {t("Discord shows the presence under an application of yours, and its name (\"Playing HaxBall\").")}{" "}
            <a href={DEVELOPER_PORTAL} onClick={openExternal}>discord.com/developers</a>
            {" → "}{t("New Application → copy the Application ID and paste it here.")}
          </>
        }
      />

      <div className="discord-group-title">{t("Images")}</div>
      <TextSetting
        label={t("Large image")}
        value={settings.largeImage}
        placeholder={t("asset name or https://...")}
        help={t("An image of the application (Rich Presence → Art Assets: write its name) or a link to an image.")}
        onChange={(value) => change("largeImage", value)}
      />
      <TextSetting label={t("Large image text")} value={settings.largeText} placeholder={t("Shown when hovering the image")} onChange={(value) => change("largeText", value)} />
      <TextSetting label={t("Small image")} value={settings.smallImage} placeholder={t("asset name or https://...")} onChange={(value) => change("smallImage", value)} />
      <TextSetting label={t("Small image text")} value={settings.smallText} placeholder={t("Shown when hovering the image")} onChange={(value) => change("smallText", value)} />

      <div className="discord-group-title">{t("What to show")}</div>
      {toggle("showRoomName", t("Room name"))}
      {toggle("showPlayers", t("Players in the room"))}
      {toggle("showElapsed", t("Time played"))}
      {toggle("showScore", t("Score"))}
      {toggle("showJoinButton", t("\"Join\" button"), t("Others see a button that opens the room link. Only in rooms without password whose link is known. Discord does not show your own buttons to you."))}

      <div className="discord-group-title">{t("Texts in a room")}</div>
      <TextSetting
        label={t("First line")}
        value={settings.details}
        placeholder={t("The room name")}
        onChange={(value) => change("details", value)}
      />
      <TextSetting
        label={t("Second line")}
        value={settings.state}
        placeholder={t("Playing, spectating or hosting, and the score")}
        help={t("Leave them empty for the client's texts. You can use {room}, {players}, {max}, {score} and {status}.")}
        onChange={(value) => change("state", value)}
      />

      <div className="discord-group-title">{t("Preview")}</div>
      <div className="discord-preview" data-hook="discord-preview">
        {preview.assets?.large_image && <div className="discord-preview-image" title={preview.assets.large_text}>{preview.assets.large_image.startsWith("http") ? <img src={preview.assets.large_image} alt="" /> : <i className="icon-star" />}</div>}
        <div className="discord-preview-text">
          <div className="discord-preview-title">{t("Your application's name")}</div>
          {preview.details && <div>{preview.details}</div>}
          {preview.state && (
            <div>
              {preview.state}
              {preview.party && ` (${t("{count} of {max}", { count: preview.party.size[0], max: preview.party.size[1] })})`}
            </div>
          )}
          {settings.showElapsed && <div>{t("12:34 elapsed")}</div>}
          {preview.buttons?.map((button) => <div key={button.url} className="discord-preview-button">{button.label}</div>)}
        </div>
      </div>
    </div>
  );
}
