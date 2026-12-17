// SPDX-FileCopyrightText: 2026 Pierre-Louis Rolle
// SPDX-License-Identifier: MIT
// The Figures page: the widget set on the table « FigDot ». It lists the figures made from this document, draws them, says when a column they
// use changed since their snapshot, and writes « to update » in their row. It calls only the address FigDot wrote in the row « link »; a figure
// drawn by FigDot is cleaned before it is shown; thumbnails are images, loaded as they come near.
import { TABLE, STEPS, labelOf, progOf, cellsChanged, figuresPage, countsOf, shownOf, whenOf, numberOf, updateRow } from "./core.mjs?v=67c";

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const tableName = t => String(t ?? "").replace(/_/g, " ");
const P = { list: null, figs: [], step: "all", table: "", find: "", open: null, data: false, sent: {}, offline: false, seen: null, drawn: {} };
let C = null;   // what the widget read: { root, preview, collection, rows, tables, sha256, grist }

export function clean(svg) {
  const d = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement; if (d.nodeName !== "svg") return null;
  d.querySelectorAll("script,foreignObject").forEach(x => x.remove());
  for (const x of [d, ...d.querySelectorAll("*")]) for (const a of [...x.attributes]) if (/^on/i.test(a.name) || /javascript:/i.test(a.value)) x.removeAttribute(a.name);
  return d;
}
const ask = async body => {
  const r = await fetch(C.preview, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(String(r.status)); return r.json();
};
const kept = () => `figdot-figures:${C.preview.split("/").slice(-2).join("/")}`;
const logo = () => document.querySelector(".w-h svg")?.outerHTML ?? "";
const top = (title, line, open) => `<div class="eu-top"><div><span class="logo">${logo()}</span><h1>${esc(title)}</h1><div class="m">${line}</div></div>${open ? `<span class="sp"></span><span class="m hm"><a href="${esc(open)}" target="_blank" rel="noopener">Open the collection in FigDot ↗</a></span>` : ""}</div>`;

// what the page shows, drawn again after each change; the open figure keeps its drawing
export async function showFigures(ctx) {
  C = ctx;
  if (!C.preview) { C.root.innerHTML = `<div class="w-in">${top("Figures", "")}<div class="empty"><p><b>This document is not linked to FigDot.</b></p><p class="m">In FigDot: your collection › Settings › Grist, then paste this document’s address.</p></div></div>`; return; }
  if (!P.list) C.root.innerHTML = `<div class="w-in">${top(C.collection ?? "", "&nbsp;")}<table class="eu-figs" style="margin-top:14px">${'<tr><td class="thc"><span class="th" style="background:#F2F2F2;border-color:#F2F2F2"></span></td><td><div class="skel" style="width:70%"></div><div class="skel" style="width:35%"></div></td></tr>'.repeat(3)}</table></div>`;
  const rows = C.rows.filter(r => r.fields.Status !== "link");
  // the frozen values are asked only for the figures whose columns changed: the count of cells comes from them
  const prints = new Map(), changed = (await figuresPage(rows.filter(r => r.fields.Figure).map(r => ({ name: r.fields.Figure })), rows, C.tables, C.sha256, prints)).filter(f => f.changed).map(f => f.name);
  try {
    const got = await ask({ ask: "figures", data: changed }); P.list = got.figures; P.offline = false; P.seen = new Date().toISOString(); C.collection = got.collection ?? C.collection;
    try { localStorage.setItem(kept(), JSON.stringify({ at: P.seen, collection: C.collection, figures: got.figures.map(({ data, ...f }) => f) })); } catch { /* a browser that keeps nothing */ }
  } catch {
    P.offline = true; let old = null; try { old = JSON.parse(localStorage.getItem(kept()) ?? "null"); } catch { old = null; }
    P.list = old?.figures ?? rows.filter(r => r.fields.Figure).map(r => ({ name: r.fields.Figure, number: Number(String(r.fields.Figure).replace(/^fig-/, "")) || null, title: r.fields.Title || r.fields.Figure,
      shape: "", state: r.fields.Status === "in review" ? "review" : "create", version: r.fields.Version || 1, online: null, versions: [], table: r.fields.Source_table, labels: [], snapshot: r.fields.Snapshot || null }));
    P.seen = old?.at ?? null;
  }
  P.figs = await figuresPage(P.list, rows, C.tables, C.sha256, prints); const byId = new Map(rows.map(r => [r.id, r]));
  for (const f of P.figs) { const r = byId.get(f.row); f.diff = f.changed && f.data ? cellsChanged(f.data, C.tables[r?.fields.Source_table] ?? []) : null; f.review = r?.fields.Link || null; }
  // an update asked and answered: the new snapshot is there
  for (const [name, at] of Object.entries(P.sent)) { const f = P.figs.find(x => x.name === name); if (f?.refused != null && !f.asked) delete P.sent[name]; else if (f && f.snapshot && f.snapshot !== at.snapshot && !f.asked) at.done = true; }
  P.open != null && P.figs.some(f => f.name === P.open) ? openView() : listView();
}

function listView() {
  P.open = null;
  const n = countsOf(P.figs), shown = shownOf(P.figs, P), tables = [...new Set(P.figs.map(f => f.table).filter(Boolean))];
  const last = P.figs.map(f => f.snapshot).filter(Boolean).sort().at(-1), app = P.figs.find(f => f.review)?.review?.replace(/\/f\/.*$/, "");
  if (!P.figs.length) { C.root.innerHTML = `<div class="w-in">${top(C.collection ?? "", "0 figures made from this document")}<div class="empty"><p><b>No figure made from this document yet.</b></p><p class="m">Open a table, add the FigDot widget next to it, then New figure.</p></div></div>`; return; }
  const line = `${n.all} figure${n.all === 1 ? "" : "s"} made from this document${P.offline ? (P.seen ? ` · as last seen at ${whenOf(P.seen).split(", ")[1]}` : "") : last ? ` · updated ${whenOf(last)}` : ""}`;
  const chips = [["all", "All"], ["create", "Create"], ["review", "Review"], ["published", "Published"], ["changed", "Data changed"]].map(([k, l]) => `<button type="button" class="chip${P.step === k ? " on" : ""}" data-step="${k}" aria-pressed="${P.step === k}">${l} ${n[k]}</button>`).join("");
  const sel = tables.length > 1 ? `<select class="sel" aria-label="Table" data-table><option value="">All tables</option>${tables.map(t => `<option value="${esc(t)}"${P.table === t ? " selected" : ""}>${esc(tableName(t))}</option>`).join("")}</select>` : "";
  const off = P.offline ? `<div class="flash" style="margin-top:12px"><span><b>FigDot is not answering.</b> Figures are shown as last seen; Update is off.</span><button type="button" data-retry>Try again</button></div>` : "";
  const data = f => f.changed ? `<span class="cm">${f.diff ? `${f.diff.cells} cell${f.diff.cells === 1 ? "" : "s"} changed` : "Data changed"}</span>${P.offline || f.asked ? "" : ` <button type="button" class="eu-go sm" data-up="${f.row}">Update</button>`}` : `<span class="mut">–</span>`;
  const row = f => `<tr><td class="thc"><button type="button" class="th" data-open="${esc(f.name)}" aria-label="${esc(f.title)}">${f.thumb ? `<img src="${esc(new URL(f.thumb, `${C.preview}/`).href)}" alt="" loading="lazy" decoding="async" width="86">` : ""}</button></td>
<td class="t"><button type="button" data-open="${esc(f.name)}">${esc(f.title)}</button><small>Figure ${f.number ?? ""}${f.shape ? `<span class="hm"> · ${esc(f.shape)}</span>` : ""} · <em>${esc(tableName(f.table))}</em></small><span class="mo"><br><small><span class="prog">${prog(f.state)}</span>${STEPS[f.state]} v${f.version}</small>${f.changed ? `<br>${data(f)}` : ""}</span></td>
<td class="hm"><span class="prog">${prog(f.state)}</span>${STEPS[f.state]}</td><td class="hm">v${f.version}</td><td class="hm">${data(f)}</td></tr>`;
  C.root.innerHTML = `<div class="w-in">${top(C.collection ?? "", line, app ? `${app}` : null)}${off}<div class="eu-filter">${chips}<span class="sp"></span>${sel}<input class="find" type="search" placeholder="Find a figure" aria-label="Find a figure" value="${esc(P.find)}" data-find></div>
<table class="eu-figs"><thead><tr><th></th><th>Figure · shape · table</th><th>Step</th><th>Version</th><th>Data since snapshot</th></tr></thead><tbody>${shown.map(row).join("") || `<tr><td></td><td class="t"><span class="mut">No figure here.</span></td></tr>`}</tbody></table></div>`;
}
const prog = s => [...progOf(s)].map(c => `<i${c === "f" ? ' class="f"' : c === "c" ? ' class="c"' : ""}></i>`).join("");

function openView() {
  const shown = shownOf(P.figs, P), list = shown.some(f => f.name === P.open) ? shown : P.figs, i = list.findIndex(f => f.name === P.open), f = list[i];
  const next = f.online && f.version > f.online ? f.version : (f.online ?? 0) + 1, sent = P.sent[f.name];
  let band = "";
  if (f.refused != null && !f.asked) band = `<div class="flash"><span><b>Not updated.</b> FigDot says: ${esc(f.refused)}.</span>${f.review ? `<a href="${esc(f.review)}" target="_blank" rel="noopener">Open in FigDot ↗</a>` : ""}</div>`;
  else if (sent?.done) band = `<div class="flash"><span><b>v${f.version} sent to review</b> with the new data.${f.online ? ` v${f.online} stays online until you publish v${f.version}.` : ""}</span>${f.review ? `<a href="${esc(f.review)}" target="_blank" rel="noopener">Open in FigDot ↗</a>` : ""}</div>`;
  else if (f.asked || sent) band = `<div class="flash"><span><b>Update asked.</b> FigDot takes a new snapshot.</span></div>`;
  else if (f.changed) band = `<div class="flash"><span><span class="cm">Data changed</span> since the snapshot${f.diff ? `: ${f.diff.cells} cell${f.diff.cells === 1 ? "" : "s"} in ${esc(tableName(f.table))} › ${esc(f.diff.columns.map(labelOf).join(", "))}` : ""}.<br><span class="m">${f.online ? `Update sends v${next} to review in FigDot. v${f.online} stays online.` : "Update sends a new snapshot to review in FigDot."}</span></span>${P.offline ? "" : `<button type="button" class="eu-go" data-up="${f.row}">Update</button>`}</div>`;
  const status = sent?.done ? `<span class="ok">✓ v${f.version} uses the current data</span>` : f.changed ? `<span class="cm">${f.diff ? `${f.diff.cells} cell${f.diff.cells === 1 ? "" : "s"} changed` : "Data changed"}</span>` : `<span class="ok">✓ Unchanged since the snapshot</span>`;
  const vers = [...(f.versions ?? []).filter(h => h.version === f.online).map(h => `<tr><td>v${h.version}</td><td>Online since ${esc(whenOf(h.date).split(", ")[0])}</td></tr>`),
    ...(f.version !== f.online ? [`<tr><td>v${f.version}</td><td>${f.state === "review" ? "In review" : "In Create"}${sent?.done && f.snapshot ? ` · snapshot ${esc(whenOf(f.snapshot))}` : ""}</td></tr>`] : [])].join("");
  const d = P.drawn[f.name]?.data, dtab = P.data && d ? `<p class="m" style="margin:14px 0 0">Data as frozen in the snapshot</p><table class="dtab"><tr>${d.labels.map(labelOf).map((l, k) => `<th${typeof d.rows[0]?.[k + 1] === "number" ? ' class="n"' : ""}>${esc(l)}</th>`).join("")}</tr>${d.rows.slice(0, 200).map(r => `<tr>${r.slice(1).map(v => `<td${typeof v === "number" ? ' class="n"' : ""}>${esc(numberOf(v))}</td>`).join("")}</tr>`).join("")}</table>` : "";
  C.root.innerHTML = `<div class="w-in"><div class="bar"><button type="button" data-all>← All figures</button><span class="nav"><span>Figure ${i + 1} of ${list.length}</span><button type="button" data-go="-1"${i ? "" : " disabled"}>‹ Previous</button><button type="button" data-go="1"${i < list.length - 1 ? "" : " disabled"}>Next ›</button></span></div>
<div class="fv"><div>${band}<div class="fig" id="fig"></div><div class="acts">${d ? `<button type="button" data-data>${P.data ? "<b>Hide the data</b>" : "Show the data"}</button>` : ""}<button type="button" data-png>Export PNG</button><button type="button" data-svg>Export SVG</button>${f.review ? `<a href="${esc(f.review)}" target="_blank" rel="noopener">Open in FigDot ↗</a>` : ""}</div>${dtab}</div>
<div class="side"><div><h4>Data</h4><table class="kv"><tr><td>Table</td><td>${esc(tableName(f.table))}</td></tr><tr><td>Columns</td><td>${esc((f.labels ?? []).map(labelOf).join(", "))}</td></tr>${f.rows != null ? `<tr><td>Rows</td><td>${f.rows}</td></tr>` : ""}${f.snapshot ? `<tr><td>Snapshot</td><td>${esc(whenOf(f.snapshot))}</td></tr>` : ""}</table><p class="m" style="margin:8px 0 0">${status}</p></div>
<div><h4>Versions</h4><table class="kv">${vers}</table></div><div><h4>Link</h4><div class="m" style="overflow-wrap:anywhere">${f.link ? `<a href="${esc(f.link)}" target="_blank" rel="noopener">${esc(f.link.replace(/^https?:\/\//, "").replace(/\/$/, ""))}</a>` : "Not online yet"}</div></div></div></div></div>`;
  drawFigure(f);
}
// the figure at the width of the panel, drawn once by FigDot for each version and snapshot
async function drawFigure(f) {
  const box = document.getElementById("fig"), key = `${f.version}-${f.snapshot}`;
  if (P.drawn[f.name]?.key !== key && !P.offline) {
    try { const j = await ask({ ask: "figure", name: f.name, width: Math.round(box.clientWidth || 640) }); P.drawn[f.name] = { key, svg: j.svg, sheet: j.sheet, data: j.data }; if (j.data && !f.diff && f.changed) f.diff = cellsChanged(j.data, C.tables[f.table] ?? []); }
    catch { P.drawn[f.name] = null; }
    if (P.open === f.name) return openView();
  }
  const got = P.drawn[f.name]; if (!got?.svg) { box.innerHTML = `<p class="m">${P.offline ? "FigDot is not answering." : "No drawing."}</p>`; return; }
  if (got.sheet && !document.querySelector(`link[href="${CSS.escape(got.sheet)}"]`)) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: got.sheet }));
  const svg = clean(got.svg); box.replaceChildren(...(svg ? [svg] : []));
}

const save = (blob, name) => { const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
function exportAs(kind) {
  const svg = document.querySelector("#fig > svg"); if (!svg) return; const text = new XMLSerializer().serializeToString(svg), name = `figure-${P.figs.find(f => f.name === P.open)?.number ?? ""}`;
  if (kind === "svg") return save(new Blob([text], { type: "image/svg+xml" }), `${name}.svg`);
  const w = svg.viewBox.baseVal?.width || svg.clientWidth, h = svg.viewBox.baseVal?.height || svg.clientHeight, img = new Image(), c = document.createElement("canvas");
  c.width = w * 2; c.height = h * 2; img.onload = () => { const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); c.toBlob(b => b && save(b, `${name}.png`), "image/png"); };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
}

export function listenFigures(root, reload) {
  root.addEventListener("click", async e => {
    const t = e.target.closest("button,a"); if (!t || t.tagName === "A") return;
    if (t.dataset.step) { P.step = t.dataset.step; return listView(); }
    if (t.dataset.open) { P.open = t.dataset.open; P.data = false; return openView(); }
    if (t.dataset.all != null) return listView();
    if (t.dataset.go) { const list = shownOf(P.figs, P).some(f => f.name === P.open) ? shownOf(P.figs, P) : P.figs, i = list.findIndex(f => f.name === P.open) + Number(t.dataset.go); if (list[i]) { P.open = list[i].name; P.data = false; openView(); } return; }
    if (t.dataset.data != null) { P.data = !P.data; return openView(); }
    if (t.dataset.png != null) return exportAs("png");
    if (t.dataset.svg != null) return exportAs("svg");
    if (t.dataset.retry != null) return reload();
    if (t.dataset.up) {
      t.disabled = true; const f = P.figs.find(x => String(x.row) === t.dataset.up); if (f) P.sent[f.name] = { snapshot: f.snapshot };
      await C.grist.docApi.applyUserActions([["UpdateRecord", TABLE, Number(t.dataset.up), updateRow()]]);
    }
  });
  root.addEventListener("change", e => { if (e.target.dataset.table != null) { P.table = e.target.value; listView(); } });
  // the list drawn again a moment after the last key, not at each one
  let typing = null;
  root.addEventListener("input", e => { if (e.target.dataset.find == null) return; P.find = e.target.value; clearTimeout(typing); typing = setTimeout(() => { const at = e.target.selectionStart; listView(); const i = root.querySelector("[data-find]"); i.focus(); i.setSelectionRange(at, at); }, 150); });
  document.addEventListener("keydown", e => { if (P.open == null || /input|select|textarea/i.test(e.target.tagName)) return; const b = root.querySelector(`[data-go="${e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0}"]`); if (b && !b.disabled) b.click(); });
}
