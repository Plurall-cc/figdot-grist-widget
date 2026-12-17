// SPDX-FileCopyrightText: 2026 Pierre-Louis Rolle
// SPDX-License-Identifier: MIT
// The FigDot widget in Grist: « New figure » chooses a table, columns, a shape and a sentence, and writes one row « to send » in the table
// « FigDot »; « Figures » lists the figures made from this document, says when a column they use changed, and writes « to update ».
// It asks for full access to the document: it reads the tables and writes rows of the table « FigDot », nothing else.
import { TABLE, recordsOf, kindOf, shapesFor, checkSentence, sendRow, updateRow, inventory, defaultColumns } from "./core.mjs?v=67c";
import { clean, showFigures, listenFigures } from "./figures.mjs?v=67c";

const $ = s => document.querySelector(s), esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const sha256 = async text => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, "0")).join("");
const say = (t, kind = "") => { const p = $("#fp").hidden ? $("#say") : $("#fp"); p.textContent = t; p.className = $("#fp").hidden ? `say ${kind}` : "fp"; };
const ICONS = {"slope": "<line x1=\"4\" y1=\"4\" x2=\"40\" y2=\"20\" stroke=\"#111\" stroke-width=\"2\"/><line x1=\"4\" y1=\"18\" x2=\"40\" y2=\"8\" stroke=\"#111\" stroke-width=\"2\"/><line x1=\"4\" y1=\"11\" x2=\"40\" y2=\"14\" stroke=\"#111\" stroke-width=\"2\"/>", "grouped_bars": "<rect x=\"4\" y=\"6\" width=\"5\" height=\"20\"/><rect x=\"10\" y=\"12\" width=\"5\" height=\"14\"/><rect x=\"20\" y=\"9\" width=\"5\" height=\"17\"/><rect x=\"26\" y=\"15\" width=\"5\" height=\"11\"/><rect x=\"36\" y=\"18\" width=\"5\" height=\"8\"/>", "bars": "<rect x=\"2\" y=\"2\" width=\"40\" height=\"5\"/><rect x=\"2\" y=\"10\" width=\"28\" height=\"5\"/><rect x=\"2\" y=\"18\" width=\"18\" height=\"5\"/>", "timeseries": "<polyline points=\"2,6 16,8 30,18 42,20\" fill=\"none\" stroke=\"#111\" stroke-width=\"2\"/><polyline points=\"2,10 16,9 30,8 42,7\" fill=\"none\" stroke=\"#111\" stroke-width=\"2\"/>", "scatter": "<circle cx=\"8\" cy=\"18\" r=\"2.5\"/><circle cx=\"18\" cy=\"12\" r=\"2.5\"/><circle cx=\"28\" cy=\"14\" r=\"2.5\"/><circle cx=\"36\" cy=\"6\" r=\"2.5\"/>", "table": "<rect x=\"2\" y=\"3\" width=\"40\" height=\"2\"/><rect x=\"2\" y=\"11\" width=\"40\" height=\"1\"/><rect x=\"2\" y=\"18\" width=\"40\" height=\"1\"/>"};
const NAMES = { slope: "Slope", grouped_bars: "Grouped bars", bars: "Bars", timeseries: "Lines", scatter: "Scatter", table: "Table" };
const S = { tables: [], data: {}, table: null, chosen: [], form: null, filter: "all", meta: {}, preview: null, collection: null };

