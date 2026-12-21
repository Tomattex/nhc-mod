import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  addAddonFile, canOpenAddonsFolder, getCachedAddons, loadAddons, openAddonsFolder, readAddonCode, removeAddon, subscribeAddons,
} from "../../features/plugins/addonStore.js";
import {
  FORK_URL, fetchCatalog, findFork, isValidGithubUser, openExternal, publishUrl, usualFork,
} from "../../features/plugins/pluginCatalog.js";
import { countByFilter, filterInstalled, findUpdates, groupVariables } from "../../features/plugins/pluginManager.js";
import PluginCatalog from "./PluginComponents/PluginCatalog.jsx";
import AddonDescription from "./PluginComponents/AddonDescription.jsx";
import ConfirmDialog from "../ConfirmDialog.jsx";
import { createAddonInstance, getSessionFile, isAllowedIn, isPersistable, setSessionFile } from "../../features/plugins/addons.js";
import VariableEditor from "./PluginComponents/VariableEditor.jsx";
import { t, useT } from "../../i18n/index.js";
import "../../assets/css/pluginManager.css";

const EMPTY = { dir: null, plugins: [], libraries: [] };

// The catalog is read once per session (and again with Refresh): the Installed tab also uses it,
// to tell which plugins have an update.
let catalogCache = { status: "idle", plugins: [], error: null };
// The sub-tab, searches, filter and sort stay as the player left them while the app runs.
const view = { tab: "installed", query: "", filter: "all", sort: "name", catalogQuery: "" };

function useViewState(key) {
  const [value, setValue] = useState(view[key]);
  const set = useCallback((next) => {
    view[key] = next;
    setValue(next);
  }, [key]);
  return [value, set];
}

function liveInstance(room, kind, name) {
  if (!room) return null;
  return (kind === "plugin" ? room.pluginsMap : room.librariesMap)?.[name] ?? null;
}

// Whether a plugin is on: as it is in the current room, or as saved.
function isEntryEnabled(entry, room, saved) {
  if (entry.kind !== "plugin") return false;
  const live = liveInstance(room, entry.kind, entry.name);
  return live ? !!live.active : !!saved?.enabled;
}

function modeLabel(metadata, API) {
  const create = isAllowedIn(metadata, API, "create");
  const join = isAllowedIn(metadata, API, "join");
  if (create && !join) return t("Host only");
  if (join && !create) return t("Join only");
  return null;
}

// Puts text in the clipboard (NW.js has its own clipboard; elsewhere the browser's).
async function copyText(text) {
  const nwClipboard = window.nw?.Clipboard?.get?.();
  if (nwClipboard) {
    nwClipboard.set(text, "text");
    return;
  }
  await navigator.clipboard.writeText(text);
}

const isScript = (file) => /\.js$/i.test(file.name);
const hasFiles = (e) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

