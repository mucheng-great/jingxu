import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { useClock } from "@/lib/drama/clock";
import { exportSeconds, formatClock, shotStart } from "@/lib/drama/model";
import { useDesk } from "@/lib/drama/store";
import { AssetPanel } from "./asset-panel";
import { ExportPanel } from "./export-panel";
import { ImportSheet } from "./import-sheet";
import { Player } from "./player";
import { QcPanel } from "./qc-panel";
import { QuotaBar } from "./quota-bar";
import { ShotPanel } from "./shot-panel";
import { Button, Notice } from "./ui";
import { VoicePanel } from "./voice-panel";

const TABS = [
  ["shot", "分镜"],
  ["voice", "配音"],
  ["qc", "质检"],
  ["asset", "资产"],
  ["export", "导出"],
] as const;

type Tab = (typeof TABS)[number][0];

export function EditorView({ projectId }: { projectId: string }) {
  const desk = useDesk();
  const navigate = useNavigate();
  const project = desk.projects.find((item) => item.id === projectId);
  const [editId, setEditId] = useState("cover");
  const [tab, setTab] = useState<Tab>("shot");
  const [assetFocus, setAssetFocus] = useState<"cast" | "props" | "scenes">("cast");
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [genAsk, setGenAsk] = useState(0);
  const tabsRef = useRef<HTMLDivElement>(null);
  const [tabEdge, setTabEdge] = useState<"none" | "left" | "right" | "both">("none");

  useEffect(() => {
    const el = tabsRef.current;
    if (!el) return;
    const measure = () => {
      const narrow = window.innerWidth <= 399;
      if (!narrow) {
        setTabEdge("none");
        return;
      }
      const left = el.scrollLeft > 8;
      const right = el.scrollWidth - el.scrollLeft - el.clientWidth > 8;
      setTabEdge(left && right ? "both" : left ? "left" : right ? "right" : "none");
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      el.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [tab, projectId, desk.booted]);

  useEffect(() => {
    const clock = useClock.getState();
    clock.setTime(0);
    clock.setPlaying(false);
    clock.setMuted(true);
    window.speechSynthesis?.cancel();
    setEditId("cover");
  }, [projectId]);

  if (!desk.booted) {
    return (
      <main className="grid min-h-dvh place-items-center">
        <p className="font-serif text-3xl">镜叙</p>
      </main>
    );
  }
  if (!project) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-4 px-5">
        <h1 className="font-serif text-3xl text-balance">这部片子不在片库里</h1>
        <p className="text-pretty text-muted">不会为此新建空草稿。</p>
        <Link to="/" className="inline-flex min-h-11 items-center text-cinnabar">回片库</Link>
      </main>
    );
  }

  const shot = project.shots.find((item) => item.id === editId) ?? null;

  function pick(id: string) {
    setEditId(id);
    const clock = useClock.getState();
    clock.setPlaying(false);
    if (id === "cover") clock.setTime(0);
    else {
      const index = project!.shots.findIndex((item) => item.id === id);
      clock.setTime(index >= 0 ? shotStart(project!, index) + 0.01 : 0);
    }
  }

  function revealTab(id: string) {
    if (window.innerWidth > 399) return;
    window.setTimeout(() => {
      const scroller = tabsRef.current;
      const el = document.getElementById(`tab-${id}`);
      if (!scroller || !el) return;
      const pad = 36;
      const start = el.offsetLeft - pad;
      const end = el.offsetLeft + el.offsetWidth + pad;
      const viewStart = scroller.scrollLeft;
      const viewEnd = viewStart + scroller.clientWidth;
      if (start < viewStart) scroller.scrollLeft = Math.max(0, start);
      else if (end > viewEnd) scroller.scrollLeft = end - scroller.clientWidth;
    }, 0);
  }

  function jumpField(field: string) {
    setTab("shot");
    revealTab("shot");
    window.setTimeout(() => {
      const el = document.getElementById(field);
      el?.scrollIntoView({ block: "center" });
      if (el instanceof HTMLElement) el.focus();
    }, 40);
  }

  return (
    <main className="mx-auto min-h-dvh w-full max-w-6xl">
      <div className="flex items-center gap-2 px-3 pt-3">
        <Link to="/" className="inline-flex min-h-11 items-center gap-1 text-sm">
          <ChevronLeft className="size-4" />
          片库
        </Link>
        <p className="ml-auto text-sm tabular-nums text-muted">9:16 · {formatClock(exportSeconds(project))}</p>
      </div>
      <div className="px-4 pb-2">
        <input aria-label="封面标题" className="w-full bg-transparent font-serif text-3xl text-balance outline-none" value={project.coverTitle} onChange={(event) => desk.updateMeta(project.id, { coverTitle: event.target.value })} />
        <input id="field-hook" aria-label="前三秒钩子" className="mt-1 w-full bg-transparent text-sm text-muted outline-none" placeholder="前 3 秒钩子" value={project.hook} onChange={(event) => desk.updateMeta(project.id, { hook: event.target.value })} />
      </div>
      <QuotaBar />
      <div className="lg:grid lg:grid-cols-[minmax(18rem,26rem)_minmax(0,1fr)] lg:items-start">
        <div className="lg:sticky lg:top-0">
          <Player
            project={project}
            editId={editId}
            onPick={pick}
            onFollow={setEditId}
            onGenerate={(shotId) => {
              setEditId(shotId);
              setTab("shot");
              setGenAsk((value) => value + 1);
              revealTab("shot");
            }}
          />
        </div>
        <section className="min-w-0 px-4 pb-16">
          <div ref={tabsRef} className={`sticky top-0 z-10 -mx-4 flex gap-1.5 overflow-x-auto bg-paper px-4 py-2 [scrollbar-width:none] ${tabEdge === "both" ? "tab-fade-both" : tabEdge === "left" ? "tab-fade-left" : tabEdge === "right" ? "tab-fade-right" : ""}`}>
            {TABS.map(([id, label]) => (
              <Button id={`tab-${id}`} key={id} className="shrink-0 whitespace-nowrap px-3 text-[13px]" variant={tab === id ? "ink" : "line"} onClick={() => { setTab(id); revealTab(id); }}>{label}</Button>
            ))}
            <Button id="tab-import" className="shrink-0 whitespace-nowrap px-3 text-[13px]" variant="line" onClick={() => { setImporting(true); revealTab("import"); }}>导入</Button>
          </div>
          {notice ? <div className="mb-3"><Notice>{notice}</Notice></div> : null}
          {tab === "shot" ? (
            <ShotPanel
              project={project}
              shot={shot}
              onOpenAsset={(focus) => {
                setAssetFocus(focus);
                setTab("asset");
                revealTab("asset");
                window.setTimeout(() => document.getElementById(`asset-${focus}`)?.scrollIntoView({ block: "nearest" }), 40);
              }}
              onJump={jumpField}
              genAsk={genAsk}
              onGenAskHandled={() => setGenAsk(0)}
            />
          ) : null}
          {tab === "voice" ? <VoicePanel project={project} shot={shot} /> : null}
          {tab === "qc" ? <QcPanel project={project} shot={shot} onJump={jumpField} /> : null}
          {tab === "asset" ? <AssetPanel project={project} focus={assetFocus} /> : null}
          {tab === "export" ? <ExportPanel project={project} /> : null}
          <div className="mt-8">
            {confirmDelete ? (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="danger"
                  onClick={() => {
                    desk.removeProject(project.id);
                    void navigate({ to: "/" });
                  }}
                >
                  确认删除这部
                </Button>
                <Button variant="line" onClick={() => setConfirmDelete(false)}>留下</Button>
              </div>
            ) : (
              <Button variant="ghost" onClick={() => setConfirmDelete(true)}>删除这部片子</Button>
            )}
          </div>
        </section>
      </div>
      <ImportSheet
        open={importing}
        projectId={project.id}
        onImported={setNotice}
        onClose={() => setImporting(false)}
      />
    </main>
  );
}
