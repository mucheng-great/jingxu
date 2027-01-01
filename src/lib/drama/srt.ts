import { shotStart } from "./model.ts";
import type { Project } from "./types.ts";

function stamp(sec: number) {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const pad = (value: number, length = 2) => String(value).padStart(length, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(r, 3)}`;
}

export function buildSrt(project: Project) {
  const cues: string[] = [];
  project.shots.forEach((shot, index) => {
    const start = shotStart(project, index);
    for (const line of shot.lines) {
      if (!line.text.trim()) continue;
      const inn = start + Math.max(0, line.subIn);
      const out = start + Math.max(line.subIn + 0.2, line.subOut);
      cues.push(`${cues.length + 1}\n${stamp(inn)} --> ${stamp(out)}\n${line.text.trim()}`);
    }
  });
  if (!cues.length) return "";
  return `${cues.join("\n\n")}\n`;
}
