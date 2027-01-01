import type { LedgerEntry, LedgerKind } from "./types.ts";

export const CAPS = Object.freeze({
  shot: 48,
  exportSec: 8 * 60,
  image: 24,
  videoSec: 90,
  voice: 40,
});

export const IMAGE_MODEL = "grok-imagine-image-2.0";
export const VIDEO_MODEL = "grok-imagine-video-1.5";
export const VOICE_MODEL = "xAI 语音 ara / leo";

export type ChargeKind = Exclude<LedgerKind, "cover">;

export type Charge = {
  kind: ChargeKind;
  amount: number;
  unit: "秒" | "次";
  model: string;
};

export function imageCharge(): Charge {
  return { kind: "image", amount: 1, unit: "次", model: IMAGE_MODEL };
}

export function videoCharge(duration: number): Charge {
  const amount = Math.min(8, Math.max(2, Math.round(Number(duration) || 4)));
  return { kind: "video", amount, unit: "秒", model: VIDEO_MODEL };
}

export function voiceCharge(): Charge {
  return { kind: "voice", amount: 1, unit: "次", model: VOICE_MODEL };
}

export function exportCharge(seconds: number): Charge {
  const amount = Math.max(0, Math.ceil(Number(seconds) || 0));
  return { kind: "export", amount, unit: "秒", model: "本地成片" };
}

export function capOf(kind: ChargeKind) {
  if (kind === "export") return CAPS.exportSec;
  if (kind === "image") return CAPS.image;
  if (kind === "video") return CAPS.videoSec;
  return CAPS.voice;
}

export function usedOf(rows: Pick<LedgerEntry, "kind" | "amount">[], kind: ChargeKind) {
  return rows.reduce((sum, row) => sum + (row.kind === kind ? row.amount : 0), 0);
}

export function leftOf(rows: Pick<LedgerEntry, "kind" | "amount">[], kind: ChargeKind) {
  return capOf(kind) - usedOf(rows, kind);
}

export function balance(rows: Pick<LedgerEntry, "kind" | "amount">[]) {
  const kinds = ["export", "image", "video", "voice"] as const;
  const used = { export: 0, image: 0, video: 0, voice: 0 };
  const left = { export: 0, image: 0, video: 0, voice: 0 };
  for (const kind of kinds) {
    used[kind] = usedOf(rows, kind);
    left[kind] = capOf(kind) - used[kind];
  }
  return { used, left, caps: { ...CAPS } };
}

export function normalizeCharge(kind: string, amount: number): Charge | null {
  if (kind === "image") return amount === 1 ? imageCharge() : null;
  if (kind === "voice") return amount === 1 ? voiceCharge() : null;
  if (kind === "video") {
    const rounded = Math.round(amount);
    if (rounded < 2 || rounded > 8) return null;
    return { kind: "video", amount: rounded, unit: "秒", model: VIDEO_MODEL };
  }
  if (kind === "export") {
    const rounded = Math.ceil(amount);
    if (!(rounded > 0) || rounded > CAPS.exportSec) return null;
    return { kind: "export", amount: rounded, unit: "秒", model: "本地成片" };
  }
  return null;
}

export function priceLabel(charge: Charge, left: number) {
  return `本次 ${charge.amount} ${charge.unit} · 剩余 ${Math.max(0, left)} ${charge.unit}`;
}

export function appendCharge(
  rows: LedgerEntry[],
  input: { id: string; at: number; projectId: string; title: string; detail: string; ref: string; kind: string; amount: number },
): { ok: true; rows: LedgerEntry[]; duplicate: boolean } | { ok: false; message: string } {
  if (!/^[a-zA-Z0-9:_-]{8,120}$/.test(input.ref)) return { ok: false, message: "账单编号不对，没有入账。" };
  const existing = rows.find((row) => row.ref === input.ref);
  if (existing) return { ok: true, rows, duplicate: true };
  const charge = normalizeCharge(input.kind, input.amount);
  if (!charge) return { ok: false, message: "这笔消耗对不上价目，没有入账。" };
  const left = leftOf(rows, charge.kind);
  if (charge.amount > left) {
    return { ok: false, message: `额度不够。本次 ${charge.amount} ${charge.unit}，剩余 ${Math.max(0, left)} ${charge.unit}。上限不能改。` };
  }
  const row: LedgerEntry = {
    id: input.id,
    at: input.at,
    kind: charge.kind,
    projectId: input.projectId,
    title: input.title.slice(0, 80),
    amount: charge.amount,
    unit: charge.unit,
    detail: input.detail.slice(0, 400),
    ref: input.ref,
  };
  return { ok: true, rows: [row, ...rows], duplicate: false };
}
