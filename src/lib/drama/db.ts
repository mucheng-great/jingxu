import { sanitizeProjects, sanitizeStudio } from "./model.ts";
import { DEFAULT_STUDIO, type Project, type Studio } from "./types.ts";

const DB_NAME = "jingxu";
const STORE = "desk";

function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function loadDesk(): Promise<{ projects: Project[]; studio: Studio }> {
  const db = await open();
  const record = await new Promise<unknown>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).get("desk");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  db.close();
  if (!record || typeof record !== "object") return { projects: [], studio: { ...DEFAULT_STUDIO, ledger: [] } };
  const saved = record as { projects?: unknown; studio?: unknown };
  return { projects: sanitizeProjects(saved.projects), studio: sanitizeStudio(saved.studio) };
}

export async function saveDesk(desk: { projects: Project[]; studio: Studio }) {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(desk, "desk");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
