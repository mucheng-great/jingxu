import { useEffect, useRef, useState } from "react";
import { imageCharge, priceLabel, videoCharge, IMAGE_MODEL, VIDEO_MODEL } from "@/lib/drama/account";
import { shotGenBrief } from "@/lib/drama/gen-brief";
import { generateShotStill, startShotClip, takeShotClip } from "@/lib/drama/generate";
import { clipSpanNote, effectiveHead, shotGaps } from "@/lib/drama/model";
import { blobToDataUrl, compressImage, shrinkDataUrl } from "@/lib/drama/media";
import { useDesk } from "@/lib/drama/store";
import type { Beat, Project, Shot } from "@/lib/drama/types";
import { Button, Dialog, Field, Notice, areaClass, inputClass } from "./ui";

const BEATS: Beat[] = ["起", "承", "转", "收"];

export function ShotPanel({ project, shot, onOpenAsset, onJump, genAsk = 0, onGenAskHandled }: { project: Project; shot: Shot | null; onOpenAsset?: (focus: "cast" | "props" | "scenes") => void; onJump?: (field: string) => void; genAsk?: number; onGenAskHandled?: () => void }) {
  const desk = useDesk();
  if (!shot) {
    return (
      <div className="grid gap-3">
        <p className="text-pretty text-muted">封面占成片开头。钩子用大白字压在封面上，正好前三秒。分镜从下面加，不会空着自动建。</p>
        <Field label="封面标题">
          <input className={inputClass} value={project.coverTitle} onChange={(event) => desk.updateMeta(project.id, { coverTitle: event.target.value })} />
        </Field>
        <Field label="前 3 秒钩子">
          <input className={inputClass} value={project.hook} onChange={(event) => desk.updateMeta(project.id, { hook: event.target.value })} />
        </Field>
        <Field label="日志">
          <textarea className={areaClass} value={project.logline} onChange={(event) => desk.updateMeta(project.id, { logline: event.target.value })} />
        </Field>
        <Button
          onClick={() => {
            const result = desk.addShot(project.id);
            if (!result.ok) return;
          }}
        >
          加一镜
        </Button>
      </div>
    );
  }
  const index = project.shots.findIndex((item) => item.id === shot.id);
  const head = effectiveHead(project, index);
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => desk.addShot(project.id)}>加一镜</Button>
        <Button variant="line" onClick={() => desk.moveShot(project.id, shot.id, -1)}>上移</Button>
        <Button variant="line" onClick={() => desk.moveShot(project.id, shot.id, 1)}>下移</Button>
        <Button variant="danger" onClick={() => desk.deleteShot(project.id, shot.id)}>删除这镜</Button>
      </div>
      <GenerateBox project={project} shot={shot} index={index} genAsk={genAsk} onGenAskHandled={onGenAskHandled} />
      <ShotMedia projectId={project.id} shot={shot} />
      <Field label="时长（秒）">
        <input id="field-duration" className={inputClass} type="number" min={0.5} max={60} step={0.5} value={shot.duration} onChange={(event) => desk.updateShot(project.id, shot.id, { duration: Number(event.target.value) })} />
      </Field>
      <div id="field-beat" tabIndex={-1} className="outline-none">
        <p className="mb-1 text-sm text-muted">起承转收</p>
        <div className="flex flex-wrap gap-2">
          {BEATS.map((beat) => (
            <Button key={beat} variant={shot.beat === beat ? "ink" : "line"} onClick={() => desk.updateShot(project.id, shot.id, { beat })}>
              {beat}
            </Button>
          ))}
        </div>
      </div>
      <Field label="场景库" hint="场景说明只写地点，不写这一镜的动作。">
        <select id="field-scene" className={inputClass} value={shot.sceneId ?? ""} onChange={(event) => desk.updateShot(project.id, shot.id, { sceneId: event.target.value || null })}>
          <option value="">从场景库选</option>
          {project.scenes.map((scene) => (
            <option key={scene.id} value={scene.id}>
              {scene.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="表情">
        <input id="field-expression" className={inputClass} value={shot.expression} onChange={(event) => desk.updateShot(project.id, shot.id, { expression: event.target.value })} />
      </Field>
      <Field label="动机">
        <input id="field-motivation" className={inputClass} value={shot.motivation} onChange={(event) => desk.updateShot(project.id, shot.id, { motivation: event.target.value })} />
      </Field>
      <Field label="动作">
        <textarea id="field-action" className={areaClass} value={shot.action} onChange={(event) => desk.updateShot(project.id, shot.id, { action: event.target.value })} />
      </Field>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" checked={shot.conflict} onChange={(event) => desk.updateShot(project.id, shot.id, { conflict: event.target.checked })} />
        这镜是冲突点（每 30 秒要有一场）
      </label>
      {shot.conflict ? (
        <Field label="冲突是什么">
          <input className={inputClass} value={shot.conflictNote} onChange={(event) => desk.updateShot(project.id, shot.id, { conflictNote: event.target.value })} />
        </Field>
      ) : null}
      <Field label="首帧" hint={shot.bridge ? "这镜承接上一镜尾帧。" : "不承接时，写成和上一镜尾帧一样。"}>
        <input id="field-head" className={inputClass} value={shot.bridge ? head : shot.head} readOnly={shot.bridge} onChange={(event) => desk.updateShot(project.id, shot.id, { head: event.target.value })} />
      </Field>
      <Field label="尾帧">
        <input id="field-tail" className={inputClass} value={shot.tail} onChange={(event) => desk.updateShot(project.id, shot.id, { tail: event.target.value })} />
      </Field>
      {index > 0 ? (
        <>
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" checked={shot.bridge} onChange={(event) => desk.bridgeShot(project.id, shot.id, event.target.checked, shot.bridgePropId)} />
            尾帧接首帧
          </label>
          <Field label="串场道具">
            <select className={inputClass} value={shot.bridgePropId ?? ""} onChange={(event) => desk.bridgeShot(project.id, shot.id, true, event.target.value || null)}>
              <option value="">选一件已锁的道具</option>
              {project.props.map((prop) => (
                <option key={prop.id} value={prop.id}>
                  {prop.name}
                  {prop.locked ? " · 已锁" : " · 未锁"}
                </option>
              ))}
            </select>
          </Field>
        </>
      ) : null}
      <ChipRow
        label="出镜角色"
        empty="还没有，先去资产里加"
        onEmpty={() => onOpenAsset?.("cast")}
        items={project.characters.map((character) => ({ id: character.id, name: character.name }))}
        selected={shot.characterIds}
        onToggle={(id) => {
          const characterIds = shot.characterIds.includes(id) ? shot.characterIds.filter((item) => item !== id) : [...shot.characterIds, id];
          desk.updateShot(project.id, shot.id, { characterIds });
        }}
      />
      <ChipRow
        label="这镜用到的道具"
        empty="还没有，先去资产里加"
        onEmpty={() => onOpenAsset?.("props")}
        items={project.props.map((prop) => ({ id: prop.id, name: prop.locked ? `${prop.name}·已锁` : prop.name }))}
        selected={shot.propIds}
        onToggle={(id) => {
          const propIds = shot.propIds.includes(id) ? shot.propIds.filter((item) => item !== id) : [...shot.propIds, id];
          desk.updateShot(project.id, shot.id, { propIds });
        }}
      />
      <GapNote project={project} index={index} onJump={onJump} />
    </div>
  );
}

function GenerateBox({ project, shot, index, genAsk, onGenAskHandled }: { project: Project; shot: Shot; index: number; genAsk: number; onGenAskHandled?: () => void }) {
  const desk = useDesk();
  const brief = shotGenBrief(project, index);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");
  const [pending, setPending] = useState<"image" | "video" | null>(null);
  const [armScene, setArmScene] = useState(false);
  const handled = useRef(onGenAskHandled);
  handled.current = onGenAskHandled;
  const title = project.coverTitle || project.title;
  const imagePrice = imageCharge();
  const videoPrice = videoCharge(shot.duration);
  const account = desk.account;
  const asking = pending === "video" ? videoPrice : imagePrice;
  const left = pending === "video" ? account.left.video : account.left.image;
  const model = pending === "video" ? VIDEO_MODEL : IMAGE_MODEL;
  const sceneMissing = brief.slots.some((slot) => slot.group === "场景" && slot.state === "missing");

  useEffect(() => {
    if (genAsk <= 0) return;
    setArmScene(false);
    setPending("image");
    handled.current?.();
  }, [genAsk]);

  async function still() {
    if (!account.ready || account.error) {
      setMessage(account.error || "账还在读，这次不提交，也不扣额度。");
      return;
    }
    setBusy("画面");
    setPending(null);
    setMessage("已确认，正在生成。取消过的确认没有扣额度。");
    try {
      const images = [];
      for (const ref of brief.refs) images.push({ label: ref.label, dataUrl: await shrinkDataUrl(ref.dataUrl) });
      const carried = brief.slots.filter((slot) => slot.state === "carry").map((slot) => `${slot.group} ${slot.label}`);
      const missing = brief.slots.filter((slot) => slot.state === "missing").map((slot) => `${slot.group} ${slot.label}`);
      const result = await generateShotStill({
        data: {
          prompt: brief.prompt,
          images,
          ref: `image-${crypto.randomUUID()}`,
          title,
          detail: `来源 第 ${index + 1} 镜画面 · 扣 1 次 · 带上 ${carried.join("、") || "无锁定图"}`,
        },
      });
      if (!result.ok) {
        setMessage(result.error);
        await desk.reloadAccount();
        return;
      }
      const url = `data:${result.mime};base64,${result.b64}`;
      desk.acceptGeneration(project.id, shot.id, {
        kind: "image",
        model: result.model,
        carried,
        missing,
        dataUrl: url,
        note: "预览已换成这张画面。",
      });
      await desk.reloadAccount();
      setMessage("预览已换成这张真实画面。生成记录留在下面。");
    } catch {
      setMessage("画面没生成。没有入账。");
    } finally {
      setBusy("");
    }
  }

  async function clip() {
    if (!shot.stillDataUrl) {
      setMessage("先生成这一镜的画面。视频以这张画面为第一帧。");
      setPending(null);
      return;
    }
    if (!account.ready || account.error) {
      setMessage(account.error || "账还在读，这次不提交，也不扣额度。");
      return;
    }
    setBusy("视频");
    setPending(null);
    setMessage("已确认，正在做视频。取消过的确认没有扣额度。");
    try {
      const imageDataUrl = await shrinkDataUrl(shot.stillDataUrl, 768);
      const references = [];
      for (const ref of brief.refs) references.push({ label: ref.label, dataUrl: await shrinkDataUrl(ref.dataUrl) });
      const carried = brief.slots.filter((slot) => slot.state === "carry").map((slot) => `${slot.group} ${slot.label}`);
      const missing = brief.slots.filter((slot) => slot.state === "missing").map((slot) => `${slot.group} ${slot.label}`);
      const started = await startShotClip({ data: { narrative: brief.narrative, imageDataUrl, references, duration: shot.duration } });
      if (!started.ok) {
        setMessage(started.error);
        return;
      }
      for (let i = 0; i < 40; i++) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        const step = await takeShotClip({
          data: {
            requestId: started.requestId,
            duration: started.duration,
            title,
            detail: `来源 第 ${index + 1} 镜视频 · 扣 ${started.duration} 秒 · 带上 ${carried.join("、") || "仅本镜画面"}`,
          },
        });
        if (!step.ok) {
          setMessage(step.error);
          await desk.reloadAccount();
          return;
        }
        if (step.status === "pending") {
          setMessage(`视频还在画，已等 ${(i + 1) * 2} 秒。还没入账。`);
          continue;
        }
        const url = `data:${step.mime};base64,${step.b64}`;
        desk.acceptGeneration(project.id, shot.id, {
          kind: "video",
          model: step.model,
          carried,
          missing,
          dataUrl: url,
          note: "预览改播这段视频。",
        });
        await desk.reloadAccount();
        setMessage("视频已收下，预览会播这段。生成记录留在下面。");
        return;
      }
      setMessage("视频等太久了。如果没做成，不会入账。");
    } catch {
      setMessage("视频没生成。没有入账。");
    } finally {
      setBusy("");
    }
  }

  return (
    <div id="gen-box" className="grid gap-3 rounded-2xl border border-line bg-card p-3">
      <h3 className="font-serif text-xl">这一镜的画面</h3>
      <p className="text-sm text-pretty text-muted">点生成只打开确认。取消不扣额度。确认后才提交，预览会换成真实画面。</p>
      {shot.stillDataUrl ? <img src={shot.stillDataUrl} alt="这一镜已生成的画面" className="aspect-[9/16] w-28 rounded-lg object-cover" /> : <p className="text-sm text-muted">预览上会写「第 {index + 1} 镜未生成」，直到这里有画面。</p>}
      {message ? <Notice>{message}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <Button className="h-auto flex-col items-start py-2 text-left" disabled={!!busy} onClick={() => setPending("image")}>
          <span>{busy === "画面" ? "正在画" : shot.stillDataUrl ? "重画这一镜" : "生成画面"}</span>
          <span className="text-xs font-normal">{account.ready ? priceLabel(imagePrice, account.left.image) : "账在读"}</span>
        </Button>
        <Button className="h-auto flex-col items-start py-2 text-left" variant="line" disabled={!!busy} onClick={() => setPending("video")}>
          <span>{busy === "视频" ? "正在做视频" : shot.clipDataUrl ? "重做视频" : "生成视频"}</span>
          <span className="text-xs font-normal">{account.ready ? priceLabel(videoPrice, account.left.video) : "账在读"}</span>
        </Button>
      </div>
      <div>
        <p className="mb-1 text-sm text-muted">生成记录</p>
        {shot.gens?.length ? (
          <ul className="grid gap-2 text-sm">
            {shot.gens.map((record) => (
              <li key={record.id} className="border-b border-line pb-2">
                {record.kind === "image" ? "画面" : "视频"} · {record.model}
                <span className="block text-muted">带上 {record.carried.join("、") || "无锁定图"}</span>
                {record.missing.length ? <span className="block text-cinnabar">缺 {record.missing.join("、")}</span> : null}
                <span className="block text-muted">{record.note}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">还没有生成记录。打开确认面板不会扣额度。</p>
        )}
      </div>
      <Dialog
        open={!!pending}
        title={pending === "video" ? "确认生成视频" : "确认生成画面"}
        onClose={() => {
          setPending(null);
          setArmScene(false);
        }}
      >
        <div className="grid gap-3">
          <p className="text-sm">模型 {model}</p>
          <p className="text-sm tabular-nums">{account.ready ? priceLabel(asking, left) : "账还在读，确认键不会提交。"}</p>
          <ul className="grid gap-2">
            {brief.slots.map((slot) => (
              <li key={slot.id} className={slot.state === "missing" ? "text-sm text-cinnabar" : slot.state === "skip" ? "text-sm text-muted" : "text-sm"}>
                <span className="font-medium">{slot.group}</span> {slot.label} · {slot.detail}
                {slot.thumb ? <img src={slot.thumb} alt="" className="mt-1 h-16 w-10 rounded object-cover" /> : null}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">缺的是红色。取消不扣额度，确认后才提交。</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="line" onClick={() => { setPending(null); setArmScene(false); }}>取消（不扣额度）</Button>
            <Button
              disabled={!account.ready || !!account.error || asking.amount > left}
              onClick={() => {
                if (sceneMissing && !armScene) {
                  setArmScene(true);
                  return;
                }
                void (pending === "video" ? clip() : still());
              }}
            >
              {sceneMissing ? (armScene ? "再确认一次，会扣额度" : "缺场景，仍然提交") : "确认提交"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

function ShotMedia({ projectId, shot }: { projectId: string; shot: Shot }) {
  const desk = useDesk();
  const [message, setMessage] = useState("");
  const [clipSeconds, setClipSeconds] = useState(0);
  useEffect(() => {
    if (!shot.clipDataUrl) {
      setClipSeconds(0);
      return;
    }
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => setClipSeconds(Number.isFinite(video.duration) ? video.duration : 0);
    video.onerror = () => setClipSeconds(0);
    video.src = shot.clipDataUrl;
    return () => {
      video.removeAttribute("src");
    };
  }, [shot.clipDataUrl]);
  const note = clipSpanNote(clipSeconds, shot.duration);

  async function uploadStill(file: File) {
    if (!file.type.startsWith("image/")) {
      setMessage("关键帧要是图片。");
      return;
    }
    if (file.size > 32 * 1024 * 1024) {
      setMessage("这张图超过 32MB，没有收。");
      return;
    }
    try {
      const url = await compressImage(file, 1080);
      const error = desk.updateShot(projectId, shot.id, { stillDataUrl: url });
      setMessage(error || "关键帧已换上。预览和导出会用这张图，不扣额度。");
    } catch {
      setMessage("关键帧没读上。");
    }
  }

  async function uploadClip(file: File) {
    const named = /\.(mp4|webm)$/i.test(file.name) || /mp4|webm/i.test(file.type);
    if (!named) {
      setMessage("视频只收 MP4 和 WebM。");
      return;
    }
    if (file.size > 32 * 1024 * 1024) {
      setMessage("这段视频超过 32MB，没有收。");
      return;
    }
    try {
      const url = await blobToDataUrl(file);
      const seconds = await measureVideo(url);
      const error = desk.updateShot(projectId, shot.id, { clipDataUrl: url });
      const fit = clipSpanNote(seconds, shot.duration);
      setMessage(error || `视频已换上，不扣额度。${fit || "时长和这一镜差不多。"} 同一镜有关键帧时，预览和导出优先用视频。`);
    } catch {
      setMessage("视频没读上。");
    }
  }

  return (
    <div className="grid gap-3 rounded-2xl border border-line bg-card p-3">
      <h3 className="font-serif text-xl">外部素材</h3>
      <p className="text-sm text-pretty text-muted">关键帧和视频在外面做好再传进来。上传不扣额度。有视频时优先用视频，没有视频才用关键帧。</p>
      {message ? <Notice>{message}</Notice> : null}
      {shot.stillDataUrl ? <img src={shot.stillDataUrl} alt="这一镜的关键帧" className="aspect-[9/16] w-28 rounded-lg object-cover" /> : <p className="text-sm text-muted">还没有关键帧。没有画面时预览会写「未生成」。</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="line" onClick={() => document.getElementById(`still-file-${shot.id}`)?.click()}>{shot.stillDataUrl ? "替换关键帧" : "上传关键帧"}</Button>
        {shot.stillDataUrl ? (
          <Button
            variant="ghost"
            onClick={() => {
              const error = desk.updateShot(projectId, shot.id, { stillDataUrl: null });
              setMessage(error || "关键帧已去掉。");
            }}
          >
            删除关键帧
          </Button>
        ) : null}
        <input
          id={`still-file-${shot.id}`}
          className="hidden"
          type="file"
          accept="image/*"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void uploadStill(file);
          }}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="line" onClick={() => document.getElementById(`clip-file-${shot.id}`)?.click()}>{shot.clipDataUrl ? "替换视频" : "上传视频"}</Button>
        {shot.clipDataUrl ? (
          <Button
            variant="ghost"
            onClick={() => {
              const error = desk.updateShot(projectId, shot.id, { clipDataUrl: null });
              setMessage(error || "视频已去掉。");
            }}
          >
            删除视频
          </Button>
        ) : null}
        <input
          id={`clip-file-${shot.id}`}
          className="hidden"
          type="file"
          accept="video/mp4,video/webm,.mp4,.webm"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void uploadClip(file);
          }}
        />
      </div>
      {shot.clipDataUrl ? <p className="text-sm text-muted">这一镜有视频。预览点播放就能看，导出用这段画面。</p> : null}
      {note ? <Notice>{note}</Notice> : null}
      {shot.clipDataUrl && shot.stillDataUrl ? <p className="text-sm text-muted">同一镜有关键帧和视频时，优先用视频。</p> : null}
    </div>
  );
}

function measureVideo(url: string) {
  return new Promise<number>((resolve) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => resolve(Number.isFinite(video.duration) ? video.duration : 0);
    video.onerror = () => resolve(0);
    video.src = url;
  });
}

export function GapNote({ project, index, onJump }: { project: Project; index: number; onJump?: (field: string) => void }) {
  const gaps = shotGaps(project, index);
  const [open, setOpen] = useState(false);
  if (!gaps.required.length && !gaps.optional.length) return <Notice>必填齐了，可以送检。</Notice>;
  return (
    <div className="grid gap-2">
      {gaps.required.length ? (
        <div className="grid gap-1 rounded-xl bg-paper px-3 py-2 ring-1 ring-line">
          <p className="text-sm text-muted">必填</p>
          {gaps.required.map((item) => {
            const field = gapField(item);
            return (
              <button
                key={item}
                type="button"
                className="min-h-11 text-left text-sm text-cinnabar underline disabled:no-underline"
                disabled={!field}
                onClick={() => field && onJump?.(field)}
              >
                {item}
              </button>
            );
          })}
        </div>
      ) : (
        <Notice>必填齐了。</Notice>
      )}
      {gaps.optional.length ? (
        <>
          <button type="button" className="min-h-11 text-left text-sm text-cinnabar" onClick={() => setOpen((value) => !value)}>
            {open ? "收起选填" : `选填 ${gaps.optional.length} 项，先折叠`}
          </button>
          {open ? <Notice>选填：{gaps.optional.join("")}</Notice> : null}
        </>
      ) : null}
    </div>
  );
}

function gapField(text: string) {
  if (text.includes("时长")) return "field-duration";
  if (text.includes("表情")) return "field-expression";
  if (text.includes("动机")) return "field-motivation";
  if (text.includes("动作")) return "field-action";
  if (text.includes("起承")) return "field-beat";
  if (text.includes("场景")) return "field-scene";
  if (text.includes("钩子")) return "field-hook";
  if (text.includes("尾帧")) return "field-tail";
  if (text.includes("首帧")) return "field-head";
  return "";
}

function ChipRow({
  label,
  items,
  selected,
  onToggle,
  empty,
  onEmpty,
}: {
  label: string;
  items: { id: string; name: string }[];
  selected: string[];
  onToggle: (id: string) => void;
  empty?: string;
  onEmpty?: () => void;
}) {
  return (
    <div>
      <p className="mb-1 text-sm text-muted">{label}</p>
      {items.length === 0 ? (
        <button type="button" className="min-h-11 text-left text-sm text-cinnabar underline" onClick={onEmpty}>
          {empty || "还没有，先去资产里加"}
        </button>
      ) : (
        <div className="flex flex-wrap gap-2">
          {items.map((item) => (
            <Button key={item.id} variant={selected.includes(item.id) ? "ink" : "line"} onClick={() => onToggle(item.id)}>{item.name}</Button>
          ))}
        </div>
      )}
    </div>
  );
}

