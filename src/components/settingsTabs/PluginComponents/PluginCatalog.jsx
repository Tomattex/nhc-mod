import { useState } from "react";
import { installAddon } from "../../../features/plugins/addonStore.js";
import { CLIENT_API_VERSION } from "../../../features/plugins/clientPlugins.js";
import { catalogSourceUrl, catalogStatus, downloadCatalogPlugin, openExternal } from "../../../features/plugins/pluginCatalog.js";
import { filterCatalog } from "../../../features/plugins/pluginManager.js";
import AddonDescription from "./AddonDescription.jsx";
import { t, useT } from "../../../i18n/index.js";

const USE_LABELS = {
  internet: () => t("Uses the internet"),
  files: () => t("Reads and writes files"),
  programs: () => t("Runs programs on your computer"),
  system: () => t("Uses system features"),
  modules: () => t("Loads other modules"),
};

const usesSummary = (entry) =>
  t("{name} can: {uses}.", { name: entry.name, uses: entry.uses.map((u) => USE_LABELS[u]().toLowerCase()).join(", ") });

// ask({ title, message, confirmLabel }) shows a confirm dialog and resolves to true or false.
function CatalogRow({ entry, installed, ask, onInstalled, onError }) {
  useT();
  const [busy, setBusy] = useState(false);
  const { status, local } = catalogStatus(entry, installed);
  const tooNew = entry.minClientApi != null && entry.minClientApi > CLIENT_API_VERSION;
  const localVersion = local?.metadata?.version;

  const install = async () => {
    const confirmed = await ask({
      title: status === "update"
        ? t("Update {name} to version {version}?", { name: entry.name, version: entry.version })
        : t("Install {name}?", { name: entry.name }),
      message: (
        <>
          {entry.uses.length > 0 && <>{usesSummary(entry)}<br /><br /></>}
          {t("Plugins run with full access to your computer. Only add files you trust.")}
        </>
      ),
      confirmLabel: status === "update" ? t("Update") : t("Install"),
    });
    if (!confirmed) return;
    setBusy(true);
    onError(null);
    try {
      const code = await downloadCatalogPlugin(entry);
      await installAddon(entry.file, code, local);
      onInstalled(entry);
    } catch (e) {
      console.error(`Could not install ${entry.name}`, e);
      onError(e?.code === "hashMismatch"
        ? t("{name} was not installed: the downloaded file is not the published one.", { name: entry.name })
        : t("{name} could not be installed: {error}", { name: entry.name, error: e?.message ?? String(e) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`addon-row catalog${status === "installed" ? " installed" : ""}`}>
      <div className="addon-header">
        <div className="addon-title">
          <span className="addon-name">{entry.name}</span>
          {entry.version && <span className="addon-meta">v{entry.version}</span>}
          {entry.client && (
            <span className="addon-badge" title={t("Also adds features to the client (room list, buttons, commands...) while it is enabled")}>
              {t("Client")}
            </span>
          )}
          {status === "update" && (
            <span className="addon-badge update">
              {localVersion != null ? t("Installed: v{version}", { version: localVersion }) : t("Update available")}
            </span>
          )}
        </div>
        <button
          type="button"
          className={`addon-action${status === "installed" ? "" : " confirm-primary"}`}
          disabled={busy || tooNew || status === "installed"}
          onClick={install}
        >
          {status === "installed" ? (
            <><i className="icon-ok" />{t("Installed")}</>
          ) : busy ? t("Installing...") : status === "update" ? t("Update") : t("Install")}
        </button>
      </div>
      <div className="addon-summary">
        {entry.author && <div className="addon-meta">{t("by {author}", { author: entry.author })}</div>}
        <AddonDescription text={entry.description} />
        {entry.uses.length > 0 && (
          <div className="addon-meta addon-uses" title={usesSummary(entry)}>
            <i className="icon-attention" />
            {entry.uses.map((u) => <span key={u} className="addon-badge">{USE_LABELS[u]()}</span>)}
          </div>
        )}
        {tooNew && <div className="addon-error">{t("It needs a newer version of the client.")}</div>}
        <div className="addon-meta">
          <a href={catalogSourceUrl(entry)} onClick={(e) => { e.preventDefault(); openExternal(catalogSourceUrl(entry)); }}>
            {t("View code")}
          </a>
        </div>
      </div>
    </div>
  );
}

// The plugins of the catalog (pluginCatalog.js) that match `query`, to install or update.
// `catalog` is { status: "idle" | "loading" | "ready" | "error", plugins, error }.
export default function PluginCatalog({ catalog, query, installed, ask, onRetry, onInstalled, onError }) {
  useT();
  if (catalog.status === "idle" || catalog.status === "loading") {
    return <div className="plugins-empty"><p>{t("Loading the catalog...")}</p></div>;
  }
  if (catalog.status === "error") {
    return (
      <div className="plugins-empty">
        <p className="addon-error">{t("Could not load the plugin catalog: {error}", { error: catalog.error })}</p>
        <button type="button" onClick={onRetry}><i className="icon-cw" />{t("Retry")}</button>
      </div>
    );
  }
  if (!catalog.plugins.length) return <div className="plugins-empty"><p>{t("The catalog has no plugins yet.")}</p></div>;
  const shown = filterCatalog(catalog.plugins, query);
  if (!shown.length) return <div className="plugins-empty"><p>{t("No plugins match the search.")}</p></div>;
  return shown.map((entry) => (
    <CatalogRow key={entry.name} entry={entry} installed={installed} ask={ask} onInstalled={onInstalled} onError={onError} />
  ));
}
