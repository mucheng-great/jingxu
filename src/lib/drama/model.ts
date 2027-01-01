import type {
  AudioFrom,
  Beat,
  Character,
  GenRecord,
  LedgerEntry,
  LedgerKind,
  Line,
  Project,
  PropItem,
  QcStatus,
  SceneAsset,
  Shot,
  Studio,
  VoiceGender,
} from "./types.ts";
import { COVER_SEC, DEFAULT_STUDIO, HOOK_SEC } from "./types.ts";
import { CAPS } from "./account.ts";

export type Ok<T> = { ok: true; value: T };
export type Err = { ok: false; message: string };
export type Result<T> = Ok<T> | Err;

export type ImportPlan = {
  hook: string;
  characters: Character[];
  props: PropItem[];
  scenes: SceneAsset[];
  shots: Shot[];
};

export function ok<T>(value: T): Ok<T> {
  return { ok: true, value };
}

export function err(message: string): Err {
  return { ok: false, message };
}

export function uid() {
  return crypto.randomUUID();
}

export function norm(value: string) {
  return value.replace(/\s+/g, "").trim().toLowerCase();
}

export function tenth(value: number) {
  return Math.round(value * 10) / 10;
}

export function formatClock(sec: number) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function formatFilm(sec: number) {
  const tenthSec = Math.max(0, Math.round(sec * 10) / 10);
  const m = Math.floor(tenthSec / 60);
  const s = tenthSec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function voiceLabel(voice: VoiceGender) {
  return voice === "male" ? "男声" : "女声";
}

export function openingSeconds(project: { hook: string }) {
  return project.hook.trim() ? HOOK_SEC : COVER_SEC;
}

export function storySeconds(project: Project) {
  return project.shots.reduce((sum, shot) => sum + (Number(shot.duration) || 0), 0);
}

export function exportSeconds(project: Project) {
  return openingSeconds(project) + storySeconds(project);
}

export function shotCount(projects: Project[]) {
  return projects.reduce((sum, project) => sum + project.shots.length, 0);
}

export function shotQuota(studio: Studio, projects: Project[]) {
  const used = shotCount(projects);
  const left = studio.shotCap - used;
  return {
    used,
    left,
    cap: studio.shotCap,
    warn: left <= Math.max(1, Math.ceil(studio.shotCap * 0.2)),
    blocked: left <= 0,
  };
}

export function exportQuota(studio: Studio) {
  const left = studio.exportCapSec - studio.exportUsedSec;
  return {
    used: studio.exportUsedSec,
    left,
    cap: studio.exportCapSec,
    warn: left <= Math.max(1, Math.ceil(studio.exportCapSec * 0.2)),
    blocked: left <= 0,
  };
}

export function shotStart(project: Project, index: number) {
  let time = openingSeconds(project);
  for (let i = 0; i < index; i++) time += project.shots[i]?.duration ?? 0;
  return time;
}

export type Located = { kind: "opening"; time: number } | { kind: "shot"; index: number; time: number };

export function locate(project: Project, time: number): Located {
  const open = openingSeconds(project);
  const total = exportSeconds(project);
  const t = Math.min(Math.max(0, time), Math.max(0, total - 0.001));
  if (t < open || project.shots.length === 0) return { kind: "opening", time: Math.min(t, open) };
  let acc = open;
  for (let i = 0; i < project.shots.length; i++) {
    const duration = project.shots[i].duration;
    if (t < acc + duration) return { kind: "shot", index: i, time: t - acc };
    acc += duration;
  }
  const last = project.shots.length - 1;
  return { kind: "shot", index: last, time: project.shots[last].duration };
}

export function effectiveHead(project: Project, index: number) {
  const shot = project.shots[index];
  if (!shot) return "";
  if (index > 0 && shot.bridge) return project.shots[index - 1]?.tail ?? "";
  return shot.head;
}

export function castIds(shot: Shot) {
  const ids = new Set(shot.characterIds);
  for (const line of shot.lines) {
    if (line.speakerId) ids.add(line.speakerId);
  }
  return [...ids];
}

export function activeLine(shot: Shot, localTime: number) {
  let found: Line | null = null;
  for (const line of shot.lines) {
    if (!line.text.trim()) continue;
    if (localTime >= line.subIn && localTime < line.subOut) found = line;
  }
  return found;
}

export function clampDuration(value: number) {
  if (!Number.isFinite(value)) return 4;
  return tenth(Math.min(60, Math.max(0.5, value)));
}

export function clampLine(line: Line, duration: number): Line {
  const span = Math.max(0.2, line.subOut - line.subIn);
  const subIn = tenth(Math.min(Math.max(0, line.subIn), Math.max(0, duration - 0.2)));
  const subOut = tenth(Math.min(duration, Math.max(subIn + 0.2, subIn + span)));
  const audioAt = tenth(Math.min(Math.max(0, line.audioAt), duration));
  return { ...line, subIn, subOut, audioAt };
}

export function glueCue(line: Line, duration: number): Line {
  const audioAt = tenth(Math.min(Math.max(0, line.audioAt), Math.max(0, duration - 0.2)));
  const span = line.audioDuration > 0.2 ? line.audioDuration : Math.max(0.2, line.subOut - line.subIn);
  return clampLine({ ...line, audioAt, subIn: audioAt, subOut: audioAt + span }, duration);
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function touch(project: Project) {
  project.updatedAt = Date.now();
}

function replaceProject(projects: Project[], project: Project) {
  return projects.map((item) => (item.id === project.id ? project : item));
}

export function createProject(input: { title: string; logline?: string; hook?: string }): Result<Project> {
  const title = input.title.trim();
  if (!title) return err("先写封面标题。空草稿不会建。");
  const now = Date.now();
  return ok({
    id: uid(),
    title,
    coverTitle: title,
    logline: input.logline?.trim() ?? "",
    hook: input.hook?.trim() ?? "",
    createdAt: now,
    updatedAt: now,
    characters: [],
    props: [],
    scenes: [],
    shots: [],
  });
}

export function deleteProject(projects: Project[], projectId: string) {
  return projects.filter((project) => project.id !== projectId);
}

function blankShot(project: Project): Shot {
  const beats: Beat[] = ["起", "承", "转", "收"];
  const index = project.shots.length;
  const previous = project.shots[index - 1];
  const bridgePropId = previous?.propIds[previous.propIds.length - 1] ?? null;
  return {
    id: uid(),
    sceneId: project.scenes[0]?.id ?? null,
    expression: "",
    motivation: "",
    action: "",
    beat: beats[index % 4] ?? "承",
    duration: 4,
    head: "",
    tail: "",
    bridge: index > 0,
    bridgePropId: index > 0 ? bridgePropId : null,
    conflict: false,
    conflictNote: "",
    propIds: bridgePropId ? [bridgePropId] : [],
    characterIds: [],
    lines: [],
    qc: "pending",
    qcNote: "",
    stillDataUrl: null,
    clipDataUrl: null,
    gens: [],
  };
}

export function addShot(projects: Project[], studio: Studio, projectId: string): Result<{ projects: Project[]; shotId: string }> {
  const quota = shotQuota(studio, projects);
  if (quota.blocked) return err(`分镜额度已用完（${quota.used}/${quota.cap}）。上限写死，不能调高。先删镜。不会另外建空草稿。`);
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  const shot = blankShot(project);
  project.shots = [...project.shots, shot];
  touch(project);
  return ok({ projects: replaceProject(projects, project), shotId: shot.id });
}

const CONTENT_KEYS = new Set([
  "sceneId",
  "expression",
  "motivation",
  "action",
  "beat",
  "duration",
  "head",
  "tail",
  "bridge",
  "bridgePropId",
  "conflict",
  "conflictNote",
  "propIds",
  "characterIds",
  "stillDataUrl",
  "clipDataUrl",
]);

export type ShotPatch = Partial<Omit<Shot, "id" | "qc" | "qcNote" | "lines">>;

export function patchShot(projects: Project[], projectId: string, shotId: string, patch: ShotPatch): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  const shot = project.shots.find((item) => item.id === shotId);
  if (!shot) return err("找不到这一镜。");
  const content = Object.keys(patch).some((key) => CONTENT_KEYS.has(key));
  Object.assign(shot, patch);
  if (patch.duration != null) {
    shot.duration = clampDuration(patch.duration);
    shot.lines = shot.lines.map((line) => clampLine(line, shot.duration));
  }
  if (patch.propIds && shot.bridgePropId && !shot.propIds.includes(shot.bridgePropId)) shot.bridgePropId = null;
  if (content) shot.qc = "pending";
  touch(project);
  return ok(replaceProject(projects, project));
}

export function acceptShotGeneration(
  projects: Project[],
  projectId: string,
  shotId: string,
  input: { kind: "image" | "video"; model: string; carried: string[]; missing: string[]; dataUrl: string; note: string },
): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  const shot = project.shots.find((item) => item.id === shotId);
  if (!shot) return err("找不到这一镜。");
  if (input.kind === "image") shot.stillDataUrl = input.dataUrl;
  else shot.clipDataUrl = input.dataUrl;
  const record: GenRecord = {
    id: uid(),
    at: Date.now(),
    kind: input.kind,
    model: input.model,
    carried: input.carried,
    missing: input.missing,
    note: input.note,
  };
  shot.gens = [record, ...(shot.gens ?? [])].slice(0, 8);
  shot.qc = "pending";
  touch(project);
  return ok(replaceProject(projects, project));
}

