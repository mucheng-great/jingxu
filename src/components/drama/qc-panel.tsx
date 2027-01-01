import { useState } from "react";
import { pacingProblems } from "@/lib/drama/model";
import { useDesk } from "@/lib/drama/store";
import type { Project, Shot } from "@/lib/drama/types";
import { GapNote } from "./shot-panel";
import { Button, Field, Notice, inputClass } from "./ui";

export function QcPanel({ project, shot, onJump }: { project: Project; shot: Shot | null; onJump?: (field: string) => void }) {
  const desk = useDesk();
  const [note, setNote] = useState(shot?.qcNote ?? "");
  const [message, setMessage] = useState("");
  if (!shot) return <p className="text-pretty text-muted">先选一镜再质检。打回的镜头要写原因。</p>;
  const index = project.shots.findIndex((item) => item.id === shot.id);
  const pacing = pacingProblems(project);
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted">这一镜现在是{shot.qc === "passed" ? "通过" : shot.qc === "rejected" ? "打回" : "待检"}。</p>
      <GapNote project={project} index={index} onJump={onJump} />
      {pacing.length ? <Notice>{pacing.join("")}</Notice> : null}
      <Field label="打回原因">
        <input className={inputClass} value={note} onChange={(event) => setNote(event.target.value)} />
      </Field>
      {message ? <Notice>{message}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setMessage(desk.setQc(project.id, shot.id, "passed", "") || "这镜通过了。")}> 通过</Button>
        <Button variant="danger" onClick={() => setMessage(desk.setQc(project.id, shot.id, "rejected", note) || "已打回。")}> 打回</Button>
        <Button variant="line" onClick={() => setMessage(desk.setQc(project.id, shot.id, "pending", "") || "改回待检。")}> 改回待检</Button>
      </div>
    </div>
  );
}
