import { useState } from "react";
import { Gauge } from "lucide-react";
import { CAPS } from "@/lib/drama/account";
import { formatClock, shotQuota } from "@/lib/drama/model";
import { useDesk } from "@/lib/drama/store";
import type { LedgerKind } from "@/lib/drama/types";
import { Button, Dialog, Notice } from "./ui";

const KIND: Record<LedgerKind, string> = { export: "成片", image: "画面", video: "视频", voice: "配音", cover: "封面" };

export function QuotaBar() {
  const desk = useDesk();
  const shots = shotQuota(desk.studio, desk.projects);
  const account = desk.account;
  const tight = shots.blocked || account.ready && (account.left.export <= CAPS.exportSec * 0.2 || account.left.image <= 3 || account.left.video <= 8 || account.left.voice <= 3);
  const [open, setOpen] = useState(false);

  return (
    <>
      <div className={tight ? "bg-cinnabar text-on-cinnabar" : "border-b border-line text-ink"}>
        <button type="button" className="flex min-h-11 w-full items-center gap-3 px-4 text-left text-sm" onClick={() => setOpen(true)}>
          <Gauge className="size-4 shrink-0" />
          <span className="tabular-nums">分镜 {shots.used}/{CAPS.shot}</span>
          <span className="tabular-nums">导出 {account.ready ? `${formatClock(account.used.export)}/${formatClock(CAPS.exportSec)}` : "…"}</span>
          <span className="ml-auto">{tight ? "额度要见底了" : "消耗账"}</span>
        </button>
      </div>
      <Dialog open={open} title="消耗账" onClose={() => setOpen(false)}>
        <div className="grid gap-4">
          <p className="text-sm text-pretty text-muted">
            上限写死在服务端：画面 {CAPS.image} 次，视频 {CAPS.videoSec} 秒，配音 {CAPS.voice} 次，导出 {CAPS.exportSec / 60} 分钟，分镜 {CAPS.shot}。这里改不了，也清不掉。失败的生成不入账。
          </p>
          {account.error ? <Notice>{account.error}</Notice> : null}
          <ul className="grid max-h-64 gap-2 overflow-auto text-sm">
            {account.entries.length === 0 ? <li className="text-muted">还没有消耗。刷新只读账，不扣额度。</li> : null}
            {account.entries.map((entry) => (
              <li key={entry.id} className="border-b border-line pb-2">
                <span className="text-muted">{KIND[entry.kind]}</span> {entry.title || "未命名"}
                <span className="tabular-nums"> · 扣 {entry.amount} {entry.unit}</span>
                <span className="block text-muted">{entry.detail}</span>
              </li>
            ))}
          </ul>
          <Button
            variant="line"
            onClick={() => {
              void desk.reloadAccount();
            }}
          >
            刷新账本（只读，不扣额度）
          </Button>
        </div>
      </Dialog>
    </>
  );
}
