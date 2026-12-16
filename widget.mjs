// SPDX-FileCopyrightText: 2026 Pierre-Louis Rolle
// SPDX-License-Identifier: MIT
// The FigDot widget in Grist: « New figure » chooses a table, columns, a shape and a sentence, and writes one row « to send » in the table
// « FigDot »; « Figures » lists the figures made from this document, says when a column they use changed, and writes « to update ».
// It asks for full access to the document: it reads the tables and writes rows of the table « FigDot », nothing else.
import { TABLE, recordsOf, kindOf, shapesFor, checkSentence, sendRow, updateRow, inventory, defaultColumns } from "./core.mjs";

const $ = s => document.querySelector(s), esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const sha256 = async text => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, "0")).join("");
const say = (t, kind = "") => { const p = $("#say"); p.textContent = t; p.className = `say ${kind}`; };
const NAMES = { slope: "Slope", grouped_bars: "Grouped bars", bars: "Bars", timeseries: "Lines", scatter: "Scatter", table: "Table" };
const S = { tables: [], data: {}, table: null, chosen: [], form: null, filter: "all", meta: {} };

async function load() {
  const all = (await grist.docApi.listTables()).filter(t => !t.startsWith("_grist"));
  if (!all.includes(TABLE)) { say("This document is not linked to FigDot yet. In FigDot, open the collection's settings, then « Grist »: FigDot adds the table « FigDot » here.", "bad"); }
  S.tables = all.filter(t => t !== TABLE); S.table ??= S.tables[0] ?? null; S.data = {};
  // seulement les tables utiles : la table FigDot, celle qu'on regarde, et celles que ses figures utilisent ; relues à chaque changement
  if (all.includes(TABLE)) await read(TABLE);
  await Promise.all([...new Set([S.table, ...(S.data[TABLE] ?? []).map(r => r.fields.Source_table)])].filter(t => S.tables.includes(t)).map(read));
  $("#table").innerHTML = S.tables.map(t => `<option${t === S.table ? " selected" : ""}>${esc(t)}</option>`).join("");
  pick(); await figures();
}
async function read(t) { const raw = await grist.docApi.fetchTable(t); S.data[t] = recordsOf(raw); S.meta[t] = Object.keys(raw).filter(c => c !== "id" && c !== "manualSort" && !c.startsWith("gristHelper_")); }
function pick() {
  const recs = S.data[S.table] ?? [], cols = S.meta[S.table] ?? [];
  $("#rows").textContent = `${recs.length} row${recs.length === 1 ? "" : "s"}`;
  S.chosen = S.chosen.filter(c => cols.includes(c)); if (!S.chosen.length) S.chosen = defaultColumns(cols, recs);
  $("#cols").innerHTML = cols.map(c => `<button type="button" class="${S.chosen.includes(c) ? "on" : ""}" data-col="${esc(c)}" aria-pressed="${S.chosen.includes(c)}"><span class="cb" aria-hidden="true">${S.chosen.includes(c) ? "✓" : ""}</span>${esc(c)}</button>`).join("");
  const kinds = S.chosen.map(c => ({ id: c, label: c, kind: kindOf(recs.map(r => r.fields[c])) })), shapes = shapesFor(kinds);
  if (!shapes.some(s => s.form === S.form)) S.form = shapes[0]?.form ?? null;
  $("#shapes").innerHTML = shapes.slice(0, 4).map(s => `<button type="button" class="${s.form === S.form ? "on" : ""}" data-form="${s.form}" title="${esc(s.why)}">${esc(s.name)}</button>`).join("") || `<p class="note-s">Choose a column of names and a column of numbers.</p>`;
  $("#preview").innerHTML = `<table class="tabs-used"><thead><tr>${S.chosen.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${recs.slice(0, 12).map(r => `<tr>${S.chosen.map(c => `<td>${esc(r.fields[c])}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  $("#pn").textContent = recs.length > 12 ? `12 of ${recs.length}` : ""; check();
}
function check() {
  const c = checkSentence($("#sentence").value, S.chosen, S.data[S.table] ?? []), p = $("#check");
  p.className = c.missing.length ? "bad" : "ok";
  p.textContent = !c.found.length ? "" : c.missing.length ? `${c.missing.join(", ")} ${c.missing.length === 1 ? "is" : "are"} not in the table` : `✓ ${c.found.join(", ")} ${c.found.length === 1 ? "is" : "are"} in the table`;
  $("#send").disabled = !S.table || !S.form || !$("#title").value.trim() || !!c.missing.length;
}
async function figures() {
  const inv = await inventory(S.data[TABLE] ?? [], S.data, sha256);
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
$("#sentence").addEventListener("input", check); $("#title").addEventListener("input", check);
$("#filt").addEventListener("click", e => { const b = e.target.closest("[data-filt]"); if (b) { S.filter = b.dataset.filt; figures(); } });
for (const [b, p] of [["#t-new", "#p-new"], ["#t-figs", "#p-figs"]]) $(b).addEventListener("click", () => { for (const x of ["#t-new", "#t-figs"]) $(x).classList.toggle("on", x === b); $("#p-new").hidden = p !== "#p-new"; $("#p-figs").hidden = p !== "#p-figs"; });
$("#send").addEventListener("click", async () => {
  $("#send").disabled = true;
  await grist.docApi.applyUserActions([["AddRecord", TABLE, null, sendRow({ table: S.table, columns: S.chosen, form: S.form, sentence: $("#sentence").value.trim(), title: $("#title").value.trim() })]]);
  say("Sent. FigDot reads the table, draws the figure and puts it in Review; it appears under « Figures ».", "ok");
});
$("#figs").addEventListener("click", async e => { const b = e.target.closest("[data-update]"); if (!b) return; b.disabled = true; await grist.docApi.applyUserActions([["UpdateRecord", TABLE, Number(b.dataset.update), updateRow()]]); say("Update asked: FigDot takes a new snapshot.", "ok"); });

grist.ready({ requiredAccess: "full" });
// une rafale de changements dans Grist : une seule relecture, une demi-seconde après le dernier
let wait = null; grist.onRecords(() => { clearTimeout(wait); wait = setTimeout(() => load().catch(e => say(e.message, "bad")), 500); });
load().catch(e => say(e.message, "bad"));