export function removeShot(projects: Project[], projectId: string, shotId: string): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  project.shots = project.shots.filter((shot) => shot.id !== shotId);
  if (project.shots[0]) {
    project.shots[0].bridge = false;
    project.shots[0].bridgePropId = null;
  }
  touch(project);
  return ok(replaceProject(projects, project));
}

export function moveShot(projects: Project[], projectId: string, shotId: string, direction: -1 | 1): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  const index = project.shots.findIndex((shot) => shot.id === shotId);
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= project.shots.length) return ok(projects);
  const [shot] = project.shots.splice(index, 1);
  project.shots.splice(nextIndex, 0, shot);
  if (project.shots[0]) {
    project.shots[0].bridge = false;
    project.shots[0].bridgePropId = null;
    project.shots[0].qc = "pending";
  }
  touch(project);
  return ok(replaceProject(projects, project));
}

export function setBridge(
  projects: Project[],
  projectId: string,
  shotId: string,
  bridge: boolean,
  propId: string | null,
): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  const index = project.shots.findIndex((shot) => shot.id === shotId);
  const shot = project.shots[index];
  if (!shot || index <= 0) return err("第一镜没有上一镜可接。");
  const previous = project.shots[index - 1];
  shot.bridge = bridge;
  shot.bridgePropId = bridge ? propId : null;
  shot.qc = "pending";
  if (bridge && propId) {
    if (!shot.propIds.includes(propId)) shot.propIds.push(propId);
    if (!previous.propIds.includes(propId)) previous.propIds.push(propId);
    previous.qc = "pending";
  }
  touch(project);
  return ok(replaceProject(projects, project));
}

