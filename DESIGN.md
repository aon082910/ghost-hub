# Ghost-Hub design rules

Read this before you change the pages in `src/app/` or `src/app/globals.css`. It is short on purpose. If a change needs something this file does not cover, add the rule here first, then build it.

## Reference

**Have I Been Pwned** (haveibeenpwned.com, the breach lookup). Ghost-Hub already uses its breach data, and people know its look as "the place you check whether you were in a breach". Values below come from haveibeenpwned.com (read 2026-12-20): near-black page `#030304`, dark navy `#152b39`, blue `#1d72a7` for buttons with light text `#f6f8fa`, gray-blue body text `#929ca4`, soft blue links `#77aaca`, 8px cards with a faint blue ring, 12px buttons.

- A near-black page with a soft blue glow at the top.
- Cards are near-black with a thin navy line and 12px corners.
- One blue for buttons, links, the current page and chosen filters.
- Green and red keep their meaning: done or safe is green, a problem or breach is red, a warning is amber.
- Headings in white, body text in blue-gray. Calm and plain, no decoration.

What we change on purpose:

- The reference font (Switzer) is not bundled. Ghost-Hub keeps Geist and Geist Mono from `next/font`, which are built into the app at build time.
- Ghost-Hub stays dark only, as before.
- No logo, wording or icons from the reference.

## How the colors work

The pages use Tailwind's `zinc-*` names for every gray. `globals.css` maps those names to the reference's blue-grays in `@theme`, so all pages follow without renaming classes. The blue has its own names.

| Class name | Value | Use |
|---|---|---|
| `zinc-950` | `#030304` | Page, card fill. |
| `zinc-900` | `#0a141c` | Inputs, code boxes, quiet chips. |
| `zinc-800` | `#152b39` | Card lines, header line. |
| `zinc-700` | `#24384a` | Stronger lines, quiet button lines. |
| `zinc-600` / `500` | `#5c6873` / `#7f8b96` | Hints / small labels (500 passes AA on 950 and 900). |
| `zinc-400` | `#929ca4` | Body text. |
| `zinc-300`...`50` | `#b3bec7`...`#f6f8fa` | Brighter text; `zinc-50` for headings and the current page. |
| `brand` / `brand-hover` | `#1d72a7` / `#185f8b` | Main buttons, progress bars, checkboxes, focus line on inputs. |
| `brand-ink` | `#f6f8fa` | Text on `brand` (4.9:1). |
| `brand-soft` | `#0f2738` | Chosen filter chip fill (with `border-brand text-link`). |
| `link` | `#77aaca` | Text links. |
| `emerald-*`, `red-*`, `amber-*`, `sky-*` | Tailwind | Status only: done, error, warning, info. |

## Fonts

- Geist for text, Geist Mono for addresses, codes and file names.
- Page title `text-2xl font-semibold text-zinc-50`; card titles `text-lg`; body `text-sm`.

## Spacing and shape

- Page: `mx-auto max-w-3xl px-4 py-12`. `body > main` fills the width so phones do not scroll sideways.
- Corners: `rounded-xl` (12px) for cards and main buttons, `rounded-lg` for small buttons and inputs, `rounded-full` for chips.
- No shadows except the page glow.

## Panels

- Card: `rounded-xl border border-zinc-800 bg-zinc-950 p-5`.
- Note: status border and a `950/40` fill of the status color.

## Tables

- Lists of services are rows split by `border-zinc-800` lines, no stripes.

## Forms and buttons

- Input: `rounded-lg border border-zinc-800 bg-zinc-900 ... focus:border-brand`.
- Main button: `rounded-xl bg-brand text-brand-ink hover:bg-brand-hover` (small: `rounded-lg`).
- Quiet button: `border border-zinc-700 text-zinc-300`.
- Danger button: red line and text.

## Tags

- Risk and status chips keep their status colors. Chosen filter: `border-brand bg-brand-soft text-link`.

## Words in the UI

- Sentence case. Plain words; say what Ghost-Hub reads and what it never keeps.

## Do not

- Do not use `emerald` for buttons or links again; it means "done" only.
- Do not add a light theme without adding light values for every `zinc` step.
- Do not load fonts or scripts from other sites at run time.
