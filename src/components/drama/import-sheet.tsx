import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { SAMPLE_BOARD } from "@/lib/drama/import-board";
import { useDesk } from "@/lib/drama/store";
import { Button, Dialog, Notice, areaClass, inputClass } from "./ui";

export function ImportSheet({ open, projectId, onClose, onImported }: { open: boolean; projectId: string | null; onClose: () => void; onImported?: (notice: string) => void }) {
  const desk = useDesk();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"replace" | "append">("replace");
  const [message, setMessage] = useState("");

  return (
    <Dialog open={open} title="导入分镜表" onClose={onClose}>
      <div className="grid gap-3">
        <p className="text-sm text-pretty text-muted">表头用镜号、时长、场景、场景说明、动作、台词。动作不会写进场景说明。没写场景名的镜不会硬塞进场景库。</p>
        {!projectId ? <input className={inputClass} placeholder="新片的封面标题" value={title} onChange={(event) => setTitle(event.target.value)} /> : null}
        <textarea className={areaClass} value={text} placeholder="贴上表格" onChange={(event) => setText(event.target.value)} />
        {projectId ? (
          <div className="flex gap-2">
            <Button variant={mode === "replace" ? "ink" : "line"} onClick={() => setMode("replace")}>替换</Button>
            <Button variant={mode === "append" ? "ink" : "line"} onClick={() => setMode("append")}>接到后面</Button>
          </div>
        ) : null}
        {message ? <Notice>{message}</Notice> : null}
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              const result = desk.importBoard({ projectId, title, logline: "", text, mode: projectId ? mode : "replace" });
              if (!result.ok) {
                setMessage(result.message);
                return;
              }
              setMessage(result.notice);
              onImported?.(result.notice);
              onClose();
              if (!projectId) void navigate({ to: "/p/$id", params: { id: result.projectId } });
            }}
          >
            导入
          </Button>
          <Button variant="line" onClick={() => setText(SAMPLE_BOARD)}>填入样例</Button>
        </div>
      </div>
    </Dialog>
  );
}