export function addLine(projects: Project[], projectId: string, shotId: string): Result<{ projects: Project[]; lineId: string }> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  const shot = project.shots.find((item) => item.id === shotId);
  if (!shot) return err("找不到这一镜。");
  const subIn = tenth(Math.min(0.2, Math.max(0, shot.duration - 0.4)));
  const subOut = tenth(Math.min(shot.duration, Math.max(subIn + 0.4, Math.min(shot.duration, subIn + 2))));
  const line: Line = {
    id: uid(),
    speakerId: shot.characterIds[0] ?? project.characters[0]?.id ?? null,
    text: "",
    subIn,
    subOut,
    audioDataUrl: null,
    audioAt: subIn,
    audioDuration: 0,
    audioFrom: null,
  };
  if (line.speakerId && !shot.characterIds.includes(line.speakerId)) shot.characterIds.push(line.speakerId);
  shot.lines = [...shot.lines, line];
  shot.qc = "pending";
  touch(project);
  return ok({ projects: replaceProject(projects, project), lineId: line.id });
}

export function patchLine(
  projects: Project[],
  projectId: string,
  shotId: string,
  lineId: string,
  patch: Partial<Omit<Line, "id">>,
): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  const shot = project.shots.find((item) => item.id === shotId);
  const line = shot?.lines.find((item) => item.id === lineId);
  if (!shot || !line) return err("找不到这句台词。");
  Object.assign(line, patch);
  Object.assign(line, clampLine(line, shot.duration));
  if (line.speakerId && !shot.characterIds.includes(line.speakerId)) shot.characterIds.push(line.speakerId);
  shot.qc = "pending";
  touch(project);
  return ok(replaceProject(projects, project));
}

export function removeLine(projects: Project[], projectId: string, shotId: string, lineId: string): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  const shot = project.shots.find((item) => item.id === shotId);
  if (!shot) return err("找不到这一镜。");
  shot.lines = shot.lines.filter((line) => line.id !== lineId);
  shot.qc = "pending";
  touch(project);
  return ok(replaceProject(projects, project));
}

export function setQc(projects: Project[], projectId: string, shotId: string, status: QcStatus, note: string): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  const shot = project.shots.find((item) => item.id === shotId);
  if (!shot) return err("找不到这一镜。");
  if (status === "rejected" && !note.trim()) return err("打回要写一句原因。");
  shot.qc = status;
  shot.qcNote = status === "passed" ? "" : note.trim();
  touch(project);
  return ok(replaceProject(projects, project));
}

export function patchMeta(
  projects: Project[],
  projectId: string,
  patch: Partial<Pick<Project, "title" | "coverTitle" | "logline" | "hook">>,
): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  if (patch.title != null) project.title = patch.title.trim() || project.title;
  if (patch.coverTitle != null) project.coverTitle = patch.coverTitle;
  if (patch.logline != null) project.logline = patch.logline;
  if (patch.hook != null) project.hook = patch.hook;
  touch(project);
  return ok(replaceProject(projects, project));
}

export function addCharacter(projects: Project[], projectId: string, name: string): Result<Project[]> {
  const trimmed = name.trim();
  if (!trimmed) return err("先写角色名。");
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  if (current.characters.some((character) => norm(character.name) === norm(trimmed))) return err("已经有这个角色了。");
  const project = clone(current);
  project.characters = [
    ...project.characters,
    {
      id: uid(),
      name: trimmed,
      role: "",
      lookDataUrl: null,
      faceLocked: false,
      costume: "",
      costumeLocked: false,
      voice: "female",
      voiceLocked: false,
    },
  ];
  touch(project);
  return ok(replaceProject(projects, project));
}

