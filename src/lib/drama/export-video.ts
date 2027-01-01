import { exportSeconds, locate, shotStart } from "./model.ts";
import { loadProjectImages, preferredMime, syncClip } from "./media.ts";
import { paintAt } from "./paint.ts";
import type { Project } from "./types.ts";

async function scheduleAudio(audio: AudioContext, project: Project, origin: number) {
  const dest = audio.createMediaStreamDestination();
  let any = false;
  for (let index = 0; index < project.shots.length; index++) {
    const shot = project.shots[index];
    const start = shotStart(project, index);
    for (const line of shot.lines) {
      if (!line.audioDataUrl) continue;
      try {
        const response = await fetch(line.audioDataUrl);
        const decoded = await audio.decodeAudioData(await response.arrayBuffer());
        const source = audio.createBufferSource();
        source.buffer = decoded;
        source.connect(dest);
        source.start(origin + start + Math.max(0, line.audioAt));
        any = true;
      } catch {
        // Keep the picture if one clip cannot be decoded.
      }
    }
  }
  return any ? dest.stream : null;
}

function prepareClips(project: Project) {
  const map = new Map<string, HTMLVideoElement>();
  for (const shot of project.shots) {
    if (!shot.clipDataUrl) continue;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = shot.clipDataUrl;
    map.set(shot.id, video);
  }
  return map;
}

export async function exportCover(project: Project) {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("画布不可用。");
  const images = await loadProjectImages(project);
  paintAt(ctx, project, images, 0, true);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((file) => (file ? resolve(file) : reject(new Error("封面没画出来。"))), "image/jpeg", 0.92);
  });
  return { blob, width: 1080, height: 1920 };
}

export async function exportReel(options: {
  project: Project;
  burnSubtitles: boolean;
  signal?: AbortSignal;
  onProgress?: (value: number) => void;
}) {
  const { project, burnSubtitles, signal, onProgress } = options;
  if (typeof document === "undefined") throw new Error("现在还不能导出。");
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("画布不可用。");
  if (typeof canvas.captureStream !== "function") throw new Error("这台浏览器不能导出视频，可以先下载 SRT 和封面。");
  const total = exportSeconds(project);
  if (total < 0.4) throw new Error("片长太短，还不能导出。");
  const images = await loadProjectImages(project);
  const clips = prepareClips(project);
  const mime = preferredMime("video");
  const audio = new AudioContext();
  const origin = audio.currentTime + 0.15;
  const audioStream = await scheduleAudio(audio, project, origin);
  const stream = canvas.captureStream(30);
  audioStream?.getAudioTracks().forEach((track) => stream.addTrack(track));
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 4_500_000 } : undefined);
  } catch {
    stream.getTracks().forEach((track) => track.stop());
    await audio.close();
    throw new Error("这台浏览器不能导出视频，可以先下载 SRT 和封面。");
  }
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = () => reject(new Error("导出中断了。"));
  });
  recorder.start(200);
  try {
    await new Promise<void>((resolve, reject) => {
      const step = () => {
        if (signal?.aborted) {
          reject(new DOMException("Aborted", "AbortError"));
          return;
        }
        const elapsed = audio.currentTime - origin;
        const located = locate(project, Math.max(0, elapsed));
        let frame: CanvasImageSource | null = null;
        if (located.kind === "shot") {
          const shot = project.shots[located.index];
          const video = shot ? clips.get(shot.id) : undefined;
          if (video) frame = syncClip(video, located.time, true);
        }
        paintAt(ctx, project, images, Math.max(0, elapsed), burnSubtitles, frame);
        onProgress?.(Math.max(0, Math.min(0.98, elapsed / total)));
        if (elapsed >= total) resolve();
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    await new Promise((resolve) => setTimeout(resolve, 160));
    recorder.stop();
    await stopped;
  } catch (error) {
    if (recorder.state !== "inactive") recorder.stop();
    throw error;
  } finally {
    clips.forEach((video) => {
      video.pause();
      video.removeAttribute("src");
    });
    stream.getTracks().forEach((track) => track.stop());
    await audio.close().catch(() => undefined);
  }
  const type = (mime || "video/webm").split(";")[0] || "video/webm";
  const blob = new Blob(chunks, { type });
  if (blob.size < 800) throw new Error("导出文件是空的，换个浏览器再试。");
  onProgress?.(1);
  return { blob, mime: type, width: 1080, height: 1920, seconds: total };
}
