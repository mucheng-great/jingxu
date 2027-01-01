export type VoiceGender = "female" | "male";
export type Beat = "起" | "承" | "转" | "收";
export type QcStatus = "pending" | "passed" | "rejected";
export type AudioFrom = "mic" | "tts" | "file" | null;
export type LedgerKind = "export" | "image" | "video" | "voice" | "cover";

export type Character = {
  id: string;
  name: string;
  role: string;
  lookDataUrl: string | null;
  faceLocked: boolean;
  costume: string;
  costumeLocked: boolean;
  voice: VoiceGender;
  voiceLocked: boolean;
};

export type PropItem = {
  id: string;
  name: string;
  note: string;
  imageDataUrl: string | null;
  locked: boolean;
};

export type SceneAsset = {
  id: string;
  name: string;
  note: string;
  imageDataUrl: string | null;
  locked: boolean;
};

export type Line = {
  id: string;
  speakerId: string | null;
  text: string;
  subIn: number;
  subOut: number;
  audioDataUrl: string | null;
  audioAt: number;
  audioDuration: number;
  audioFrom: AudioFrom;
};

export type GenRecord = {
  id: string;
  at: number;
  kind: "image" | "video";
  model: string;
  carried: string[];
  missing: string[];
  note: string;
};

export type Shot = {
  id: string;
  sceneId: string | null;
  expression: string;
  motivation: string;
  action: string;
  beat: Beat;
  duration: number;
  head: string;
  tail: string;
  bridge: boolean;
  bridgePropId: string | null;
  conflict: boolean;
  conflictNote: string;
  propIds: string[];
  characterIds: string[];
  lines: Line[];
  qc: QcStatus;
  qcNote: string;
  stillDataUrl: string | null;
  clipDataUrl: string | null;
  gens: GenRecord[];
};

export type Project = {
  id: string;
  title: string;
  coverTitle: string;
  logline: string;
  hook: string;
  createdAt: number;
  updatedAt: number;
  characters: Character[];
  props: PropItem[];
  scenes: SceneAsset[];
  shots: Shot[];
};

export type LedgerEntry = {
  id: string;
  at: number;
  kind: LedgerKind;
  projectId: string;
  title: string;
  amount: number;
  unit: "秒" | "次";
  detail: string;
  ref: string;
};

export type Studio = {
  shotCap: number;
  exportCapSec: number;
  exportUsedSec: number;
  ledger: LedgerEntry[];
};

export const DEFAULT_STUDIO: Studio = {
  shotCap: 48,
  exportCapSec: 8 * 60,
  exportUsedSec: 0,
  ledger: [],
};

export const HOOK_SEC = 3;
export const COVER_SEC = 2;