export type CharacterPatch = Partial<Omit<Character, "id">>;

export function patchCharacter(projects: Project[], projectId: string, characterId: string, patch: CharacterPatch): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  const character = project.characters.find((item) => item.id === characterId);
  if (!character) return err("找不到这个角色。");
  if (patch.faceLocked && !(patch.lookDataUrl ?? character.lookDataUrl)) return err("先上传固定形象，才能锁脸。");
  if (patch.costumeLocked && !(patch.costume ?? character.costume).trim()) return err("先写服装，才能锁。");
  if (patch.voiceLocked && patch.voice == null && !character.voice) return err("先选定男女声。");
  if (patch.name != null && !patch.name.trim()) return err("角色名不能空。");
  Object.assign(character, patch);
  if (patch.name) character.name = patch.name.trim();
  if (!character.lookDataUrl) character.faceLocked = false;
  if (!character.costume.trim()) character.costumeLocked = false;
  touch(project);
  return ok(replaceProject(projects, project));
}

export function removeCharacter(projects: Project[], projectId: string, characterId: string): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  project.characters = project.characters.filter((character) => character.id !== characterId);
  for (const shot of project.shots) {
    shot.characterIds = shot.characterIds.filter((id) => id !== characterId);
    shot.lines = shot.lines.map((line) => (line.speakerId === characterId ? { ...line, speakerId: null } : line));
  }
  touch(project);
  return ok(replaceProject(projects, project));
}

export function addProp(projects: Project[], projectId: string, name: string): Result<Project[]> {
  const trimmed = name.trim();
  if (!trimmed) return err("先写道具名。");
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  if (current.props.some((prop) => norm(prop.name) === norm(trimmed))) return err("道具库里已经有了。");
  const project = clone(current);
  project.props = [...project.props, { id: uid(), name: trimmed, note: "", imageDataUrl: null, locked: false }];
  touch(project);
  return ok(replaceProject(projects, project));
}

export function patchProp(
  projects: Project[],
  projectId: string,
  propId: string,
  patch: Partial<Omit<PropItem, "id">>,
): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  const prop = project.props.find((item) => item.id === propId);
  if (!prop) return err("找不到这件道具。");
  if (patch.locked === true) {
    const image = patch.imageDataUrl === undefined ? prop.imageDataUrl : patch.imageDataUrl;
    if (!image) return err("先上传这件道具的固定图，才能锁。");
  }
  if (prop.locked && patch.imageDataUrl === null) return err("道具已锁，固定图不能拿掉。先解锁。");
  if (prop.locked && patch.name != null && patch.name.trim() !== prop.name) return err("道具已锁，名字不能改。");
  Object.assign(prop, patch);
  if (patch.name != null) prop.name = patch.name.trim();
  if (!prop.imageDataUrl) prop.locked = false;
  touch(project);
  return ok(replaceProject(projects, project));
}

export function removeProp(projects: Project[], projectId: string, propId: string): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  project.props = project.props.filter((prop) => prop.id !== propId);
  for (const shot of project.shots) {
    shot.propIds = shot.propIds.filter((id) => id !== propId);
    if (shot.bridgePropId === propId) shot.bridgePropId = null;
  }
  touch(project);
  return ok(replaceProject(projects, project));
}

export function addScene(projects: Project[], projectId: string, name: string, note = ""): Result<{ projects: Project[]; sceneId: string }> {
  const trimmed = name.trim();
  if (!trimmed) return err("先写场景名。");
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const existing = current.scenes.find((scene) => norm(scene.name) === norm(trimmed));
  if (existing) return ok({ projects, sceneId: existing.id });
  const project = clone(current);
  const scene: SceneAsset = { id: uid(), name: trimmed, note: note.trim(), imageDataUrl: null, locked: false };
  project.scenes = [...project.scenes, scene];
  touch(project);
  return ok({ projects: replaceProject(projects, project), sceneId: scene.id });
}

export function patchScene(
  projects: Project[],
  projectId: string,
  sceneId: string,
  patch: Partial<Omit<SceneAsset, "id">>,
): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  const scene = project.scenes.find((item) => item.id === sceneId);
  if (!scene) return err("找不到这个场景。");
  const unlocking = patch.locked === false;
  if (scene.locked && !unlocking) {
    if (patch.name != null && patch.name.trim() !== scene.name) return err("场景已锁，名字不能改。先解锁。");
    if (patch.note != null && patch.note.trim() !== scene.note) return err("场景已锁，说明不能改。先解锁。");
    if (patch.imageDataUrl === null) return err("场景已锁，场景图不能拿掉。先解锁。");
  }
  if (patch.locked === true) {
    const image = patch.imageDataUrl === undefined ? scene.imageDataUrl : patch.imageDataUrl;
    if (!image) return err("先上传场景图，才能锁。");
  }
  if (patch.name != null && !patch.name.trim()) return err("场景名不能空。");
  Object.assign(scene, patch);
  if (patch.name) scene.name = patch.name.trim();
  if (patch.note != null) scene.note = patch.note.trim();
  if (!scene.imageDataUrl) scene.locked = false;
  touch(project);
  return ok(replaceProject(projects, project));
}

