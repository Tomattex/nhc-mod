import FlagSelector from "./MiscComponents/FlagSelector";
import LanguageSelector from "./MiscComponents/LanguageSelector";
import AuthSetter from "./MiscComponents/AuthSetter";
import AvatarSelector from "./MiscComponents/AvatarSelector";
import KitsLauncher from "../../features/kits/KitsLauncher.jsx";
import { languageLoaders } from "../../utils/languageLoaders";
import { setLanguage } from "../../i18n/index.js";
import { resolveAvatarUrl, saveAvatar } from "../../features/avatar/avatarStore.js";
import { emit } from "../../features/plugins/clientPlugins.js";
import { usePlayerData } from "../../hooks/usePlayerData.jsx";

export default function MiscContent({ player, setPlayerField, roomRef }) {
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

  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-evenly",
        flexDirection: "column",
        gap: "10px",
      }}
    >
      {/* They only read the setting when they appear: shown again for another profile. */}
      <FlagSelector key={`flag-${profiles.currentId}`} onSelect={selectedFlag} />
      <LanguageSelector key={`language-${profiles.currentId}`} onSelect={selectedLang} />
      <AuthSetter inRoom={!!roomRef} />
      <AvatarSelector onSelect={selectedAvatar} selected={player.renderer.playerAvatarTexturePath||null}/>
      <KitsLauncher room={roomRef} />
    </div>
  );
}
