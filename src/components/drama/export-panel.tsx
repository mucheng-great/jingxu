import { useRef, useState } from "react";
import { exportCharge, priceLabel } from "@/lib/drama/account";
import { audioDigest, audioTracks, cueCount, exportSeconds, formatBytes, formatClock, pacingProblems, unpicturedShots } from "@/lib/drama/model";
import { exportCover, exportReel } from "@/lib/drama/export-video";
import { extensionFor, safeFileName } from "@/lib/drama/media";
import { buildSrt } from "@/lib/drama/srt";
import { useDesk } from "@/lib/drama/store";
import type { Project } from "@/lib/drama/types";
import { Button, Notice } from "./ui";

type Receipt = { label: string; seconds: number; width: number; height: number; bytes: number; audio: string };

export function ExportPanel({ project }: { project: Project }) {
  const desk = useDesk();
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [force, setForce] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const seconds = exportSeconds(project);
  const charge = exportCharge(seconds);
  const account = desk.account;
  const audio = audioDigest(audioTracks(project));
  const bare = unpicturedShots(project);
  const pacing = pacingProblems(project);
  const rejected = project.shots.filter((shot) => shot.qc === "rejected");
  const pending = project.shots.filter((shot) => shot.qc === "pending").length;
  const blockers = [...pacing, ...rejected.map((shot) => `打回还在：${shot.qcNote || `第 ${project.shots.indexOf(shot) + 1} 镜`}`)];
  const needsConfirm = blockers.length > 0 || pending > 0;
  const title = project.coverTitle || project.title;

  async function run(burn: boolean) {
    if (needsConfirm && !force) {
      setMessage("还有打回、待检或节奏问题。确认后才能导出。");
      return;
    }
    if (!account.ready || account.error) {
      setMessage(account.error || "账还在读。先不导出，也不扣额度。");
      return;
    }
    if (charge.amount > account.left.export) {
      setMessage(`导出额度不够。这一版 ${formatClock(seconds)}，还剩 ${formatClock(Math.max(0, account.left.export))}。`);
      return;
    }
    const abort = new AbortController();
    abortRef.current = abort;
    setBusy(true);
    setProgress(0);
    setReceipt(null);
    setMessage(burn ? "正在录带大白字的 MP4…" : "正在录无字幕 MP4…");
    try {
      const result = await exportReel({
        project,
        burnSubtitles: burn,
        signal: abort.signal,
        onProgress: setProgress,
        onStatus: setMessage,
      });
      const detail = `来源 ${burn ? "带字幕成片" : "无字幕成片"} · ${result.width}×${result.height} · ${formatBytes(result.blob.size)} · 扣 ${Math.ceil(result.seconds)} 秒 · ${audio}`;
      const spent = await desk.book({
        kind: "export",
        amount: Math.ceil(result.seconds),
        projectId: project.id,
        title,
        detail,
        ref: `export-${crypto.randomUUID()}`,
      });
      if (spent) {
        setMessage(spent);
        return;
      }
      download(result.blob, `${safeFileName(title)}-${burn ? "字幕" : "无字幕"}.${extensionFor(result.mime)}`);
      setReceipt({ label: burn ? "带字幕成片" : "无字幕成片", seconds: result.seconds, width: result.width, height: result.height, bytes: result.blob.size, audio });
      setMessage("成片已开始下载。合成声、自录和上传的配音都混在这一条音轨里。");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") setMessage("导出停了，没有入账。");
      else setMessage(error instanceof Error ? error.message : "导出失败，没有入账。");
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }

  async function cover() {
    setBusy(true);
    setMessage("正在画封面…");
    try {
      const result = await exportCover(project);
      download(result.blob, `${safeFileName(title)}-封面.jpg`);
      setReceipt({ label: "封面图", seconds: 0, width: result.width, height: result.height, bytes: result.blob.size, audio: "封面没有音轨。" });
      setMessage("封面已开始下载。封面不入账，不占导出秒数。");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "封面没导出。");
    } finally {
      setBusy(false);
    }
  }

  function downloadSrt() {
    const text = buildSrt(project);
    if (!text) {
      setMessage("还没有台词，SRT 是空的。");
      return;
    }
    download(new Blob([`\uFEFF${text}`], { type: "text/plain;charset=utf-8" }), `${safeFileName(title)}.srt`);
    setMessage("SRT 已下载。时间是全片时间轴，从封面第 0 秒算起，和配音对齐。");
  }

  return (
    <div className="grid gap-4">
      <p className="text-pretty text-muted">封面单独导出，不扣额度。成片默认是 MP4，1080×1920，带字幕版烧大白字。上传的关键帧、视频和配音不扣生成额度，只有导出成片才扣秒数。合成声、自录和上传会分开记在音轨来源里。</p>
      <div className="rounded-2xl border border-line bg-card p-3 text-sm">
        <p className="font-medium">导出前核对（不扣额度）</p>
        <p className="mt-1 tabular-nums">预计时长 {formatClock(seconds)} · 分辨率 1080×1920 · 字幕 {cueCount(project)} 条</p>
        <p className="mt-1">音轨来源：{audio}</p>
        <p className="mt-1 text-muted">文件大小要等成片生成才有。点导出才会扣导出秒数。{account.ready ? priceLabel(charge, account.left.export) : "账在读"}</p>
      </div>
      {bare.length ? <Notice>第 {bare.join("、")} 镜还没有关键帧或视频，导出时会显示「未生成」。</Notice> : null}
      {blockers.length ? <Notice>{blockers.join("")}</Notice> : null}
      {pending ? <Notice>还有 {pending} 镜没质检。</Notice> : null}
      {needsConfirm ? (
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" checked={force} onChange={(event) => setForce(event.target.checked)} />
          问题还在，仍要导出
        </label>
      ) : null}
      {busy ? <p className="text-sm tabular-nums">导出 {Math.round(progress * 100)}%</p> : null}
      {receipt ? (
        <div className="rounded-2xl border border-line bg-card p-3 text-sm">
          <p className="font-medium">{receipt.label}回执</p>
          <p className="mt-1 tabular-nums">
            {receipt.seconds ? `时长 ${formatClock(receipt.seconds)} · ` : ""}
            {receipt.width}×{receipt.height} · {formatBytes(receipt.bytes)}
          </p>
          <p className="mt-1">音轨来源：{receipt.audio}</p>
        </div>
      ) : null}
      {message ? <Notice>{message}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <Button className="h-auto flex-col items-start py-2 text-left" disabled={busy} onClick={() => void run(true)}>
          <span>导出带字幕 MP4</span>
          <span className="text-xs font-normal">{account.ready ? priceLabel(charge, account.left.export) : "账在读"}</span>
        </Button>
        <Button className="h-auto flex-col items-start py-2 text-left" variant="line" disabled={busy} onClick={() => void run(false)}>
          <span>导出无字幕 MP4</span>
          <span className="text-xs font-normal">{account.ready ? priceLabel(charge, account.left.export) : "账在读"}</span>
        </Button>
        <Button variant="line" disabled={busy} onClick={downloadSrt}>下载 SRT</Button>
        <Button variant="line" disabled={busy} onClick={() => void cover()}>导出封面图</Button>
        {busy ? <Button variant="danger" onClick={() => abortRef.current?.abort()}>停止</Button> : null}
      </div>
    </div>
  );
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