export function removeScene(projects: Project[], projectId: string, sceneId: string): Result<Project[]> {
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const project = clone(current);
  project.scenes = project.scenes.filter((scene) => scene.id !== sceneId);
  for (const shot of project.shots) {
    if (shot.sceneId === sceneId) shot.sceneId = null;
  }
  touch(project);
  return ok(replaceProject(projects, project));
}

export function propUsage(project: Project, propId: string) {
  let shots = 0;
  let bridges = 0;
  for (const shot of project.shots) {
    if (shot.propIds.includes(propId)) shots += 1;
    if (shot.bridgePropId === propId) bridges += 1;
  }
  return { shots, bridges };
}

export function sceneUsage(project: Project, sceneId: string) {
  return project.shots.filter((shot) => shot.sceneId === sceneId).length;
}

export function cueCount(project: Project) {
  return project.shots.reduce((sum, shot) => sum + shot.lines.filter((line) => line.text.trim()).length, 0);
}

export type TrackSource = "合成女声" | "合成男声" | "自录" | "上传" | "无声";

export type AudioTrack = {
  shot: number;
  speaker: string;
  source: TrackSource;
  text: string;
};

export function audioTracks(project: Project): AudioTrack[] {
  const rows: AudioTrack[] = [];
  project.shots.forEach((shot, index) => {
    for (const line of shot.lines) {
      if (!line.text.trim() && !line.audioDataUrl) continue;
      const speaker = project.characters.find((character) => character.id === line.speakerId);
      let source: TrackSource = "无声";
      if (line.audioFrom === "mic" && line.audioDataUrl) source = "自录";
      else if (line.audioFrom === "file" && line.audioDataUrl) source = "上传";
      else if (line.audioFrom === "tts" && line.audioDataUrl) source = speaker?.voice === "male" ? "合成男声" : "合成女声";
      rows.push({ shot: index + 1, speaker: speaker?.name || "未指定", source, text: line.text.trim() });
    }
  });
  return rows;
}

export function audioDigest(tracks: AudioTrack[]) {
  if (!tracks.length) return "这一版没有台词音轨。";
  const groups: TrackSource[] = ["合成女声", "合成男声", "自录", "上传", "无声"];
  const parts = groups
    .map((source) => {
      const shots = [...new Set(tracks.filter((track) => track.source === source).map((track) => track.shot))];
      return shots.length ? `${source}：第 ${shots.join("、")} 镜` : "";
    })
    .filter(Boolean);
  return parts.join("。");
}

export function audioFromLabel(from: AudioFrom) {
  if (from === "tts") return "合成声";
  if (from === "mic") return "自录";
  if (from === "file") return "上传";
  return "还没有声音";
}

export function clipSpanNote(clipSeconds: number, shotSeconds: number) {
  if (!(clipSeconds > 0) || !(shotSeconds > 0)) return "";
  if (clipSeconds > shotSeconds + 0.15) return `片段 ${clipSeconds.toFixed(1)} 秒，长于这一镜 ${shotSeconds} 秒。导出会裁到分镜时长。`;
  if (clipSeconds + 0.15 < shotSeconds) return `片段 ${clipSeconds.toFixed(1)} 秒，短于这一镜 ${shotSeconds} 秒。播完停在最后一帧。`;
  return "";
}

export function unpicturedShots(project: Project) {
  const rows: number[] = [];
  project.shots.forEach((shot, index) => {
    if (!shot.stillDataUrl && !shot.clipDataUrl) rows.push(index + 1);
  });
  return rows;
}

export function conflictGaps(project: Project) {
  const marks = [0];
  let cursor = 0;
  for (const shot of project.shots) {
    if (shot.conflict) marks.push(cursor);
    cursor += shot.duration;
  }
  marks.push(cursor);
  const gaps: { from: number; to: number }[] = [];
  for (let i = 1; i < marks.length; i++) {
    if (marks[i] - marks[i - 1] > 30.01) gaps.push({ from: marks[i - 1], to: marks[i] });
  }
  return gaps;
}

export function pacingProblems(project: Project) {
  const problems: string[] = [];
  if (!project.hook.trim()) problems.push("前 3 秒钩子还没写。");
  for (const gap of conflictGaps(project)) {
    if (gap.to <= 0) continue;
    problems.push(`${formatClock(gap.from)} 到 ${formatClock(gap.to)} 没有冲突，每 30 秒要有一场。`);
  }
  return problems;
}

