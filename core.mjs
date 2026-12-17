// SPDX-FileCopyrightText: 2026 Pierre-Louis Rolle
// SPDX-License-Identifier: MIT
// The FigDot widget for Grist, without the browser and without Grist: what the widget computes, tested in Node.
// The widget never calls FigDot and holds no secret. It writes rows in the document's table « FigDot »; a Grist webhook on that table
// wakes FigDot, which reads the source table itself, draws the figure and puts it in Review, then writes the row back.

export const TABLE = "FigDot";
export const ASK = { send: "to send", update: "to update" };

// grist.docApi.fetchTable gives columns { id: [...], A: [...] } -> records [{ id, fields }], in the order of their row id
export function recordsOf(t) {
  const cols = Object.keys(t ?? {}).filter(c => c !== "id" && c !== "manualSort" && !c.startsWith("gristHelper_"));
  return (t?.id ?? []).map((id, i) => ({ id, fields: Object.fromEntries(cols.map(c => [c, t[c][i]])) })).sort((a, b) => a.id - b.id);
}

// the fingerprint of the columns used: the same string FigDot hashes on its side (sha256, 16 hex characters)
export const fingerprintText = (columns, records) => JSON.stringify([columns, ...[...records].sort((a, b) => a.id - b.id).map(r => columns.map(c => r.fields[c] ?? null))]);
export async function fingerprint(columns, records, sha256) { return (await sha256(fingerprintText(columns, records))).slice(0, 16); }

// what a column holds: numbers, years, or text
export function kindOf(values) {
  const v = values.filter(x => x != null && x !== "");
  if (!v.length) return "empty";
  if (v.every(x => typeof x === "number")) return v.every(x => Number.isInteger(x) && x >= 1800 && x <= 2100) ? "year" : "number";
  return "text";
}
const yearName = name => /(^|[^0-9])(19|20)\d\d$/.test(String(name).trim());   // « 2010 », or the identifier Grist gives it (« A2010 »)

// the shapes that fit the chosen columns, best first; each says why, in one line
export function shapesFor(columns) {
  const label = columns.filter(c => c.kind === "text"), nums = columns.filter(c => c.kind === "number"), dated = nums.filter(c => yearName(c.label));
  const out = [];
  if (label.length === 1 && dated.length === 2 && nums.length === 2) out.push({ form: "slope", name: "Slope", why: "two dates, one change each" });
  if (label.length === 1 && nums.length >= 2) out.push({ form: "grouped_bars", name: "Grouped bars", why: "several values side by side" });
  if (label.length === 1 && nums.length >= 1) out.push({ form: "bars", name: "Bars", why: "one value, ranked" });
  if (columns.some(c => c.kind === "year") && nums.length >= 1) out.push({ form: "timeseries", name: "Lines", why: "values over the years" });
  if (label.length === 1 && nums.length === 2 && !dated.length) out.push({ form: "scatter", name: "Scatter", why: "two values for each row" });
  if (columns.length) out.push({ form: "table", name: "Table", why: "the rows themselves" });
  return out;
}

// every number of the sentence is a number of the chosen columns, written as Grist holds it or with spaces and a decimal comma
const norm = s => String(s).replace(/[\s  ]/g, "").replace(/,(\d{1,2})$/, ".$1").replace(/,/g, "");
export function numbersOf(sentence) { return (String(sentence).match(/-?\d[\d\s  .,]*\d|\d/g) ?? []).map(x => x.trim()).filter(x => !/^(19|20)\d\d$/.test(x)); }
export function checkSentence(sentence, columns, records) {
  const held = new Set(records.flatMap(r => columns.map(c => r.fields[c])).filter(v => typeof v === "number").map(v => String(v)));
  const found = numbersOf(sentence), missing = found.filter(x => !held.has(String(Number(norm(x)))));
  return { found, missing };
}

// the row the widget writes for a new figure, and for an update; only the columns the widget owns
export const sendRow = ({ table, columns, form, sentence, title }) => ({ Source_table: table, Columns: columns.join(", "), Form: form, Sentence: sentence, Title: title, Status: ASK.send });
export const updateRow = () => ({ Status: ASK.update });

// the inventory: each figure made from this document, whether a column it uses changed since its snapshot; each table, how many figures use it
export async function inventory(rows, tables, sha256) {
  const figures = [];
  for (const r of rows) {
    const f = r.fields, columns = String(f.Columns ?? "").split(",").map(s => s.trim()).filter(Boolean), recs = tables[f.Source_table];
    const now = recs ? await fingerprint(columns, recs, sha256) : null;
    figures.push({ row: r.id, title: f.Title || f.Source_table, form: f.Form, table: f.Source_table, columns, status: f.Status, version: f.Version || null, snapshot: f.Snapshot || null, link: f.Link || null, note: f.Note || "",
      changed: !!(f.Fingerprint && now && now !== f.Fingerprint) });
  }
  const used = {};
  for (const x of figures) { const u = (used[x.table] ??= { table: x.table, figures: 0, changed: false }); u.figures++; u.changed ||= x.changed; }
  return { figures, tables: Object.values(used) };
}

