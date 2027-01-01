import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appendCharge, CAPS, imageCharge } from "./account.ts";
import { clipPrompt, shotGenBrief } from "./gen-brief.ts";
import { SAMPLE_BOARD, parseBoard } from "./import-board.ts";
import {
  addShot,
  audioDigest,
  audioTracks,
  clipSpanNote,
  commitImport,
  conflictGaps,
  createProject,
  effectiveHead,
  exportSeconds,
  openingSeconds,
  patchProp,
  patchScene,
  shotGaps,
  shotProblems,
  shotStart,
  sanitizeStudio,
} from "./model.ts";
import { buildSrt } from "./srt.ts";
import { DEFAULT_STUDIO, type Project, type Shot } from "./types.ts";

describe("empty drafts", () => {
  it("refuses a blank title and creates a named project with no shots", () => {
    assert.equal(createProject({ title: "   " }).ok, false);
    const result = createProject({ title: "雨夜" });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.value.shots.length, 0);
  });
});

describe("board import", () => {
  it("keeps scene notes free of action sentences and slices quota", () => {
    assert.equal(parseBoard("镜号\t时长\n").ok, false);
    const parsed = parseBoard(SAMPLE_BOARD);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.plan.shots.length, 6);
    assert.equal(parsed.plan.scenes.length, 2);
    assert.equal(parsed.plan.scenes.every((scene) => scene.note === ""), true);
    assert.equal(parsed.plan.scenes.some((scene) => scene.note.includes("冲进")), false);
    assert.equal(parsed.plan.props.every((prop) => prop.locked === false), true);
    assert.equal(parsed.plan.hook, "雨夜里有人追信");
    assert.equal(parsed.plan.shots[1].bridge, true);
    assert.ok(parsed.plan.shots[1].bridgePropId);
    const bare = parseBoard("镜号\t时长\t动作\t台词\n1\t3\t冲进巷口站住\t信呢\n");
    assert.equal(bare.ok, true);
    if (!bare.ok) return;
    assert.equal(bare.plan.scenes.length, 0);
    assert.equal(bare.plan.shots[0].action, "冲进巷口站住");
    const noted = parseBoard("镜号\t场景\t场景说明\t动作\t台词\n1\t雨夜巷\t窄巷积水\t冲进巷口站住\t信呢\n");
    assert.equal(noted.ok, true);
    if (!noted.ok) return;
    assert.equal(noted.plan.scenes[0]?.note, "窄巷积水");
    const committed = commitImport({
      projects: [],
      studio: { ...DEFAULT_STUDIO, shotCap: 4 },
      projectId: null,
      title: "雨夜追信",
      logline: "",
      plan: parsed.plan,
      mode: "replace",
      warnings: parsed.warnings,
    });
    assert.equal(committed.ok, true);
    if (!committed.ok) return;
    assert.equal(committed.value.projects[0].shots.length, 4);
    assert.match(committed.value.notice, /其余 2 镜/);
  });
});

