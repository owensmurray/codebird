# A literate Haskell sample

This file mixes the code styles that Codebird understands, at the size of
a real module. The export list has thirteen names. GHC treats the
Bird-style lines and the LaTeX `code` blocks as the program. It skips
`\begin{spec}` blocks and fenced blocks. Fences are what
`markdown-unlit` compiles.

The module header, including that export list, stays expanded. Imports
fold into a one-line summary. Definitions after the imports stay
visible.

## Exports

`Main` reports on the words in one sentence. It also exports the
Fibonacci sequence used further down.

| Name | Purpose |
|------|---------|
| `main` | Print the report for `sampleSentence`. |
| `sampleSentence` | The sentence the report describes. |
| `byLength` | Sort words from shortest to longest. |
| `byFrequency` | Count words, most frequent first. |
| `uniqueWords` | Distinct words, in first-seen order. |
| `wordCount` | How many words are in the list. |
| `averageLength` | Mean word length. Empty input is zero. |
| `palindromes` | Words that read the same backwards. |
| `titleCase` | Capitalize the first character. |
| `histogram` | One `#` bar per distinct word. |
| `fibs` | Fibonacci numbers, starting at zero. |
| `takeFibs` | The first `n` Fibonacci numbers. |
| `renderReport` | The full report as a single string. |

## Bird style

Each code line starts with `>`. Inside a Bird block, a blank code line
is a lone `>`.

This block holds the language pragma, the module header, and the
imports together. The pragma and the export list stay on screen. The
five imports fold, even though they share the block. A block that
contained only imports would fold the same way. `byLength` is in this
block too, so a definition after the imports stays visible.

