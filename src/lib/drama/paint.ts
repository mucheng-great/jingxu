import { activeLine, effectiveHead, locate } from "./model.ts";
import type { Project, PropItem } from "./types.ts";

export type ImageMap = Map<string, CanvasImageSource>;

export const charKey = (id: string) => `char:${id}`;
export const propKey = (id: string) => `prop:${id}`;
export const sceneKey = (id: string) => `scene:${id}`;
export const stillKey = (id: string) => `still:${id}`;

const INK = "#14120f";
const PAPER = "#f3eee6";
const CINNABAR = "#b8432f";
const WHITE = "#ffffff";

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const lines: string[] = [];
  let current = "";
  for (const ch of text.trim()) {
    const next = current + ch;
    if (current && ctx.measureText(next).width > maxWidth) {
      lines.push(current);
      current = ch;
    } else current = next;
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

function strokeFill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  options: { font: string; fill: string; stroke?: string; lineWidth?: number },
) {
  ctx.font = options.font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  if (options.stroke && options.lineWidth) {
    ctx.lineWidth = options.lineWidth;
    ctx.strokeStyle = options.stroke;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = options.fill;
  ctx.fillText(text, x, y);
}

function drawBigWhite(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, maxWidth: number, fontPx: number) {
  const font = `700 ${fontPx}px "PingFang SC", "Noto Sans SC", sans-serif`;
  ctx.font = font;
  const lines = wrap(ctx, text, maxWidth).slice(0, 3);
  const gap = fontPx * 1.28;
  const top = cy - ((lines.length - 1) * gap) / 2;
  lines.forEach((line, index) => {
    strokeFill(ctx, line, cx, top + index * gap, { font, fill: WHITE, stroke: "rgba(0,0,0,0.92)", lineWidth: Math.max(8, fontPx * 0.16) });
  });
}

function coverImage(ctx: CanvasRenderingContext2D, img: CanvasImageSource, x: number, y: number, w: number, h: number) {
  const source = img as CanvasImageSource & { width?: number; height?: number; videoWidth?: number; videoHeight?: number };
  const sw = source.videoWidth || source.width || w;
  const sh = source.videoHeight || source.height || h;
  const ir = sw / sh;
  const r = w / h;
  let dw = w;
  let dh = h;
  let dx = x;
  let dy = y;
  if (ir > r) {
    dh = h;
    dw = h * ir;
    dx = x + (w - dw) / 2;
  } else {
    dw = w;
    dh = w / ir;
    dy = y + (h - dh) / 2;
  }
  ctx.drawImage(img, dx, dy, dw, dh);
}

function paintOpening(ctx: CanvasRenderingContext2D, project: Project, w: number, h: number) {
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, w, h);
  strokeFill(ctx, "镜叙  ·  封面", w / 2, h * 0.16, {
    font: `600 ${w * 0.038}px "PingFang SC", "Noto Sans SC", sans-serif`,
    fill: "rgba(243,238,230,0.72)",
  });
  const title = project.coverTitle.trim() || project.title;
  const fontPx = w * 0.1;
  ctx.font = `700 ${fontPx}px "Songti SC", "Noto Serif SC", serif`;
  const lines = wrap(ctx, title, w * 0.8).slice(0, 3);
  const top = h * 0.4 - ((lines.length - 1) * fontPx * 1.2) / 2;
  lines.forEach((line, index) => {
    strokeFill(ctx, line, w / 2, top + index * fontPx * 1.2, { font: `700 ${fontPx}px "Songti SC", "Noto Serif SC", serif`, fill: PAPER });
  });
  ctx.fillStyle = CINNABAR;
  ctx.fillRect(w / 2 - w * 0.08, top + lines.length * fontPx * 0.85, w * 0.16, 6);
  if (project.hook.trim()) drawBigWhite(ctx, project.hook.trim(), w / 2, h * 0.78, w * 0.84, w * 0.072);
}

function junctionProp(project: Project, index: number, localTime: number) {
  const shot = project.shots[index];
  if (!shot) return null;
  const next = project.shots[index + 1];
  if (localTime <= 0.45 && shot.bridge && shot.bridgePropId) return shot.bridgePropId;
  if (localTime >= shot.duration - 0.45 && next?.bridge && next.bridgePropId) return next.bridgePropId;
  return null;
}

function drawPropPlate(ctx: CanvasRenderingContext2D, prop: PropItem, image: CanvasImageSource | undefined, w: number, h: number) {
  const size = w * 0.28;
  const x = (w - size) / 2;
  const y = h * 0.38;
  ctx.fillStyle = "rgba(20,18,15,0.55)";
  ctx.fillRect(x - 10, y - 10, size + 20, size + 20);
  if (image) coverImage(ctx, image, x, y, size, size);
  else {
    ctx.fillStyle = PAPER;
    ctx.fillRect(x, y, size, size);
    strokeFill(ctx, prop.name, x + size / 2, y + size / 2, { font: `700 ${w * 0.04}px "Songti SC", serif`, fill: INK });
  }
}

