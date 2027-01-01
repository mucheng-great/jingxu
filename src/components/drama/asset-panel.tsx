import { useState } from "react";
import { Lock, LockOpen } from "lucide-react";
import { propUsage, sceneUsage, voiceLabel } from "@/lib/drama/model";
import { compressImage } from "@/lib/drama/media";
import { useDesk } from "@/lib/drama/store";
import type { Project, VoiceGender } from "@/lib/drama/types";
import { fixedVoiceLabel } from "@/lib/drama/voices";
import { Button, Field, Notice, areaClass, inputClass } from "./ui";

export function AssetPanel({ project, focus = "cast" }: { project: Project; focus?: "cast" | "props" | "scenes" }) {
  return <AssetBody key={focus} project={project} focus={focus} />;
}

function AssetBody({ project, focus }: { project: Project; focus: "cast" | "props" | "scenes" }) {
  const [tab, setTab] = useState<"cast" | "props" | "scenes">(focus);
  return (
    <div className="grid gap-4">
      <div className="flex gap-2">
        <Button variant={tab === "cast" ? "ink" : "line"} onClick={() => setTab("cast")}>角色</Button>
        <Button variant={tab === "props" ? "ink" : "line"} onClick={() => setTab("props")}>道具</Button>
        <Button variant={tab === "scenes" ? "ink" : "line"} onClick={() => setTab("scenes")}>场景</Button>
      </div>
      {tab === "cast" ? <div id="asset-cast"><Cast project={project} /></div> : null}
      {tab === "props" ? <div id="asset-props"><Props project={project} /></div> : null}
      {tab === "scenes" ? <div id="asset-scenes"><Scenes project={project} /></div> : null}
    </div>
  );
}

function Upload({ label, disabled, onFile }: { label: string; disabled?: boolean; onFile: (file: File) => void }) {
  return (
    <label className={`inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-card px-4 text-sm ${disabled ? "opacity-50" : ""}`}>
      {label}
      <input
        className="sr-only"
        type="file"
        accept="image/*"
        disabled={disabled}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.target.value = "";
        }}
      />
    </label>
  );
}

