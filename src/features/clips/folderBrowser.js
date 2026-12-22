// The folders of the computer, for the clips folder picker (FolderPickerDialog.jsx). It replaces the
// system's folder dialog (<input nwdirectory>), which could crash the app (Linux/Wayland), and never
// throws: every problem comes back as an error code the dialog shows.
// node: { fs, path, os } as getNodeModules() returns them; platform: process.platform.

// Error codes: "notAbsolute" (not a full path), "notFolder" (a file), "notFound" (neither the
// folder nor any folder above it exists), "notWritable" (clips could not be saved there),
// "unreadable" (its contents can't be listed), "badName" (new folder name), "exists", "failed".
export function createFolderBrowser(node, platform = globalThis.process?.platform) {
  const { fs, path, os } = node;
  const isWindows = platform === "win32";

  const isDir = (dir) => {
    try {
      return fs.statSync(dir).isDirectory();
    } catch {
      return false;
    }
  };

  const home = () => {
    try {
      return os.homedir();
    } catch {
      return null;
    }
  };

  // The folder above `dir`, or null at the top (a drive or "/").
  const parentOf = (dir) => {
    const parent = path.dirname(dir);
    return parent && parent !== dir ? parent : null;
  };

  // How long a drive may take to answer before it is left out (a disconnected network drive can
  // keep a check waiting for many seconds).
  const DRIVE_CHECK_MS = 1500;

  return {
    // Shortcuts that exist on this computer: [{ id, path }] (ids: home, desktop, documents,
    // videos, downloads, drive, root). On Windows only the system drive: the other drives come
    // from drives(), which looks for them without holding the page.
    places() {
      const list = [];
      const add = (id, dir) => {
        if (dir && isDir(dir) && !list.some((p) => p.path === dir)) list.push({ id, path: dir });
      };
      const h = home();
      if (h) {
        add("home", h);
        add("desktop", path.join(h, "Desktop"));
        add("documents", path.join(h, "Documents"));
        add("videos", path.join(h, "Videos"));
        add("downloads", path.join(h, "Downloads"));
      }
      if (isWindows) {
        const system = globalThis.process?.env?.SystemDrive;
        add("drive", `${/^[A-Za-z]:$/.test(system ?? "") ? system.toUpperCase() : "C:"}\\`);
      } else {
        add("root", "/");
      }
      return list;
    },

    // The other drives of a Windows computer (D: to Z:), checked in the background: resolves to
    // [{ id: "drive", path }] ([] elsewhere).
    async drives() {
      if (!isWindows || !fs.promises?.stat) return [];
      const check = (dir) => new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), DRIVE_CHECK_MS);
        fs.promises.stat(dir)
          .then((stat) => resolve(stat.isDirectory() ? dir : null), () => resolve(null))
          .finally(() => clearTimeout(timer));
      });
      const drives = [];
      for (let code = 68; code <= 90; code++) drives.push(`${String.fromCharCode(code)}:\\`); // D: to Z:
      const found = await Promise.all(drives.map(check));
      return found.filter(Boolean).map((dir) => ({ id: "drive", path: dir }));
    },

    // { path, parent, folders: [{ name, path }], error } for the folder `dir` (hidden folders, the
    // ones starting with ".", are left out).
    list(dir) {
      const result = { path: dir, parent: null, folders: [], error: null };
      if (typeof dir !== "string" || !path.isAbsolute(dir)) return { ...result, error: "notAbsolute" };
      result.path = path.resolve(dir);
      result.parent = parentOf(result.path);
      let entries;
      try {
        entries = fs.readdirSync(result.path, { withFileTypes: true });
      } catch (e) {
        return { ...result, error: e?.code === "ENOENT" ? "notFound" : e?.code === "ENOTDIR" ? "notFolder" : "unreadable" };
      }
      for (const entry of entries) {
        if (entry.name.startsWith(".")) continue;
        const full = path.join(result.path, entry.name);
        let folder = false;
        try {
          folder = entry.isDirectory() || (entry.isSymbolicLink() && isDir(full));
        } catch {
          // gone or unreadable: not listed
        }
        if (folder) result.folders.push({ name: entry.name, path: full });
      }
      result.folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));
      return result;
    },

    // Whether clips can be saved in `dir`: { ok: true, path, exists } or { ok: false, error }.
    // A folder that does not exist yet is fine when the nearest existing folder above it is
    // writable (it is created with the first clip).
    check(dir) {
      const text = typeof dir === "string" ? dir.trim() : "";
      if (!text || !path.isAbsolute(text)) return { ok: false, error: "notAbsolute" };
      const full = path.resolve(text);
      let existing = full;
      while (existing && !fs.existsSync(existing)) existing = parentOf(existing);
      if (!existing) return { ok: false, error: "notFound" };
      if (!isDir(existing)) return { ok: false, error: "notFolder" };
      try {
        fs.accessSync(existing, fs.constants.W_OK);
      } catch {
        return { ok: false, error: "notWritable" };
      }
      return { ok: true, path: full, exists: existing === full };
    },

    // Makes the folder `name` inside `parent`. { ok: true, path } or { ok: false, error }.
    create(parent, name) {
      const clean = typeof name === "string" ? name.trim() : "";
      if (!clean || clean === "." || clean === ".." || /[\\/:*?"<>|]/.test(clean) || clean.length > 200)
        return { ok: false, error: "badName" };
      const full = path.join(parent, clean);
      if (fs.existsSync(full)) return { ok: false, error: "exists" };
      try {
        fs.mkdirSync(full);
        return { ok: true, path: full };
      } catch (e) {
        return { ok: false, error: e?.code === "EACCES" || e?.code === "EPERM" ? "notWritable" : "failed" };
      }
    },
  };
}
