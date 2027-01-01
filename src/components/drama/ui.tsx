import { useEffect, type ButtonHTMLAttributes, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

export function Button({
  variant = "primary",
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ink" | "line" | "ghost" | "danger" }) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium disabled:opacity-50",
        variant === "primary" && "bg-cinnabar text-on-cinnabar",
        variant === "ink" && "bg-ink text-paper",
        variant === "line" && "border border-line bg-card text-ink",
        variant === "ghost" && "bg-transparent text-ink",
        variant === "danger" && "border border-cinnabar bg-card text-cinnabar",
        className,
      )}
      {...props}
    />
  );
}

export const inputClass = "min-h-11 w-full rounded-xl border border-line bg-card px-3 text-base text-ink";
export const areaClass = "min-h-24 w-full rounded-xl border border-line bg-card px-3 py-2 text-base text-ink";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm text-muted">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-sm text-pretty text-muted">{hint}</span> : null}
    </label>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return <p className="rounded-xl bg-paper px-3 py-2 text-sm text-pretty text-ink ring-1 ring-line">{children}</p>;
}

export function Dialog({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-30 grid place-items-end bg-ink/40 p-3 sm:place-items-center" onClick={onClose}>
      <div className="max-h-[85dvh] w-full max-w-md overflow-auto rounded-2xl bg-paper p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
        <div className="mb-3 flex items-center gap-3">
          <h2 className="font-serif text-2xl">{title}</h2>
          <button type="button" className="ml-auto grid size-11 place-items-center" aria-label="关闭" onClick={onClose}>
            <X className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
