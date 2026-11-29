// Exercises the prompt admin API. Usage: node scripts/check-admin.mjs [baseUrl]
// Reads ADMIN_PASSWORD from .dev.vars. Leaves the bank as it found it.
import { readFileSync } from "node:fs";
const BASE = process.argv[2] ?? "http://127.0.0.1:8787";
const PW = readFileSync(".dev.vars", "utf8").match(/^ADMIN_PASSWORD=(.*)$/m)[1].trim();
const call = async (path, init = {}, pw = PW) => {
  const res = await fetch(BASE + path, { ...init, headers: { "content-type": "application/json", authorization: `Bearer ${pw}` } });
  return { status: res.status, body: await res.json() };
};
const ok = (cond, label) => console.log(cond ? "PASS" : "FAIL", label);

ok((await call("/api/admin/prompts", {}, "nope")).status === 401, "wrong password is refused");
ok((await fetch(BASE + "/api/admin/prompts")).status === 401, "no password is refused");
const before = (await call("/api/admin/prompts")).body.prompts;
ok(before.length >= 30, `lists the bank (${before.length} prompts)`);

const add = await call("/api/admin/prompts", { method: "POST", body: JSON.stringify({ text: "Zz test: a sandwich's secret wish", round: "1", tier: "all" }) });
ok(add.status === 200 && add.body.prompt.id, "adds a prompt");
const id = add.body.prompt.id;
ok((await call("/api/admin/prompts", { method: "POST", body: JSON.stringify({ text: "zz TEST: a sandwich's secret wish", round: "2" }) })).status === 409, "refuses a duplicate (ignoring case)");
ok((await call("/api/admin/prompts", { method: "POST", body: JSON.stringify({ text: "x", round: "7" }) })).status === 400, "refuses a bad round");
const ed = await call(`/api/admin/prompts/${id}`, { method: "PUT", body: JSON.stringify({ round: "final", tier: "10+" }) });
ok(ed.body.prompt.round === "final" && ed.body.prompt.tier === "10+" && ed.body.prompt.text.startsWith("Zz"), "edits round and tier, keeps the text");
const off = await call(`/api/admin/prompts/${id}`, { method: "PUT", body: JSON.stringify({ active: false }) });
ok(off.body.prompt.active === 0, "switches a prompt off");

const imp = await call("/api/admin/import", { method: "POST", body: JSON.stringify({ prompts: [
  { text: "Zz test import one", round: "1", tier: "all", active: true },
  { text: "Zz test import two", round: "2", tier: "10+", active: true },
  { text: "Zz test: a sandwich's secret wish", round: "1", tier: "all", active: true },
  { text: "", round: "1" },
] }) });
ok(imp.body.added === 2 && imp.body.duplicates === 1 && imp.body.invalid.length === 1, `imports (added ${imp.body.added}, ${imp.body.duplicates} duplicate, ${imp.body.invalid.length} invalid)`);

const after = (await call("/api/admin/prompts")).body.prompts.filter((p) => p.text.startsWith("Zz test"));
for (const p of after) await call(`/api/admin/prompts/${p.id}`, { method: "DELETE" });
const end = (await call("/api/admin/prompts")).body.prompts;
ok(end.length === before.length, "deletes, and the bank is back as it was");
