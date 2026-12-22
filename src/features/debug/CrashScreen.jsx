// What AppErrorBoundary shows when the interface fails to render (instead of a blank window): the
// error and the crash report saved for it. Outside every provider, so it works whatever failed.
import { useState } from "react";
import { t, useT } from "../../i18n/index.js";
import { copyText } from "../../utils/copyText.js";
import { debugSession, describeError } from "./debugLog.js";
import { shortenUrls } from "../../../debug/logCore.js";
import { canOpenFolders, openCrashFolder, saveDebugReport } from "./debugActions.js";
import "../../assets/css/debug.css";

export default function CrashScreen({ error, componentStack, crash, onRetry }) {
  useT();
  const [message, setMessage] = useState(null);
  const errorText = shortenUrls(describeError(error));

  const copy = async () => {
    const text = [errorText, componentStack && shortenUrls(componentStack.trim()), "", ...debugSession.describeSystem()].filter((line) => line != null).join("\n");
    try {
      await copyText(text);
      setMessage({ text: t("Copied.") });
    } catch (e) {
      setMessage({ error: true, text: e?.message ?? String(e) });
    }
  };
  const save = async () => {
    try {
      const file = await saveDebugReport();
      setMessage({ text: t("Saved: {file}", { file }) });
    } catch (e) {
      setMessage({ error: true, text: t("Could not save the report: {error}", { error: e?.message ?? String(e) }) });
    }
  };

  return (
    <div className="debug-crash-screen">
      <div className="dialog basic-dialog">
        <h1>{t("Something went wrong")}</h1>
        <p>{crash ? t("The client hit an error it could not recover from. A crash report was saved.") : t("The client hit an error it could not recover from. It was written to the log.")}</p>
        <pre className="debug-crash-error">{errorText}</pre>
        {crash && <p className="debug-path">{crash.file}</p>}
        {message && <p className={message.error ? "debug-error" : "debug-saved"}>{message.text}</p>}
        <div className="buttons">
          <button onClick={onRetry}>{t("Back to the start")}</button>
          <button onClick={copy}>{t("Copy error")}</button>
          {crash && canOpenFolders() && <button onClick={() => openCrashFolder(crash)}>{t("Open folder")}</button>}
          <button onClick={save}>{t("Save debug report")}</button>
        </div>
      </div>
    </div>
  );
}
