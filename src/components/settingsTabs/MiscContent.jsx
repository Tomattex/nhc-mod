import FlagSelector from "./MiscComponents/FlagSelector";
import LanguageSelector from "./MiscComponents/LanguageSelector";
import AuthSetter from "./MiscComponents/AuthSetter";
import AvatarSelector from "./MiscComponents/AvatarSelector";
import KitsLauncher from "../../features/kits/KitsLauncher.jsx";
import { languageLoaders } from "../../utils/languageLoaders";
import { resolveAvatarUrl, saveAvatar } from "../../features/avatar/avatarStore.js";
import { emit } from "../../features/plugins/clientPlugins.js";
import { usePlayerData } from "../../hooks/usePlayerData.jsx";
import { setLanguage, t, useT } from "../../i18n/index.js";

export default function MiscContent({ player, setPlayerField, roomRef }) {
  useT();
  const { profiles } = usePlayerData();
  const selectedFlag = (flag) => {
    setPlayerField("geo", { ...player.geo, flag});
  };
  const selectedLang = (lang) => {
    switch (lang) {
      case "gb":
        lang = "english";
        break;
      case "pt":
        lang = "portuguese";
        break;
      case "es":
        lang = "spanish";
        break;
      case "tr":
        lang = "turkish";
        break;
      default:
        lang = "english";
    }
    languageLoaders[lang]().then((module) => {
      const language = module.default;
      window.API.Language.current = new language(window.API);
      setPlayerField("language", lang);
      setLanguage(lang);
    });
  };
  // file: the picked File, or null to clear. Throws when the file cannot be used (AvatarSelector shows it).
  const selectedAvatar = async (file) => {
    // The previous picture is deleted once no profile uses it (PlayerDataProvider).
    const ref = file ? await saveAvatar(file) : null;
    const url = await resolveAvatarUrl(ref);
    setPlayerField("renderer", { ...player.renderer, "playerAvatarTexturePath": ref });
    if (roomRef?.renderer) roomRef.renderer.playerAvatarTexturePath = url;
    emit("avatarChanged", { avatar: ref });
  };

  // Settings > Account: who you are in rooms (profile, auth, flag, avatar), the menus' language and kits.
  return (
    <div className="section selected account-settings">
      <div className="settings-group-title">{t("Profile and auth")}</div>
      <AuthSetter inRoom={!!roomRef} />
      <div className="settings-group-title">{t("Country and language")}</div>
      {/* They only read the setting when they appear: shown again for another profile. */}
      <FlagSelector key={`flag-${profiles.currentId}`} onSelect={selectedFlag} />
      <LanguageSelector key={`language-${profiles.currentId}`} onSelect={selectedLang} />
      <div className="settings-group-title">{t("Avatar and kits")}</div>
      <AvatarSelector onSelect={selectedAvatar} selected={player.renderer.playerAvatarTexturePath||null}/>
      <KitsLauncher room={roomRef} />
    </div>
  );
}
