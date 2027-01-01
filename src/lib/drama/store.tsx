import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { CAPS, balance, type ChargeKind } from "./account";
import { loadDesk, saveDesk } from "./db";
import { parseBoard } from "./import-board";
import { bookUsage, readAccount } from "./ledger";
import {
  acceptShotGeneration,
  addCharacter,
  addLine,
  addProp,
  addScene,
  addShot,
  commitImport,
  createProject,
  deleteProject,
  moveShot,
  patchCharacter,
  patchLine,
  patchMeta,
  patchProp,
  patchScene,
  patchShot,
  removeCharacter,
  removeLine,
  removeProp,
  removeScene,
  removeShot,
  setBridge,
  setQc,
  type CharacterPatch,
  type ShotPatch,
} from "./model";
import { DEFAULT_STUDIO, type LedgerEntry, type Line, type Project, type QcStatus, type Studio } from "./types";

type AccountSnap = {
  ready: boolean;
  error: string;
  entries: Omit<LedgerEntry, "ref">[];
  used: Record<ChargeKind, number>;
  left: Record<ChargeKind, number>;
  caps: { shot: number; exportSec: number; image: number; videoSec: number; voice: number };
};

function freshAccount(): AccountSnap {
  return { ready: false, error: "", entries: [], ...balance([]) };
}

function blockedAccount(error: string): AccountSnap {
  return {
    ready: true,
    error,
    entries: [],
    used: { export: 0, image: 0, video: 0, voice: 0 },
    left: { export: 0, image: 0, video: 0, voice: 0 },
    caps: { shot: CAPS.shot, exportSec: CAPS.exportSec, image: CAPS.image, videoSec: CAPS.videoSec, voice: CAPS.voice },
  };
}

type DeskState = { ready: boolean; booted: boolean; projects: Project[]; studio: Studio; storageError: string; account: AccountSnap };

type DeskApi = DeskState & {
  create: (input: { title: string; logline?: string; hook?: string }) => { ok: true; id: string } | { ok: false; message: string };
  removeProject: (id: string) => void;
  updateMeta: (id: string, patch: Partial<Pick<Project, "title" | "coverTitle" | "logline" | "hook">>) => string;
  addShot: (id: string) => { ok: true; shotId: string } | { ok: false; message: string };
  updateShot: (projectId: string, shotId: string, patch: ShotPatch) => string;
  bridgeShot: (projectId: string, shotId: string, bridge: boolean, propId: string | null) => string;
  deleteShot: (projectId: string, shotId: string) => string;
  moveShot: (projectId: string, shotId: string, direction: -1 | 1) => string;
  addLine: (projectId: string, shotId: string) => string;
  updateLine: (projectId: string, shotId: string, lineId: string, patch: Partial<Omit<Line, "id">>) => string;
  deleteLine: (projectId: string, shotId: string, lineId: string) => string;
  setQc: (projectId: string, shotId: string, status: QcStatus, note: string) => string;
  addCharacter: (projectId: string, name: string) => string;
  updateCharacter: (projectId: string, characterId: string, patch: CharacterPatch) => string;
  deleteCharacter: (projectId: string, characterId: string) => string;
  addProp: (projectId: string, name: string) => string;
  updateProp: (projectId: string, propId: string, patch: Parameters<typeof patchProp>[3]) => string;
  deleteProp: (projectId: string, propId: string) => string;
  addScene: (projectId: string, name: string, note?: string) => { ok: true; sceneId: string } | { ok: false; message: string };
  updateScene: (projectId: string, sceneId: string, patch: Parameters<typeof patchScene>[3]) => string;
  deleteScene: (projectId: string, sceneId: string) => string;
  importBoard: (args: { projectId: string | null; title: string; logline: string; text: string; mode: "append" | "replace" }) =>
    | { ok: true; projectId: string; notice: string }
    | { ok: false; message: string };
  reloadAccount: () => Promise<void>;
  book: (input: { kind: ChargeKind; amount: number; projectId: string; title: string; detail: string; ref: string }) => Promise<string>;
  acceptGeneration: (
    projectId: string,
    shotId: string,
    input: { kind: "image" | "video"; model: string; carried: string[]; missing: string[]; dataUrl: string; note: string },
  ) => string;
};

const DeskContext = createContext<DeskApi | null>(null);