> {-# LANGUAGE LambdaCase #-}
>
> module Main
>   ( main
>   , sampleSentence
>   , byLength
>   , byFrequency
>   , uniqueWords
>   , wordCount
>   , averageLength
>   , palindromes
>   , titleCase
>   , histogram
>   , fibs
>   , takeFibs
>   , renderReport
>   ) where
>
> import Data.Char (toLower, toUpper)
> import Data.List
>   ( nub
>   , sortOn
>   )
> import qualified Data.Map.Strict as Map
> import Data.Ord (Down (..))
> import Text.Printf (printf)
>
> -- | Sort words by length, shortest first.
> byLength :: [String] -> [String]
> byLength = sortOn length

The next Bird block has no header and no imports, so nothing in it
folds unless a comment above it asks for that.

> -- | The sentence fed to `renderReport` by `main`.
> sampleSentence :: String
> sampleSentence =
>   "A literate Haskell example kayak radar level"
>
> -- | Count words, most frequent first. Case is ignored.
> byFrequency :: [String] -> [(String, Int)]
> byFrequency ws =
>   sortOn (Down . snd) (Map.toList (countWords ws))
>
> countWords :: [String] -> Map.Map String Int
> countWords =
>   Map.fromListWith (+) . map (\w -> (normalize w, 1))
>
> normalize :: String -> String
> normalize = map toLower
>
> -- | Distinct words, in first-seen order, compared without case.
> uniqueWords :: [String] -> [String]
> uniqueWords = nub . map normalize
>
> -- | How many words are in the list.
> wordCount :: [String] -> Int
> wordCount = length
>
> -- | Mean word length. The empty list has mean zero.
> averageLength :: [String] -> Double
> averageLength = \case
>   [] -> 0
>   ws ->
>     fromIntegral (sum (map length ws))
>       / fromIntegral (length ws)
>
> -- | Words that read the same forwards and backwards.
> palindromes :: [String] -> [String]
> palindromes = filter isPalindrome
>   where
>     isPalindrome :: String -> Bool
>     isPalindrome w =
>       let normalized :: String
>           normalized = normalize w
>        in normalized == reverse normalized
>
> -- | Capitalize the first character and lower the rest.
> titleCase :: String -> String
> titleCase = \case
>   [] -> []
>   c : cs -> toUpper c : map toLower cs

## LaTeX code

Lines between `\begin{code}` and `\end{code}` are Haskell. GHC compiles
them. This block finishes the module: the histogram, the Fibonacci
sequence, the report, and `main`.

\begin{code}
-- | One bar per distinct word, in frequency order.
histogram :: [String] -> [String]
histogram ws =
  [ printf "%-12s %s" word (replicate n '#')
  | (word, n) <- byFrequency ws
  ]

-- | The Fibonacci sequence, starting at zero.
fibs :: [Integer]
fibs = 0 : 1 : zipWith (+) fibs (drop 1 fibs)

-- | The first @n@ Fibonacci numbers.
takeFibs :: Int -> [Integer]
takeFibs n = take n fibs

-- | Counts, length order, palindromes, and a histogram.
renderReport :: String -> String
renderReport text =
  let ws :: [String]
      ws = words text
      heading :: [String]
      heading =
        [ "words: " ++ show (wordCount ws)
        , "unique: " ++ show (length (uniqueWords ws))
        , "average length: "
            ++ printf "%.2f" (averageLength ws)
        , ""
        , "by length:"
        , unwords (map titleCase (byLength ws))
        , ""
        , "palindromes:"
        , unwords (palindromes ws)
        , ""
        , "histogram:"
        ]
   in unlines (heading ++ histogram ws)

main :: IO ()
main = putStr (renderReport sampleSentence)
\end{code}

## LaTeX spec

A `spec` block is rendered as Haskell, and GHC does not compile it.
Use it for equations that should sit beside the code.

\begin{spec}
byLength ws  ==  sortOn length ws

averageLength []  ==  0

all
  (\p ->
     let n :: String
         n = map toLower p
      in n == reverse n)
  (palindromes ws)
\end{spec}

## Fenced style

A `haskell` fence is left as it is. The comment in front of this one
folds the whole block, even though the block has no imports. The
binding here is not part of `Main`.

<!-- codebird: collapse -->

```haskell
-- Same sequence, built with a scan.
fibsScan :: [Integer]
fibsScan = scanl (+) 0 (1 : fibsScan)

firstTenScan :: [Integer]
firstTenScan = take 10 fibsScan
```

## Keeping a block open

`<!-- codebird: expand -->` applies to the next block only. It shows
that block in full, including imports that would otherwise fold. GHC
does not see a fence, so this import is not part of `Main`.

<!-- codebird: expand -->

```haskell
import Data.Monoid (Sum (..))

-- This import stays visible because the block is marked expand.
total :: Sum Int
total = Sum 3 <> Sum 4
```

## Mermaid

A fence tagged `mermaid` is drawn as a diagram. The fence can be any
diagram Mermaid knows, such as a flowchart or a sequence diagram. GHC
skips the fence. Double-click the diagram to open it in the source.

```mermaid
flowchart TB
  patron["Library patron"]
  desk["Circulation desk"]
  catalog["Catalog"]
  branch["Branch office"]
  patron -->|"requests"| desk
  patron <-->|"hold slip"| desk
  desk <-->|"call number"| catalog
  branch -->|"staffs"| catalog
  branch -->|"shelves and returns"| catalog
```

```mermaid
sequenceDiagram
  participant Patron as Library patron
  participant Desk as Circulation desk
  participant Catalog as Catalog
  participant Page as Shelf page
  Patron->>Desk: Ask for this title
  Desk->>Catalog: Search, record the request
  Note over Catalog: File the request on this card
  Page->>Catalog: Report a shelf check
  alt Copy is on the shelf
    Catalog->>Desk: Send the call number
    Note over Catalog,Page: Page fetches it for the desk
    Desk->>Patron: Say the copy is ready
    Patron->>Patron: Walk to the desk
    Patron->>Desk: Hand over the card
    Desk->>Catalog: Record the checkout
    Catalog->>Page: Release the fetched copy
  else Copy is checked out
    Catalog->>Desk: Send the wait estimate
    Catalog->>Page: File the hold and move on
    Desk->>Patron: Say they are in the queue
    Patron->>Patron: Wait for the return
  end
```

## Markers

| Style | Compiled by GHC | Marker |
|-------|-----------------|--------|
| Bird | yes | `>` at the start of each line |
| LaTeX | `code` only | `\begin{code}` / `\end{code}` |
| Spec | no | `\begin{spec}` / `\end{spec}` |
| Fenced | no | a `haskell` code fence |

An HTML comment in the prose can override the import setting for the
next block:

```
<!-- codebird: collapse -->
<!-- codebird: expand -->
```
