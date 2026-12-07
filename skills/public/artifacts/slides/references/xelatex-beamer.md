# XeLaTeX, Beamer, and kotex: pitfalls and fixes

Pitfalls that recur when typesetting Korean Beamer decks for the
`tex-beamer-minimal-serif` pack, each with the fix that cleared it. Every item
ends in a log or PDF check that `scripts/beamer_check.js` reports, so a fix is
confirmed by a clean log, not by the source looking right.

## Toolchain

| Need | Used by | If missing |
|---|---|---|
| `xelatex` (TeX Live or MacTeX) | `--build` | exit 2, nothing built |
| `pdfinfo`, `pdffonts` (poppler) | PDF page size, page count, font check | exit 2, the PDF part is unmeasured |
| `pdftoppm` (poppler) | `--png` page rendering | exit 2, no preview |
| Noto Serif CJK KR | Korean text | xelatex stops on the font; it does not fall back |

A build with no poppler is a partial result: report the log as clean and the PDF
as unmeasured. Do not report a pass. The script needs only Node 20 or later.

## 1. Font size substitution warnings (`OT1/cmr/m/n`)

- **Bullet cause.** A math bullet such as `\fontsize{4.6}{4.6}\selectfont$\blacksquare$`
  needs a Computer Modern script size (2.3pt) that does not exist.
  **Fix:** draw the bullet as a vector square,
  `\raisebox{0.28ex}{\tikz\fill[Primary] (0,0) rectangle (3.3pt,3.3pt);}`.
- **Fractional size cause.** Math such as `$R^2$`, `$\to$`, or `$N=2{,}248$`
  inside `\fontsize{7.5}{9.6}` or `\fontsize{8.5}{11.0}` asks for an optical size
  the font lacks (it has 5, 6, 7, 8, 9, 10pt).
  **Fix:** put `\RequirePackage{fix-cm}` before `\documentclass`, and use integer
  sizes (7, 8, 9, 10) in any table or paragraph that holds math.

## 2. `tabularx` cells

- **Line breaks.** A `\\` inside an `L{...}` or `Y` cell starts a new row and
  inflates the table. Use `\newline` inside a cell.
- **Leading color.** A cell that opens with `{\color{Primary}...}` gets an empty
  ghost line above it. Use `\textcolor{Primary}{...}` instead.

## 3. `\hrule` after `\noindent`

`\noindent\hrule` followed by `\nointerlineskip` fails with
`You can't use \prevdepth in horizontal mode`.
**Fix:** do not put `\noindent` before the rule. Write it in vertical mode:
`\par{\color{RuleGray}\hrule height 0.45pt}\par`.

## 4. Korean line breaks and hyphenation

- Set `\XeTeXlinebreakpenalty=10000` together with `\raggedright`. Without both,
  Korean breaks between single syllables instead of between words.
- A personal name in a narrow table column can split as `Ser-` / `nau`. Wrap it
  in `\mbox{Sernau}`.

## 5. `\sourcenote` overlap and `Overfull \vbox`

- `\sourcenote` is an `overlay` node, so a long body runs over the note rule.
- Keep `\par\vspace{1.8mm}` at the end of the body so the vertically centered
  block rises slightly, and keep each note to **one line** (about 72 Korean
  characters). A second line reaches the footer at 4.8mm. Cut the note to the
  one source that matters.

## 6. Special characters

- A `#` in text such as a session code `[RS #A-1]` must be written `\#`.
- A markdown backtick copied into LaTeX typesets as an opening quote. The
  checker rejects any backtick in the source.

## 7. Arrow labels in TikZ

A Korean label on a `<->` arrow between close boxes overlaps the box borders at
`node distance=5.5mm`. Widen only that gap to `8.5mm` or more and place the label
with `above=2pt`.

## 8. Orphan lines (not detected by the script)

A bullet that wraps and leaves one short word on its own line passes every
automatic check. Open each rendered page and shorten the sentence until the
orphan is gone. Reflowing with `\\` or negative spacing hides it in the source
and returns it when the text changes.
