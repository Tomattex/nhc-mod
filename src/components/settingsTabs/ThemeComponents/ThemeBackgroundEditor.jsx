import { useEffect, useState } from "react";
import { backgroundVariables, isOnlineImageUrl, themeBackground } from "../../../themes/themeBackground.js";
import { backgroundFromFile } from "../../../themes/backgroundFile.js";
import defaultBackgroundUrl from "../../../assets/images/bg.png";
import { t, useT } from "../../../i18n/index.js";

const selectStyle = {
  background: '#1a1a1a',
  color: '#fff',
  border: '1px solid #444',
  borderRadius: '4px',
  padding: '2px 5px',
  fontSize: '13px',
  cursor: 'pointer',
};

const MAX_MB = 4;

// The page background of the theme being edited: none, HaxBall's picture, an online picture or one
// from the computer, and how it fills the window. `background` is the edited value as typed (a
// picture not chosen yet is kept as such); onChange(next) previews and keeps it.
export default function ThemeBackgroundEditor({ background, bodyColor, onChange }) {
  useT();
  const [urlText, setUrlText] = useState(background.url ?? "");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setUrlText(background.url ?? "");
  }, [background.url]);

  const shown = themeBackground({ background });
  const preview = backgroundVariables(shown, { defaultImageUrl: defaultBackgroundUrl });

  const change = (changes) => {
    setError(null);
    onChange({ ...background, ...changes });
  };
  const applyUrl = () => {
    const url = urlText.trim();
    if (!url) return;
    if (!isOnlineImageUrl(url)) {
      setError(t("Write the address of a picture, starting with https://"));
      return;
    }
    change({ type: "url", url });
  };
  const pickFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // picking the same file again still fires change
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const data = await backgroundFromFile(file);
      onChange({ ...background, type: "file", data });
    } catch (err) {
      setError(err?.code === "tooBig"
        ? t("The picture is too big. Pictures are shrunk to {mb} MB, but GIFs can't be.", { mb: MAX_MB })
        : t("That file is not a picture."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="theme-bg-editor">
      <div className="option-row">
        <span style={{ flex: 1 }}>{t("Background picture")}</span>
        <select value={background.type} onChange={(e) => change({ type: e.target.value })} style={selectStyle} data-hook="bg-type">
          <option value="default">{t("HaxBall's picture")}</option>
          <option value="none">{t("None (only the color)")}</option>
          <option value="url">{t("Online picture (URL)")}</option>
          <option value="file">{t("Picture from your computer")}</option>
        </select>
      </div>
      {background.type === "url" && (
        <div className="option-row theme-bg-url">
          <input
            type="text"
            value={urlText}
            placeholder="https://…/picture.png"
            spellCheck={false}
            onChange={(e) => setUrlText(e.target.value)}
            onBlur={applyUrl}
            onKeyDown={(e) => {
              e.stopPropagation(); // keep game keys from firing while typing
              if (e.key === "Enter") applyUrl();
            }}
          />
          <button type="button" onClick={applyUrl}>{t("Apply")}</button>
        </div>
      )}
      {background.type === "file" && (
        <div className="option-row">
          <span className="settings-hint" style={{ flex: 1 }}>
            {background.data ? t("The picture is saved inside the theme, and exported with it.") : t("Choose a picture (big ones are shrunk to {mb} MB).", { mb: MAX_MB })}
          </span>
          <div className="file-btn">
            <label htmlFor="theme-bg-file">{busy ? t("Saving...") : background.data ? t("Change picture") : t("Choose picture")}</label>
            <input id="theme-bg-file" type="file" accept="image/*" disabled={busy} onChange={pickFile} />
          </div>
        </div>
      )}
      {background.type !== "none" && (
        <div className="option-row">
          <span style={{ flex: 1 }}>{t("Show it")}</span>
          <select value={background.size ?? "cover"} onChange={(e) => change({ size: e.target.value })} style={selectStyle} data-hook="bg-size">
            <option value="cover">{t("Fill the window")}</option>
            <option value="contain">{t("Whole picture")}</option>
            <option value="tile">{t("Tiled")}</option>
          </select>
        </div>
      )}
      <div
        className="theme-bg-preview"
        title={t("Preview")}
        style={{
          backgroundColor: bodyColor,
          backgroundImage: preview["--bg-body-image"],
          backgroundSize: preview["--bg-body-size"],
          backgroundRepeat: preview["--bg-body-repeat"],
          backgroundPosition: "center",
        }}
      />
      {error && <p className="theme-bg-error">{error}</p>}
    </div>
  );
}