export function DramaProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DeskState>({ ready: true, booted: false, projects: [], studio: { ...DEFAULT_STUDIO, ledger: [] }, storageError: "", account: freshAccount() });
  const ref = useRef(state);
  ref.current = state;
  const timer = useRef(0);
  const dirty = useRef(false);

  function commit(next: DeskState) {
    dirty.current = true;
    const saved = { ...next, ready: true, booted: true };
    ref.current = saved;
    setState(saved);
    if (!next.ready) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void saveDesk({ projects: ref.current.projects, studio: ref.current.studio }).catch(() => {
        setState((prev) => ({ ...prev, storageError: "片库存不下，形象或录音可能太大。" }));
      });
    }, 250);
  }

  useEffect(() => {
    let cancel = false;
    void loadDesk()
      .then((desk) => {
        if (cancel || dirty.current) return;
        const next = { ready: true, booted: true, projects: desk.projects, studio: desk.studio, storageError: "", account: ref.current.account };
        ref.current = next;
        setState(next);
      })
      .catch(() => {
        if (cancel || dirty.current) return;
        const next = { ready: true, booted: true, projects: [], studio: { ...DEFAULT_STUDIO, ledger: [] }, storageError: "片库打不开，先从空片库开始。不会自动建草稿。", account: ref.current.account };
        ref.current = next;
        setState(next);
      });
    const flush = () => {
      if (!ref.current.booted) return;
      void saveDesk({ projects: ref.current.projects, studio: ref.current.studio }).catch(() => undefined);
    };
    window.addEventListener("pagehide", flush);
    return () => {
      cancel = true;
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  async function reloadAccount() {
    try {
      const result = await readAccount();
      if (!result.ok) {
        const account = blockedAccount(result.error);
        const next = { ...ref.current, account };
        ref.current = next;
        setState(next);
        return;
      }
      const account: AccountSnap = { ready: true, error: "", entries: result.entries, used: result.used, left: result.left, caps: result.caps };
      const next = {
        ...ref.current,
        account,
        studio: { ...ref.current.studio, shotCap: CAPS.shot, exportCapSec: CAPS.exportSec, exportUsedSec: result.used.export },
      };
      ref.current = next;
      setState(next);
    } catch {
      const account = blockedAccount("消耗账读不到。生成和导出先停着，避免没记账。");
      const next = { ...ref.current, account };
      ref.current = next;
      setState(next);
    }
  }

  useEffect(() => {
    void reloadAccount();
  }, []);

  const api: DeskApi = {
    ...state,
    create(input) {
      const result = createProject(input);
      if (!result.ok) return result;
      commit({ ...ref.current, projects: [result.value, ...ref.current.projects] });
      return { ok: true, id: result.value.id };
    },
    removeProject(id) {
      commit({ ...ref.current, projects: deleteProject(ref.current.projects, id) });
    },
    updateMeta(id, patch) {
      const result = patchMeta(ref.current.projects, id, patch);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    addShot(id) {
      const result = addShot(ref.current.projects, ref.current.studio, id);
      if (!result.ok) return result;
      commit({ ...ref.current, projects: result.value.projects });
      return { ok: true, shotId: result.value.shotId };
    },
    updateShot(projectId, shotId, patch) {
      const result = patchShot(ref.current.projects, projectId, shotId, patch);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    bridgeShot(projectId, shotId, bridge, propId) {
      const result = setBridge(ref.current.projects, projectId, shotId, bridge, propId);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    deleteShot(projectId, shotId) {
      const result = removeShot(ref.current.projects, projectId, shotId);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    moveShot(projectId, shotId, direction) {
      const result = moveShot(ref.current.projects, projectId, shotId, direction);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    addLine(projectId, shotId) {
      const result = addLine(ref.current.projects, projectId, shotId);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value.projects });
      return "";
    },
    updateLine(projectId, shotId, lineId, patch) {
      const result = patchLine(ref.current.projects, projectId, shotId, lineId, patch);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    deleteLine(projectId, shotId, lineId) {
      const result = removeLine(ref.current.projects, projectId, shotId, lineId);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    setQc(projectId, shotId, status, note) {
      const result = setQc(ref.current.projects, projectId, shotId, status, note);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    addCharacter(projectId, name) {
      const result = addCharacter(ref.current.projects, projectId, name);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    updateCharacter(projectId, characterId, patch) {
      const result = patchCharacter(ref.current.projects, projectId, characterId, patch);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    deleteCharacter(projectId, characterId) {
      const result = removeCharacter(ref.current.projects, projectId, characterId);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    addProp(projectId, name) {
      const result = addProp(ref.current.projects, projectId, name);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    updateProp(projectId, propId, patch) {
      const result = patchProp(ref.current.projects, projectId, propId, patch);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    deleteProp(projectId, propId) {
      const result = removeProp(ref.current.projects, projectId, propId);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    addScene(projectId, name, note) {
      const result = addScene(ref.current.projects, projectId, name, note);
      if (!result.ok) return result;
      commit({ ...ref.current, projects: result.value.projects });
      return { ok: true, sceneId: result.value.sceneId };
    },
    updateScene(projectId, sceneId, patch) {
      const result = patchScene(ref.current.projects, projectId, sceneId, patch);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    deleteScene(projectId, sceneId) {
      const result = removeScene(ref.current.projects, projectId, sceneId);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
    importBoard(args) {
      const parsed = parseBoard(args.text);
      if (!parsed.ok) return parsed;
      const result = commitImport({
        projects: ref.current.projects,
        studio: ref.current.studio,
        projectId: args.projectId,
        title: args.title,
        logline: args.logline,
        plan: parsed.plan,
        mode: args.mode,
        warnings: parsed.warnings,
      });
      if (!result.ok) return result;
      commit({ ...ref.current, projects: result.value.projects });
      return { ok: true, projectId: result.value.projectId, notice: result.value.notice };
    },
    reloadAccount,
    async book(input) {
      try {
        const result = await bookUsage({ data: input });
        await reloadAccount();
        return result.ok ? "" : result.error;
      } catch {
        return "账没有记上，这次不算完成。";
      }
    },
    acceptGeneration(projectId, shotId, input) {
      const result = acceptShotGeneration(ref.current.projects, projectId, shotId, input);
      if (!result.ok) return result.message;
      commit({ ...ref.current, projects: result.value });
      return "";
    },
  };

  return <DeskContext.Provider value={api}>{children}</DeskContext.Provider>;
}

export function useDesk() {
  const desk = useContext(DeskContext);
  if (!desk) throw new Error("片库还没准备好");
  return desk;
}
