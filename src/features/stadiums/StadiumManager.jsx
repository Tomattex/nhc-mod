import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Popup from "../../components/Popup.jsx";
import InputDialog from "../../components/InputDialog.jsx";
import ConfirmDialog from "../../components/ConfirmDialog.jsx";
import { downloadFile } from "../../utils/downloadFile.js";
import { wantsTouchControls } from "../../platform/index.js";
import { searchStadiums, sortStadiums } from "./stadiumStore.js";
import { exportFileName, getDefaultStadiums, getStadiumStore, parseHbs } from "./stadiumLibrary.js";
import { stadiumSummary } from "./stadiumPreview.js";
import StadiumPreview from "./StadiumPreview.jsx";
import { t, useT } from "../../i18n/index.js";
import "../../assets/css/stadiumManager.css";

// The section, search and order stay as the player left them while the app runs.
const view = { section: "default", search: "", sort: "name" };

const hasFiles = (e) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

function formatDate(time) {
  try {
    return new Date(time).toLocaleDateString();
  } catch {
    return "";
  }
}

// The node-haxball Stadium of a list item (a default one, or a saved one read from its .hbs),
// or null when it can't be read.
function stadiumOf(item) {
  if (!item) return null;
  if (item.kind === "default") return item.stadium;
  try {
    return parseHbs(item.hbs);
  } catch {
    return null;
  }
}

function Preview({ item, stadium }) {
  useT();
  if (!item) return <div className="stadium-preview-empty">{t("Select a stadium to see it here.")}</div>;
  const info = stadium ? stadiumSummary(stadium) : null;
  return (
    <>
      <StadiumPreview stadium={stadium} />
      <div className="stadium-info">
        <div className={`stadium-info-name${item.kind === "saved" ? " custom" : ""}`} title={item.name}>{item.name}</div>
        {info ? (
          <>
            <div>{t("Size: {width} × {height}", { width: info.width, height: info.height })}</div>
            <div>{t("Goals: {goals} · Discs: {discs}", { goals: info.goals, discs: info.discs })}</div>
          </>
        ) : (
          <div className="stadium-error">
            {item.hbs == null
              ? t("Saved by an older version in a form that can't be read. You can delete it.")
              : t("This stadium can't be read.")}
          </div>
        )}
        {item.kind === "default" ? (
          <div className="stadium-meta">{t("Default stadium")}</div>
        ) : (
          <>
            {item.fileName && <div className="stadium-meta" title={item.fileName}>{item.fileName}</div>}
            {item.addedAt != null && <div className="stadium-meta">{t("Saved on {date}", { date: formatDate(item.addedAt) })}</div>}
            {item.lastUsedAt != null && <div className="stadium-meta">{t("Last picked on {date}", { date: formatDate(item.lastUsedAt) })}</div>}
          </>
        )}
      </div>
    </>
  );
}

