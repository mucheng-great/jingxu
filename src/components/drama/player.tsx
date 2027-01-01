import { useEffect, useRef, useState } from "react";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { useClock } from "@/lib/drama/clock";
import { activeLine, exportSeconds, formatClock, locate, shotStart } from "@/lib/drama/model";
import { loadProjectImages, syncClip } from "@/lib/drama/media";
import { paintAt, type ImageMap } from "@/lib/drama/paint";
import type { Project } from "@/lib/drama/types";
import { Button } from "./ui";

function imageSignature(project: Project) {
  return [
    ...project.characters.map((item) => `${item.lookDataUrl?.length ?? 0}:${item.lookDataUrl?.slice(-16) ?? ""}`),
    ...project.props.map((item) => `${item.imageDataUrl?.length ?? 0}:${item.imageDataUrl?.slice(-16) ?? ""}`),
    ...project.scenes.map((item) => `${item.imageDataUrl?.length ?? 0}:${item.imageDataUrl?.slice(-16) ?? ""}`),
    ...project.shots.map((item) => `${item.stillDataUrl?.length ?? 0}:${item.stillDataUrl?.slice(-24) ?? ""}`),
  ].join("|");
}

export function Player({
  project,
  editId,
  onPick,
  onFollow,
  onGenerate,
}: {
  project: Project;
  editId: string;
  onPick: (id: string) => void;
  onFollow: (id: string) => void;
  onGenerate?: (shotId: string) => void;
}) {
  const time = useClock((state) => state.time);
  const playing = useClock((state) => state.playing);
  const muted = useClock((state) => state.muted);
  const burn = useClock((state) => state.burn);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imagesRef = useRef<ImageMap>(new Map());
  const projectRef = useRef(project);
  const editRef = useRef(editId);
  const followRef = useRef(onFollow);
  const audioRef = useRef(new Map<string, HTMLAudioElement>());
  const clipsRef = useRef(new Map<string, HTMLVideoElement>());
  const [tick, setTick] = useState(0);
  projectRef.current = project;
  editRef.current = editId;
  followRef.current = onFollow;
  const signature = imageSignature(project);
  const clipSignature = project.shots.map((shot) => `${shot.id}:${shot.clipDataUrl?.slice(0, 48) ?? ""}`).join("|");

  useEffect(() => {
    useClock.getState().setPlaying(false);
    useClock.getState().setMuted(true);
    window.speechSynthesis?.cancel();
    audioRef.current.forEach((audio) => audio.pause());
    clipsRef.current.forEach((video) => video.pause());
  }, [project.id]);

  useEffect(() => {
    if (playing || editId === "cover") return;
    const index = project.shots.findIndex((shot) => shot.id === editId);
    if (index < 0) return;
    const locatedNow = locate(project, time);
    if (locatedNow.kind === "shot" && locatedNow.index === index) return;
    const duration = project.shots[index]?.duration ?? 0;
    if (!(duration > 0)) return;
    useClock.getState().setTime(shotStart(project, index) + Math.min(0.02, duration / 2));
  }, [playing, editId, project, time]);

  useEffect(() => {
    let cancel = false;
    void loadProjectImages(projectRef.current).then((images) => {
      if (cancel) return;
      imagesRef.current = images;
      setTick((value) => value + 1);
    });
    return () => {
      cancel = true;
    };
  }, [signature]);

  useEffect(() => {
    const next = new Map<string, HTMLVideoElement>();
    for (const shot of project.shots) {
      if (!shot.clipDataUrl) continue;
      const old = clipsRef.current.get(shot.id);
      if (old && old.dataset.src === shot.clipDataUrl) {
        next.set(shot.id, old);
        continue;
      }
      const video = document.createElement("video");
      video.dataset.src = shot.clipDataUrl;
      video.src = shot.clipDataUrl;
      video.muted = true;
      video.playsInline = true;
      video.preload = "auto";
      next.set(shot.id, video);
    }
    clipsRef.current.forEach((video, id) => {
      if (!next.has(id)) {
        video.pause();
        video.removeAttribute("src");
      }
    });
    clipsRef.current = next;
  }, [clipSignature, project.shots]);

  function frameAt(at: number) {
    const located = locate(projectRef.current, at);
    if (located.kind !== "shot") return null;
    const shot = projectRef.current.shots[located.index];
    const video = shot ? clipsRef.current.get(shot.id) : undefined;
    if (!video) return null;
    return syncClip(video, located.time, useClock.getState().playing);
  }

  function draw(at: number) {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!ctx) return;
    paintAt(ctx, projectRef.current, imagesRef.current, at, useClock.getState().burn, frameAt(at));
  }

  function syncAudio(current: Project, at: number, allow: boolean) {
    if (!allow) {
      audioRef.current.forEach((audio) => audio.pause());
      return;
    }
    const live = new Set<string>();
    current.shots.forEach((shot, index) => {
      const start = shotStart(current, index);
      for (const line of shot.lines) {
        if (!line.audioDataUrl) continue;
        const local = at - (start + line.audioAt);
        let audio = audioRef.current.get(line.id);
        if (!audio || audio.dataset.src !== line.audioDataUrl) {
          audio = new Audio(line.audioDataUrl);
          audio.dataset.src = line.audioDataUrl;
          audioRef.current.set(line.id, audio);
        }
        const span = Math.max(0.2, line.audioDuration || 0);
        if (local >= 0 && local < span) {
          live.add(line.id);
          if (audio.paused) {
            audio.currentTime = Math.max(0, local);
            void audio.play().catch(() => undefined);
          } else if (Math.abs(audio.currentTime - local) > 0.35) audio.currentTime = local;
        }
      }
    });
    audioRef.current.forEach((audio, id) => {
      if (!live.has(id) && !audio.paused) audio.pause();
    });
  }

  function shownTime() {
    if (playing || editId === "cover") return editId === "cover" && !playing ? 0 : time;
    const index = project.shots.findIndex((shot) => shot.id === editId);
    if (index < 0) return time;
    const locatedNow = locate(project, time);
    if (locatedNow.kind === "shot" && locatedNow.index === index) return time;
    const duration = project.shots[index]?.duration || 1;
    return shotStart(project, index) + Math.min(0.02, duration / 2);
  }

  useEffect(() => {
    if (playing) return;
    draw(shownTime());
    audioRef.current.forEach((audio) => audio.pause());
  }, [playing, time, burn, tick, muted, project, editId]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const current = projectRef.current;
      const total = exportSeconds(current);
      const next = useClock.getState().time + dt;
      if (next >= total) {
        useClock.getState().setTime(Math.max(0, total - 0.001));
        useClock.getState().setPlaying(false);
        audioRef.current.forEach((audio) => audio.pause());
        draw(Math.max(0, total - 0.001));
        return;
      }
      useClock.getState().setTime(next);
      syncAudio(current, next, !useClock.getState().muted);
      const located = locate(current, next);
      const id = located.kind === "shot" ? current.shots[located.index]?.id ?? "cover" : "cover";
      if (id !== editRef.current) followRef.current(id);
      draw(next);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const located = locate(project, shownTime());
  const liveShot = located.kind === "shot" ? project.shots[located.index] : null;
  const bare = !!liveShot && !liveShot.stillDataUrl && !liveShot.clipDataUrl;
  const caption = located.kind === "opening" ? `${project.coverTitle}。${project.hook}` : activeLine(project.shots[located.index], located.time)?.text || "";
  const total = exportSeconds(project);

  return (
    <div className="grid justify-items-center gap-3 px-4 py-3">
      <div className="frame-916 relative overflow-hidden">
        <canvas ref={canvasRef} width={540} height={960} className="h-full w-full" aria-label={caption || "竖屏预览"} />
        {bare ? (
          <button
            type="button"
            className="absolute bottom-4 left-1/2 min-h-11 -translate-x-1/2 rounded-xl bg-cinnabar px-4 text-sm font-medium text-on-cinnabar"
            onClick={() => liveShot && onGenerate?.(liveShot.id)}
          >
            生成这一镜
          </button>
        ) : null}
      </div>
      <div className="flex w-full max-w-md flex-wrap items-center gap-2">
        <Button
          variant="ink"
          disabled={playing}
          onClick={() => {
            const clock = useClock.getState();
            if (clock.time >= total - 0.08) clock.setTime(0);
            clock.setPlaying(true);
            syncAudio(project, clock.time >= total - 0.08 ? 0 : clock.time, !clock.muted);
          }}
        >
          <Play className="size-4" />
          播放
        </Button>
        <Button
          variant="line"
          disabled={!playing}
          onClick={() => {
            useClock.getState().setPlaying(false);
            audioRef.current.forEach((audio) => audio.pause());
            clipsRef.current.forEach((video) => video.pause());
          }}
        >
          <Pause className="size-4" />
          暂停
        </Button>
        <Button
          variant={muted ? "primary" : "line"}
          aria-pressed={muted}
          onClick={() => {
            const next = !useClock.getState().muted;
            useClock.getState().setMuted(next);
            if (next) audioRef.current.forEach((audio) => audio.pause());
          }}
        >
          {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          {muted ? "打开声音" : "关闭声音"}
        </Button>
        <span className="tabular-nums text-sm text-muted">
          {formatClock(time)} / {formatClock(total)}
        </span>
      </div>
      {muted ? (
        <div className="w-full max-w-md rounded-2xl border border-cinnabar bg-card px-3 py-3 text-sm text-pretty">
          <p className="font-medium text-cinnabar">现在是静音，不是没有配音。</p>
          <p className="mt-1">先点「播放」，再点「打开声音」。打开片子不会自己出声。</p>
        </div>
      ) : (
        <p className="w-full max-w-md text-sm text-muted">声音开着。点「关闭声音」就回到静音。暂停会停掉配音。</p>
      )}
      <div className="flex w-full gap-2 overflow-x-auto pb-1">
        <Strip active={editId === "cover"} label="封面" detail={project.hook.trim() ? "钩子" : "标题"} onClick={() => onPick("cover")} />
        {project.shots.map((shot, index) => (
          <Strip
            key={shot.id}
            active={editId === shot.id}
            label={`${index + 1}`}
            detail={shot.qc === "rejected" ? "打回" : shot.qc === "passed" ? "通过" : `${shot.duration}s`}
            danger={shot.qc === "rejected"}
            onClick={() => onPick(shot.id)}
          />
        ))}
      </div>
      <Button variant={burn ? "line" : "ghost"} className="w-full max-w-md" onClick={() => useClock.getState().setBurn(!burn)}>
        {burn ? "大白字开着" : "大白字关着"}
      </Button>
    </div>
  );
}

function Strip({ active, label, detail, danger, onClick }: { active: boolean; label: string; detail: string; danger?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`min-h-11 min-w-14 shrink-0 rounded-xl border px-2 text-sm ${active ? "border-ink bg-ink text-paper" : "border-line bg-card text-ink"} ${danger && !active ? "text-cinnabar" : ""}`}>
      <span className="block font-medium tabular-nums">{label}</span>
      <span className="block text-xs opacity-80">{detail}</span>
    </button>
  );
}