// Grist answers through the frame; a question left without an answer says so, instead of an empty panel
const answered = (p, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`Grist did not answer (${what}). Reload the page; if it stays the same, give this widget « Full document access » in the panel on the right.`)), 8000))]);
async function load() {
  const all = (await answered(grist.docApi.listTables(), "the list of tables")).filter(t => !t.startsWith("_grist"));
  if (!all.includes(TABLE)) { say("This document is not linked to FigDot yet. In FigDot, open the collection's settings, then « Grist »: FigDot adds the table « FigDot » here.", "bad"); }
  // first the table the widget sits on in Grist (the page's table), never a table left empty by default
  const here = await hereOf(all);
  S.tables = all.filter(t => t !== TABLE); S.table ??= S.tables.includes(here) ? here : S.tables[0] ?? null; S.data = {};
  // seulement les tables utiles : la table FigDot, celle qu'on regarde, et celles que ses figures utilisent ; relues à chaque changement
  if (all.includes(TABLE)) await read(TABLE);
  // la ligne « link » que FigDot écrit en reliant le document : le nom de la collection, et l'adresse de l'aperçu (sa clé ne sert qu'à dessiner)
  const link = (S.data[TABLE] ?? []).find(r => r.fields.Status === "link"); S.preview = link?.fields.Link ?? null; S.collection = link?.fields.Note ?? null;
  $("#coll").textContent = S.collection ?? ""; $("#coll2").textContent = S.collection ? `« ${S.collection} »: its design system and its source.` : "The collection linked to this document in FigDot: its design system and its source.";
  // set on the table « FigDot », the widget is the Figures page; on a table of data, New figure from that table
  const page = here === TABLE; for (const x of [".w-h", ".w-tabs", ".w-b"]) $(x).hidden = page; $("#fp").hidden = !page;
  await Promise.all([...new Set([...(page ? [] : [S.table]), ...(S.data[TABLE] ?? []).map(r => r.fields.Source_table)])].filter(t => S.tables.includes(t)).map(read));
  if (page) return showFigures({ root: $("#fp"), grist, preview: S.preview, collection: S.collection, rows: S.data[TABLE] ?? [], tables: S.data, sha256 });
  $("#table").innerHTML = S.tables.map(t => `<option${t === S.table ? " selected" : ""}>${esc(t)}</option>`).join("");
  pick(); await figures();
}
// the table the widget sits on: as Grist names it, or else recognised by its columns (the table « FigDot » by the ones FigDot writes)
async function hereOf(all) {
  const id = await Promise.race([Promise.resolve(grist.getSelectedTableId?.() ?? null), new Promise(ok => setTimeout(() => ok(null), 3000))]).catch(() => null);
  if (id) return id;
  const t = await answered(grist.docApi.fetchSelectedTable(), "the table of this page").catch(() => null), cols = Object.keys(t ?? {}).filter(c => c !== "id" && c !== "manualSort");
  if (all.includes(TABLE) && ["Source_table", "Fingerprint", "Figure"].every(c => cols.includes(c))) return TABLE;
  for (const name of all) { if (name === TABLE) continue; const c = Object.keys(await grist.docApi.fetchTable(name).catch(() => ({}))).filter(x => x !== "id" && x !== "manualSort"); if (c.length && c.length === cols.length && c.every(x => cols.includes(x))) return name; }
  return null;
}
async function read(t) { const raw = await answered(grist.docApi.fetchTable(t), `the table « ${t} »`); S.data[t] = recordsOf(raw); S.meta[t] = Object.keys(raw).filter(c => c !== "id" && c !== "manualSort" && !c.startsWith("gristHelper_")); }
function pick() {
  const recs = S.data[S.table] ?? [], cols = S.meta[S.table] ?? [];
  $("#rows").textContent = `${recs.length} row${recs.length === 1 ? "" : "s"}`;
  S.chosen = cols.filter(c => S.chosen.includes(c));   // in the order of the table: 2010 before 2024 if (!S.chosen.length) S.chosen = defaultColumns(cols, recs);
  $("#cols").innerHTML = cols.map(c => `<button type="button" class="${S.chosen.includes(c) ? "on" : ""}" data-col="${esc(c)}" aria-pressed="${S.chosen.includes(c)}"><span class="cb" aria-hidden="true">${S.chosen.includes(c) ? "✓" : ""}</span>${esc(c)}</button>`).join("");
  const kinds = S.chosen.map(c => ({ id: c, label: c, kind: kindOf(recs.map(r => r.fields[c])) })), shapes = shapesFor(kinds);
  if (!shapes.some(s => s.form === S.form)) S.form = shapes[0]?.form ?? null;
  $("#shapes").innerHTML = shapes.slice(0, 4).map(s => `<button type="button" class="${s.form === S.form ? "on" : ""}" data-form="${s.form}" title="${esc(s.why)}"><svg viewBox="0 0 44 26" aria-hidden="true">${ICONS[s.form] ?? ""}</svg>${esc(s.name)}</button>`).join("") || `<p class="note-s">Choose a column of names and a column of numbers.</p>`;
  $("#pn").textContent = ""; check(); draw();
}
function check() {
  const c = checkSentence($("#sentence").value, S.chosen, S.data[S.table] ?? []), p = $("#check");
  p.className = c.missing.length ? "bad" : "ok";
  p.textContent = !c.found.length ? "" : c.missing.length ? `${c.missing.join(", ")} ${c.missing.length === 1 ? "is" : "are"} not in the table` : `✓ ${c.found.join(", ")} ${c.found.length === 1 ? "is" : "are"} in the table`;
  $("#send").disabled = !S.table || !S.form || !$("#title").value.trim() || !!c.missing.length;
}
// l'aperçu : FigDot dessine la figure avec son moteur, dans le design system de la collection, une demi-seconde après le dernier changement
let pending = null, asked = 0;
// the heading of a column, as FigDot reads it: a Grist identifier made of a letter and a year (« Y2024 », « A2024 ») is that year
const heading = c => (/^[A-Za-z]_?((19|20)\d\d)$/.exec(c)?.[1] ?? c);
const csvOf = (cols, recs) => [cols.map(heading), ...recs.map(r => cols.map(c => { const v = r.fields[c]; return v == null ? "" : Array.isArray(v) ? v.slice(1).join("; ") : String(v); }))].map(r => r.map(x => (/[",\n\r]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x)).join(",")).join("\n") + "\n";
function draw() {
  clearTimeout(pending); if (!S.preview || !S.table || !S.form) { $("#preview").innerHTML = `<p class="note-s">${S.preview ? "Choose a table, columns and a shape." : "Link this document in FigDot to see the figure here."}</p>`; return; }
  pending = setTimeout(async () => {
    const n = ++asked; $("#pn").textContent = "drawing…";
    try {
      const r = await fetch(S.preview, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ width: Math.round($("#preview").clientWidth || 560), table: S.table, csv: csvOf(S.chosen, S.data[S.table] ?? []), form: S.form, title: $("#title").value, sentence: $("#sentence").value }) }), j = await r.json();
      if (n !== asked) return;
      if (!r.ok) { $("#preview").innerHTML = `<p class="bad">${esc(j.error ?? `FigDot answers ${r.status}`)}</p>`; $("#pn").textContent = ""; return; }
      if (j.sheet && !document.querySelector(`link[href="${CSS.escape(j.sheet)}"]`)) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: j.sheet }));
      const svg = j.svg ? clean(j.svg) : null; $("#preview").replaceChildren(...(svg ? [svg] : [])); if (!svg) $("#preview").innerHTML = `<p class="bad">${esc(j.unknown?.length ? `${j.unknown.join(", ")} not in the table: FigDot does not draw it` : "No drawing.")}</p>`;
      $("#pn").textContent = svg ? `${Math.max(1, Math.round(j.svg.length / 1000))} KB` : "";
    } catch { if (n === asked) { $("#preview").innerHTML = `<p class="bad">FigDot could not be reached.</p>`; $("#pn").textContent = ""; } }
  }, 500);
}
async function figures() {
  const inv = await inventory((S.data[TABLE] ?? []).filter(r => r.fields.Status !== "link"), S.data, sha256);
  $("#n").textContent = inv.figures.length;
  $("#used").innerHTML = inv.tables.map(u => `<tr><td>${esc(u.table)}</td><td class="n">${u.figures}</td><td class="n">${u.changed ? '<span class="dot"></span>changed' : "unchanged"}</td></tr>`).join("");
  const n = { all: inv.figures.length, changed: inv.figures.filter(f => f.changed).length, review: inv.figures.filter(f => f.status === "in review").length };
  $("#filt").innerHTML = [["all", "All"], ["changed", "Changed"], ["review", "In review"]].map(([k, l]) => `<button type="button" class="${S.filter === k ? "on" : ""}" data-filt="${k}">${l}${k === "all" ? "" : ` · ${n[k]}`}</button>`).join("");
  const shown = inv.figures.filter(f => S.filter === "all" || (S.filter === "changed" ? f.changed : f.status === "in review"));
  $("#figs").innerHTML = shown.map(f => `<li><span class="th" aria-hidden="true"></span><div><b>${esc(f.title)}</b><p class="m">${esc(NAMES[f.form] ?? f.form)} · <em>${esc(f.table)}</em> · ${esc(f.columns.join(", "))}</p><p class="m">${f.snapshot ? `Snapshot ${esc(new Date(f.snapshot).toLocaleString())}` : esc(f.status)}${f.note ? ` · ${esc(f.note)}` : ""}</p></div>
<span class="st">${f.status === "in review" ? `<span class="rv">v${f.version ?? 1} in Review</span>` : f.status === "published" ? `<span class="v">v${f.version ?? 1} online</span>` : esc(f.status)}</span>
${f.changed ? `<div class="chg"><span><b>Data changed since the snapshot.</b> A new version goes to Review; the one online stays until you publish it.</span><button type="button" data-update="${f.row}">Update</button></div>` : f.link ? `<div class="chg done"><span>${f.status === "in review" ? "Waiting for review in FigDot." : "Up to date."}</span><a href="${esc(f.link)}" target="_blank" rel="noopener">Open ↗</a></div>` : ""}</li>`).join("") || `<li class="note-s">No figure made from this document yet.</li>`;
}

