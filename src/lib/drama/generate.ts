import { createServerFn } from "@tanstack/react-start";
import { clipPrompt } from "./gen-brief.ts";
import { FIXED_VOICE } from "./voices.ts";
import type { VoiceGender } from "./types.ts";

type ImageIn = { label: string; dataUrl: string };

function key() {
  return process.env.XAI_API_KEY ?? "";
}

async function xai(path: string, body?: unknown) {
  const apiKey = key();
  if (!apiKey) return { ok: false as const, error: "生成服务还没接上。" };
  const res = await fetch(`https://api.x.ai${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { ok: true as const, res };
}

function cleanImages(images: ImageIn[]) {
  return images.slice(0, 5).filter((item) => item.dataUrl.startsWith("data:image/") && item.dataUrl.length < 1_400_000);
}

export const synthesizeLine = createServerFn({ method: "POST" })
  .validator((input: { text: string; gender: VoiceGender; ref: string; title: string }) => input)
  .handler(async ({ data }) => {
    const text = data.text.trim().slice(0, 180);
    const gender = data.gender === "male" ? "male" : data.gender === "female" ? "female" : null;
    const ref = String(data.ref || "").slice(0, 80);
    if (!text || !gender) return { ok: false as const, error: "先写台词，并选定男女声。" };
    const { alreadyCharged, room, charge } = await import("./ledger.server.ts");
    if (await alreadyCharged(ref)) return { ok: false as const, error: "这笔配音已经入过账，没有再次合成。" };
    const gate = await room("voice", 1);
    if (!gate.ok) return gate;
    const voice = FIXED_VOICE[gender];
    const sent = await xai("/v1/tts", { text, voice_id: voice.id, language: "zh" });
    if (!sent.ok) return sent;
    if (!sent.res.ok) return { ok: false as const, error: "配音没合成成。没有入账。" };
    const bytes = Buffer.from(await sent.res.arrayBuffer());
    if (bytes.byteLength < 200) return { ok: false as const, error: "配音是空的。没有入账。" };
    const billed = await charge({
      kind: "voice",
      amount: 1,
      projectId: "",
      title: String(data.title || "").slice(0, 80),
      detail: `来源 合成${gender === "male" ? "男声" : "女声"} ${voice.name} · 扣 1 次`,
      ref,
    });
    if (!billed.ok) return { ok: false as const, error: billed.error };
    return { ok: true as const, audioBase64: bytes.toString("base64"), mime: "audio/mpeg", voiceId: voice.id, voiceName: voice.name };
  });

export const generateShotStill = createServerFn({ method: "POST" })
  .validator((input: { prompt: string; images: ImageIn[]; ref: string; title: string; detail: string }) => input)
  .handler(async ({ data }) => {
    const prompt = data.prompt.trim().slice(0, 4000);
    if (!prompt) return { ok: false as const, error: "这一镜还没有可生成的描述。" };
    const ref = String(data.ref || "").slice(0, 80);
    const { alreadyCharged, room, charge } = await import("./ledger.server.ts");
    if (await alreadyCharged(ref)) return { ok: false as const, error: "这笔画面已经入过账，没有再次生成。" };
    const gate = await room("image", 1);
    if (!gate.ok) return gate;
    const images = cleanImages(Array.isArray(data.images) ? data.images : []);
    const fullPrompt = images.length ? `${prompt}\n参考图：${images.map((item, index) => `${index + 1}.${item.label}`).join(" ")}` : prompt;
    const shared = {
      model: "grok-imagine-image-2.0",
      prompt: fullPrompt,
      aspect_ratio: "9:16",
      resolution: "1k",
      response_format: "b64_json",
      n: 1,
    };
    const body = images.length ? { ...shared, images: images.map((item) => ({ url: item.dataUrl, type: "image_url" })) } : shared;
    const sent = await xai(images.length ? "/v1/images/edits" : "/v1/images/generations", body);
    if (!sent.ok) return sent;
    if (!sent.res.ok) return { ok: false as const, error: "画面没生成。没有入账。" };
    const payload = (await sent.res.json()) as { data?: { b64_json?: string; mime_type?: string }[] };
    const item = payload.data?.[0];
    if (!item?.b64_json) return { ok: false as const, error: "画面是空的。没有入账。" };
    const billed = await charge({
      kind: "image",
      amount: 1,
      projectId: "",
      title: String(data.title || "").slice(0, 80),
      detail: String(data.detail || "来源 画面生成 · 扣 1 次").slice(0, 400),
      ref,
    });
    if (!billed.ok) return { ok: false as const, error: billed.error };
    return { ok: true as const, b64: item.b64_json, mime: item.mime_type || "image/jpeg", used: images.map((image) => image.label), model: "grok-imagine-image-2.0" };
  });

export const startShotClip = createServerFn({ method: "POST" })
  .validator((input: { narrative: string; imageDataUrl: string; duration: number; references: ImageIn[] }) => input)
  .handler(async ({ data }) => {
    if (!data.imageDataUrl.startsWith("data:image/")) return { ok: false as const, error: "先有这一镜的画面，视频才能从它动起来。" };
    const images = cleanImages(Array.isArray(data.references) ? data.references : []);
    const prompt = clipPrompt(data.narrative || "", images).trim().slice(0, 4000);
    if (!prompt) return { ok: false as const, error: "这一镜还没有可生成的描述。" };
    const duration = Math.min(8, Math.max(2, Math.round(Number(data.duration) || 4)));
    const { room } = await import("./ledger.server.ts");
    const gate = await room("video", duration);
    if (!gate.ok) return gate;
    const body: Record<string, unknown> = {
      model: "grok-imagine-video-1.5",
      prompt,
      image: { url: data.imageDataUrl, type: "image_url" },
      duration,
      aspect_ratio: "9:16",
      resolution: "720p",
    };
    if (images.length) body.reference_images = images.map((item) => ({ url: item.dataUrl, type: "image_url" }));
    const sent = await xai("/v1/videos/generations", body);
    if (!sent.ok) return sent;
    if (!sent.res.ok) return { ok: false as const, error: "视频没开始生成。" };
    const payload = (await sent.res.json()) as { request_id?: string };
    if (!payload.request_id) return { ok: false as const, error: "视频没有排队。" };
    return { ok: true as const, requestId: payload.request_id, duration, used: images.map((image) => image.label) };
  });

export const takeShotClip = createServerFn({ method: "POST" })
  .validator((input: { requestId: string; duration: number; title: string; detail: string }) => input)
  .handler(async ({ data }) => {
    const requestId = data.requestId.trim();
    if (!/^[a-zA-Z0-9-]{8,80}$/.test(requestId)) return { ok: false as const, error: "视频编号不对。" };
    const sent = await xai(`/v1/videos/${requestId}`);
    if (!sent.ok) return sent;
    if (!sent.res.ok) return { ok: false as const, error: "还查不到这段视频。" };
    const payload = (await sent.res.json()) as {
      status?: string;
      video?: { url?: string };
    };
    const status = (payload.status || "").toLowerCase();
    if (status === "failed" || status === "expired" || status === "error") return { ok: false as const, error: "视频生成失败。没有入账。" };
    const url = payload.video?.url;
    if ((status === "done" || status === "succeeded" || status === "completed" || status === "success") && url) {
      const apiKey = key();
      const file = await fetch(url, { headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {} });
      if (!file.ok) return { ok: false as const, error: "视频下不来。没有入账。" };
      const bytes = Buffer.from(await file.arrayBuffer());
      if (bytes.byteLength < 1000) return { ok: false as const, error: "视频是空的。没有入账。" };
      const mime = file.headers.get("content-type")?.split(";")[0] || "video/mp4";
      const duration = Math.min(8, Math.max(2, Math.round(Number(data.duration) || 4)));
      const { charge } = await import("./ledger.server.ts");
      const billed = await charge({
        kind: "video",
        amount: duration,
        projectId: "",
        title: String(data.title || "").slice(0, 80),
        detail: String(data.detail || `来源 视频生成 · 扣 ${duration} 秒`).slice(0, 400),
        ref: `video:${requestId}`,
      });
      if (!billed.ok) return { ok: false as const, error: billed.error };
      return { ok: true as const, status: "done" as const, b64: bytes.toString("base64"), mime, model: "grok-imagine-video-1.5" };
    }
    return { ok: true as const, status: "pending" as const };
  });
