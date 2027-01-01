import { tenth, uid, type ImportPlan } from "./model.ts";
import type { Beat, Character, Line, PropItem, SceneAsset, Shot, VoiceGender } from "./types.ts";

export type ParseResult = { ok: false; message: string } | { ok: true; plan: ImportPlan; warnings: string[] };

const FIELDS = [
  "no",
  "duration",
  "scene",
  "sceneNote",
  "action",
  "expression",
  "motivation",
  "beat",
  "speaker",
  "voice",
  "costume",
  "props",
  "line",
  "head",
  "tail",
  "hook",
  "conflict",
] as const;

type Field = (typeof FIELDS)[number];

const ALIAS: Record<string, Field> = {
  镜号: "no",
  序号: "no",
  镜: "no",
  no: "no",
  shot: "no",
  时长: "duration",
  秒: "duration",
  duration: "duration",
  场景: "scene",
  scene: "scene",
  场景说明: "sceneNote",
  场景备注: "sceneNote",
  画面: "action",
  动作: "action",
  action: "action",
  表情: "expression",
  expression: "expression",
  动机: "motivation",
  motivation: "motivation",
  起承收: "beat",
  起承转收: "beat",
  beat: "beat",
  角色: "speaker",
  人物: "speaker",
  speaker: "speaker",
  音色: "voice",
  性别: "voice",
  voice: "voice",
  服装: "costume",
  costume: "costume",
  道具: "props",
  prop: "props",
  props: "props",
  台词: "line",
  对白: "line",
  dialogue: "line",
  line: "line",
  首帧: "head",
  head: "head",
  尾帧: "tail",
  tail: "tail",
  钩子: "hook",
  hook: "hook",
  冲突: "conflict",
  conflict: "conflict",
};

export const SAMPLE_BOARD = [
  "镜号\t时长\t场景\t动作\t表情\t动机\t起承转收\t角色\t音色\t服装\t道具\t台词\t首帧\t尾帧\t钩子\t冲突",
  "1\t4\t雨夜巷\t冲进巷口站住\t慌\t必须在雨停前把信交出去\t起\t林晚\t女\t墨色风衣\t旧信\t信还在不在\t黑场\t林晚攥信\t雨夜里有人追信\t是",
  "2\t5\t雨夜巷\t抽走她掌心的信\t冷\t要确认她还敢不敢来\t承\t周屿\t男\t深灰大衣\t旧信\t我等了三年\t林晚攥信\t信被抽走\t\t",
  "3\t6\t雨夜巷\t追进巷尾去抢\t狠\t信不能留在他手里\t转\t林晚\t女\t墨色风衣\t旧信\t把信还我\t信被抽走\t信落到水里\t\t",
  "4\t8\t茶棚\t甩开追兵坐下\t喘\t得先把信藏好\t承\t林晚\t女\t墨色风衣\t旧信\t先离开这儿\t信落到水里\t林晚推门\t\t",
  "5\t8\t茶棚\t堵在门口\t稳\t要她把信交出来\t转\t周屿\t男\t深灰大衣\t旧信\t信给我\t林晚推门\t周屿伸手\t\t",
  "6\t7\t茶棚\t把信按进袖口\t决\t今晚必须走成\t收\t林晚\t女\t墨色风衣\t旧信\t你让开\t周屿伸手\t两人僵住\t\t拦门",
].join("\n");

function headerKey(value: string) {
  return value.replace(/\s+/g, "").replace(/^\*+|\*+$/g, "").toLowerCase();
}

function splitCsv(line: string, delim: string) {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function splitPipe(line: string) {
  let value = line.trim();
  if (value.startsWith("|")) value = value.slice(1);
  if (value.endsWith("|")) value = value.slice(0, -1);
  return value.split("|").map((cell) => cell.trim());
}

function detectDelim(line: string) {
  if (line.includes("\t")) return "\t";
  if (line.trim().startsWith("|")) return "|";
  return ",";
}

function isSeparator(cells: string[]) {
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s/g, "")));
}

export function parseDuration(raw: string) {
  const cleaned = raw.trim().toLowerCase().replace(/秒|s$/i, "").trim();
  const clock = cleaned.match(/^(\d+):(\d{1,2})$/);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.min(60, value);
}

function parseBeat(raw: string): Beat | null {
  const ch = raw.trim()[0];
  if (ch === "起" || ch === "承" || ch === "转" || ch === "收") return ch;
  return null;
}

function parseVoice(raw: string): VoiceGender | null {
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  if (/男|male|\bm\b/.test(value)) return "male";
  if (/女|female|\bf\b/.test(value)) return "female";
  return null;
}

