# FigDot widget for Grist

A custom widget for [Grist](https://www.getgrist.com/) that makes sourced figures from your tables with [FigDot](https://figdot.plurall.cc/grist/).

One widget, two uses, chosen by the table it sits on:

- **Next to a table of data: New figure.** Choose columns of that table and a shape, and write a title and a sentence. Each number of the sentence is checked against the chosen columns. **Send to review** writes one row in the document's table `FigDot`.
- **On the table `FigDot`: the Figures page.** Every figure made from this document, drawn, with its step (Create, Review, Published), its version, the table it comes from and the time of its snapshot. Filter by step or by table, find a figure by its title. A figure opens with its data as frozen in the snapshot, its versions and its public link; export it as PNG or SVG. **Data changed** appears only when a column the figure uses has changed, with the number of cells; **Update** sends a new version to review, and the one online stays until it is published.

To add the Figures page: **Add New › Add Page › Custom**, data: the table `FigDot`, then the widget's address, and **Full document access**.

FigDot then reads the table itself, takes a snapshot, draws the figure in your design system and puts it in Review. Review, the text, the design and publication happen in FigDot.

It complements the widgets where a chart is written in JSON: here the shapes are guided, for people who do not write code, and each figure keeps its sourced snapshot, its review and its versions.

## How it talks to FigDot

The widget holds no secret. It calls one address: the one FigDot wrote in the row `link` of the table `FigDot`.

1. In FigDot, the collection's settings link the Grist document (instance, document, API key). FigDot keeps the key on its server, sealed, adds a table `FigDot` to the document and a webhook on that table. It writes nowhere else.
2. The widget writes a row `to send` (or `to update`) in the table `FigDot`.
3. While you choose, the widget sends the chosen columns to the preview address FigDot wrote in the row `link` of the table `FigDot`: FigDot draws the figure in the collection's design system and keeps nothing. That address can only draw a preview.
4. On the Figures page, the same address gives the list of the figures made from the document, one figure drawn at the width of the panel with its frozen values, and thumbnails (images, loaded as they come near). A drawing is cleaned before it is shown.
5. The webhook wakes FigDot, which reads the row and the source table with its own key, then writes the row back: version, snapshot, fingerprint, link.

The widget asks Grist for full access to the document: it reads the tables and writes rows of the table `FigDot`.

## The table `FigDot`

| Column | Written by | What it holds |
|---|---|---|
| `Source_table`, `Columns`, `Form`, `Title`, `Sentence` | the widget | what is asked |
| `Status` | both | `to send`, `to update`; then `in review`, `published` or `refused` |
| `Version`, `Snapshot`, `Fingerprint`, `Figure`, `Link`, `Note` | FigDot | what FigDot made, or why it refused |

The fingerprint is the first 16 hexadecimal characters of the SHA-256 of `JSON.stringify([columns, ...rows])`, rows in the order of their row id, each row the values of the columns used (`core.mjs`).

## Files

- `index.html`, `widget.css`, `widget.mjs`: the widget in the browser; `figures.mjs`: the Figures page.
- `core.mjs`: what it computes, without the browser and without Grist (tested in Node).

Serve the folder over HTTPS and give its address to a custom widget in Grist.

## Licence

MIT. The font DM Sans (`fonts/`) is under the SIL Open Font License 1.1 (`fonts/OFL.txt`). Grist is a trademark of Grist Labs, Inc. This widget is not affiliated with Grist Labs.
