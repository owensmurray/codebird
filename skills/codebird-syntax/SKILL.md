---
name: codebird-syntax
description: >-
  Writes literate Haskell that Codebird renders. Covers bird style,
  LaTeX code and spec blocks, haskell fences, codebird collapse and
  expand comments, import folding, and mermaid diagrams. Use when
  creating or editing a .lhs file, or when the user mentions Codebird,
  literate Haskell, bird style, markdown-unlit, or a diagram in a
  Haskell module.
---

# Codebird syntax

Codebird renders a literate Haskell file (`.lhs`). Prose is Markdown.
Code is highlighted as Haskell. Follow these rules when writing or
editing one of these files.

A module that must compile uses one style, the style its build
already compiles.

## Which lines are the program

Codebird displays every style in this skill. The build does not.

- GHC's literate mode compiles bird style and `\begin{code}` blocks.
  It skips `\begin{spec}` blocks and fenced blocks.
- `markdown-unlit` compiles fenced `haskell` blocks. It does not
  take bird tracks or LaTeX blocks as the program.

The rendered view can switch to Code. That listing is the program
with the commentary removed: bird tracks stripped, and `\begin{code}`
markers left out. Spec blocks stay in the document view. When the
file has bird style or a `code` block, fenced blocks stay there too.
A file with neither shows its Haskell fences as the program.

Look at the existing `.lhs` files and the package build tools before
choosing. A new file uses the same style as the other modules.

## Bird style

Use bird style for code that GHC's literate mode compiles, unless the
project already uses another style.

- A code line begins with `>` in column 1, then one space, then the
  code.
- A blank line inside the code is a line whose only character is `>`.
- Put a real blank line, with no `>`, between prose and a bird-style
  block, in both directions. GHC's unlit rejects prose that touches a
  code line.
- A line whose first character is `>` is code. Do not start a prose
  line with `>`.
- Consecutive bird lines are one block. A prose line ends the block.

```
The export stays visible.

> module Main where
>
> main :: IO ()
> main = pure ()
```

## LaTeX style

`\begin{code}` and `\end{code}` mark Haskell that GHC compiles.
`\begin{spec}` and `\end{spec}` mark Haskell that Codebird displays
and GHC skips. Use `spec` for equations and laws that must not become
declarations in the module.

The marker is the whole line and starts in column 1. Trailing
whitespace is allowed. No other text goes on that line. Close with
the matching end marker. An unclosed block treats the rest of the
file as code.

```
\begin{code}
answer :: Int
answer = 42
\end{code}
```

Inside the environment, a `>` is an ordinary character. Codebird
strips a bird track only on a bird-style line.

## Fenced style

A fence is a Markdown code fence. The opening line may be indented by
up to three spaces. Use three or more backticks, or the same number
of tildes. The language is the first word of the info string, compared
without case. Write it in lowercase.

| Info string | Rendered as |
| --- | --- |
| `haskell`, `hs`, or `lhs` | Highlighted Haskell |
| `mermaid` | A diagram |
| anything else | A plain code fence |

GHC's literate mode does not compile a fence. Use a fence for an
example that must stay out of the module, or for the program when
the build uses `markdown-unlit`.

Close every fence. Until it closes, later lines stay inside it, and
a `>` there is not a bird track.

````
```haskell
-- Not part of the module under GHC's literate mode.
unused :: Int
unused = 1
```
````

## Mermaid

Tag the fence `mermaid`. Any diagram Mermaid provides is accepted,
including a flowchart or a sequence diagram. The fence body is the
diagram source. A `>` inside it is a diagram arrow.

````
```mermaid
flowchart LR
  prose --> code
```
````

A directive immediately before a `mermaid` fence is consumed by that
fence. The diagram is not folded. Put the directive immediately
before the Haskell block it should change.

## Module header and imports

Codebird keeps the module header on screen and folds the imports.
Order the start of the module so that split works.

1. `{-# LANGUAGE #-}` pragmas come first.
2. `module ... where` comes next, including the export list.
3. Every `import` comes next, as one group.
4. Definitions come after the imports.

`module` and each `import` start in column 1. Continuation lines of
an export list or an import list are indented. A Haddock comment
stays with the definition under it.

```
> {-# LANGUAGE LambdaCase #-}
>
> module Main
>   ( main
>   ) where
>
> import Data.Char (toUpper)
>
> -- | Program entry.
> main :: IO ()
> main = pure ()
```

The rendered view then shows the pragma and the module, a one-line
summary such as `1 import`, and `main`. The `codebird.imports`
setting can show those imports in full or hide them. The setting is
the viewer's, not file syntax. The module header stays visible in
every mode.

A block that contains only imports folds the same way. A block with
no `module` line and no `import` stays fully visible. A `{-# #-}`
pragma is kept with the header when a module declaration or an
import follows it. Put `LANGUAGE` pragmas in that header.

A line that starts with `#` inside the header or the import group
stays in that group. That is how a CPP line in the preamble is
folded with the imports around it.

## Directives

An HTML comment in the prose applies to the next code block only.
Markdown does not display the comment. Write it on its own line:

```
<!-- codebird: collapse -->
<!-- codebird: expand -->
```

`collapse` folds the entire block, including its definitions.
`expand` shows the entire block, including imports that would
otherwise fold.

A blank line may separate the comment from its block. A heading,
paragraph, list, or other block between them drops the directive.

```
<!-- codebird: collapse -->

> -- Folded to one line in the rendered view.
> example :: Int
> example = 1
```

## Prose

Prose is Markdown. Keep each line to 80 characters.

Headings use `#` through `######`. Codebird builds the table of
contents from them and folds each heading's section. Do not add a
table of contents by hand.

A heading may start in column 1. When the module is built with CPP,
indent the heading by one space (` # Title`). A `#` in column 1
would be a preprocessor line. One to three spaces of indent still
render as a heading.

Images use ordinary Markdown. A relative path is resolved from the
`.lhs` file.

```
![The pipeline](pipeline.png)
```

## Before finishing an edit

1. Use the code style that this file's build compiles.
2. Leave a blank prose line on both sides of a bird-style block.
3. Close every LaTeX environment and every fence with its match.
4. Keep `LANGUAGE` pragmas, the module declaration, and the imports
   together, in that order. Put definitions after them.
5. Put a directive on the line above the single block it changes.
