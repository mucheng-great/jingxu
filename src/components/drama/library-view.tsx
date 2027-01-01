import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { exportSeconds, formatClock } from "@/lib/drama/model";
import { useDesk } from "@/lib/drama/store";
import { QuotaBar } from "./quota-bar";
import { Button, Field, Notice, areaClass, inputClass } from "./ui";

export function LibraryView() {
  const desk = useDesk();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [hook, setHook] = useState("");
  const [logline, setLogline] = useState("");
  const [message, setMessage] = useState("");

  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl pb-16">
      <header className="px-4 pt-6">
        <p className="text-sm text-muted">竖屏漫剧桌</p>
        <h1 className="font-serif text-4xl text-balance">镜叙</h1>
      </header>
      <div className="mt-4">
        <QuotaBar />
      </div>
      <section className="grid gap-3 px-4 py-5">
        <h2 className="font-serif text-2xl">新开一部</h2>
        <p className="text-sm text-pretty text-muted">要写封面标题才会建。空着不会自动出草稿，也不扣额度。</p>
        <Field label="封面标题">
          <input className={inputClass} value={title} placeholder="雨夜追信" onChange={(event) => setTitle(event.target.value)} />
        </Field>
        <Field label="前 3 秒钩子">
          <input className={inputClass} value={hook} placeholder="雨夜里有人追信" onChange={(event) => setHook(event.target.value)} />
        </Field>
        <Field label="日志">
          <textarea className={areaClass} value={logline} onChange={(event) => setLogline(event.target.value)} />
        </Field>
        {message ? <Notice>{message}</Notice> : null}
        <Button
          onClick={() => {
            const result = desk.create({ title, hook, logline });
            if (!result.ok) {
              setMessage(result.message);
              return;
            }
            setTitle("");
            setHook("");
            setLogline("");
            void navigate({ to: "/p/$id", params: { id: result.id } });
          }}
        >
          建这部片子
        </Button>
      </section>
      <section className="grid gap-3 px-4">
        {desk.projects.length === 0 ? <p className="text-pretty text-muted">片库是空的。</p> : null}
        {desk.projects.map((project) => (
          <Link key={project.id} to="/p/$id" params={{ id: project.id }} className="block rounded-2xl border border-line bg-card p-4">
            <h3 className="font-serif text-2xl">{project.coverTitle || project.title}</h3>
            <p className="mt-1 text-sm text-muted">
              {project.shots.length} 镜 · {formatClock(exportSeconds(project))}
              {project.hook.trim() ? ` · ${project.hook}` : ""}
            </p>
          </Link>
        ))}
      </section>
      {desk.storageError ? <p className="px-4 pt-4 text-sm text-cinnabar">{desk.storageError}</p> : null}
    </main>
  );
}