// the columns chosen first: the first column of names, and the last two columns of numbers (often the two latest dates)
export function defaultColumns(cols, records) {
  const k = c => kindOf(records.map(r => r.fields[c])), text = cols.find(c => k(c) === "text"), nums = cols.filter(c => k(c) === "number");
  return [...(text ? [text] : []), ...nums.slice(-2)];
}

// ---------- the Figures page ----------
// the names FigDot's editor gives the shapes New figure offers
const SHAPE_NAMES = { slope: "Slope chart", grouped_bars: "Grouped bars", bars: "Bar chart", timeseries: "Line chart", scatter: "Scatter plot", table: "Table" };
// a column's label, and a year where Grist made an identifier of one (« Y2010 »): never an identifier on the page
export const labelOf = l => /^[A-Za-z]_?((19|20)\d\d)$/.exec(String(l))?.[1] ?? String(l);
export const STEPS = { create: "Create", review: "Review", published: "Published" };
// the bar of four of FigDot's collection screen: done (f), current (c), to come
export const progOf = step => ({ create: "fc..", review: "ffc.", published: "ffff" }[step] ?? "fc..");

// the cells that differ between the values frozen in the snapshot and the table now, matched by row id; a row added or removed counts each of its
// cells. Null when FigDot kept no copy of the snapshot (a table too large)
const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export function cellsChanged(snap, records) {
  if (!snap?.rows || !Array.isArray(snap.columns)) return null;
  const now = new Map(records.map(r => [r.id, r])), seen = new Set(), where = new Set(); let cells = 0;
  for (const [id, ...vals] of snap.rows) {
    seen.add(id); const r = now.get(id);
    snap.columns.forEach((c, i) => { if (!r || !sameValue(r.fields[c], vals[i])) { cells++; where.add(i); } });
  }
  for (const r of records) if (!seen.has(r.id)) snap.columns.forEach((c, i) => { cells++; where.add(i); });
  return { cells, columns: [...where].sort((a, b) => a - b).map(i => snap.labels?.[i] ?? snap.columns[i]) };
}

// FigDot's list joined to the rows of the table « FigDot »: the row to write « to update » in, and whether a column used changed since the snapshot
// one fingerprint for each table and set of columns, however many figures share them
export async function figuresPage(list, rows, tables, sha256, prints = new Map()) {
  const byName = new Map(rows.filter(r => r.fields.Figure).map(r => [r.fields.Figure, r]));
  const out = [];
  for (const f of list) {
    const r = byName.get(f.name), x = r?.fields ?? {}, columns = String(x.Columns ?? "").split(",").map(s => s.trim()).filter(Boolean), recs = tables[x.Source_table], k = `${x.Source_table}|${columns}`;
    if (recs && columns.length && !prints.has(k)) prints.set(k, await fingerprint(columns, recs, sha256));
    const now = prints.get(k) ?? null;
    out.push({ ...f, shape: f.shape || SHAPE_NAMES[x.Form] || "", table: f.table ?? x.Source_table ?? null, row: r?.id ?? null, asked: x.Status === "to update", refused: x.Status === "refused" ? String(x.Note || "") : null, changed: !!(x.Fingerprint && now && now !== x.Fingerprint) });
  }
  return out;
}
export const countsOf = figs => ({ all: figs.length, create: figs.filter(f => f.state === "create").length, review: figs.filter(f => f.state === "review").length,
  published: figs.filter(f => f.state === "published").length, changed: figs.filter(f => f.changed).length });
export function shownOf(figs, { step = "all", table = "", find = "" } = {}) {
  const q = find.trim().toLowerCase();
  return figs.filter(f => (step === "all" || (step === "changed" ? f.changed : f.state === step)) && (!table || f.table === table) && (!q || String(f.title).toLowerCase().includes(q)));
}
// « 16 Dec 2026, 21:42 », in the reader's time
export const whenOf = iso => { const d = new Date(iso); return Number.isNaN(+d) ? "" : `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`; };
// a number as the figures write it: groups of three, a thin space
export const numberOf = v => typeof v === "number" ? String(v).replace(/^(-?\d+)/, m => m.replace(/\B(?=(\d{3})+(?!\d))/g, " ")) : String(v ?? "");