describe("continuity, props and ledger", () => {
  it("reads the previous tail and refuses an unlocked prop image", () => {
    const project = reel([
      { tail: "林晚回头", bridge: false, duration: 10 },
      { head: "别的", bridge: true, bridgePropId: "prop", propIds: ["prop"], duration: 10 },
      { duration: 10, bridge: true, bridgePropId: "prop", propIds: ["prop"] },
      { duration: 10, bridge: true, bridgePropId: "prop", propIds: ["prop"] },
    ]);
    assert.equal(effectiveHead(project, 1), "林晚回头");
    assert.ok(shotProblems(project, 1).some((item) => item.includes("道具")));
    assert.equal(conflictGaps(project).length > 0, true);
    const created = createProject({ title: "短" });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(addShot([created.value], { ...DEFAULT_STUDIO, shotCap: 0 }, created.value.id).ok, false);
    const locked = patchProp([project], project.id, "prop", { locked: true });
    assert.equal(locked.ok, false);
    const withImage = patchProp([project], project.id, "prop", { imageDataUrl: "data:image/jpeg;base64,aaa", locked: true });
    assert.equal(withImage.ok, true);
  });

  it("books on the server price list and cannot clear or raise the cap", () => {
    const first = appendCharge([], {
      id: "a",
      at: 1,
      projectId: "p",
      title: "雨夜",
      detail: "来源 带字幕成片 · 扣 13 秒",
      ref: "export-test-0001",
      kind: "export",
      amount: 12.2,
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.equal(first.rows[0]?.amount, 13);
    assert.equal(first.rows[0]?.unit, "秒");
    const again = appendCharge(first.rows, {
      id: "b",
      at: 2,
      projectId: "p",
      title: "雨夜",
      detail: "重复",
      ref: "export-test-0001",
      kind: "export",
      amount: 13,
    });
    assert.equal(again.ok, true);
    if (!again.ok) return;
    assert.equal(again.duplicate, true);
    assert.equal(again.rows.length, 1);
    const broke = appendCharge(
      [{ id: "c", at: 0, kind: "export", projectId: "p", title: "雨夜", amount: CAPS.exportSec - 1, unit: "秒", detail: "已用", ref: "export-test-0002" }],
      { id: "d", at: 3, projectId: "p", title: "雨夜", detail: "x", ref: "export-test-0003", kind: "export", amount: 3 },
    );
    assert.equal(broke.ok, false);
    const frozen = sanitizeStudio({ shotCap: 999, exportCapSec: 9, exportUsedSec: 0, ledger: [] });
    assert.equal(frozen.shotCap, CAPS.shot);
    assert.equal(frozen.exportCapSec, CAPS.exportSec);
    assert.equal(imageCharge().amount, 1);
  });
});

describe("subtitles and generation brief", () => {
  it("places cues on the full timeline and names locked references", () => {
    const parsed = parseBoard(SAMPLE_BOARD);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const project: Project = {
      id: "p",
      title: "雨夜追信",
      coverTitle: "雨夜追信",
      logline: "",
      hook: parsed.plan.hook,
      createdAt: 0,
      updatedAt: 0,
      characters: parsed.plan.characters.map((character) =>
        character.name === "林晚" ? { ...character, lookDataUrl: "data:image/jpeg;base64,face", faceLocked: true } : character,
      ),
      props: parsed.plan.props.map((prop) => ({ ...prop, imageDataUrl: "data:image/jpeg;base64,prop", locked: true })),
      scenes: parsed.plan.scenes.map((scene) => ({ ...scene, imageDataUrl: "data:image/jpeg;base64,scene", locked: true })),
      shots: parsed.plan.shots,
    };
    project.shots[0].stillDataUrl = "data:image/jpeg;base64,tail";
    assert.equal(openingSeconds(project), 3);
    assert.match(buildSrt(project), /00:00:03,100 --> 00:00:06,900/);
    assert.equal(shotStart(project, 0), 3);
    assert.ok(exportSeconds(project) > 30);
    const first = shotGenBrief(project, 0);
    const second = shotGenBrief(project, 1);
    assert.ok(first.used.some((item) => item.includes("锁脸")));
    assert.ok(first.slots.some((slot) => slot.group === "场景" && slot.state === "carry"));
    assert.ok(first.slots.some((slot) => slot.group === "服装" && slot.state === "carry"));
    const unlockedScene = shotGenBrief({ ...project, scenes: project.scenes.map((scene) => ({ ...scene, locked: false })) }, 0);
    assert.equal(unlockedScene.used.some((item) => item.includes("场景")), false);
    assert.ok(unlockedScene.slots.some((slot) => slot.group === "场景" && slot.state === "missing"));
    assert.ok(first.used.some((item) => item.includes("道具")));
    assert.match(first.prompt, /墨色风衣/);
    assert.match(first.prompt, /林晚锁脸/);
    assert.ok(second.used.includes("上一镜尾帧"));
    assert.match(clipPrompt(second.narrative, second.refs), /<IMAGE_0>/);
    assert.match(clipPrompt(second.narrative, second.refs), /<IMAGE_1> 是上一镜尾帧/);
    const unlocked = shotGenBrief(
      {
        ...project,
        characters: project.characters.map((character) => ({ ...character, faceLocked: false, lookDataUrl: null, costumeLocked: false })),
        props: project.props.map((prop) => ({ ...prop, locked: false, imageDataUrl: null })),
        scenes: project.scenes.map((scene) => ({ ...scene, imageDataUrl: null, locked: false })),
        shots: project.shots.map((item) => ({ ...item, stillDataUrl: null })),
      },
      0,
    );
    assert.equal(unlocked.used.length, 0);
    assert.doesNotMatch(unlocked.prompt, /脸必须与参考图/);
    assert.doesNotMatch(unlocked.prompt, /墨色风衣/);
    assert.match(unlocked.prompt, /这次没有附参考图/);
    const gaps = shotGaps(project, 0);
    assert.equal(gaps.optional.some((item) => item.includes("锁脸")), false);
    const bare = shotGaps(
      { ...project, shots: project.shots.map((item) => ({ ...item, expression: "", tail: "" })) },
      0,
    );
    assert.ok(bare.required.some((item) => item.includes("表情")));
    assert.equal(bare.required.some((item) => item.includes("起承收") && !item.includes("起承转收")), false);
    const withAudio = {
      ...project,
      shots: project.shots.map((item, index) =>
        index === 0
          ? {
              ...item,
              lines: [
                { ...item.lines[0], audioDataUrl: "data:audio/mpeg;base64,aaa", audioFrom: "tts" as const },
                { ...item.lines[0], id: "mic", audioDataUrl: "data:audio/webm;base64,bbb", audioFrom: "mic" as const, speakerId: project.characters[1]?.id ?? null },
                { ...item.lines[0], id: "file", audioDataUrl: "data:audio/wav;base64,ccc", audioFrom: "file" as const },
              ],
            }
          : item,
      ),
    };
    const digest = audioDigest(audioTracks(withAudio));
    assert.match(digest, /合成女声：第 1 镜/);
    assert.match(digest, /自录：第 1 镜/);
    assert.match(digest, /上传：第 1 镜/);
    assert.match(clipSpanNote(6, 4), /裁到分镜时长/);
    assert.match(clipSpanNote(1, 4), /停在最后一帧/);
    assert.equal(clipSpanNote(4, 4), "");
    const lockedScene = patchScene([project], project.id, project.scenes[0].id, { locked: true });
    assert.equal(lockedScene.ok, true);
    if (!lockedScene.ok) return;
    const renamed = patchScene(lockedScene.value, project.id, project.scenes[0].id, { name: "别的巷" });
    assert.equal(renamed.ok, false);
  });
});

function reel(partials: Partial<Shot>[]): Project {
  return {
    id: "p",
    title: "测",
    coverTitle: "测",
    logline: "",
    hook: "钩子",
    createdAt: 0,
    updatedAt: 0,
    characters: [],
    props: [{ id: "prop", name: "信", note: "", imageDataUrl: null, locked: false }],
    scenes: [{ id: "scene", name: "巷", note: "", imageDataUrl: null, locked: false }],
    shots: partials.map(
      (partial, index) =>
        ({
          id: `s${index}`,
          sceneId: "scene",
          expression: "冷",
          motivation: "要走",
          action: "站住",
          beat: "承",
          duration: 10,
          head: "起幅",
          tail: "落幅",
          bridge: false,
          bridgePropId: null,
          conflict: false,
          conflictNote: "",
          propIds: [],
          characterIds: [],
          lines: [],
          qc: "pending",
          qcNote: "",
          stillDataUrl: null,
          clipDataUrl: null,
          ...partial,
        }) as Shot,
    ),
  };
}
