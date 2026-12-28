# UX supplement to the Web Interface Guidelines

Checks that `web-interface-guidelines.md` does not carry. Apply them after it, to web UI only. When the
two disagree, the Vercel rules win. Each WCAG number names a WCAG 2.2 success criterion and its level.

## Contrast and Color

- Text contrast at least 4.5:1, large text 3:1 (1.4.3, AA), in light and dark themes
- Control boundaries, focus indicators and meaningful graphics at least 3:1 against adjacent colors (1.4.11, AA); inputs look like inputs
- Never carry meaning by color alone: add an icon, text or shape

## Targets and Pointer

- Pointer targets at least 24 by 24 CSS px, or spaced so the exception applies (2.5.8, AA); 44 by 44 is the enhanced level (2.5.5, AAA) and a good default for touch
- Keep about 8px between adjacent touch targets
- Nothing available on hover only: the same action works by tap, click and keyboard
- Horizontal swipe on main content must not fight scrolling or the browser's back gesture

## Focus, Keyboard and Overlays

- Tab order follows the visual and reading order (2.4.3, A)
- Modal dialog: move focus in on open, keep Tab inside, close on Escape, return focus to the opener or the next logical element
- A focus indicator about as large as a 2px perimeter with 3:1 change between states (2.4.13, AAA)
- Enter handled in a text field must not submit while an input method is composing (`isComposing` or `keyCode` 229, as with Korean, Japanese and Chinese input); ignore key repeat, keep Shift+Enter and keep a submit button

## Forms

- A visible label above or beside each input; a placeholder is not a label
- Mark required fields with text or an asterisk that is explained
- Show each error below its field, tie it with `aria-describedby`, set `aria-invalid`
- Validate after the person leaves a field, not on first keystroke; once an error shows, clear it as soon as the value passes
- After a failed submit keep what was typed (secrets may be cleared) and, on long forms, give a focusable error summary that links to each field
- Accept forgiving input: trim whitespace, ignore spaces and hyphens in numbers and codes, accept accents, hyphens and apostrophes in names
- Password fields offer a show/hide control
- Do not ask twice for what was already entered in the same process: fill it or offer it (3.3.7, A)
- Sign-in needs no memory or puzzle test: allow password managers and paste, or offer passkeys or OAuth (3.3.8, AA)
- Send an idempotency key where a double submit would create two records
- Keep help in the same place across pages (3.2.6, A)

## States and Feedback

- Interactive controls have pressed and disabled states that are visible and exposed to assistive technology
- Every submit ends in a visible success or error state
- Async regions keep their layout and announce busy status (`aria-busy` or a status message); reserve their space
- Errors stay until resolved or dismissed; auto-dismiss only non-critical confirmations available elsewhere
- Empty and no-result states say what happened and offer a next action
- Multi-step processes show progress and allow going back; optional onboarding can be skipped

## Navigation

- The current item in navigation is marked visually and with `aria-current`
- Browser back restores the previous view, its scroll position and entered state

## Layout and Text

- Test widths 320, 375, 768, 1024 and 1440; content reflows at 320 CSS px without horizontal scrolling (1.4.10, AA)
- `<meta name="viewport" content="width=device-width, initial-scale=1">`
- Body text at least 16px on small screens, which also keeps iOS from zooming inputs
- Line height about 1.5 (unitless) and line length about 65 to 75 characters for running text; user spacing overrides must not clip content (1.4.12, AA)
- Images and embeds cannot overflow their container (`max-width: 100%`); wide tables scroll in their own region or become cards
- Full-height views use `dvh` or otherwise account for mobile browser chrome
- Keep z-index values on a named scale
- Essential text is never only truncated: wrap, stack or give a path to the full value that works by keyboard and touch

## Chips, Badges and Toggles

- A compact label that acts is a button; a static one has no interactive markup
- A toggle exposes `aria-pressed` or `aria-selected` matching what it shows
- Chip collections wrap, or collapse into an operable "+n" disclosure
- A changing count is announced as one atomic status, for example "3 items in cart" (4.1.3, AA)

## Motion and Media

- Under reduced motion, show the final readable state without parallax or scroll-jacking
- Carousels and rotating content have previous, next and play/pause controls and stop on focus or hover
- Stop off-screen video

## Loading and Delivery

- Serve images and 3D assets compressed and sized for their use (WebP or AVIF for photos)
- Split code by route or heavy feature
- Load non-critical third-party scripts with `async` or `defer`; do not block rendering on non-critical CSS
- Give web fonts a metric-compatible fallback so the swap does not shift layout

## Generated Content

- Label AI-generated content as such

## Maps

- Keep the map and tile attribution visible on load
- Give the map a labelled region, a short summary of what it shows and a list or table of its features that follows the filters
- Arrow keys pan, `+` and `-` zoom, markers are focusable and open with Enter; a place is reachable without dragging
- Categories differ by shape, icon or label as well as color
- Choropleths show rates or densities, not raw totals; ramps are sequential, or diverging around a real midpoint
- Render feature attributes as text; pass HTML to a popup only from a trusted or sanitized template
- Cluster dense points; serve large datasets as vector tiles
- Camera flights and spinning respect reduced motion and can be paused
