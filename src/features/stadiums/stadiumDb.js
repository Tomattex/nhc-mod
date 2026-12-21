// IndexedDB storage of the saved stadiums, as an adapter for stadiumStore.js.
// The database is "stadiums" with one object store, also "stadiums", with autoIncrement keys.
// Version 1 held bare values (.hbs strings or objects); version 2 holds records, and the upgrade
// turns every old value into a record under the same key.
import { isRecord } from "./stadiumStore.js";

export const DB_NAME = "stadiums";
export const DB_VERSION = 2;
const STORE = "stadiums";

// migrate(value) -> record, or null to leave the old values for stadiumStore.js to migrate when it
// lists them (when node-haxball, which reads .hbs, is not there).
export function openStadiumDb({ indexedDB = globalThis.indexedDB, migrate = null } = {}) {
  return new Promise((resolve, reject) => {
    if (!indexedDB) {
      reject(new Error("IndexedDB is not available"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { autoIncrement: true });
        return;
      }
      if (event.oldVersion >= 2 || !migrate) return;
      const cursorRequest = request.transaction.objectStore(STORE).openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        if (!isRecord(cursor.value)) {
          // On failure the value is left as it was (stadiumStore.js tries again when it lists the
          // stadiums), and the upgrade goes on with the others.
          try {
            const update = cursor.update(migrate(cursor.value));
            update.onerror = (e) => {
              e.preventDefault(); // keeps the error from aborting the upgrade
              console.warn("Could not migrate a saved stadium", update.error);
            };
          } catch (e) {
            console.warn("Could not migrate a saved stadium", e);
          }
        }
        cursor.continue();
      };
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open the stadiums database"));
    request.onblocked = () => console.warn("The stadiums database is open elsewhere with an older version");
  });
}

export function indexedDbAdapter(options = {}) {
  let opening = null;
  const db = () => {
    opening ??= openStadiumDb(options).then(
      (database) => {
        // Another version wants the database (or it closed): open it again next time.
        const forget = () => {
          database.close();
          opening = null;
        };
        database.onversionchange = forget;
        database.onclose = () => {
          opening = null;
        };
        return database;
      },
      (error) => {
        opening = null;
        throw error;
      }
    );
    return opening;
  };

  const read = async (run) => {
    const store = (await db()).transaction(STORE, "readonly").objectStore(STORE);
    return new Promise((resolve, reject) => run(store, resolve, reject));
  };

  // Resolves when the transaction is committed, with the request's result.
  const write = async (run) => {
    const transaction = (await db()).transaction(STORE, "readwrite");
    const request = run(transaction.objectStore(STORE));
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error ?? request.error);
      transaction.onabort = () => reject(transaction.error ?? new Error("The change to the saved stadiums was cancelled"));
    });
  };

  return {
    getAll: () => read((store, resolve, reject) => {
      const entries = [];
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          resolve(entries);
          return;
        }
        entries.push({ key: cursor.key, value: cursor.value });
        cursor.continue();
      };
      request.onerror = () => reject(request.error);
    }),
    get: (key) => read((store, resolve, reject) => {
      const request = store.get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }),
    add: (value) => write((store) => store.add(value)),
    put: (key, value) => write((store) => store.put(value, key)),
    delete: (key) => write((store) => store.delete(key)),
  };
}
