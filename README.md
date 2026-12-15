# Codebird

Codebird renders literate Haskell (`.lhs`) files in VS Code. Prose is
rendered as Markdown and code is highlighted as Haskell.

## Supported code styles

- Bird style: each code line starts with `>`.
- LaTeX style: code sits between `\begin{code}` and `\end{code}`, or between
  `\begin{spec}` and `\end{spec}`.
- Fenced style: code sits in a `haskell` code fence, as used by
  `markdown-unlit`.

Prose is always treated as Markdown, so LaTeX prose is shown unformatted.

## Usage

Opening a `.lhs` file shows the text editor, so a definition jump
lands on the tagged line. While that editor is active, the status bar
shows a Rendered button. One click opens the rendered view in another
tab and leaves the source tab open. That tab's title starts with
`(P)`. While the rendered view is active, that same button is labeled
Source and opens the source in another tab, leaving the rendered tab
open.

- The "Open Preview to the Side" button opens a live preview next to the
  text editor. Its tab title starts with `(P)`. Each pane follows the
  other's scroll position.
- "Export HTML…" saves the rendered document as one HTML file.
- Double-clicking a block in either rendered view opens the source at
  that line. An existing source tab is focused, and the rendered tab
  stays open.
- Scrolling the rendered view pins the headings of the section you are
  in, in the same way the code view does. A parent heading stays put
  until its section ends, and the next sibling replaces the previous
  one.
- Document and Code, at the top of the rendered view, switch what is
  on screen. Document is the prose and the code together. Code drops
  the commentary and shows the program the compiler keeps, highlighted
  as one Haskell listing. Bird-style lines and `\begin{code}` blocks
  are that program: the `>` is removed, and the begin and end markers
  are not shown. Prose, `\begin{spec}` blocks, and diagrams are left
  out. A file with no bird-style lines and no `\begin{code}` block
  uses its Haskell fences instead, which is what `markdown-unlit`
  compiles.

## Module headers and imports

The module declaration stays expanded. Imports fold into a one-line
summary, such as "23 imports", whether they share the module's code
block or sit in a block of their own. Click the summary to expand
them. Definitions after the imports stay visible. Every other code
block uses that same summary and starts open. The summary names how
many lines the block contains, such as "12 lines of code".

The `codebird.imports` setting controls the imports:

- `collapsed` (the default) folds them into a summary.
- `expanded` shows them in full.
- `hidden` leaves them out of the rendered view.

The module declaration is shown in every mode. To override that for one
block, put an HTML comment in the prose before it. Markdown renderers do
not display these comments.

```
<!-- codebird: collapse -->
<!-- codebird: expand -->
```

`collapse` folds the entire block, even if it contains no imports.
`expand` shows the entire block, including its imports.

## Diagrams

A fenced code block tagged `mermaid` is drawn with Mermaid. That
includes flowcharts, sequence diagrams, and the other diagram types
Mermaid provides. Double-click the diagram to open that fence.

```mermaid
flowchart LR
  prose --> diagram
```

## Export

`Codebird: Export HTML…` is in the command palette and the editor title
bar. It writes one HTML file next to the `.lhs` file. The save dialog
lets you pick another location. Open in Browser shows the page in
the browser on the machine running Cursor's window. That is the same
machine in a local window and in a remote SSH window.

The file follows the `codebird.imports` setting. Folded imports stay
folded, and a reader can open them. Each heading folds the section
under it, and the page starts with every section open. While you
scroll, the heading of each section you are inside stays pinned at
the top, with its parent headings above it. Other code blocks start
open, and a reader can fold each one. Diagrams are drawn into the
file, and images are embedded in it. The page follows the system's
light or dark colors. It has the same Document and Code switch as
the rendered view. Code there is the whole program, so folded
imports are shown in full.

## Agent skill

`skills/codebird-syntax/` tells an agent how to write literate
Haskell for this view. Copy that folder into the skills directory
your agent reads.

## Development

```sh
npm install
npm test        # unit tests
npm run build   # bundle into dist/extension.js
npm run package # build a .vsix
```

Press F5 in VS Code to launch an Extension Development Host with the files
in `examples/` open.