export function shotGaps(project: Project, index: number) {
  const required: string[] = [];
  const optional: string[] = [];
  const shot = project.shots[index];
  if (!shot) return { required: ["找不到这一镜。"], optional };
  if (!(shot.duration > 0)) required.push("时长还没定。");
  if (!shot.expression.trim()) required.push("缺表情。");
  if (!shot.motivation.trim()) required.push("缺动机。");
  if (!shot.action.trim()) required.push("缺动作。");
  if (!shot.beat) required.push("缺起承转收。");
  if (!shot.sceneId || !project.scenes.some((scene) => scene.id === shot.sceneId)) required.push("还没从场景库选用场景。");
  if (index === 0 && !project.hook.trim()) required.push("前 3 秒钩子还没写。");
  if (!shot.tail.trim()) required.push("尾帧还没写。");
  const head = effectiveHead(project, index);
  if (!head.trim()) required.push("首帧还没写。");
  if (index > 0) {
    const previous = project.shots[index - 1];
    if (!shot.bridge && norm(head) !== norm(previous.tail)) required.push("首帧没有接上上一镜尾帧。");
    if (!shot.bridgePropId) optional.push("转场还没用道具串上。");
    else {
      const prop = project.props.find((item) => item.id === shot.bridgePropId);
      if (!prop) optional.push("串场道具不在道具库。");
      else if (!prop.locked || !prop.imageDataUrl) optional.push(`道具「${prop.name}」还没上传固定图并锁定。`);
    }
  }
  for (const id of shot.propIds) {
    const prop = project.props.find((item) => item.id === id);
    if (prop && prop.id !== shot.bridgePropId && (!prop.locked || !prop.imageDataUrl)) {
      optional.push(`道具「${prop.name}」还没锁定。`);
    }
  }
  for (const id of castIds(shot)) {
    const character = project.characters.find((item) => item.id === id);
    if (!character) continue;
    if (!character.faceLocked) optional.push(`${character.name}还没锁脸。`);
    if (!character.costumeLocked) optional.push(`${character.name}服装还没锁。`);
    if (!character.voiceLocked) optional.push(`${character.name}的${voiceLabel(character.voice)}还没锁。`);
  }
  return { required, optional };
}

export function shotProblems(project: Project, index: number) {
  const gaps = shotGaps(project, index);
  return [...gaps.required, ...gaps.optional];
}

function mergeCharacter(found: Character, incoming: Character) {
  const next = { ...found };
  if (!next.costumeLocked && incoming.costume.trim()) {
    next.costume = incoming.costume;
    next.costumeLocked = true;
  }
  if (!next.voiceLocked && incoming.voiceLocked) {
    next.voice = incoming.voice;
    next.voiceLocked = true;
  }
  if (!next.role && incoming.role) next.role = incoming.role;
  return next;
}

export function commitImport(args: {
  projects: Project[];
  studio: Studio;
  projectId: string | null;
  title: string;
  logline: string;
  plan: ImportPlan;
  mode: "append" | "replace";
  warnings: string[];
}): Result<{ projects: Project[]; projectId: string; notice: string }> {
  let projects = args.projects;
  let projectId = args.projectId;
  if (!projectId) {
    const created = createProject({ title: args.title, logline: args.logline, hook: args.plan.hook });
    if (!created.ok) return created;
    projects = [...projects, created.value];
    projectId = created.value.id;
  }
  const current = projects.find((project) => project.id === projectId);
  if (!current) return err("找不到这部片子。");
  const used = shotCount(projects);
  const freed = args.mode === "replace" ? current.shots.length : 0;
  const room = args.studio.shotCap - (used - freed);
  if (room <= 0) return err(`分镜额度已用完（${used}/${args.studio.shotCap}）。这张表没导入。`);
  const take = args.plan.shots.slice(0, room);
  const omitted = args.plan.shots.length - take.length;
  const project = clone(current);
  if (args.plan.hook.trim() && !project.hook.trim()) project.hook = args.plan.hook.trim();

  const charMap = new Map<string, string>();
  for (const incoming of args.plan.characters) {
    const found = project.characters.find((character) => norm(character.name) === norm(incoming.name));
    if (found) {
      charMap.set(incoming.id, found.id);
      const merged = mergeCharacter(found, incoming);
      project.characters = project.characters.map((character) => (character.id === found.id ? merged : character));
    } else {
      charMap.set(incoming.id, incoming.id);
      project.characters = [...project.characters, incoming];
    }
  }
  const propMap = new Map<string, string>();
  for (const incoming of args.plan.props) {
    const found = project.props.find((prop) => norm(prop.name) === norm(incoming.name));
    if (found) propMap.set(incoming.id, found.id);
    else {
      propMap.set(incoming.id, incoming.id);
      project.props = [...project.props, { ...incoming, locked: !!incoming.imageDataUrl && incoming.locked }];
    }
  }
  const sceneMap = new Map<string, string>();
  for (const incoming of args.plan.scenes) {
    const found = project.scenes.find((scene) => norm(scene.name) === norm(incoming.name));
    if (found) {
      sceneMap.set(incoming.id, found.id);
      if (!found.locked && !found.note.trim() && incoming.note.trim() && !looksLikeAction(incoming.note, args.plan.shots)) {
        project.scenes = project.scenes.map((scene) => (scene.id === found.id ? { ...scene, note: incoming.note } : scene));
      }
    } else {
      sceneMap.set(incoming.id, incoming.id);
      project.scenes = [...project.scenes, incoming];
    }
  }
  const remap = (id: string | null, map: Map<string, string>) => (id ? (map.get(id) ?? null) : null);
  const imported = take.map((shot) => {
    const next = clone(shot);
    next.sceneId = remap(shot.sceneId, sceneMap);
    next.propIds = shot.propIds.map((id) => propMap.get(id)).filter((id): id is string => !!id);
    next.bridgePropId = remap(shot.bridgePropId, propMap);
    next.characterIds = shot.characterIds.map((id) => charMap.get(id)).filter((id): id is string => !!id);
    next.lines = shot.lines.map((line) => ({ ...line, speakerId: remap(line.speakerId, charMap) }));
    next.qc = "pending";
    next.stillDataUrl = null;
    next.clipDataUrl = null;
    next.gens = [];
    return next;
  });
  project.shots = args.mode === "replace" ? imported : [...project.shots, ...imported];
  if (project.shots[0]) {
    project.shots[0].bridge = false;
    project.shots[0].bridgePropId = null;
  }
  touch(project);
  const notice = [omitted ? `额度只够 ${take.length} 镜，其余 ${omitted} 镜没进片库。` : `导入了 ${take.length} 镜。`, ...args.warnings].join("");
  return ok({ projects: replaceProject(projects, project), projectId: project.id, notice });
}

