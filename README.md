# FigDot widget for Grist

A custom widget for [Grist](https://www.getgrist.com/) that makes sourced figures from your tables with [FigDot](https://figdot.plurall.cc/grist/).

- **New figure**: choose a table, columns and a shape, and write a title and a sentence. Each number of the sentence is checked against the chosen columns. **Send to review** writes one row in the document's table `FigDot`.
- **Figures**: the figures made from this document, the tables they use, the date of their snapshot. **Data changed since the snapshot** appears only when a column a figure uses has changed; **Update** asks for a new version.

FigDot then reads the table itself, takes a snapshot, draws the figure in your design system and puts it in Review. Review, the text, the design and publication happen in FigDot.

It complements the widgets where a chart is written in JSON: here the shapes are guided, for people who do not write code, and each figure keeps its sourced snapshot, its review and its versions.

## How it talks to FigDot

The widget holds no secret. Its one call to FigDot is the preview.

1. In FigDot, the collection's settings link the Grist document (instance, document, API key). FigDot keeps the key on its server, sealed, adds a table `FigDot` to the document and a webhook on that table. It writes nowhere else.
2. The widget writes a row `to send` (or `to update`) in the table `FigDot`.
3. While you choose, the widget sends the chosen columns to the preview address FigDot wrote in the row `link` of the table `FigDot`: FigDot draws the figure in the collection's design system and keeps nothing. That address can only draw a preview.
4. The webhook wakes FigDot, which reads the row and the source table with its own key, then writes the row back: version, snapshot, fingerprint, link.

The widget asks Grist for full access to the document: it reads the tables and writes rows of the table `FigDot`.

## The table `FigDot`

| Column | Written by | What it holds |
|---|---|---|
| `Source_table`, `Columns`, `Form`, `Title`, `Sentence` | the widget | what is asked |
| `Status` | both | `to send`, `to update`; then `in review`, `published` or `refused` |
| `Version`, `Snapshot`, `Fingerprint`, `Figure`, `Link`, `Note` | FigDot | what FigDot made, or why it refused |

The fingerprint is the first 16 hexadecimal characters of the SHA-256 of `JSON.stringify([columns, ...rows])`, rows in the order of their row id, each row the values of the columns used (`core.mjs`).

## Files

- `index.html`, `widget.css`, `widget.mjs`: the widget in the browser.
- `core.mjs`: what it computes, without the browser and without Grist (tested in Node).

Serve the folder over HTTPS and give its address to a custom widget in Grist.

## Licence

MIT. The font DM Sans (`fonts/`) is under the SIL Open Font License 1.1 (`fonts/OFL.txt`). Grist is a trademark of Grist Labs, Inc. This widget is not affiliated with Grist Labs.
