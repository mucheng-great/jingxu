import { Muxer, ArrayBufferTarget } from "mp4-muxer";
import { exportSeconds, locate, shotStart } from "./model.ts";
import { loadProjectImages, syncClip } from "./media.ts";
import { paintAt } from "./paint.ts";
import type { Project } from "./types.ts";

const WIDTH = 1080;
const HEIGHT = 1920;
const FPS = 30;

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

function waitClip(video: HTMLVideoElement) {
  return new Promise<void>((resolve) => {
    if (video.readyState >= 2) {
      resolve();
      return;
    }
    const done = () => resolve();
    video.addEventListener("loadeddata", done, { once: true });
    video.addEventListener("error", done, { once: true });
  });
}

async function mixTimeline(project: Project, total: number) {
  const wants = project.shots.some((shot) => shot.lines.some((line) => line.audioDataUrl));
  if (!wants) return null;
  const audio = new AudioContext();
  try {
    await audio.resume();
  } catch {
    // decode still works if the clock stays paused
  }
  const pieces: { buffer: AudioBuffer; when: number }[] = [];
  try {
    for (let index = 0; index < project.shots.length; index++) {
      const shot = project.shots[index];
      const start = shotStart(project, index);
      for (const line of shot.lines) {
        if (!line.audioDataUrl) continue;
        try {
          const response = await fetch(line.audioDataUrl);
          const decoded = await audio.decodeAudioData(await response.arrayBuffer());
          pieces.push({ buffer: decoded, when: start + Math.max(0, line.audioAt) });
        } catch {
          // Skip a clip that cannot be decoded.
        }
      }
    }
  } finally {
    await audio.close().catch(() => undefined);
  }
  if (!pieces.length) throw new Error("配音没有混进成片，没有入账。");
  const offline = new OfflineAudioContext(2, Math.max(1, Math.ceil(total * 48000)), 48000);
  for (const piece of pieces) {
    const source = offline.createBufferSource();
    source.buffer = piece.buffer;
    source.connect(offline.destination);
    source.start(Math.max(0, piece.when));
  }
  return offline.startRendering();
}

function feedAudio(encoder: AudioEncoder, rendered: AudioBuffer) {
  const rate = rendered.sampleRate;
  const left = rendered.getChannelData(0);
  const right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left;
  const block = 1024;
  for (let offset = 0; offset < rendered.length; offset += block) {
    const frames = Math.min(block, rendered.length - offset);
    const data = new Float32Array(frames * 2);
    data.set(left.subarray(offset, offset + frames), 0);
    data.set(right.subarray(offset, offset + frames), frames);
    const audioData = new AudioData({
      format: "f32-planar",
      sampleRate: rate,
      numberOfFrames: frames,
      numberOfChannels: 2,
      timestamp: Math.round((offset / rate) * 1e6),
      data,
    });
    encoder.encode(audioData);
    audioData.close();
  }
}

async function supportedAvc() {
  const codecs = ["avc1.42E01E", "avc1.4d001f", "avc1.640028", "avc1.42001f"];
  for (const codec of codecs) {
    const result = await VideoEncoder.isConfigSupported({
      codec,
      width: WIDTH,
      height: HEIGHT,
      bitrate: 4_500_000,
      framerate: FPS,
      avc: { format: "avc" },
    }).catch(() => ({ supported: false }));
    if (result.supported) return codec;
  }
  throw new Error("这台浏览器转不出 MP4，没有入账。");
}

async function aacSupported(sampleRate: number) {
  if (typeof AudioEncoder === "undefined") return false;
  const result = await AudioEncoder.isConfigSupported({
    codec: "mp4a.40.2",
    sampleRate,
    numberOfChannels: 2,
    bitrate: 128000,
  }).catch(() => ({ supported: false }));
  return !!result.supported;
}