function looksLikeAction(note: string, shots: Shot[]) {
  const cleaned = norm(note);
  return shots.some((shot) => norm(shot.action) === cleaned);
}

function num(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function str(value: unknown, fallback = "") {
  return typeof value === "string" ? value : fallback;
}

function bool(value: unknown) {
  return value === true;
}

export function sanitizeProjects(raw: unknown): Project[] {
  if (!Array.isArray(raw)) return [];
  const projects: Project[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const title = str(record.title).trim();
    if (!title) continue;
    const project: Project = {
      id: str(record.id, uid()),
      title,
      coverTitle: str(record.coverTitle, title),
      logline: str(record.logline),
      hook: str(record.hook),
      createdAt: num(record.createdAt, Date.now()),
      updatedAt: num(record.updatedAt, Date.now()),
      characters: [],
      props: [],
      scenes: [],
      shots: [],
    };
    if (Array.isArray(record.characters)) {
      for (const entry of record.characters) {
        if (!entry || typeof entry !== "object") continue;
        const character = entry as Record<string, unknown>;
        const name = str(character.name).trim();
        if (!name) continue;
        project.characters.push({
          id: str(character.id, uid()),
          name,
          role: str(character.role),
          lookDataUrl: typeof character.lookDataUrl === "string" ? character.lookDataUrl : null,
          faceLocked: bool(character.faceLocked) && typeof character.lookDataUrl === "string",
          costume: str(character.costume),
          costumeLocked: bool(character.costumeLocked) && !!str(character.costume).trim(),
          voice: character.voice === "male" ? "male" : "female",
          voiceLocked: bool(character.voiceLocked),
        });
      }
    }
    if (Array.isArray(record.props)) {
      for (const entry of record.props) {
        if (!entry || typeof entry !== "object") continue;
        const prop = entry as Record<string, unknown>;
        const name = str(prop.name).trim();
        if (!name) continue;
        const imageDataUrl = typeof prop.imageDataUrl === "string" ? prop.imageDataUrl : null;
        project.props.push({
          id: str(prop.id, uid()),
          name,
          note: str(prop.note),
          imageDataUrl,
          locked: bool(prop.locked) && !!imageDataUrl,
        });
      }
    }
    if (Array.isArray(record.scenes)) {
      for (const entry of record.scenes) {
        if (!entry || typeof entry !== "object") continue;
        const scene = entry as Record<string, unknown>;
        const name = str(scene.name).trim();
        if (!name) continue;
        const imageDataUrl = typeof scene.imageDataUrl === "string" ? scene.imageDataUrl : null;
        project.scenes.push({
          id: str(scene.id, uid()),
          name,
          note: str(scene.note),
          imageDataUrl,
          locked: bool(scene.locked) && !!imageDataUrl,
        });
      }
    }
    if (Array.isArray(record.shots)) {
      for (const entry of record.shots) {
        if (!entry || typeof entry !== "object") continue;
        const shot = entry as Record<string, unknown>;
        const beat = shot.beat === "起" || shot.beat === "承" || shot.beat === "转" || shot.beat === "收" ? shot.beat : "承";
        const qc = shot.qc === "passed" || shot.qc === "rejected" || shot.qc === "pending" ? shot.qc : "pending";
        const lines: Line[] = [];
        if (Array.isArray(shot.lines)) {
          for (const lineEntry of shot.lines) {
            if (!lineEntry || typeof lineEntry !== "object") continue;
            const line = lineEntry as Record<string, unknown>;
            lines.push({
              id: str(line.id, uid()),
              speakerId: typeof line.speakerId === "string" ? line.speakerId : null,
              text: str(line.text),
              subIn: num(line.subIn, 0),
              subOut: num(line.subOut, 1),
              audioDataUrl: typeof line.audioDataUrl === "string" ? line.audioDataUrl : null,
              audioAt: num(line.audioAt, 0),
              audioDuration: num(line.audioDuration, 0),
              audioFrom: line.audioFrom === "mic" || line.audioFrom === "tts" || line.audioFrom === "file" ? line.audioFrom : null,
            });
          }
        }
        project.shots.push({
          id: str(shot.id, uid()),
          sceneId: typeof shot.sceneId === "string" ? shot.sceneId : null,
          expression: str(shot.expression),
          motivation: str(shot.motivation),
          action: str(shot.action),
          beat,
          duration: clampDuration(num(shot.duration, 4)),
          head: str(shot.head),
          tail: str(shot.tail),
          bridge: bool(shot.bridge),
          bridgePropId: typeof shot.bridgePropId === "string" ? shot.bridgePropId : null,
          conflict: bool(shot.conflict),
          conflictNote: str(shot.conflictNote),
          propIds: Array.isArray(shot.propIds) ? shot.propIds.filter((id): id is string => typeof id === "string") : [],
          characterIds: Array.isArray(shot.characterIds) ? shot.characterIds.filter((id): id is string => typeof id === "string") : [],
          lines,
          qc,
          qcNote: str(shot.qcNote),
          stillDataUrl: typeof shot.stillDataUrl === "string" && shot.stillDataUrl.startsWith("data:image/") ? shot.stillDataUrl : null,
          clipDataUrl: typeof shot.clipDataUrl === "string" && shot.clipDataUrl.startsWith("data:") ? shot.clipDataUrl : null,
          gens: sanitizeGens(shot.gens),
        });
      }
    }
    if (project.shots[0]) {
      project.shots[0].bridge = false;
      project.shots[0].bridgePropId = null;
    }
    projects.push(project);
  }
  return projects;
}

export function sanitizeStudio(raw: unknown): Studio {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_STUDIO, shotCap: CAPS.shot, exportCapSec: CAPS.exportSec, ledger: [] };
  const record = raw as Record<string, unknown>;
  const ledger = sanitizeLedger(record.ledger);
  let exportUsedSec = Math.max(0, num(record.exportUsedSec, 0));
  const booked = ledger.reduce((sum, entry) => sum + (entry.kind === "export" ? entry.amount : 0), 0);
  if (exportUsedSec > 0 && booked === 0) {
    ledger.unshift({
      id: "legacy-export",
      at: 0,
      kind: "export",
      projectId: "",
      title: "此前导出",
      amount: Math.round(exportUsedSec),
      unit: "秒",
      detail: "来源 旧账迁入。上限不能改，也不能清空。",
      ref: "legacy-export",
    });
    exportUsedSec = Math.round(exportUsedSec);
  } else exportUsedSec = booked;
  return {
    shotCap: CAPS.shot,
    exportCapSec: CAPS.exportSec,
    exportUsedSec: Math.round(exportUsedSec),
    ledger: ledger.slice(0, 60),
  };
}

