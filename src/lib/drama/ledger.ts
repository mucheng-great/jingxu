import { createServerFn } from "@tanstack/react-start";

export const readAccount = createServerFn({ method: "GET" }).handler(async () => {
  const { readAccountData } = await import("./ledger.server.ts");
  return readAccountData();
});

export const bookUsage = createServerFn({ method: "POST" })
  .validator((input: { kind: string; amount: number; projectId: string; title: string; detail: string; ref: string }) => ({
    kind: String(input?.kind || ""),
    amount: Number(input?.amount),
    projectId: String(input?.projectId || "").slice(0, 80),
    title: String(input?.title || "").slice(0, 80),
    detail: String(input?.detail || "").slice(0, 400),
    ref: String(input?.ref || "").slice(0, 120),
  }))
  .handler(async ({ data }) => {
    const { charge } = await import("./ledger.server.ts");
    return charge(data);
  });
