import { appendCharge, balance, normalizeCharge, type ChargeKind } from "./account.ts";
import type { LedgerEntry } from "./types.ts";

type LedgerSql = {
  <T = Record<string, unknown>>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T[]>;
};

async function sqlClient(): Promise<LedgerSql> {
  const { getSql } = await import("@/lib/db");
  return getSql();
}

function stamp(value: unknown) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function mapRow(row: {
  id: string;
  at: unknown;
  kind: string;
  project_id: string;
  title: string;
  amount: number | string;
  unit: string;
  detail: string;
  ref: string;
}): LedgerEntry | null {
  const kind = row.kind;
  if (kind !== "export" && kind !== "image" && kind !== "video" && kind !== "voice" && kind !== "cover") return null;
  const unit = row.unit === "次" ? "次" : "秒";
  return {
    id: String(row.id),
    at: stamp(row.at),
    kind,
    projectId: row.project_id || "",
    title: row.title || "",
    amount: Math.max(0, Math.round(Number(row.amount) || 0)),
    unit,
    detail: row.detail || "",
    ref: row.ref || "",
  };
}

async function loadRows() {
  const sql = await sqlClient();
  const rows = await sql<{
    id: string;
    at: unknown;
    kind: string;
    project_id: string;
    title: string;
    amount: number | string;
    unit: string;
    detail: string;
    ref: string;
  }>`select id, at, kind, project_id, title, amount, unit, detail, ref from usage_ledger order by at desc limit 80`;
  return rows.map(mapRow).filter((row): row is LedgerEntry => !!row);
}

export async function alreadyCharged(ref: string) {
  if (!ref) return false;
  const rows = await loadRows();
  return rows.some((row) => row.ref === ref);
}

export async function room(kind: ChargeKind, amount: number) {
  const charge = normalizeCharge(kind, amount);
  if (!charge) return { ok: false as const, error: "这笔消耗对不上价目，没有提交。" };
  const rows = await loadRows();
  const left = balance(rows).left[charge.kind];
  if (charge.amount > left) {
    return { ok: false as const, error: `额度不够。本次 ${charge.amount} ${charge.unit}，剩余 ${Math.max(0, left)} ${charge.unit}。上限不能改。` };
  }
  return { ok: true as const, left };
}

export async function charge(input: { kind: string; amount: number; projectId: string; title: string; detail: string; ref: string }) {
  const rows = await loadRows();
  const next = appendCharge(rows, {
    id: crypto.randomUUID(),
    at: Date.now(),
    projectId: input.projectId,
    title: input.title,
    detail: input.detail,
    ref: input.ref,
    kind: input.kind,
    amount: input.amount,
  });
  if (!next.ok) return { ok: false as const, error: next.message };
  if (next.duplicate) return { ok: true as const, duplicate: true };
  const row = next.rows[0];
  const sql = await sqlClient();
  try {
    await sql`insert into usage_ledger (id, kind, project_id, title, amount, unit, detail, ref) values (${row.id}, ${row.kind}, ${row.projectId}, ${row.title}, ${row.amount}, ${row.unit}, ${row.detail}, ${row.ref})`;
  } catch {
    const again = await loadRows();
    if (again.some((item) => item.ref === row.ref)) return { ok: true as const, duplicate: true };
    return { ok: false as const, error: "账没有记上，这次不算完成。" };
  }
  return { ok: true as const, duplicate: false };
}

export async function readAccountData() {
  try {
    const rows = await loadRows();
    const totals = balance(rows);
    return {
      ok: true as const,
      ...totals,
      entries: rows.slice(0, 40).map((row) => ({
        id: row.id,
        at: row.at,
        kind: row.kind,
        projectId: row.projectId,
        title: row.title,
        amount: row.amount,
        unit: row.unit,
        detail: row.detail,
      })),
    };
  } catch {
    return { ok: false as const, error: "消耗账读不到。生成和导出先停着，避免没记账。" };
  }
}