function Cast({ project }: { project: Project }) {
  const desk = useDesk();
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  return (
    <div className="grid gap-3">
      <div className="flex gap-2">
        <input className={inputClass} value={name} placeholder="角色名" onChange={(event) => setName(event.target.value)} />
        <Button className="shrink-0 whitespace-nowrap" onClick={() => { const error = desk.addCharacter(project.id, name); setMessage(error); if (!error) setName(""); }}>加入</Button>
      </div>
      {message ? <Notice>{message}</Notice> : null}
      {project.characters.map((character) => (
        <article key={character.id} className="grid gap-3 rounded-2xl border border-line bg-card p-3">
          <div className="flex gap-3">
            <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-ink text-paper">
              {character.lookDataUrl ? <img src={character.lookDataUrl} alt="" className="h-full w-full object-cover" /> : <span className="font-serif text-2xl">{character.name.slice(-1)}</span>}
            </div>
            <Field label="名字">
              <input className={inputClass} value={character.name} onChange={(event) => setMessage(desk.updateCharacter(project.id, character.id, { name: event.target.value }))} />
            </Field>
          </div>
          <Upload
            label={character.faceLocked ? "脸已锁" : "上传固定形象"}
            disabled={character.faceLocked}
            onFile={(file) => {
              void compressImage(file).then((lookDataUrl) => setMessage(desk.updateCharacter(project.id, character.id, { lookDataUrl }))).catch(() => setMessage("这张图读不了。"));
            }}
          />
          <Button variant={character.faceLocked ? "ink" : "line"} onClick={() => setMessage(desk.updateCharacter(project.id, character.id, { faceLocked: !character.faceLocked }))}>
            {character.faceLocked ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
            {character.faceLocked ? "解锁脸" : "锁脸"}
          </Button>
          <Field label="服装">
            <input className={inputClass} value={character.costume} disabled={character.costumeLocked} onChange={(event) => desk.updateCharacter(project.id, character.id, { costume: event.target.value })} />
          </Field>
          <Button variant={character.costumeLocked ? "ink" : "line"} onClick={() => setMessage(desk.updateCharacter(project.id, character.id, { costumeLocked: !character.costumeLocked }))}>
            {character.costumeLocked ? "解锁服装" : "锁服装"}
          </Button>
          <div className="flex flex-wrap gap-2">
            {(["female", "male"] as VoiceGender[]).map((voice) => (
              <Button key={voice} variant={character.voice === voice ? "ink" : "line"} disabled={character.voiceLocked} onClick={() => desk.updateCharacter(project.id, character.id, { voice })}>
                {fixedVoiceLabel(voice)}
              </Button>
            ))}
            <Button variant={character.voiceLocked ? "primary" : "line"} onClick={() => desk.updateCharacter(project.id, character.id, { voiceLocked: !character.voiceLocked })}>
              {character.voiceLocked ? `${voiceLabel(character.voice)}已锁` : "锁定音色"}
            </Button>
          </div>
          <Button variant="ghost" onClick={() => desk.deleteCharacter(project.id, character.id)}>删除角色</Button>
        </article>
      ))}
    </div>
  );
}

function Props({ project }: { project: Project }) {
  const desk = useDesk();
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  return (
    <div className="grid gap-3">
      <div className="flex gap-2">
        <input className={inputClass} value={name} placeholder="道具名" onChange={(event) => setName(event.target.value)} />
        <Button className="shrink-0 whitespace-nowrap" onClick={() => { const error = desk.addProp(project.id, name); setMessage(error); if (!error) setName(""); }}>加入</Button>
      </div>
      {message ? <Notice>{message}</Notice> : null}
      {project.props.map((prop) => {
        const usage = propUsage(project, prop.id);
        return (
          <article key={prop.id} className="grid gap-3 rounded-2xl border border-line bg-card p-3">
            <Field label="名字">
              <input className={inputClass} value={prop.name} disabled={prop.locked} onChange={(event) => setMessage(desk.updateProp(project.id, prop.id, { name: event.target.value }))} />
            </Field>
            <Field label="备注">
              <input className={inputClass} value={prop.note} onChange={(event) => desk.updateProp(project.id, prop.id, { note: event.target.value })} />
            </Field>
            {prop.imageDataUrl ? <img src={prop.imageDataUrl} alt="" className="h-24 w-24 rounded-lg object-cover" /> : <p className="text-sm text-muted">还没有固定图。没图不能锁。</p>}
            <Upload
              label={prop.locked ? "固定图已锁" : "上传道具固定图"}
              disabled={prop.locked}
              onFile={(file) => {
                void compressImage(file).then((imageDataUrl) => setMessage(desk.updateProp(project.id, prop.id, { imageDataUrl }))).catch(() => setMessage("这张图读不了。"));
              }}
            />
            <p className="text-sm text-muted">出镜 {usage.shots} 镜 · 串场 {usage.bridges} 次</p>
            <div className="flex flex-wrap gap-2">
              <Button variant={prop.locked ? "ink" : "line"} onClick={() => setMessage(desk.updateProp(project.id, prop.id, { locked: !prop.locked }))}>
                {prop.locked ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
                {prop.locked ? "解锁道具" : "锁道具"}
              </Button>
              <Button variant="ghost" onClick={() => desk.deleteProp(project.id, prop.id)}>删除</Button>
            </div>
          </article>
        );
      })}
    </div>
  );
}

function Scenes({ project }: { project: Project }) {
  const desk = useDesk();
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  return (
    <div className="grid gap-3">
      <Field label="场景名">
        <input className={inputClass} value={name} onChange={(event) => setName(event.target.value)} />
      </Field>
      <Field label="场景说明" hint="只写地点和空间。不要把某一镜的动作句写进来。">
        <textarea className={areaClass} value={note} onChange={(event) => setNote(event.target.value)} />
      </Field>
      <Button
        onClick={() => {
          const result = desk.addScene(project.id, name, note);
          if (!result.ok) setMessage(result.message);
          else {
            setMessage("已放进场景库。");
            setName("");
            setNote("");
          }
        }}
      >
        收入场景库
      </Button>
      {message ? <Notice>{message}</Notice> : null}
      {project.scenes.map((scene) => (
        <article key={scene.id} className="grid gap-3 rounded-2xl border border-line bg-card p-3">
          <Field label="名字">
            <input className={inputClass} value={scene.name} disabled={scene.locked} onChange={(event) => setMessage(desk.updateScene(project.id, scene.id, { name: event.target.value }))} />
          </Field>
          <Field label="说明">
            <textarea className={areaClass} value={scene.note} disabled={scene.locked} onChange={(event) => desk.updateScene(project.id, scene.id, { note: event.target.value })} />
          </Field>
          {scene.imageDataUrl ? <img src={scene.imageDataUrl} alt="" className="aspect-video w-full rounded-lg object-cover" /> : <p className="text-sm text-muted">还没有场景图。</p>}
          <Upload
            label={scene.locked ? "场景图已锁" : "上传场景图"}
            disabled={scene.locked}
            onFile={(file) => { void compressImage(file).then((imageDataUrl) => setMessage(desk.updateScene(project.id, scene.id, { imageDataUrl }))).catch(() => setMessage("这张图读不了。")); }}
          />
          <p className="text-sm text-muted">用在 {sceneUsage(project, scene.id)} 镜</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={scene.locked ? "ink" : "line"}
              disabled={!scene.imageDataUrl && !scene.locked}
              onClick={() => setMessage(desk.updateScene(project.id, scene.id, { locked: !scene.locked }))}
            >
              {scene.locked ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
              {scene.locked ? "解锁场景" : "锁定场景"}
            </Button>
            {!scene.imageDataUrl ? <p className="text-sm text-muted">没图不能锁</p> : null}
            <Button variant="ghost" onClick={() => desk.deleteScene(project.id, scene.id)}>移出场景库</Button>
          </div>
        </article>
      ))}
    </div>
  );
}
