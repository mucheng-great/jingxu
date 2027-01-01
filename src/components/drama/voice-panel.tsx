import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Mic, Square } from "lucide-react";
import { priceLabel, voiceCharge } from "@/lib/drama/account";
import { useClock } from "@/lib/drama/clock";
import { synthesizeLine } from "@/lib/drama/generate";
import { audioFromLabel, formatFilm, glueCue, locate, shotStart, tenth, voiceLabel } from "@/lib/drama/model";
import { blobToDataUrl, preferredMime } from "@/lib/drama/media";
import { useDesk } from "@/lib/drama/store";
import type { Line, Project, Shot } from "@/lib/drama/types";
import { fixedVoiceLabel } from "@/lib/drama/voices";
import { Button, Field, Notice, inputClass } from "./ui";

export function VoicePanel({ project, shot }: { project: Project; shot: Shot | null }) {
  const desk = useDesk();
  const [message, setMessage] = useState("");
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const startedRef = useRef(0);
  const previewRef = useRef<HTMLAudioElement | null>(null);

  const voicePrice = voiceCharge();
  const account = desk.account;
  if (!shot) return <p className="text-pretty text-muted">先选一镜，再写台词。字幕按全片时间轴，和配音对齐。</p>;
  const index = project.shots.findIndex((item) => item.id === shot.id);
  const origin = shotStart(project, index);

  async function toggleRecord(line: Line) {
    if (recRef.current && recordingId === line.id) {
      const rec = recRef.current;
      const elapsed = (performance.now() - startedRef.current) / 1000;
      const blob = await new Promise<Blob>((resolve) => {
        const chunks: Blob[] = [];
        rec.ondataavailable = (event) => {
          if (event.data.size) chunks.push(event.data);
        };
        rec.onstop = () => {
          rec.stream.getTracks().forEach((track) => track.stop());
          resolve(new Blob(chunks, { type: rec.mimeType || "audio/webm" }));
        };
        rec.stop();
      });
      recRef.current = null;
      setRecordingId(null);
      const dataUrl = await blobToDataUrl(blob);
      const measured = await measure(dataUrl);
      const duration = measured > 0 && Number.isFinite(measured) ? measured : elapsed;
      const glued = glueCue({ ...line, audioDataUrl: dataUrl, audioDuration: duration, audioFrom: "mic", audioAt: line.subIn }, shot!.duration);
      desk.updateLine(project.id, shot!.id, line.id, glued);
      setMessage(`自录已对齐。全片 ${formatFilm(origin + glued.subIn)} 到 ${formatFilm(origin + glued.subOut)}。`);
      return;
    }
    if (recRef.current) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = preferredMime("audio");
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recRef.current = rec;
      startedRef.current = performance.now();
      setRecordingId(line.id);
      rec.start();
      setMessage("正在录。再点一次停止。不会自动播。");
    } catch {
      setMessage("没有麦克风。可以改用固定男女声合成，成片会收进去。");
    }
  }

  async function bake(line: Line) {
    const speaker = project.characters.find((character) => character.id === line.speakerId);
    if (!speaker || !speaker.voiceLocked) {
      setMessage("先到资产里锁定这个角色的男女声。");
      return;
    }
    if (!line.text.trim()) return;
    useClock.getState().setPlaying(false);
    setBusyId(line.id);
    setMessage(`正在合成${fixedVoiceLabel(speaker.voice)}，合成完才进成片。`);
    try {
      const result = await synthesizeLine({
        data: { text: line.text.trim(), gender: speaker.voice, ref: `voice-${crypto.randomUUID()}`, title: project.coverTitle || project.title },
      });
      if (!result.ok) {
        setMessage(result.error);
        await desk.reloadAccount();
        return;
      }
      const dataUrl = `data:${result.mime};base64,${result.audioBase64}`;
      const measured = await measure(dataUrl);
      const glued = glueCue({ ...line, audioDataUrl: dataUrl, audioDuration: measured || 1, audioFrom: "tts", audioAt: line.subIn }, shot!.duration);
      desk.updateLine(project.id, shot!.id, line.id, glued);
      await desk.reloadAccount();
      setMessage(`${fixedVoiceLabel(speaker.voice)}已写入这句，导出成片会把这条合成音混进去。全片 ${formatFilm(origin + glued.subIn)}。预览仍是静音，先点播放再点「打开声音」。`);
    } catch {
      setMessage("配音没合成成。");
    } finally {
      setBusyId(null);
    }
  }

  function preview(line: Line) {
    if (!line.audioDataUrl) {
      setMessage("这句还没有配音。");
      return;
    }
    useClock.getState().setPlaying(false);
    previewRef.current?.pause();
    const audio = new Audio(line.audioDataUrl);
    previewRef.current = audio;
    void audio.play().catch(() => setMessage("这句试听被浏览器拦住了。"));
  }

  async function uploadAudio(line: Line, file: File) {
    const named = /\.(wav|mp3)$/i.test(file.name) || /wav|mpeg|mp3/i.test(file.type);
    if (!named) {
      setMessage("只收 WAV 和 MP3。");
      return;
    }
    if (file.size > 32 * 1024 * 1024) {
      setMessage("这个音频超过 32MB，没有收。");
      return;
    }
    useClock.getState().setPlaying(false);
    setBusyId(line.id);
    try {
      const dataUrl = await blobToDataUrl(file);
      const measured = await measure(dataUrl);
      if (!(measured > 0)) {
        setMessage("这段音频读不出时长，没有收。");
        return;
      }
      const glued = glueCue({ ...line, audioDataUrl: dataUrl, audioDuration: measured, audioFrom: "file", audioAt: line.subIn }, shot!.duration);
      desk.updateLine(project.id, shot!.id, line.id, glued);
      setMessage(`上传的配音已对齐，不扣额度。全片 ${formatFilm(origin + glued.subIn)} 到 ${formatFilm(origin + glued.subOut)}。导出时记为上传。`);
    } catch {
      setMessage("音频没读上。");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="grid gap-4">
      <p className="text-sm text-pretty text-muted">女声固定 Ara，男声固定 Leo。合成、自录或上传的 WAV、MP3 都会进成片。上传不扣额度。字幕时间是全片时间，从封面第 0 秒算起，并贴着配音。</p>
      {message ? <Notice>{message}</Notice> : null}
      <Button variant="line" onClick={() => setMessage(desk.addLine(project.id, shot.id) || "加了一句。")}>加一句台词</Button>
      {shot.lines.map((line, lineIndex) => {
        const speaker = project.characters.find((character) => character.id === line.speakerId);
        return (
          <article key={line.id} className="grid gap-3 rounded-2xl border border-line bg-card p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm text-muted">第 {lineIndex + 1} 句 · 全片 {formatFilm(origin + line.subIn)}–{formatFilm(origin + line.subOut)}</h3>
              <Button variant="ghost" onClick={() => desk.deleteLine(project.id, shot.id, line.id)}>删除</Button>
            </div>
            <Field label="谁说">
              <select className={inputClass} value={line.speakerId ?? ""} onChange={(event) => desk.updateLine(project.id, shot.id, line.id, { speakerId: event.target.value || null })}>
                <option value="">未指定</option>
                {project.characters.map((character) => (
                  <option key={character.id} value={character.id}>
                    {character.name} · {character.voiceLocked ? fixedVoiceLabel(character.voice) : `${voiceLabel(character.voice)}未锁`}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="台词">
              <textarea className={inputClass} value={line.text} onChange={(event) => desk.updateLine(project.id, shot.id, line.id, { text: event.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="字幕入点（全片秒）">
                <input
                  className={inputClass}
                  type="number"
                  min={0}
                  step={0.1}
                  value={tenth(origin + line.subIn)}
                  onChange={(event) => {
                    const local = tenth(Number(event.target.value) - origin);
                    const next = glueCue({ ...line, audioAt: local, subIn: local }, shot.duration);
                    desk.updateLine(project.id, shot.id, line.id, { subIn: next.subIn, subOut: next.subOut, audioAt: next.audioAt });
                  }}
                />
              </Field>
              <Field label="字幕出点（全片秒）">
                <input
                  className={inputClass}
                  type="number"
                  min={0}
                  step={0.1}
                  value={tenth(origin + line.subOut)}
                  onChange={(event) => desk.updateLine(project.id, shot.id, line.id, { subOut: tenth(Number(event.target.value) - origin) })}
                />
              </Field>
            </div>
            <p className="text-xs text-muted">配音起点 {formatFilm(origin + line.audioAt)} · {audioFromLabel(line.audioFrom)}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant={recordingId === line.id ? "primary" : "line"} onClick={() => void toggleRecord(line)}>
                {recordingId === line.id ? <Square className="size-4" /> : <Mic className="size-4" />}
                {recordingId === line.id ? "停止" : line.audioFrom === "mic" ? "重录" : "自录"}
              </Button>
              <Button className="h-auto flex-col items-start py-2 text-left" disabled={busyId === line.id} onClick={() => void bake(line)}>
                <span>{busyId === line.id ? "合成中" : `合成${speaker ? fixedVoiceLabel(speaker.voice) : "配音"}进成片`}</span>
                <span className="text-xs font-normal">{account.ready ? priceLabel(voicePrice, account.left.voice) : "账在读"}</span>
              </Button>
              <Button variant="line" onClick={() => document.getElementById(`audio-file-${line.id}`)?.click()}>
                {line.audioFrom === "file" ? "替换音频" : "上传音频"}
              </Button>
              <input
                id={`audio-file-${line.id}`}
                className="hidden"
                type="file"
                accept="audio/wav,audio/mpeg,audio/mp3,.wav,.mp3"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void uploadAudio(line, file);
                }}
              />
              <Button variant="line" onClick={() => preview(line)}>试听这句</Button>
              {line.audioDataUrl ? (
                <Button variant="ghost" onClick={() => desk.updateLine(project.id, shot.id, line.id, { audioDataUrl: null, audioDuration: 0, audioFrom: null })}>去掉配音</Button>
              ) : null}
            </div>
          </article>
        );
      })}
      {shot.lines.length ? <AlignTimeline project={project} shot={shot} /> : null}
    </div>
  );
}

function measure(url: string) {
  return new Promise<number>((resolve) => {
    const audio = new Audio(url);
    audio.onloadedmetadata = () => resolve(Number.isFinite(audio.duration) ? audio.duration : 0);
    audio.onerror = () => resolve(0);
  });
}

function AlignTimeline({ project, shot }: { project: Project; shot: Shot }) {
  const desk = useDesk();
  const time = useClock((state) => state.time);
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; kind: "sub" | "in" | "out" | "audio"; x: number; subIn: number; subOut: number; audioAt: number } | null>(null);
  const index = project.shots.findIndex((item) => item.id === shot.id);
  const located = locate(project, time);
  const local = located.kind === "shot" && located.index === index ? located.time : null;
  const origin = shotStart(project, index);

  function at(clientX: number) {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.min(shot.duration, Math.max(0, ((clientX - rect.left) / rect.width) * shot.duration));
  }

  function begin(id: string, kind: "sub" | "in" | "out" | "audio", clientX: number, line: Line) {
    drag.current = { id, kind, x: at(clientX), subIn: line.subIn, subOut: line.subOut, audioAt: line.audioAt };
    const move = (event: PointerEvent) => {
      const current = drag.current;
      if (!current) return;
      const delta = at(event.clientX) - current.x;
      if (current.kind === "audio" || current.kind === "sub") {
        const span = Math.max(0.2, current.subOut - current.subIn);
        const subIn = clamp(current.subIn + delta, 0, Math.max(0, shot.duration - span));
        desk.updateLine(project.id, shot.id, current.id, { subIn, subOut: subIn + span, audioAt: subIn });
      } else if (current.kind === "in") {
        const subIn = Math.min(current.subOut - 0.2, Math.max(0, current.subIn + delta));
        desk.updateLine(project.id, shot.id, current.id, { subIn, audioAt: subIn });
      } else {
        desk.updateLine(project.id, shot.id, current.id, { subOut: Math.max(current.subIn + 0.2, Math.min(shot.duration, current.subOut + delta)) });
      }
    };
    const up = () => {
      drag.current = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <div>
      <p className="mb-2 text-sm text-muted">字幕和配音绑在一起拖。时间是这一镜里的位置，上面的数字是全片。</p>
      <div ref={trackRef} className="relative h-24 rounded-xl border border-line bg-card">
        {local != null ? <span className="absolute inset-y-0 w-px bg-cinnabar" style={{ left: `${(local / shot.duration) * 100}%` }} /> : null}
        {shot.lines.map((line) => (
          <button
            key={line.id}
            type="button"
            className="absolute top-3 h-14 overflow-hidden rounded-lg border border-ink bg-paper px-2 text-left text-xs"
            style={{ left: `${(line.subIn / shot.duration) * 100}%`, width: `${Math.max(8, ((line.subOut - line.subIn) / shot.duration) * 100)}%` }}
            onPointerDown={(event: ReactPointerEvent<HTMLButtonElement>) => begin(line.id, "sub", event.clientX, line)}
          >
            <span className="block truncate">{line.text || "字幕"}</span>
            <span className="text-muted">{formatFilm(origin + line.subIn)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
