// The prompt bank admin: sign in with the admin password, then add, edit, switch off,
// delete, import (CSV) and download prompts.
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import "./common/style.css";
import { Logo } from "./common/ui";
import { PROMPT_MAX, readPromptCsv, toCsv, type ImportRow } from "../../shared/csv";

interface Row { id: number; text: string; round: "1" | "2" | "final"; tier: "all" | "10+"; active: 0 | 1 }
type Round = Row["round"];
type Tier = Row["tier"];

const KEY = "wisecrack:admin";
const ROUND_LABEL: Record<Round, string> = { "1": "Round 1", "2": "Round 2", final: "Final" };
const TIER_LABEL: Record<Tier, string> = { all: "All ages", "10+": "10+" };
const PAGE = 200;

async function api<T>(password: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", authorization: `Bearer ${password}`, ...(init.headers ?? {}) },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw Object.assign(new Error(data.error ?? `Error ${res.status}`), { status: res.status });
  return data;
}

function AdminApp() {
  const [password, setPassword] = useState<string | null>(() => sessionStorage.getItem(KEY));
  if (!password) return <SignIn onIn={(p) => { sessionStorage.setItem(KEY, p); setPassword(p); }} />;
  return <Bank password={password} onOut={() => { sessionStorage.removeItem(KEY); setPassword(null); }} />;
}

function SignIn({ onIn }: { onIn: (p: string) => void }) {
  const [p, setP] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(p, "/api/admin/prompts");
      onIn(p);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="phone">
      <div className="center" style={{ margin: "40px 0 30px" }}><Logo size={48} /></div>
      <form className="card stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <div className="big-line">Prompt bank</div>
        <label className="field">ADMIN PASSWORD
          <input type="password" value={p} autoFocus autoComplete="current-password" onChange={(e) => setP(e.target.value)} />
        </label>
        {err && <div className="error-text">{err}</div>}
        <button className="btn go" type="submit" disabled={busy || !p}>{busy ? "CHECKING..." : "SIGN IN"}</button>
      </form>
    </div>
  );
}