$("#table").addEventListener("change", async e => { S.table = e.target.value; S.chosen = []; if (!S.data[S.table]) await read(S.table); pick(); });
$("#cols").addEventListener("click", e => { const b = e.target.closest("[data-col]"); if (!b) return; const c = b.dataset.col; S.chosen = S.chosen.includes(c) ? S.chosen.filter(x => x !== c) : [...S.chosen, c].slice(0, 12); if (!S.chosen.length) S.chosen = [c]; pick(); });
$("#shapes").addEventListener("click", e => { const b = e.target.closest("[data-form]"); if (b) { S.form = b.dataset.form; pick(); } });
$("#sentence").addEventListener("input", () => { check(); draw(); }); $("#title").addEventListener("input", () => { check(); draw(); });
$("#filt").addEventListener("click", e => { const b = e.target.closest("[data-filt]"); if (b) { S.filter = b.dataset.filt; figures(); } });
for (const [b, p] of [["#t-new", "#p-new"], ["#t-figs", "#p-figs"]]) $(b).addEventListener("click", () => { for (const x of ["#t-new", "#t-figs"]) $(x).classList.toggle("on", x === b); $("#p-new").hidden = p !== "#p-new"; $("#p-figs").hidden = p !== "#p-figs"; });
$("#send").addEventListener("click", async () => {
  $("#send").disabled = true;
  await grist.docApi.applyUserActions([["AddRecord", TABLE, null, sendRow({ table: S.table, columns: S.chosen, form: S.form, sentence: $("#sentence").value.trim(), title: $("#title").value.trim() })]]);
  say("Sent. FigDot reads the table, draws the figure and puts it in Review; it appears under « Figures ».", "ok");
});
$("#figs").addEventListener("click", async e => { const b = e.target.closest("[data-update]"); if (!b) return; b.disabled = true; await grist.docApi.applyUserActions([["UpdateRecord", TABLE, Number(b.dataset.update), updateRow()]]); say("Update asked: FigDot takes a new snapshot.", "ok"); });

grist.ready({ requiredAccess: "full" });
listenFigures($("#fp"), () => load().catch(e => say(e.message, "bad")));
// une rafale de changements dans Grist : une seule relecture, une demi-seconde après le dernier
let wait = null; grist.onRecords(() => { clearTimeout(wait); wait = setTimeout(() => load().catch(e => say(e.message, "bad")), 500); });
// a table changed on another page of the document: read again when the Figures page comes back into view
document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("#fp").hidden) { clearTimeout(wait); wait = setTimeout(() => load().catch(e => say(e.message, "bad")), 200); } });
load().catch(e => say(e.message, "bad"));