function paintShot(
  ctx: CanvasRenderingContext2D,
  project: Project,
  index: number,
  localTime: number,
  burn: boolean,
  images: ImageMap,
  w: number,
  h: number,
  frame?: CanvasImageSource | null,
) {
  const shot = project.shots[index];
  const stillImage = shot.stillDataUrl ? images.get(stillKey(shot.id)) : undefined;
  const scene = project.scenes.find((item) => item.id === shot.sceneId);
  const sceneImage = scene ? images.get(sceneKey(scene.id)) : undefined;
  if (!frame && !shot.stillDataUrl) {
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#e7d3c4";
    ctx.fillRect(w * 0.12, h * 0.28, w * 0.76, h * 0.28);
    if (shot.clipDataUrl) {
      strokeFill(ctx, "片段载入中", w / 2, h * 0.4, {
        font: `700 ${w * 0.06}px "Songti SC", serif`,
        fill: INK,
      });
    } else {
      strokeFill(ctx, `第 ${index + 1} 镜未生成`, w / 2, h * 0.36, {
        font: `700 ${w * 0.07}px "Songti SC", serif`,
        fill: INK,
      });
      strokeFill(ctx, "还没有这一镜的画面", w / 2, h * 0.44, {
        font: `600 ${w * 0.04}px "PingFang SC", sans-serif`,
        fill: CINNABAR,
      });
      if (shot.action.trim()) {
        const fontPx = w * 0.04;
        ctx.font = `600 ${fontPx}px "PingFang SC", sans-serif`;
        const lines = wrap(ctx, shot.action.trim(), w * 0.7).slice(0, 2);
        lines.forEach((line, lineIndex) => {
          strokeFill(ctx, line, w / 2, h * 0.5 + lineIndex * fontPx * 1.3, { font: `600 ${fontPx}px "PingFang SC", sans-serif`, fill: INK });
        });
      }
    }
    if (burn) {
      const line = activeLine(shot, localTime);
      if (line?.text.trim()) drawBigWhite(ctx, line.text.trim(), w / 2, h * 0.8, w * 0.86, w * 0.078);
    }
    return;
  }
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, w, h);
  const plate = frame ?? stillImage ?? (shot.stillDataUrl ? sceneImage : undefined);
  if (plate) {
    coverImage(ctx, plate, 0, 0, w, h);
    ctx.fillStyle = "rgba(20,18,15,0.16)";
    ctx.fillRect(0, 0, w, h);
  } else if (shot.action.trim()) {
    const fontPx = w * 0.07;
    ctx.font = `700 ${fontPx}px "Songti SC", serif`;
    const lines = wrap(ctx, shot.action.trim(), w * 0.78).slice(0, 4);
    const top = h * 0.36;
    lines.forEach((line, lineIndex) => {
      strokeFill(ctx, line, w / 2, top + lineIndex * fontPx * 1.25, { font: `700 ${fontPx}px "Songti SC", serif`, fill: PAPER });
    });
  }
  const propId = junctionProp(project, index, localTime);
  if (propId) {
    const prop = project.props.find((item) => item.id === propId);
    if (prop) drawPropPlate(ctx, prop, images.get(propKey(prop.id)), w, h);
  }
  const fade = ctx.createLinearGradient(0, h * 0.62, 0, h);
  fade.addColorStop(0, "rgba(20,18,15,0)");
  fade.addColorStop(1, "rgba(20,18,15,0.72)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, h * 0.62, w, h * 0.38);
  strokeFill(ctx, `${String(index + 1).padStart(2, "0")}  ${shot.beat}`, w * 0.18, h * 0.08, {
    font: `600 ${w * 0.032}px "PingFang SC", sans-serif`,
    fill: PAPER,
  });
  const link = localTime < 0.5 ? effectiveHead(project, index) : localTime > shot.duration - 0.5 ? shot.tail : "";
  if (link.trim()) {
    strokeFill(ctx, link.trim(), w / 2, h * 0.16, {
      font: `600 ${w * 0.032}px "PingFang SC", sans-serif`,
      fill: PAPER,
      stroke: "rgba(0,0,0,0.55)",
      lineWidth: 5,
    });
  }
  if (burn) {
    const line = activeLine(shot, localTime);
    if (line?.text.trim()) drawBigWhite(ctx, line.text.trim(), w / 2, h * 0.8, w * 0.86, w * 0.078);
  }
}

export function paintAt(
  ctx: CanvasRenderingContext2D,
  project: Project,
  images: ImageMap,
  time: number,
  burnSubtitles: boolean,
  frame?: CanvasImageSource | null,
) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const located = locate(project, time);
  if (located.kind === "opening" || project.shots.length === 0) {
    paintOpening(ctx, project, w, h);
    return;
  }
  paintShot(ctx, project, located.index, located.time, burnSubtitles, images, w, h, frame);
}