function parseConflict(raw: string) {
  const value = raw.trim();
  if (!value || /^(0|否|无|no|false)$/i.test(value)) return { on: false, note: "" };
  if (/^(1|是|有|y|yes|true|冲突)$/i.test(value)) return { on: true, note: "" };
  return { on: true, note: value };
}

function splitProps(raw: string) {
  return raw
    .split(/[、,，/|｜]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function splitDialogue(cell: string, fallbackSpeaker: string) {
  const parts = cell
    .split(/\n|\||｜/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (!parts.length) return [];
  return parts.map((part) => {
    const matched = part.match(/^(.{1,12}?)[:：](.+)$/);
    if (matched && !/^\d+$/.test(matched[1])) return { speaker: matched[1].trim(), text: matched[2].trim() };
    return { speaker: fallbackSpeaker, text: part };
  });
}

type Bucket = {
  no: string;
  duration: string;
  scene: string;
  sceneNote: string;
  action: string;
  expression: string;
  motivation: string;
  beat: string;
  head: string;
  tail: string;
  hook: string;
  conflict: string;
  lines: { speaker: string; text: string; voice: string; costume: string }[];
  props: string[];
};

export function parseBoard(raw: string): ParseResult {
  const text = raw.replace(/^\uFEFF/, "").trim();
  if (!text) return { ok: false, message: "表是空的。" };
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  const delim = detectDelim(lines[0] ?? "");
  const table = lines
    .map((line) => (delim === "|" ? splitPipe(line) : splitCsv(line, delim)))
    .filter((cells) => !isSeparator(cells) && cells.some((cell) => cell.trim()));
  if (table.length < 2) return { ok: false, message: "至少要有表头和一行分镜。" };
  const headerIndex: Partial<Record<Field, number>> = {};
  table[0].forEach((cell, index) => {
    const field = ALIAS[headerKey(cell)];
    if (field && headerIndex[field] == null) headerIndex[field] = index;
  });
  if (headerIndex.line == null && headerIndex.action == null && headerIndex.duration == null) {
    return { ok: false, message: "第一行要有表头，例如：镜号、时长、台词、首帧、尾帧。" };
  }
  const cell = (row: string[], field: Field) => {
    const index = headerIndex[field];
    return index == null ? "" : (row[index] ?? "").trim();
  };
  const buckets: Bucket[] = [];
  const warnings: string[] = [];
  for (const row of table.slice(1)) {
    const no = cell(row, "no") || String(buckets.length + 1);
    let bucket = buckets.find((item) => item.no === no);
    if (!bucket) {
      bucket = {
        no,
        duration: cell(row, "duration"),
        scene: cell(row, "scene"),
        sceneNote: cell(row, "sceneNote"),
        action: cell(row, "action"),
        expression: cell(row, "expression"),
        motivation: cell(row, "motivation"),
        beat: cell(row, "beat"),
        head: cell(row, "head"),
        tail: cell(row, "tail"),
        hook: cell(row, "hook"),
        conflict: cell(row, "conflict"),
        lines: [],
        props: splitProps(cell(row, "props")),
      };
      buckets.push(bucket);
    } else {
      if (!bucket.tail && cell(row, "tail")) bucket.tail = cell(row, "tail");
      if (!bucket.action && cell(row, "action")) bucket.action = cell(row, "action");
      if (!bucket.sceneNote && cell(row, "sceneNote")) bucket.sceneNote = cell(row, "sceneNote");
      for (const prop of splitProps(cell(row, "props"))) {
        if (!bucket.props.includes(prop)) bucket.props.push(prop);
      }
    }
    for (const line of splitDialogue(cell(row, "line"), cell(row, "speaker"))) {
      bucket.lines.push({ speaker: line.speaker, text: line.text, voice: cell(row, "voice"), costume: cell(row, "costume") });
    }
  }
  if (!buckets.length) return { ok: false, message: "表里没有分镜。" };

  const characters = new Map<string, Character>();
  const props = new Map<string, PropItem>();
  const scenes = new Map<string, SceneAsset>();
  const ensureCharacter = (name: string, voiceRaw: string, costume: string) => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const key = trimmed.toLowerCase();
    let character = characters.get(key);
    if (!character) {
      const voice = parseVoice(voiceRaw) ?? "female";
      character = {
        id: uid(),
        name: trimmed,
        role: "",
        lookDataUrl: null,
        faceLocked: false,
        costume: costume.trim(),
        costumeLocked: !!costume.trim(),
        voice,
        voiceLocked: !!parseVoice(voiceRaw),
      };
      characters.set(key, character);
    } else {
      const voice = parseVoice(voiceRaw);
      if (voice && !character.voiceLocked) {
        character.voice = voice;
        character.voiceLocked = true;
      }
      if (costume.trim() && !character.costumeLocked) {
        character.costume = costume.trim();
        character.costumeLocked = true;
      }
    }
    return character;
  };
  const ensureProp = (name: string) => {
    const key = name.trim().toLowerCase();
    if (!key) return null;
    let prop = props.get(key);
    if (!prop) {
      prop = { id: uid(), name: name.trim(), note: "", imageDataUrl: null, locked: false };
      props.set(key, prop);
    }
    return prop;
  };
  const ensureScene = (name: string, note: string) => {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const key = trimmed.toLowerCase();
    let scene = scenes.get(key);
    if (!scene) {
      scene = { id: uid(), name: trimmed, note: note.trim(), imageDataUrl: null, locked: false };
      scenes.set(key, scene);
    } else if (!scene.note.trim() && note.trim()) scene.note = note.trim();
    return scene;
  };

  const beats: Beat[] = ["起", "承", "转", "收"];
  const shots: Shot[] = [];
  let hook = "";
  buckets.forEach((bucket, index) => {
    const durationValue = parseDuration(bucket.duration);
    const duration = durationValue == null ? 4 : Math.max(0.5, durationValue);
    if (bucket.duration && durationValue == null) warnings.push(`第 ${index + 1} 镜时长读不懂，先按 4 秒。`);
    if (headerIndex.duration != null && !bucket.duration) warnings.push(`第 ${index + 1} 镜没写时长，先按 4 秒。`);
    const beat = parseBeat(bucket.beat) ?? beats[index % 4] ?? "承";
    if (headerIndex.beat != null && !parseBeat(bucket.beat)) warnings.push(`第 ${index + 1} 镜起承转收空着，先记成「${beat}」。`);
    const scene = bucket.scene.trim() ? ensureScene(bucket.scene, bucket.sceneNote) : null;
    if (!bucket.scene.trim()) warnings.push(`第 ${index + 1} 镜没写场景名，动作留在分镜里，不写进场景说明。`);
    const propIds = bucket.props.map((name) => ensureProp(name)?.id).filter((id): id is string => !!id);
    const speakerIds: string[] = [];
    const shotLines: Line[] = [];
    const slot = duration / Math.max(1, bucket.lines.length);
    bucket.lines.forEach((item, lineIndex) => {
      const character = ensureCharacter(item.speaker, item.voice, item.costume);
      if (character && !speakerIds.includes(character.id)) speakerIds.push(character.id);
      const subIn = tenth(lineIndex * slot + 0.08);
      const subOut = tenth(Math.min(duration, (lineIndex + 1) * slot - 0.08));
      shotLines.push({
        id: uid(),
        speakerId: character?.id ?? null,
        text: item.text,
        subIn: Math.min(subIn, Math.max(0, duration - 0.2)),
        subOut: Math.max(Math.min(subIn, duration - 0.2) + 0.2, Math.min(duration, subOut)),
        audioDataUrl: null,
        audioAt: Math.min(subIn, duration),
        audioDuration: 0,
        audioFrom: null,
      });
    });
    if (bucket.hook.trim() && !hook) hook = bucket.hook.trim();
    const conflict = parseConflict(bucket.conflict);
    const previous = shots[index - 1];
    const bridge = !!previous && (!bucket.head.trim() || bucket.head.replace(/\s+/g, "") === previous.tail.replace(/\s+/g, ""));
    shots.push({
      id: uid(),
      sceneId: scene?.id ?? null,
      expression: bucket.expression,
      motivation: bucket.motivation,
      action: bucket.action,
      beat,
      duration,
      head: bridge ? "" : bucket.head,
      tail: bucket.tail,
      bridge,
      bridgePropId: null,
      conflict: conflict.on,
      conflictNote: conflict.note,
      propIds,
      characterIds: speakerIds,
      lines: shotLines,
      qc: "pending",
      qcNote: "",
      stillDataUrl: null,
      clipDataUrl: null,
      gens: [],
    });
  });

  for (let i = 1; i < shots.length; i++) {
    const shot = shots[i];
    const previous = shots[i - 1];
    if (!shot.bridge) continue;
    const shared = shot.propIds.find((id) => previous.propIds.includes(id)) ?? shot.propIds[0] ?? previous.propIds[0] ?? null;
    if (!shared) {
      warnings.push(`第 ${i + 1} 镜接了上一镜，但没有道具可串。`);
      continue;
    }
    shot.bridgePropId = shared;
    if (!shot.propIds.includes(shared)) shot.propIds.push(shared);
    if (!previous.propIds.includes(shared)) previous.propIds.push(shared);
  }

  return {
    ok: true,
    warnings,
    plan: { hook, characters: [...characters.values()], props: [...props.values()], scenes: [...scenes.values()], shots },
  };
}