function Bank({ password, onOut }: { password: string; onOut: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [q, setQ] = useState("");
  const [round, setRound] = useState<"any" | Round>("any");
  const [tier, setTier] = useState<"any" | Tier>("any");
  const [status, setStatus] = useState<"any" | "on" | "off">("any");
  const [limit, setLimit] = useState(PAGE);
  const [panel, setPanel] = useState<"none" | "add" | "import">("none");

  const call = async <T,>(path: string, init?: RequestInit) => {
    try {
      return await api<T>(password, path, init);
    } catch (e) {
      if ((e as { status?: number }).status === 401) onOut();
      setNote({ text: (e as Error).message, bad: true });
      throw e;
    }
  };
  const load = async () => setRows((await call<{ prompts: Row[] }>("/api/admin/prompts")).prompts);
  useEffect(() => { load().catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), note.bad ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [note]);

  const save = async (id: number, patch: Partial<Row>) => {
    const { prompt } = await call<{ prompt: Row }>(`/api/admin/prompts/${id}`, {
      method: "PUT",
      body: JSON.stringify({ ...patch, ...(patch.active !== undefined ? { active: patch.active === 1 } : {}) }),
    });
    setRows((rs) => rs!.map((r) => (r.id === id ? prompt : r)));
  };
  const remove = async (r: Row) => {
    if (!confirm(`Delete "${r.text}"? This can't be undone. (Switching it off keeps it but stops it being dealt.)`)) return;
    await call(`/api/admin/prompts/${r.id}`, { method: "DELETE" });
    setRows((rs) => rs!.filter((x) => x.id !== r.id));
  };

  const shown = useMemo(() => {
    if (!rows) return [];
    const words = q.trim().toLowerCase();
    return rows.filter((r) =>
      (round === "any" || r.round === round) &&
      (tier === "any" || r.tier === tier) &&
      (status === "any" || (status === "on" ? r.active === 1 : r.active === 0)) &&
      (!words || r.text.toLowerCase().includes(words)));
  }, [rows, q, round, tier, status]);

  const counts = useMemo(() => {
    const on = (rows ?? []).filter((r) => r.active === 1);
    const c = (f: (r: Row) => boolean) => on.filter(f).length;
    return { total: rows?.length ?? 0, on: on.length, r1: c((r) => r.round === "1"), r2: c((r) => r.round === "2"), fin: c((r) => r.round === "final"), older: c((r) => r.tier === "10+") };
  }, [rows]);

  const download = () => {
    const data = [["text", "round", "tier", "active"], ...(rows ?? []).map((r) => [r.text, r.round, r.tier === "all" ? "all ages" : "10+", r.active ? "yes" : "no"])];
    const url = URL.createObjectURL(new Blob([toCsv(data)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "wisecrack-prompts.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="admin">
      <header className="admin-head">
        <Logo size={34} />
        <h2>Prompt bank</h2>
        <span className="spacer" />
        <button className="link-btn" onClick={onOut}>Sign out</button>
      </header>

      <div className="admin-stats">
        <Stat n={counts.on} label="active" />
        <Stat n={counts.r1} label="round 1" />
        <Stat n={counts.r2} label="round 2" />
        <Stat n={counts.fin} label="final" />
        <Stat n={counts.older} label="10+ only" />
        {counts.total > counts.on && <Stat n={counts.total - counts.on} label="switched off" />}
      </div>

      <div className="admin-bar">
        <input className="search" placeholder="Search prompts" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
        <select value={round} onChange={(e) => setRound(e.target.value as typeof round)}>
          <option value="any">Every round</option><option value="1">Round 1</option><option value="2">Round 2</option><option value="final">Final</option>
        </select>
        <select value={tier} onChange={(e) => setTier(e.target.value as typeof tier)}>
          <option value="any">Every age</option><option value="all">All ages</option><option value="10+">10+</option>
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="any">On and off</option><option value="on">On</option><option value="off">Off</option>
        </select>
        <span className="spacer" />
        <button className={`mini-btn${panel === "add" ? " on" : ""}`} onClick={() => setPanel(panel === "add" ? "none" : "add")}>Add prompt</button>
        <button className={`mini-btn${panel === "import" ? " on" : ""}`} onClick={() => setPanel(panel === "import" ? "none" : "import")}>Import CSV</button>
        <button className="mini-btn" onClick={download} disabled={!rows?.length}>Download CSV</button>
      </div>

      {panel === "add" && (
        <AddPrompt onAdd={async (p) => {
          const { prompt } = await call<{ prompt: Row }>("/api/admin/prompts", { method: "POST", body: JSON.stringify({ ...p, active: true }) });
          setRows((rs) => [prompt, ...(rs ?? [])]);
          setNote({ text: "Added." });
        }} />
      )}
      {panel === "import" && (
        <Import onImport={async (prompts) => {
          const r = await call<{ added: number; duplicates: number; invalid: unknown[] }>("/api/admin/import", { method: "POST", body: JSON.stringify({ prompts }) });
          await load();
          setNote({ text: `Added ${r.added}.${r.duplicates ? ` ${r.duplicates} were already in the bank.` : ""}${r.invalid.length ? ` ${r.invalid.length} were invalid.` : ""}` });
          setPanel("none");
        }} />
      )}

      {!rows ? <div className="admin-empty">Loading...</div> : shown.length === 0 ? (
        <div className="admin-empty">{rows.length === 0 ? "No prompts yet. Add one or import a CSV." : "Nothing matches."}</div>
      ) : (
        <table className="admin-table">
          <thead><tr><th>Prompt</th><th>Round</th><th>Ages</th><th>On</th><th /></tr></thead>
          <tbody>
            {shown.slice(0, limit).map((r) => (
              <tr key={r.id} className={r.active ? "" : "off"}>
                <td><EditText value={r.text} onSave={(text) => save(r.id, { text })} /></td>
                <td>
                  <select value={r.round} onChange={(e) => save(r.id, { round: e.target.value as Round })}>
                    {(Object.keys(ROUND_LABEL) as Round[]).map((k) => <option key={k} value={k}>{ROUND_LABEL[k]}</option>)}
                  </select>
                </td>
                <td>
                  <select value={r.tier} onChange={(e) => save(r.id, { tier: e.target.value as Tier })}>
                    {(Object.keys(TIER_LABEL) as Tier[]).map((k) => <option key={k} value={k}>{TIER_LABEL[k]}</option>)}
                  </select>
                </td>
                <td>
                  <button className={`switch${r.active ? " on" : ""}`} aria-label={r.active ? "Switch off" : "Switch on"}
                    onClick={() => save(r.id, { active: r.active ? 0 : 1 })}><i /></button>
                </td>
                <td><button className="x-btn" aria-label="Delete" onClick={() => remove(r)}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {shown.length > limit && <button className="mini-btn more" onClick={() => setLimit(limit + PAGE)}>Show {Math.min(PAGE, shown.length - limit)} more of {shown.length - limit}</button>}
      {note && <div className={`toast${note.bad ? " bad" : ""}`}>{note.text}</div>}
    </div>
  );
}

const Stat = ({ n, label }: { n: number; label: string }) => <div className="stat"><b>{n}</b><span>{label}</span></div>;

/** Click to edit; Enter or leaving the box saves, Escape cancels. */
function EditText({ value, onSave }: { value: string; onSave: (v: string) => Promise<void> }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => {
    const t = v.replace(/\s+/g, " ").trim();
    if (!t) return setV(value);
    if (t !== value) onSave(t).catch(() => setV(value));
  };
  return (
    <input className="cell-edit" value={v} maxLength={PROMPT_MAX} onChange={(e) => setV(e.target.value)} onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { setV(value); (e.target as HTMLInputElement).blur(); } }} />
  );
}

function AddPrompt({ onAdd }: { onAdd: (p: { text: string; round: Round; tier: Tier }) => Promise<void> }) {
  const [text, setText] = useState("");
  const [round, setRound] = useState<Round>("1");
  const [tier, setTier] = useState<Tier>("all");
  const [busy, setBusy] = useState(false);
  return (
    <form className="card admin-panel row-form" onSubmit={async (e) => {
      e.preventDefault();
      if (!text.trim()) return;
      setBusy(true);
      try { await onAdd({ text, round, tier }); setText(""); } catch { /* shown as a note */ }
      setBusy(false);
    }}>
      <input className="grow" placeholder={round === "final" ? "Three things you'd find in a wizard's backpack" : "A terrible name for a pet goldfish"}
        value={text} maxLength={PROMPT_MAX} autoFocus onChange={(e) => setText(e.target.value)} />
      <select value={round} onChange={(e) => setRound(e.target.value as Round)}>
        {(Object.keys(ROUND_LABEL) as Round[]).map((k) => <option key={k} value={k}>{ROUND_LABEL[k]}</option>)}
      </select>
      <select value={tier} onChange={(e) => setTier(e.target.value as Tier)}>
        {(Object.keys(TIER_LABEL) as Tier[]).map((k) => <option key={k} value={k}>{TIER_LABEL[k]}</option>)}
      </select>
      <button className="mini-btn go" type="submit" disabled={busy || !text.trim()}>Add</button>
    </form>
  );
}

function Import({ onImport }: { onImport: (rows: { text: string; round: Round; tier: Tier; active: boolean }[]) => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const parsed = useMemo(() => (text.trim() ? readPromptCsv(text) : null), [text]);
  const ready = (parsed?.rows ?? []).filter((r) => r.prompt);
  const skipped = (parsed?.rows ?? []).filter((r): r is ImportRow & { skip: string } => !!r.skip);
  return (
    <div className="card admin-panel stack">
      <div className="import-help">
        A CSV with a header row. Needed: a <b>prompt</b> (or <b>text</b>) column and a <b>round</b> column (1, 2, or 3 for the final).
        Optional: <b>tier</b> (all ages or 10+) and <b>active</b> (yes or no). Prompts already in the bank are skipped. In prompts, <b>&lt;BLANK&gt;</b> shows as a fill-in line and <b>&lt;ANYPLAYER&gt;</b> becomes a random player's name.
      </div>
      <div className="row-form">
        <input type="file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} />
        <span className="muted-small">or paste it below</span>
      </div>
      <textarea className="csv-box" rows={6} value={text} placeholder={"prompt,round,tier\nA terrible name for a pet goldfish,1,all ages"} onChange={(e) => setText(e.target.value)} />
      {parsed?.error && <div className="error-text">{parsed.error}</div>}
      {parsed && !parsed.error && (
        <>
          <div><b>{ready.length}</b> ready to import{skipped.length > 0 && <>, <b>{skipped.length}</b> skipped</>}.</div>
          {skipped.length > 0 && (
            <ul className="skips">
              {skipped.slice(0, 50).map((r) => <li key={r.line}>Line {r.line}: {r.skip} <span className="muted-small">{r.raw.slice(0, 80)}</span></li>)}
              {skipped.length > 50 && <li>...and {skipped.length - 50} more.</li>}
            </ul>
          )}
          <button className="mini-btn go" disabled={busy || ready.length === 0}
            onClick={async () => { setBusy(true); try { await onImport(ready.map((r) => r.prompt!)); } catch { /* shown as a note */ } setBusy(false); }}>
            {busy ? "Importing..." : `Import ${ready.length} prompts`}
          </button>
        </>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<AdminApp />);
