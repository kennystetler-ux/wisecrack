// The prompt admin API: list, add, edit, deactivate, delete and bulk-import prompts.
// Every request carries the admin password (the ADMIN_PASSWORD secret) as a Bearer token.
import { PROMPT_MAX, readActive, readRound, readTier, type NewPrompt } from "../shared/csv";

export interface AdminEnv {
  DB: D1Database;
  ADMIN_PASSWORD?: string;
}

export interface PromptRow {
  id: number;
  text: string;
  round: "1" | "2" | "final";
  tier: "all" | "10+";
  active: 0 | 1;
  created_at: number;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

/** Compares without leaking how much of the password matched. */
async function samePassword(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  // Workers' constant-time compare (not in the DOM typings).
  return (crypto.subtle as unknown as { timingSafeEqual(a: ArrayBuffer, b: ArrayBuffer): boolean }).timingSafeEqual(ha, hb);
}

/** Validates one prompt from the admin page or an import. */
function clean(p: Partial<Record<keyof NewPrompt, unknown>>): NewPrompt | string {
  const text = String(p.text ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "Prompt text is empty.";
  if (text.length > PROMPT_MAX) return `Prompts can be ${PROMPT_MAX} characters at most.`;
  const round = readRound(String(p.round ?? ""));
  if (!round) return "Round must be 1, 2, or 3 (final).";
  const tier = readTier(String(p.tier ?? "all"));
  if (!tier) return 'Tier must be "all" or "10+".';
  const active = typeof p.active === "boolean" ? p.active : readActive(String(p.active ?? ""));
  if (active === null) return "Active must be yes or no.";
  return { text, round, tier, active };
}

const isDuplicate = (e: unknown) => /UNIQUE constraint failed/i.test(String((e as Error)?.message ?? e));

export async function handleAdmin(request: Request, env: AdminEnv, path: string): Promise<Response> {
  if (!env.ADMIN_PASSWORD) return json({ error: "The admin password isn't set up yet (ADMIN_PASSWORD)." }, 503);
  const given = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!given || !(await samePassword(given, env.ADMIN_PASSWORD))) {
    // A pause makes guessing slow.
    await new Promise((r) => setTimeout(r, 600));
    return json({ error: "Wrong password." }, 401);
  }
  const method = request.method;
  const body = async () => (method === "GET" ? {} : ((await request.json().catch(() => ({}))) as Record<string, unknown>));

  if (path === "/api/admin/prompts" && method === "GET") {
    const { results } = await env.DB.prepare("SELECT id, text, round, tier, active, created_at FROM prompts ORDER BY id DESC").all<PromptRow>();
    return json({ prompts: results });
  }

  if (path === "/api/admin/prompts" && method === "POST") {
    const p = clean(await body());
    if (typeof p === "string") return json({ error: p }, 400);
    try {
      const row = await env.DB.prepare("INSERT INTO prompts (text, round, tier, active) VALUES (?, ?, ?, ?) RETURNING *")
        .bind(p.text, p.round, p.tier, p.active ? 1 : 0).first<PromptRow>();
      return json({ prompt: row });
    } catch (e) {
      if (isDuplicate(e)) return json({ error: "That prompt is already in the bank." }, 409);
      throw e;
    }
  }

  const one = path.match(/^\/api\/admin\/prompts\/(\d+)$/);
  if (one && method === "PUT") {
    const id = Number(one[1]);
    const current = await env.DB.prepare("SELECT * FROM prompts WHERE id = ?").bind(id).first<PromptRow>();
    if (!current) return json({ error: "That prompt doesn't exist." }, 404);
    const p = clean({ ...current, active: current.active === 1, ...(await body()) });
    if (typeof p === "string") return json({ error: p }, 400);
    try {
      const row = await env.DB.prepare("UPDATE prompts SET text = ?, round = ?, tier = ?, active = ? WHERE id = ? RETURNING *")
        .bind(p.text, p.round, p.tier, p.active ? 1 : 0, id).first<PromptRow>();
      return json({ prompt: row });
    } catch (e) {
      if (isDuplicate(e)) return json({ error: "Another prompt already has that text." }, 409);
      throw e;
    }
  }
  if (one && method === "DELETE") {
    await env.DB.prepare("DELETE FROM prompts WHERE id = ?").bind(Number(one[1])).run();
    return json({ ok: true });
  }

  if (path === "/api/admin/import" && method === "POST") {
    const rows = (await body()).prompts;
    if (!Array.isArray(rows) || rows.length === 0) return json({ error: "Nothing to import." }, 400);
    if (rows.length > 5000) return json({ error: "Import at most 5,000 prompts at a time." }, 400);
    const good: NewPrompt[] = [];
    const bad: { index: number; error: string }[] = [];
    rows.forEach((r, index) => {
      const p = clean(r as Record<string, unknown>);
      if (typeof p === "string") bad.push({ index, error: p });
      else good.push(p);
    });
    // Duplicates of prompts already in the bank are skipped, not errors.
    const stmt = env.DB.prepare("INSERT OR IGNORE INTO prompts (text, round, tier, active) VALUES (?, ?, ?, ?)");
    let added = 0;
    for (let i = 0; i < good.length; i += 100) {
      const chunk = good.slice(i, i + 100);
      const res = await env.DB.batch(chunk.map((p) => stmt.bind(p.text, p.round, p.tier, p.active ? 1 : 0)));
      added += res.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
    }
    return json({ added, duplicates: good.length - added, invalid: bad });
  }

  return json({ error: "Not found" }, 404);
}

/** Active prompts the host's tier allows, for dealing a game. */
export async function loadPrompts(db: D1Database, tier: "all" | "10+") {
  const sql = tier === "10+"
    ? "SELECT id, text, round, tier FROM prompts WHERE active = 1"
    : "SELECT id, text, round, tier FROM prompts WHERE active = 1 AND tier = 'all'";
  const { results } = await db.prepare(sql).all<Omit<PromptRow, "active" | "created_at">>();
  return results.map((r) => ({ id: String(r.id), text: r.text, round: r.round, tier: r.tier }));
}