function sanitizeGens(raw: unknown): GenRecord[] {
  if (!Array.isArray(raw)) return [];
  const records: GenRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const kind = record.kind === "video" ? "video" : record.kind === "image" ? "image" : null;
    if (!kind) continue;
    records.push({
      id: str(record.id, uid()),
      at: num(record.at, 0),
      kind,
      model: str(record.model),
      carried: Array.isArray(record.carried) ? record.carried.filter((entry): entry is string => typeof entry === "string").slice(0, 8) : [],
      missing: Array.isArray(record.missing) ? record.missing.filter((entry): entry is string => typeof entry === "string").slice(0, 8) : [],
      note: str(record.note).slice(0, 200),
    });
  }
  return records.slice(0, 8);
}

function sanitizeLedger(raw: unknown): LedgerEntry[] {
  if (!Array.isArray(raw)) return [];
  const kinds = new Set(["export", "image", "video", "voice", "cover"]);
  const entries: LedgerEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const kind = str(entry.kind);
    if (!kinds.has(kind)) continue;
    const amount = Math.max(0, Math.round(num(entry.amount, num(entry.seconds, 0))));
    const unit = entry.unit === "次" || entry.unit === "秒" ? entry.unit : kind === "image" || kind === "voice" || kind === "cover" ? "次" : "秒";
    entries.push({
      id: str(entry.id, uid()),
      at: num(entry.at, 0),
      kind: kind as LedgerKind,
      projectId: str(entry.projectId),
      title: str(entry.title),
      amount,
      unit,
      detail: str(entry.detail),
      ref: str(entry.ref),
    });
  }
  return entries;
}