function AddonRow({
  entry, room, saved, update, inFolder, onToggle, onVariable, onResetVariables, onRemove, onPublish, onReload, onShowUpdate, refresh,
}) {
  useT();
  const API = window.API;
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(null);
  const isPlugin = entry.kind === "plugin";
  const live = liveInstance(room, entry.kind, entry.name);
  const roomMode = room ? (room.isHost ? "create" : "join") : null;
  const allowedHere = !roomMode || isAllowedIn(entry.metadata, API, roomMode);
  const enabled = isEntryEnabled(entry, room, saved);
  const { version, author, description } = entry.metadata ?? {};
  const variables = (entry.variables ?? []).filter((v) => !(isPlugin && v.name === "active"));
  const groups = groupVariables(variables, API.VariableType);
  const restriction = modeLabel(entry.metadata, API);

  const valueOf = (def) =>
    live ? live[def.name]
      : def.type === API.VariableType.File ? getSessionFile(entry.name, def.name)
      : saved?.vars && def.name in saved.vars ? saved.vars[def.name] : def.value;
  const changed = groups.settings.filter(
    (def) => isPersistable(def, API.VariableType) && JSON.stringify(valueOf(def)) !== JSON.stringify(def.value)
  );

  const toggleCode = () => {
    if (code != null) {
      setCode(null);
      return;
    }
    try {
      setCode(readAddonCode(entry));
    } catch (e) {
      setCode(t("Could not read the file: {error}", { error: e?.message ?? String(e) }));
    }
  };

  const renderVariable = (def) => (
    <VariableEditor
      key={def.name}
      def={def}
      room={room}
      value={valueOf(def)}
      liveFn={live && typeof live[def.name] === "function" ? live[def.name] : null}
      onChange={(value) => onVariable(entry, def, value)}
      onRun={() => {
        try {
          live[def.name]();
        } catch (e) {
          console.error(e);
        }
        refresh();
      }}
    />
  );

  const group = (title, defs, extra = null) => defs.length > 0 && (
    <div className="addon-group">
      <div className="addon-group-title">
        {title}
        {extra}
      </div>
      <div className="addon-variables">{defs.map(renderVariable)}</div>
    </div>
  );

  let status = null;
  if (entry.error) status = <span className="addon-badge error" title={entry.error}>{t("Error")}</span>;
  else if (room && !allowedHere) status = <span className="addon-badge">{t("Not available here")}</span>;
  else if (room && !live) status = <span className="addon-badge" title={t("It was added after this room started")}>{t("Next room")}</span>;

  return (
    <div className={`addon-row${entry.error ? " broken" : ""}${enabled ? " enabled" : ""}`}>
      <div className="addon-header" onClick={() => setOpen((o) => !o)}>
        {isPlugin ? (
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label={entry.name}
            className={`addon-switch${enabled ? " on" : ""}`}
            disabled={!!entry.error}
            title={entry.error ? t("It can't be enabled until its error is fixed") : enabled ? t("Disable") : t("Enable")}
            onClick={(e) => {
              e.stopPropagation();
              onToggle(entry, !enabled);
            }}
          >
            <i className={`icon-${enabled ? "ok" : "cancel"}`} />
          </button>
        ) : (
          <span className="addon-switch library" title={t("Libraries are always loaded: plugins use them")}>
            <i className="icon-link" />
          </span>
        )}
        <div className="addon-title">
          <span className="addon-name">{entry.name}</span>
          {version != null && <span className="addon-meta">v{version}</span>}
          {!isPlugin && <span className="addon-badge">{t("Library")}</span>}
          {enabled && <span className="addon-badge on">{t("Enabled")}</span>}
          {restriction && <span className="addon-badge">{restriction}</span>}
          {entry.client && (
            <span className="addon-badge" title={t("Also adds features to the client (room list, buttons, commands...) while it is enabled")}>
              {t("Client")}
            </span>
          )}
          {status}
          {update && (
            <button
              type="button"
              className="addon-badge update"
              title={t("Version {version} is in the catalog", { version: update.version })}
              onClick={(e) => {
                e.stopPropagation();
                onShowUpdate(entry);
              }}
            >
              {t("Update available")}
            </button>
          )}
        </div>
        <button
          type="button"
          className="addon-expand"
          aria-expanded={open}
          aria-label={open ? t("Hide details") : t("Show details")}
          title={open ? t("Hide details") : t("Show details")}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((o) => !o);
          }}
        >
          <i className={`icon-${open ? "up" : "down"}-dir`} />
        </button>
      </div>
      {entry.error ? (
        !open && <div className="addon-summary"><div className="addon-error clamped">{entry.error}</div></div>
      ) : (author || description) && (
        <div className="addon-summary">
          {author && <div className="addon-meta">{t("by {author}", { author })}</div>}
          <AddonDescription text={description} />
        </div>
      )}
      {open && (
        <div className="addon-body">
          {entry.error && (
            <div className="addon-error-panel">
              <div className="addon-error-title"><i className="icon-attention" />{t("This file could not be loaded")}</div>
              <div className="addon-error">{entry.error}</div>
              <div className="addon-meta addon-file" title={entry.path}>{entry.file}</div>
              <div className="addon-meta">
                {inFolder ? t("Fix the file and press Reload.") : t("Add a fixed copy of the file to replace it, or delete it.")}
              </div>
            </div>
          )}
          {group(
            t("Settings"),
            groups.settings,
            changed.length > 0 && (
              <button type="button" className="addon-link" onClick={() => onResetVariables(entry, changed)}>{t("Reset all")}</button>
            )
          )}
          {group(t("Actions"), groups.actions)}
          {group(t("Status"), groups.status)}
          {!entry.error && variables.length === 0 && <div className="addon-meta">{t("It has nothing to configure.")}</div>}
          {code != null && <pre className="addon-code thin-scrollbar">{code}</pre>}
          {!entry.error && <div className="addon-meta addon-file" title={entry.path}>{entry.file}</div>}
          <div className="addon-actions">
            <button type="button" onClick={toggleCode}>{code != null ? t("Hide code") : t("View code")}</button>
            {inFolder && <button type="button" onClick={onReload}><i className="icon-cw" />{t("Reload")}</button>}
            {update && <button type="button" className="confirm-primary" onClick={() => onShowUpdate(entry)}>{t("Update")}</button>}
            {isPlugin && !entry.error && (
              <button type="button" title={t("Proposes this plugin for the plugin catalog, as a pull request on GitHub")} onClick={() => onPublish(entry)}>
                {t("Publish")}
              </button>
            )}
            <button type="button" className="confirm-danger" onClick={() => onRemove(entry)}>{t("Delete")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PluginsContent({ player, setPlayerField, roomRef: room }) {
  useT();
  const [registry, setRegistry] = useState(() => getCachedAddons() ?? EMPTY);
  const [loading, setLoading] = useState(!getCachedAddons());
  const [error, setError] = useState(null);
  const [, refresh] = useReducer((x) => x + 1, 0);
  const available = !!window.API;
  const inFolder = canOpenAddonsFolder();
  const fileInputRef = useRef(null);
  const [info, setInfo] = useState(null);
  const [tab, setTab] = useViewState("tab");
  const [query, setQuery] = useViewState("query");
  const [filter, setFilter] = useViewState("filter");
  const [sort, setSort] = useViewState("sort");
  const [catalogQuery, setCatalogQuery] = useViewState("catalogQuery");
  const [catalog, setCatalogState] = useState(catalogCache);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);

  // A question in a ConfirmDialog: ask(...) resolves to true or false.
  const [confirm, setConfirm] = useState(null);
  const ask = useCallback((dialog) => new Promise((resolve) => setConfirm({ ...dialog, resolve })), []);
  const answer = (value) => {
    confirm?.resolve(value);
    setConfirm(null);
  };

  const loadCatalog = useCallback(() => {
    const set = (next) => {
      catalogCache = next;
      setCatalogState(next);
    };
    set({ ...catalogCache, status: "loading", error: null });
    return fetchCatalog()
      .then((plugins) => {
        set({ status: "ready", plugins, error: null });
        return plugins;
      })
      .catch((e) => {
        set({ status: "error", plugins: [], error: e?.message ?? String(e) });
        return null;
      });
  }, []);

  useEffect(() => {
    if (available && catalogCache.status === "idle") loadCatalog();
  }, [available, loadCatalog]);

  // The plugin waiting for the player's GitHub user, to publish it once they give it.
  const [askUser, setAskUser] = useState(null);
  const [userDraft, setUserDraft] = useState("");
  const [publishing, setPublishing] = useState(false);
  // The GitHub user the last new plugin was published as, to offer changing it.
  const [publishedAs, setPublishedAs] = useState(null);
  const githubUser = player.githubUser ?? "";

  const askGithubUser = (entry, message = null) => {
    setUserDraft(githubUser);
    setAskUser(entry);
    if (message) setError(message);
  };

  // Opens GitHub to propose the plugin as a pull request. A plugin already in the catalog is an
  // edit of its file there. A new one is a new file in the player's fork: it needs their GitHub
  // user, and the fork, which is created first. When the code does not fit in the link it is
  // copied, to paste it there.
  const onPublish = async (entry, user = githubUser) => {
    if (publishing) return;
    setError(null);
    setPublishedAs(null);
    setInfo(null);
    setAskUser(null);
    setPublishing(true);
    try {
      const code = readAddonCode(entry);
      const plugins = catalog.status === "ready" ? catalog.plugins : await fetchCatalog().catch(() => []);
      const inCatalog = plugins.some((p) => p.name === entry.name);
      let fork = null;
      let guessed = false;
      if (!inCatalog) {
        if (!isValidGithubUser(user)) return askGithubUser(entry);
        try {
          fork = await findFork(user);
        } catch (e) {
          if (e?.code === "noUser") return askGithubUser(entry, t("The GitHub user {user} does not exist.", { user }));
          if (e?.code !== "rateLimited") throw e;
          // GitHub did not say: the fork is most likely where GitHub puts it.
          fork = usualFork(user);
          guessed = true;
        }
        setPublishedAs(user);
        if (!fork) {
          openExternal(FORK_URL);
          setInfo(t("{user} has no fork of the plugin catalog yet. GitHub opened to create it: press \"Create fork\", then press Publish again here.", { user }));
          return;
        }
      }
      const { url, prefilled } = publishUrl(entry.name, code, inCatalog, fork);
      if (!prefilled) await copyText(code);
      openExternal(url);
      setInfo(
        (prefilled
          ? t("GitHub opened with {file} ready.", { file: `plugins/${entry.name}.js` })
          : t("GitHub opened and the code of {name} was copied: paste it there, replacing everything.", { name: entry.name })) +
          " " + (inCatalog
            ? t("Then use \"Propose changes\" and open the pull request. Remember to raise the version when you update a plugin.")
            : t("Then use \"Commit changes\" and, in your fork, \"Contribute\" > \"Open pull request\".")) +
          (guessed ? " " + t("If GitHub says the page does not exist, create your fork first: {url}", { url: FORK_URL }) : "")
      );
    } catch (e) {
      setError(t("Could not publish {name}: {error}", { name: entry.name, error: e?.message ?? String(e) }));
    } finally {
      setPublishing(false);
    }
  };

  const onGithubUser = (e) => {
    e.preventDefault();
    const user = userDraft.trim().replace(/^@/, "");
    if (!isValidGithubUser(user)) {
      setError(t("That is not a valid GitHub user."));
      return;
    }
    setPlayerField("githubUser", user);
    onPublish(askUser, user);
  };

  useEffect(() => subscribeAddons(setRegistry), []);
  useEffect(() => {
    if (!available) return;
    loadAddons()
      .then(setRegistry)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [available]);

  const addons = player.addons ?? { plugins: {}, libraries: {} };
  const savedFor = (entry) => addons[entry.kind === "plugin" ? "plugins" : "libraries"]?.[entry.name];
  const save = (entry, patch) => {
    const group = entry.kind === "plugin" ? "plugins" : "libraries";
    const prev = addons[group]?.[entry.name] ?? {};
    const next = { ...prev, ...patch(prev) };
    setPlayerField("addons", { ...addons, [group]: { ...addons[group], [entry.name]: next } });
  };

  const onToggle = (entry, active) => {
    save(entry, () => ({ enabled: active }));
    if (room) {
      try {
        if (room.pluginsMap?.[entry.name]) {
          room.setPluginActive(entry.name, active);
        } else if (active && room.addPlugin && isAllowedIn(entry.metadata, window.API, room.isHost ? "create" : "join")) {
          room.addPlugin(createAddonInstance(entry, window.API, { ...savedFor(entry), enabled: true }));
        }
      } catch (e) {
        console.error(`Could not change plugin ${entry.name}`, e);
      }
    }
    refresh();
  };

  const setLiveValue = (entry, def, value) => {
    const live = liveInstance(room, entry.kind, entry.name);
    if (!live) return;
    try {
      live[def.name] = value;
    } catch (e) {
      console.error(`Could not set ${entry.name}.${def.name}`, e);
    }
  };

  const onVariable = (entry, def, value) => {
    if (isPersistable(def, window.API.VariableType)) {
      save(entry, (prev) => ({ vars: { ...prev.vars, [def.name]: value } }));
    } else if (def.type === window.API.VariableType.File) {
      setSessionFile(entry.name, def.name, value);
    }
    setLiveValue(entry, def, value);
    refresh();
  };

  // Back to the defaults in a single save: a variable without a saved value gets its default.
  const onResetVariables = (entry, defs) => {
    save(entry, (prev) => {
      const vars = { ...prev.vars };
      defs.forEach((def) => delete vars[def.name]);
      return { vars };
    });
    defs.forEach((def) => setLiveValue(entry, def, Array.isArray(def.value) ? [...def.value] : def.value));
    refresh();
  };

  const reload = () => {
    setLoading(true);
    setError(null);
    loadAddons({ reload: true })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  // Files from the "Add file" picker or dropped on the tab. A file with the name of an installed
  // one replaces it, so that is asked first.
  const addFiles = async (files) => {
    if (!files.length) return;
    setError(null);
    setInfo(null);
    const scripts = files.filter(isScript);
    const installedFiles = new Set([...registry.plugins, ...registry.libraries].map((e) => e.file.toLowerCase()));
    const replacing = scripts.filter((f) => installedFiles.has(f.name.toLowerCase())).map((f) => f.name);
    if (replacing.length) {
      const replace = await ask({
        title: t("Replace {files}?", { files: replacing.join(", ") }),
        message: t("A file with the same name is already installed. The new one takes its place."),
        confirmLabel: t("Replace"),
        danger: true,
      });
      if (!replace) return;
    }
    const added = [];
    const failed = files.filter((f) => !isScript(f)).map((f) => t("{file} is not a .js file.", { file: f.name }));
    for (const file of scripts) {
      try {
        await addAddonFile(file.name, await file.text());
        added.push(file.name);
      } catch (err) {
        failed.push(t("{file} is not a valid plugin: {error}", { file: file.name, error: err?.message ?? String(err) }));
      }
    }
    if (added.length) setInfo(t("Added {files}.", { files: added.join(", ") }));
    if (failed.length) setError(failed.join("\n"));
  };

  const onPickFile = (e) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    addFiles(files);
  };

  // Dragging .js files over the tab (desktop): the counter ignores leaving into a child element.
  const dropHandlers = {
    onDragEnter: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current += 1;
      setDragging(true);
    },
    onDragOver: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); // allows the drop (and keeps the window from opening the file)
      e.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (e) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (!dragDepth.current) setDragging(false);
    },
    onDrop: (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      addFiles(Array.from(e.dataTransfer.files ?? []));
    },
  };

  const onRemove = async (entry) => {
    const remove = await ask({
      title: t("Delete {name}?", { name: entry.name }),
      message: t("Its file, {file}, is deleted. This can't be undone.", { file: entry.file }),
      confirmLabel: t("Delete"),
      danger: true,
    });
    if (!remove) return;
    try {
      await removeAddon(entry);
      setInfo(t("{name} was deleted.", { name: entry.name }));
    } catch (err) {
      setError(err?.message ?? String(err));
    }
  };

  const onShowUpdate = (entry) => {
    setCatalogQuery(entry.name);
    setTab("catalog");
  };

  const updates = useMemo(
    () => findUpdates(registry.plugins, catalog.status === "ready" ? catalog.plugins : []),
    [registry, catalog]
  );

  if (!available) return <div className="plugins-tab">{t("Plugins are only available in the desktop app.")}</div>;

  const isEnabled = (entry) => isEntryEnabled(entry, room, savedFor(entry));
  const all = [...registry.plugins, ...registry.libraries];
  const counts = countByFilter(all, isEnabled);
  const shown = filterInstalled(all, { query, filter, sort }, isEnabled);
  const shownPlugins = shown.filter((e) => e.kind === "plugin");
  const shownLibraries = shown.filter((e) => e.kind === "library");
  const stopGameKeys = (e) => e.stopPropagation(); // typing here must not move or pause the game

  const renderList = (entries) =>
    entries.map((entry) => (
      <AddonRow
        key={`${entry.kind}:${entry.file}`}
        entry={entry}
        room={room}
        saved={savedFor(entry)}
        update={entry.kind === "plugin" ? updates.get(entry.name) : null}
        inFolder={inFolder}
        onToggle={onToggle}
        onVariable={onVariable}
        onResetVariables={onResetVariables}
        onRemove={onRemove}
        onPublish={onPublish}
        onReload={reload}
        onShowUpdate={onShowUpdate}
        refresh={refresh}
      />
    ));

  const installedList = () => {
    if (!all.length) {
      if (loading) return <div className="plugins-empty"><p>{t("Loading...")}</p></div>;
      return (
        <div className="plugins-empty">
          <p>
            {inFolder
              ? t("No plugins yet. Add a .js file (or drop it here), put it in the plugins folder, or install one from the catalog.")
              : t("No plugins yet. Add a .js file or install one from the catalog.")}
          </p>
          <button type="button" onClick={() => setTab("catalog")}>{t("Explore the catalog")}</button>
        </div>
      );
    }
    if (!shown.length) {
      return (
        <div className="plugins-empty">
          <p>{t("No plugins match the search or filter.")}</p>
          <button type="button" onClick={() => { setQuery(""); setFilter("all"); }}>{t("Show all")}</button>
        </div>
      );
    }
    return (
      <>
        {shownPlugins.length > 0 && shownLibraries.length > 0 && <h3>{t("Plugins")}</h3>}
        {renderList(shownPlugins)}
        {shownLibraries.length > 0 && (
          <>
            <h3>{t("Libraries")}</h3>
            {renderList(shownLibraries)}
          </>
        )}
      </>
    );
  };

  return (
    <div className={`plugins-tab${dragging ? " dragging" : ""}`} onKeyDown={stopGameKeys} {...dropHandlers}>
      <div className="plugins-head">
        <div className="tabs plugins-subtabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "installed"} className={tab === "installed" ? "selected" : ""} onClick={() => setTab("installed")}>
            {t("Installed ({count})", { count: all.length })}
          </button>
          <button type="button" role="tab" aria-selected={tab === "catalog"} className={tab === "catalog" ? "selected" : ""} onClick={() => setTab("catalog")}>
            {catalog.status === "ready" ? t("Catalog ({count})", { count: catalog.plugins.length }) : t("Catalog")}
          </button>
        </div>
        {tab === "installed" ? (
          <>
            <div className="plugins-toolbar">
              <input
                type="search"
                className="plugins-search"
                value={query}
                placeholder={t("Search plugins...")}
                aria-label={t("Search plugins...")}
                spellCheck={false}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select value={filter} onChange={(e) => setFilter(e.target.value)} title={t("Show")} aria-label={t("Show")}>
                <option value="all">{t("All ({count})", { count: counts.all })}</option>
                <option value="enabled">{t("Enabled ({count})", { count: counts.enabled })}</option>
                <option value="disabled">{t("Disabled ({count})", { count: counts.disabled })}</option>
                <option value="libraries">{t("Libraries ({count})", { count: counts.libraries })}</option>
                <option value="errors">{t("With errors ({count})", { count: counts.errors })}</option>
              </select>
              <select value={sort} onChange={(e) => setSort(e.target.value)} title={t("Sort by")} aria-label={t("Sort by")}>
                <option value="name">{t("Name")}</option>
                <option value="enabled">{t("Enabled first")}</option>
              </select>
            </div>
            <div className="plugins-actions">
              <button type="button" title={inFolder ? t("You can also drop .js files on this tab") : undefined} onClick={() => fileInputRef.current?.click()}>
                <i className="icon-plus" />{t("Add file")}
              </button>
              {inFolder && (
                <>
                  <button type="button" onClick={openAddonsFolder}>{t("Open folder")}</button>
                  <button type="button" onClick={reload} disabled={loading}><i className="icon-cw" />{loading ? t("Loading...") : t("Reload")}</button>
                </>
              )}
            </div>
          </>
        ) : (
          <div className="plugins-toolbar">
            <input
              type="search"
              className="plugins-search"
              value={catalogQuery}
              placeholder={t("Search the catalog...")}
              aria-label={t("Search the catalog...")}
              spellCheck={false}
              onChange={(e) => setCatalogQuery(e.target.value)}
            />
            <button type="button" onClick={loadCatalog} disabled={catalog.status === "loading"}>
              <i className="icon-cw" />{t("Refresh")}
            </button>
          </div>
        )}
        {dragging && <div className="plugins-drop-hint"><i className="icon-plus" />{t("Drop .js files to add them")}</div>}
      </div>
      <input ref={fileInputRef} type="file" multiple accept=".js,text/javascript,application/javascript" hidden onChange={onPickFile} />
      <div className="plugins-warning">
        {inFolder
          ? t("Plugins run with full access to your computer. Only add files you trust.")
          : t("Plugins run with full access to the app. Only add files you trust.")}
        {room
          ? " " + (inFolder
            ? t("Changes apply to this room right away; reloaded files apply from the next room.")
            : t("Changes apply to this room right away; added files apply from the next room."))
          : ""}
      </div>
      {error && (
        <div className="plugins-notice error" role="alert">
          <span>{error}</span>
          <button type="button" className="plugins-notice-close" title={t("Close")} aria-label={t("Close")} onClick={() => setError(null)}>
            <i className="icon-cancel" />
          </button>
        </div>
      )}
      {info && (
        <div className="plugins-notice" role="status">
          <span>{info}</span>
          <button type="button" className="plugins-notice-close" title={t("Close")} aria-label={t("Close")} onClick={() => setInfo(null)}>
            <i className="icon-cancel" />
          </button>
        </div>
      )}
      {askUser && (
        <form className="plugins-github-user" onSubmit={onGithubUser}>
          <span className="addon-meta">
            {t("To publish {name}, write your GitHub user: the plugin is proposed from your fork of the catalog.", { name: askUser.name })}
          </span>
          <input value={userDraft} onChange={(e) => setUserDraft(e.target.value)} placeholder={t("GitHub user")} autoFocus spellCheck={false} />
          <button type="submit">{t("Continue")}</button>
          <button type="button" onClick={() => setAskUser(null)}>{t("Cancel")}</button>
        </form>
      )}
      {publishedAs && !askUser && (
        <div className="addon-meta">
          {t("GitHub user: {user}", { user: publishedAs })}{" "}
          <button
            type="button"
            className="addon-link"
            onClick={() => {
              setPlayerField("githubUser", "");
              setPublishedAs(null);
              setInfo(null);
            }}
          >
            {t("Change")}
          </button>
        </div>
      )}
      {tab === "installed" ? installedList() : (
        <PluginCatalog
          catalog={catalog}
          query={catalogQuery}
          installed={registry.plugins}
          ask={ask}
          onRetry={loadCatalog}
          onError={setError}
          onInstalled={(entry) => setInfo(t("{name} was installed. Enable it in the Installed tab.", { name: entry.name }))}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title={confirm.title}
          message={confirm.message}
          onDismiss={() => answer(false)}
          buttons={[
            { label: confirm.confirmLabel, onClick: () => answer(true), className: confirm.danger ? "confirm-danger" : "confirm-primary" },
            { label: t("Cancel"), onClick: () => answer(false) },
          ]}
        />
      )}
    </div>
  );
}
