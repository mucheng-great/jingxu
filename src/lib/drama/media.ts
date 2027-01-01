import { charKey, propKey, sceneKey, stillKey, type ImageMap } from "./paint.ts";
import type { Project } from "./types.ts";

export function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

export async function loadProjectImages(project: Project): Promise<ImageMap> {
  const jobs: [string, string][] = [];
  for (const character of project.characters) if (character.lookDataUrl) jobs.push([charKey(character.id), character.lookDataUrl]);
  for (const prop of project.props) if (prop.imageDataUrl) jobs.push([propKey(prop.id), prop.imageDataUrl]);
  for (const scene of project.scenes) if (scene.imageDataUrl) jobs.push([sceneKey(scene.id), scene.imageDataUrl]);
  for (const shot of project.shots) if (shot.stillDataUrl) jobs.push([stillKey(shot.id), shot.stillDataUrl]);
  const images: ImageMap = new Map();
  await Promise.all(
    jobs.map(async ([key, url]) => {
      const image = await loadImage(url);
      if (image) images.set(key, image);
    }),
  );
  return images;
}

export async function compressImage(file: File, max = 960) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("画布不可用");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.82);
}

export function shrinkDataUrl(src: string, max = 640) {
  return new Promise<string>((resolve) => {
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, max / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(8, Math.round(image.width * scale));
      canvas.height = Math.max(8, Math.round(image.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(src);
        return;
      }
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.74));
    };
    image.onerror = () => resolve(src);
    image.src = src;
  });
}

export function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("读不到文件"));
    reader.readAsDataURL(blob);
  });
}

export function preferredMime(kind: "audio" | "video") {
  const options = kind === "video" ? ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"] : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  if (typeof MediaRecorder === "undefined") return "";
  return options.find((item) => MediaRecorder.isTypeSupported(item)) ?? "";
}

export function extensionFor(mime: string) {
  if (mime.includes("mp4")) return "mp4";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpg";
  if (mime.includes("png")) return "png";
  return "webm";
}

export function safeFileName(value: string) {
  return value.replace(/[\\/:*?"<>|]/g, "").trim() || "镜叙";
}

export function syncClip(video: HTMLVideoElement, local: number, playing: boolean) {
  video.muted = true;
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  if (dur > 0 && local >= dur - 0.05) {
    const end = Math.max(0, dur - 0.04);
    if (!video.paused) video.pause();
    if (video.readyState >= 1 && Math.abs(video.currentTime - end) > 0.08) video.currentTime = end;
    return video.readyState >= 2 ? video : null;
  }
  const target = dur > 0 ? Math.min(Math.max(0, local), Math.max(0, dur - 0.04)) : Math.max(0, local);
  if (playing) {
    if (video.paused) {
      if (Math.abs(video.currentTime - target) > 0.2) video.currentTime = target;
      void video.play().catch(() => undefined);
    } else if (Math.abs(video.currentTime - target) > 0.45) video.currentTime = target;
  } else {
    if (!video.paused) video.pause();
    if (video.readyState >= 1 && Math.abs(video.currentTime - target) > 0.12) video.currentTime = target;
  }
  return video.readyState >= 2 ? video : null;
}