async function transcodeAac(bytes: Uint8Array, onStatus?: (text: string) => void) {
  onStatus?.("正在把音轨转成手机能播的 AAC…");
  const { FFmpeg } = await import("@ffmpeg/ffmpeg");
  const { toBlobURL } = await import("@ffmpeg/util");
  const bases = ["/vendor/ffmpeg", "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.13.0/dist/esm"];
  let loaded: InstanceType<typeof FFmpeg> | null = null;
  let reason: unknown;
  for (const base of bases) {
    const ffmpeg = new FFmpeg();
    try {
      await ffmpeg.load({
        coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, "text/javascript"),
        wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, "application/wasm"),
      });
      loaded = ffmpeg;
      break;
    } catch (error) {
      reason = error;
    }
  }
  if (!loaded) throw reason instanceof Error ? new Error("转不成 MP4，没有入账。") : new Error("转不成 MP4，没有入账。");
  const ffmpeg = loaded;
  await ffmpeg.writeFile("in.mp4", bytes);
  const code = await ffmpeg.exec(["-i", "in.mp4", "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "out.mp4"]);
  const copied = code === 0 ? await ffmpeg.readFile("out.mp4") : null;
  const copiedBytes = copied instanceof Uint8Array ? copied : null;
  if (!copiedBytes || copiedBytes.byteLength < 800) {
    const again = await ffmpeg.exec(["-i", "in.mp4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "out.mp4"]);
    if (again !== 0) throw new Error("转不成 MP4，没有入账。");
  }
  const out = copiedBytes && copiedBytes.byteLength >= 800 ? copiedBytes : await ffmpeg.readFile("out.mp4");
  const data = out instanceof Uint8Array ? out : new Uint8Array();
  if (data.byteLength < 800) throw new Error("转不成 MP4，没有入账。");
  const tag = String.fromCharCode(data[4] ?? 0, data[5] ?? 0, data[6] ?? 0, data[7] ?? 0);
  if (tag !== "ftyp") throw new Error("转不成 MP4，没有入账。");
  const copy = new ArrayBuffer(data.byteLength);
  new Uint8Array(copy).set(data);
  return new Blob([copy], { type: "video/mp4" });
}

async function encodeMp4(options: {
  project: Project;
  burnSubtitles: boolean;
  total: number;
  signal?: AbortSignal;
  onProgress?: (value: number) => void;
  onStatus?: (text: string) => void;
}) {
  const { project, burnSubtitles, total, signal, onProgress, onStatus } = options;
  if (typeof VideoEncoder === "undefined") throw new Error("这台浏览器转不出 MP4，没有入账。");
  onStatus?.("正在转成 MP4…");
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("画布不可用。");
  const images = await loadProjectImages(project);
  const clips = prepareClips(project);
  await Promise.all([...clips.values()].map((video) => waitClip(video)));
  const mixed = await mixTimeline(project, total);
  if (mixed && typeof AudioEncoder === "undefined") throw new Error("这台浏览器转不出带配音的 MP4，没有入账。");
  const videoCodec = await supportedAvc();
  const audioCodec = mixed ? ((await aacSupported(mixed.sampleRate)) ? "aac" : "opus") : null;
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width: WIDTH, height: HEIGHT, frameRate: FPS },
    audio: mixed && audioCodec ? { codec: audioCodec, numberOfChannels: 2, sampleRate: mixed.sampleRate } : undefined,
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
  });
  let failed: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => {
      failed = error instanceof Error ? error : new Error("画面编码失败，没有入账。");
    },
  });
  let audioEncoder: AudioEncoder | null = null;
  try {
    videoEncoder.configure({
      codec: videoCodec,
      width: WIDTH,
      height: HEIGHT,
      bitrate: 4_500_000,
      framerate: FPS,
      avc: { format: "avc" },
      latencyMode: "quality",
    });
    if (mixed && audioCodec) {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: (error) => {
          failed = error instanceof Error ? error : new Error("配音编码失败，没有入账。");
        },
      });
      audioEncoder.configure({
        codec: audioCodec === "aac" ? "mp4a.40.2" : "opus",
        sampleRate: mixed.sampleRate,
        numberOfChannels: 2,
        bitrate: audioCodec === "aac" ? 128000 : 96000,
      });
      feedAudio(audioEncoder, mixed);
      await Promise.race([
        audioEncoder.flush(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("配音编码停住了，没有入账。")), 15000)),
      ]);
      if (failed) throw failed;
    }
    const frameMs = 1000 / FPS;
    let frame = 0;
    let lastMove = performance.now();
    while (frame / FPS < total - 0.001) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      if (failed) throw failed;
      const now = performance.now();
      if (now - lastMove > 8000) throw new Error("导出进度停住了，没有文件，也没有扣额度。");
      const at = frame / FPS;
      let source: CanvasImageSource | null = null;
      const located = locate(project, at);
      if (located.kind === "shot") {
        const shot = project.shots[located.index];
        const video = shot ? clips.get(shot.id) : undefined;
        if (video) source = syncClip(video, located.time, true);
      }
      paintAt(ctx, project, images, at, burnSubtitles, source);
      const videoFrame = new VideoFrame(canvas, { timestamp: Math.round(at * 1e6), duration: Math.round(frameMs * 1000) });
      videoEncoder.encode(videoFrame, { keyFrame: frame % FPS === 0 });
      videoFrame.close();
      frame += 1;
      lastMove = performance.now();
      onProgress?.(Math.max(0.02, Math.min(0.98, at / total)));
      while (videoEncoder.encodeQueueSize > 4) {
        const queued = videoEncoder.encodeQueueSize;
        await new Promise((resolve) => setTimeout(resolve, 20));
        if (videoEncoder.encodeQueueSize < queued) lastMove = performance.now();
        if (performance.now() - lastMove > 8000) throw new Error("导出进度停住了，没有文件，也没有扣额度。");
      }
    }
    await Promise.race([
      videoEncoder.flush(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("导出进度停住了，没有文件，也没有扣额度。")), 15000)),
    ]);
    if (failed) throw failed;
    muxer.finalize();
  } finally {
    clips.forEach((video) => {
      video.pause();
      video.removeAttribute("src");
    });
    if (videoEncoder.state !== "closed") videoEncoder.close();
    if (audioEncoder && audioEncoder.state !== "closed") audioEncoder.close();
  }
  const bytes = new Uint8Array(target.buffer);
  if (bytes.byteLength < 800) throw new Error("导出文件是空的，没有入账。");
  const tag = String.fromCharCode(bytes[4] ?? 0, bytes[5] ?? 0, bytes[6] ?? 0, bytes[7] ?? 0);
  if (tag !== "ftyp") throw new Error("转不成 MP4，没有入账。");
  if (audioCodec === "opus") return transcodeAac(bytes, onStatus);
  onProgress?.(1);
  return new Blob([bytes], { type: "video/mp4" });
}

export async function exportCover(project: Project) {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("画布不可用。");
  const images = await loadProjectImages(project);
  paintAt(ctx, project, images, 0, true);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((file) => (file ? resolve(file) : reject(new Error("封面没画出来。"))), "image/jpeg", 0.92);
  });
  return { blob, width: WIDTH, height: HEIGHT };
}

export async function exportReel(options: {
  project: Project;
  burnSubtitles: boolean;
  signal?: AbortSignal;
  onProgress?: (value: number) => void;
  onStatus?: (text: string) => void;
}) {
  const { project, burnSubtitles, signal, onProgress, onStatus } = options;
  if (typeof document === "undefined") throw new Error("现在还不能导出。");
  const total = exportSeconds(project);
  if (total < 0.4) throw new Error("片长太短，还不能导出。");
  onStatus?.(burnSubtitles ? "正在录带大白字的 MP4…" : "正在录无字幕 MP4…");
  const blob = await encodeMp4({ project, burnSubtitles, total, signal, onProgress, onStatus });
  return { blob, mime: "video/mp4", width: WIDTH, height: HEIGHT, seconds: total };
}
