import { castIds, effectiveHead } from "./model.ts";
import type { Project } from "./types.ts";

export type GenRef = { role: "tail" | "face" | "scene" | "prop"; label: string; dataUrl: string };

export type CarrySlot = {
  id: string;
  group: "锁脸" | "服装" | "道具" | "场景" | "尾帧";
  label: string;
  state: "carry" | "missing" | "skip";
  detail: string;
  thumb: string | null;
};

export function shotGenBrief(project: Project, index: number) {
  const shot = project.shots[index];
  const missing: string[] = [];
  const refs: GenRef[] = [];
  const slots: CarrySlot[] = [];
  if (!shot) return { prompt: "", narrative: "", refs, missing: ["找不到这一镜。"], used: [] as string[], slots };

  const previous = index > 0 ? project.shots[index - 1] : null;

  for (const id of castIds(shot)) {
    const character = project.characters.find((item) => item.id === id);
    if (!character) continue;
    if (character.faceLocked && character.lookDataUrl) {
      refs.push({ role: "face", label: `${character.name}锁脸`, dataUrl: character.lookDataUrl });
      slots.push({ id: `face:${character.id}`, group: "锁脸", label: character.name, state: "carry", detail: "固定形象会送出。", thumb: character.lookDataUrl });
    } else {
      missing.push(`${character.name}没锁脸。`);
      slots.push({ id: `face:${character.id}`, group: "锁脸", label: character.name, state: "missing", detail: "没锁脸，这次不送脸图。", thumb: null });
    }
    if (character.costumeLocked && character.costume.trim()) {
      slots.push({ id: `costume:${character.id}`, group: "服装", label: character.name, state: "carry", detail: character.costume.trim(), thumb: null });
    } else {
      missing.push(`${character.name}服装没锁。`);
      slots.push({ id: `costume:${character.id}`, group: "服装", label: character.name, state: "missing", detail: "服装没锁，不会写进要求。", thumb: null });
    }
  }

  const propIds = [...new Set([...shot.propIds, ...(shot.bridgePropId ? [shot.bridgePropId] : [])])];
  for (const id of propIds) {
    const prop = project.props.find((item) => item.id === id);
    if (!prop) continue;
    if (prop.locked && prop.imageDataUrl) {
      refs.push({ role: "prop", label: `${prop.name}道具`, dataUrl: prop.imageDataUrl });
      slots.push({ id: `prop:${prop.id}`, group: "道具", label: prop.name, state: "carry", detail: "固定图会送出。", thumb: prop.imageDataUrl });
    } else {
      missing.push(`道具「${prop.name}」还没上传固定图并锁定。`);
      slots.push({ id: `prop:${prop.id}`, group: "道具", label: prop.name, state: "missing", detail: "没锁定，这次不送道具图。", thumb: null });
    }
  }

  const scene = project.scenes.find((item) => item.id === shot.sceneId);
  if (scene?.locked && scene.imageDataUrl) {
    refs.push({ role: "scene", label: `${scene.name}场景`, dataUrl: scene.imageDataUrl });
    slots.push({ id: `scene:${scene.id}`, group: "场景", label: scene.name, state: "carry", detail: "锁定的场景图会送出。", thumb: scene.imageDataUrl });
  } else if (scene && !scene.locked) {
    missing.push(`场景「${scene.name}」还没锁定。`);
    slots.push({ id: `scene:${scene.id}`, group: "场景", label: scene.name, state: "missing", detail: "场景没锁，不送场景图。", thumb: null });
  } else if (scene) {
    missing.push(`场景「${scene.name}」没有场景图。`);
    slots.push({ id: `scene:${scene.id}`, group: "场景", label: scene.name, state: "missing", detail: "没有场景图。", thumb: null });
  } else {
    missing.push("还没选场景。");
    slots.push({ id: "scene:none", group: "场景", label: "未选", state: "missing", detail: "还没选场景。", thumb: null });
  }

  if (index === 0) {
    slots.push({ id: "tail", group: "尾帧", label: "上一镜尾帧", state: "skip", detail: "第一镜，没有上一镜。", thumb: null });
  } else if (previous?.stillDataUrl) {
    refs.unshift({ role: "tail", label: "上一镜尾帧", dataUrl: previous.stillDataUrl });
    slots.push({ id: "tail", group: "尾帧", label: "上一镜尾帧", state: "carry", detail: "会当作参考图送出。", thumb: previous.stillDataUrl });
  } else {
    missing.push("上一镜还没有画面，这镜接不上尾帧。");
    slots.push({ id: "tail", group: "尾帧", label: "上一镜尾帧", state: "missing", detail: "上一镜还没有画面。", thumb: null });
  }

  const capped = refs.slice(0, 5);
  const dropped = refs.slice(5);
  if (dropped.length) missing.push(`参考图超过 5 张，没用上：${dropped.map((item) => item.label).join("、")}。`);
  const sent = new Set(capped.map((item) => item.label));
  const sentThumbs = new Set(capped.map((item) => item.dataUrl));
  for (const slot of slots) {
    if (slot.state === "carry" && slot.thumb && !sentThumbs.has(slot.thumb)) {
      slot.state = "missing";
      slot.detail = "超过 5 张，这次没送出。";
      slot.thumb = null;
    }
  }

  const people = castIds(shot)
    .map((id) => project.characters.find((item) => item.id === id))
    .filter((item) => !!item)
    .map((character) => {
      const parts = [character.name];
      if (character.costumeLocked && character.costume.trim()) parts.push(`服装必须是「${character.costume.trim()}」`);
      if (sent.has(`${character.name}锁脸`)) parts.push(`脸必须与参考图「${character.name}锁脸」一致，不要换脸`);
      return `${parts.join("，")}。`;
    });
  const propLines = propIds
    .map((id) => project.props.find((item) => item.id === id))
    .filter((item) => !!item && sent.has(`${item.name}道具`))
    .map((prop) => `${prop!.name}${prop!.note.trim() ? `（${prop!.note.trim()}）` : ""}，外形必须与道具参考图一致。`);
  const order = capped.map((item, refIndex) => `${refIndex + 1}.${item.label}`).join(" ");
  const narrative = [
    "竖屏 9:16 漫画分镜，电影光，无字幕，无对话框，无水印。",
    scene ? `场景：${scene.name}。${scene.note.trim() ? `场景只按说明：${scene.note.trim()}。` : ""}` : "",
    `动作：${shot.action.trim() || "人物停在画面里"}。表情：${shot.expression.trim() || "自然"}。动机：${shot.motivation.trim() || "未写"}。这一拍是「${shot.beat}」。`,
    `首帧：${effectiveHead(project, index) || "承接画面"}。尾帧：${shot.tail.trim() || "停住"}。`,
    people.length ? `人物：${people.join("")}` : "",
    propLines.length ? `道具：${propLines.join("")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const prompt = [
    narrative,
    capped.some((item) => item.role === "tail") ? "参考图里的上一镜尾帧，画面必须从那一帧接上。" : "",
    order ? `只使用这些实际附上的参考图，不要声称用了没附上的图。顺序：${order}。` : "这次没有附参考图。",
  ]
    .filter(Boolean)
    .join("\n");
  return { prompt, narrative, refs: capped, missing, used: capped.map((item) => item.label), slots };
}

export function clipPrompt(narrative: string, refs: { label: string }[]) {
  const lines = [
    "竖屏 9:16。第一帧 <IMAGE_0> 是这一镜已经生成的画面。视频从这一帧接上，不要切镜头，不要加字幕，不要换脸。",
  ];
  refs.forEach((ref, index) => {
    lines.push(`<IMAGE_${index + 1}> 是${ref.label}。对应的脸、道具或场景必须与这张参考图一致。`);
  });
  if (narrative.trim()) lines.push(narrative.trim());
  return lines.join("\n");
}