// The stadium list: HaxBall's default stadiums, the saved ones and the favorite saved ones.
// In a room it picks the room's stadium (admins) and saves it; without a room it only manages the
// saved stadiums.
export default function StadiumManager({ room = null, onClose }) {
  useT();
  const store = getStadiumStore();
  const [section, setSectionState] = useState(view.section);
  const [search, setSearchState] = useState(view.search);
  const [sort, setSortState] = useState(view.sort);
  const [records, setRecords] = useState(null); // null until read
  const [loadError, setLoadError] = useState(null);
  const [selectedKey, setSelectedKey] = useState(null);
  const [status, setStatus] = useState(null); // { text, error }
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const listRef = useRef(null);
  const [autoFocus] = useState(() => !wantsTouchControls()); // no on-screen keyboard popping up

  const setSection = (next) => {
    view.section = next;
    setSectionState(next);
  };
  const setSearch = (next) => {
    view.search = next;
    setSearchState(next);
  };
  const setSort = (next) => {
    view.sort = next;
    setSortState(next);
  };

  const refresh = useCallback(
    () => store.list()
      .then((list) => {
        setRecords(list);
        setLoadError(null);
      })
      .catch((e) => {
        console.error("Could not read the saved stadiums", e);
        setLoadError(e?.message ?? String(e));
        setRecords([]);
      }),
    [store]
  );
  useEffect(() => {
    refresh();
  }, [refresh]);

  const defaults = useMemo(
    () => getDefaultStadiums().map((stadium, index) => ({ key: `d${index}`, kind: "default", name: stadium.name, stadium })),
    []
  );
  const saved = useMemo(
    () => (records ?? []).map((record) => ({ ...record, key: `s${record.id}`, kind: "saved" })),
    [records]
  );
  const favorites = useMemo(() => saved.filter((item) => item.favorite), [saved]);
  const items = useMemo(() => {
    if (section === "default") return searchStadiums(defaults, search); // in HaxBall's order
    return sortStadiums(searchStadiums(section === "saved" ? saved : favorites, search), sort);
  }, [section, search, sort, defaults, saved, favorites]);

  const selected = items.find((item) => item.key === selectedKey) ?? null;
  const selectedStadium = useMemo(() => stadiumOf(selected), [selected]);

  // Keeps the selected row in sight while moving with the keyboard.
  useEffect(() => {
    listRef.current?.querySelector(".elem.selected")?.scrollIntoView?.({ block: "nearest" });
  }, [selectedKey, section]);

  const isAdmin = !!room?.currentPlayer?.isAdmin;
  const gameRunning = !!room?.gameState;
  const canPick = !!room && isAdmin && !gameRunning;
  const pickHint = !room ? null
    : !isAdmin ? t("Only admins can change the stadium.")
    : gameRunning ? t("Stop the game to change the stadium.")
    : null;
  const roomStadium = room?.stadium ?? null;

  const showSaved = (record) => {
    setSection("saved");
    setSearch("");
    setSelectedKey(`s${record.id}`);
  };

  const pick = (item = selected) => {
    if (!item || !canPick) return;
    const stadium = item === selected ? selectedStadium : stadiumOf(item);
    if (!stadium) {
      setStatus({ error: true, text: t("\"{name}\" can't be read, so it can't be picked.", { name: item.name }) });
      return;
    }
    try {
      // A saved stadium is read again: the room keeps (and may change) the object it gets.
      room.setCurrentStadium(item.kind === "saved" ? parseHbs(item.hbs) : stadium);
    } catch (e) {
      console.error("Could not change the stadium", e);
      setStatus({ error: true, text: t("Could not change the stadium.") });
      return;
    }
    if (item.kind === "saved") store.markUsed(item.id).catch((e) => console.warn("Could not save when the stadium was used", e));
    onClose?.();
  };

  const saveCurrent = async () => {
    if (!roomStadium) return;
    if (!roomStadium.isCustom) {
      setStatus({ error: true, text: t("Can't store default stadium.") });
      return;
    }
    setBusy(true);
    try {
      const { record, duplicate } = await store.saveStadium(roomStadium);
      await refresh();
      showSaved(record);
      setStatus({ text: duplicate ? t("Already saved as \"{name}\".", { name: record.name }) : t("Saved \"{name}\".", { name: record.name }) });
    } catch (e) {
      console.error("Could not save the stadium", e);
      setStatus({ error: true, text: t("Error occurred while storing stadium.") });
    } finally {
      setBusy(false);
    }
  };

  // .hbs (or .json/.json5) files from the Import button or dropped on the window: each is saved,
  // unless it is saved already; files that are not stadiums are listed.
  const importFiles = async (files) => {
    if (!files.length) return;
    setBusy(true);
    setStatus(null);
    const added = [];
    const duplicates = [];
    const failed = [];
    let last = null;
    for (const file of files) {
      try {
        const { record, duplicate } = await store.saveText(await file.text(), { fileName: file.name });
        (duplicate ? duplicates : added).push(record.name);
        last = record;
      } catch (e) {
        console.warn(`Could not import ${file.name}`, e);
        failed.push(file.name);
      }
    }
    await refresh();
    setBusy(false);
    if (last) showSaved(last);
    const lines = [];
    if (added.length === 1) lines.push(t("Imported \"{name}\".", { name: added[0] }));
    else if (added.length) lines.push(t("Imported {count} stadiums.", { count: added.length }));
    if (duplicates.length) lines.push(t("Already saved: {names}", { names: duplicates.join(", ") }));
    if (failed.length) lines.push(t("Not valid stadium files: {files}", { files: failed.join(", ") }));
    setStatus({ text: lines.join("\n"), error: !last });
    listRef.current?.focus();
  };

  const onPickFiles = (e) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    importFiles(files);
  };

  const toggleFavorite = async (item) => {
    const favorite = !item.favorite;
    setRecords((list) => list?.map((r) => (r.id === item.id ? { ...r, favorite } : r)) ?? list);
    try {
      await store.setFavorite(item.id, favorite);
    } catch (e) {
      console.error("Could not save the favorite", e);
      setStatus({ error: true, text: t("Could not save the change.") });
      refresh();
    }
  };

  const rename = async (item, name) => {
    setRenaming(null);
    if (!name?.trim() || name.trim() === item.name) return;
    try {
      const record = await store.rename(item.id, name);
      await refresh();
      setSelectedKey(`s${record.id}`);
      setStatus({ text: t("Renamed to \"{name}\".", { name: record.name }) });
    } catch (e) {
      console.error("Could not rename the stadium", e);
      setStatus({ error: true, text: t("Could not save the change.") });
    }
  };

  const remove = async (item) => {
    setDeleting(null);
    const index = items.findIndex((i) => i.key === item.key);
    const next = items[index + 1] ?? items[index - 1] ?? null;
    try {
      await store.remove(item.id);
      await refresh();
      setSelectedKey(next?.key ?? null);
      setStatus({ text: t("Deleted \"{name}\".", { name: item.name }) });
    } catch (e) {
      console.error("Could not delete the stadium", e);
      setStatus({ error: true, text: t("Could not save the change.") });
    }
    listRef.current?.focus();
  };

  const exportItem = (item) => {
    try {
      const text = item.kind === "default" ? window.API.Utils.exportStadium(item.stadium) : item.hbs;
      if (typeof text !== "string") throw new Error("Nothing to export");
      downloadFile(exportFileName(item.name), "text/plain", text);
    } catch (e) {
      console.error("Could not export the stadium", e);
      setStatus({ error: true, text: t("Could not export \"{name}\".", { name: item.name }) });
    }
  };

  const move = (delta) => {
    if (!items.length) return;
    const index = items.findIndex((item) => item.key === selectedKey);
    const next = index < 0 ? (delta > 0 ? 0 : items.length - 1) : Math.min(items.length - 1, Math.max(0, index + delta));
    setSelectedKey(items[next].key);
  };

  // Keys of the list (and of the search box, for the arrows and Enter).
  const onNavigationKey = (e, fromSearch = false) => {
    switch (e.key) {
      case "ArrowDown": move(1); break;
      case "ArrowUp": move(-1); break;
      case "PageDown": move(10); break;
      case "PageUp": move(-10); break;
      case "Home": if (fromSearch || !items.length) return; setSelectedKey(items[0].key); break;
      case "End": if (fromSearch || !items.length) return; setSelectedKey(items[items.length - 1].key); break;
      case "Enter": pick(selected ?? (fromSearch ? items[0] : null)); break;
      case "Delete": if (fromSearch || selected?.kind !== "saved") return; setDeleting(selected); break;
      case "F2": if (selected?.kind !== "saved") return; setRenaming(selected); break;
      case " ": if (fromSearch || selected?.kind !== "saved") return; toggleFavorite(selected); break;
      default: return;
    }
    e.preventDefault();
  };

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
      importFiles(Array.from(e.dataTransfer.files ?? []));
    },
  };

  const sections = [
    ["default", t("Default ({count})", { count: defaults.length })],
    ["saved", records ? t("Saved ({count})", { count: saved.length }) : t("Saved")],
    ["favorites", records ? t("Favorites ({count})", { count: favorites.length }) : t("Favorites")],
  ];

  let empty = null;
  if (!items.length) {
    if (section !== "default" && !records) empty = t("Loading...");
    else if (section !== "default" && loadError) empty = t("Could not read your saved stadiums: {error}", { error: loadError });
    else if (search.trim()) empty = t("No stadiums match the search.");
    else if (section === "saved") empty = t("No saved stadiums yet. Import .hbs files, or save the room's stadium.");
    else if (section === "favorites") empty = t("No favorites yet. Mark saved stadiums with the star.");
  }

  const selectedSaved = selected?.kind === "saved" ? selected : null;

  return (
    // Keys typed here (search, rename) must not reach the game: it would move, pause or open the chat.
    <div className="stadium-manager-root" onKeyDown={(e) => e.stopPropagation()}>
      <div className={`dialog pick-stadium-view stadium-manager${dragging ? " dragging" : ""}`} {...dropHandlers}>
        <h1>{room ? t("Pick a stadium") : t("Stadiums")}</h1>
        <div className="stadium-toolbar">
          <div className="stadium-tabs" role="tablist">
            {sections.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={section === id}
                className={section === id ? "selected" : ""}
                onClick={() => setSection(id)}
              >
                {id === "favorites" && <i className="icon-star" />}
                {label}
              </button>
            ))}
          </div>
          <input
            type="search"
            className="stadium-search"
            value={search}
            placeholder={t("Search stadium...")}
            aria-label={t("Search stadium...")}
            spellCheck={false}
            autoFocus={autoFocus}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => onNavigationKey(e, true)}
          />
          {section !== "default" && (
            <select value={sort} onChange={(e) => setSort(e.target.value)} title={t("Sort by")} aria-label={t("Sort by")}>
              <option value="name">{t("Name")}</option>
              <option value="recent">{t("Last picked")}</option>
              <option value="added">{t("Last saved")}</option>
            </select>
          )}
        </div>
        <div className="splitter">
          <div
            ref={listRef}
            className="list thin-scrollbar"
            role="listbox"
            tabIndex={0}
            aria-label={t("Stadiums")}
            aria-activedescendant={selected ? `stadium-${selected.key}` : undefined}
            onKeyDown={(e) => onNavigationKey(e)}
          >
            {items.map((item) => (
              <div
                key={item.key}
                id={`stadium-${item.key}`}
                role="option"
                aria-selected={item.key === selectedKey}
                className={`elem${item.kind === "saved" ? " custom" : ""}${item.key === selectedKey ? " selected" : ""}${item.kind === "saved" && item.hbs == null ? " unreadable" : ""}`}
                title={item.fileName ?? undefined}
                onClick={() => setSelectedKey(item.key)}
                onDoubleClick={() => {
                  setSelectedKey(item.key);
                  pick(item);
                }}
              >
                {item.kind === "saved" && (
                  <button
                    type="button"
                    tabIndex={-1}
                    className={`stadium-star${item.favorite ? " on" : ""}`}
                    aria-pressed={item.favorite}
                    title={item.favorite ? t("Remove from favorites") : t("Add to favorites")}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavorite(item);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    <i className={item.favorite ? "icon-star" : "icon-star-empty"} />
                  </button>
                )}
                <span className="stadium-name">{item.name}</span>
              </div>
            ))}
            {empty && <div className="stadium-empty">{empty}</div>}
          </div>
          <div className="stadium-preview">
            <Preview item={selected} stadium={selectedStadium} />
            {pickHint && <div className="stadium-hint">{pickHint}</div>}
          </div>
          <div className="buttons">
            {room && (
              <button
                type="button"
                data-hook="pick"
                onClick={() => pick()}
                disabled={!selected || !canPick}
                title={pickHint ?? t("Double-click or Enter also pick it")}
              >
                {t("Pick")}
              </button>
            )}
            {room && (
              <button
                type="button"
                onClick={saveCurrent}
                disabled={busy || !roomStadium?.isCustom}
                title={roomStadium?.isCustom ? t("Adds the room's stadium to your saved stadiums") : t("The room's stadium is a default one")}
              >
                {t("Save current")}
              </button>
            )}
            <div className="file-btn" title={t("Saves .hbs files in your stadiums. You can also drop them here.")}>
              <label htmlFor="stadium-import">{t("Import")}</label>
              <input id="stadium-import" type="file" multiple accept=".hbs,.json,.json5" data-hook="file" disabled={busy} onChange={onPickFiles} />
            </div>
            <button type="button" onClick={() => setRenaming(selectedSaved)} disabled={!selectedSaved}>{t("Rename")}</button>
            <button type="button" data-hook="export" onClick={() => exportItem(selected)} disabled={!selected || (selectedSaved && selectedSaved.hbs == null)}>
              {t("Export")}
            </button>
            <button type="button" data-hook="delete" className="confirm-danger" onClick={() => setDeleting(selectedSaved)} disabled={!selectedSaved}>
              {t("Delete")}
            </button>
            <div className="spacer"></div>
            <button type="button" data-hook="cancel" onClick={() => onClose?.()}>{room ? t("Cancel") : t("Close")}</button>
          </div>
        </div>
        {status?.text && <div className={`stadium-status${status.error ? " error" : ""}`} role="status">{status.text}</div>}
        {deleting && (
          <ConfirmDialog
            title={t("Delete {name}?", { name: deleting.name })}
            message={t("It is removed from your saved stadiums. Export it first to keep a copy.")}
            onDismiss={() => setDeleting(null)}
            buttons={[
              { label: t("Delete"), onClick: () => remove(deleting), className: "confirm-danger" },
              { label: t("Cancel"), onClick: () => setDeleting(null) },
            ]}
          />
        )}
      </div>
      <Popup
        PopupComponent={renaming ? InputDialog : null}
        closePopup={() => setRenaming(null)}
        popupComponentProps={{
          title: t("Rename stadium"),
          initialValue: renaming?.name ?? "",
          placeholder: t("Name"),
          submitText: t("Rename"),
          onSubmit: (name) => rename(renaming, name),
          onCancel: () => setRenaming(null),
        }}
      />
    </div>
  );
}
