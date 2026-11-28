---
name: PortariaExpress
description: Category-standard operations dashboard for registering building packages and watching them process asynchronously.
colors:
  fundo: "#f5f6f8"
  superficie: "#ffffff"
  superficie-2: "#f9fafb"
  borda: "#e3e6eb"
  borda-forte: "#cfd4dc"
  linha-tabela: "#eef0f3"
  texto: "#101828"
  texto-2: "#475467"
  texto-3: "#5d6779"
  acento: "#2563eb"
  acento-forte: "#1d4ed8"
  acento-suave: "#eef3ff"
  foco: "rgba(37, 99, 235, 0.35)"
  recebido: "#b54708"
  recebido-fundo: "#fff8eb"
  recebido-cheio: "#f79009"
  protocolo: "#175cd3"
  protocolo-fundo: "#eff6ff"
  protocolo-cheio: "#2e90fa"
  notificado: "#067647"
  notificado-fundo: "#ecfdf3"
  notificado-cheio: "#17b26a"
  erro: "#b42318"
  erro-fundo: "#fef3f2"
  codigo-fundo: "#0f172a"
typography:
  display:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "24px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  metric:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "22px"
    fontWeight: 650
    letterSpacing: "-0.01em"
    fontFeature: "tnum"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 600
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  body-sm:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    fontFeature: "tnum"
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 550
  column-header:
    fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    letterSpacing: "0.04em"
  mono:
    fontFamily: "ui-monospace, SF Mono, SFMono-Regular, Menlo, Consolas, Liberation Mono, monospace"
    fontSize: "13px"
    fontWeight: 400
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
  3xl: "32px"
  4xl: "40px"
components:
  button-primary:
    backgroundColor: "{colors.acento}"
    textColor: "{colors.superficie}"
    typography: "{typography.title}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.acento-forte}"
  button-secondary:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.texto}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "40px"
  button-secondary-hover:
    backgroundColor: "{colors.superficie-2}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.texto-2}"
    rounded: "{rounded.sm}"
    padding: "0 10px"
    height: "32px"
  button-ghost-hover:
    backgroundColor: "{colors.superficie-2}"
    textColor: "{colors.texto}"
  input:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.texto}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "40px"
  input-unidade:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.texto}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "52px"
  card:
    backgroundColor: "{colors.superficie}"
    rounded: "{rounded.md}"
    padding: "20px"
  nav-item:
    backgroundColor: "transparent"
    textColor: "{colors.texto-2}"
    rounded: "{rounded.sm}"
    padding: "8px 10px"
  nav-item-active:
    backgroundColor: "{colors.acento-suave}"
    textColor: "{colors.acento-forte}"
  status-recebido:
    backgroundColor: "{colors.recebido-fundo}"
    textColor: "{colors.recebido}"
    rounded: "{rounded.pill}"
    padding: "2px 9px 2px 7px"
  status-protocolo:
    backgroundColor: "{colors.protocolo-fundo}"
    textColor: "{colors.protocolo}"
    rounded: "{rounded.pill}"
    padding: "2px 9px 2px 7px"
  status-notificado:
    backgroundColor: "{colors.notificado-fundo}"
    textColor: "{colors.notificado}"
    rounded: "{rounded.pill}"
    padding: "2px 9px 2px 7px"
  segment-selected:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.texto}"
    height: "30px"
    padding: "0 12px"
  toast:
    backgroundColor: "{colors.texto}"
    textColor: "{colors.superficie}"
    rounded: "{rounded.md}"
    padding: "12px 14px"
  drawer:
    backgroundColor: "{colors.superficie}"
    width: "480px"
---

# Design System: PortariaExpress

## Overview

**Creative North Star: "The Straight-Played Front Desk"**

PortariaExpress is the category-standard operations dashboard, executed without a theme: a white side menu, one work area per job, dense clean tables, and a single blue for action. The craft bar is Stripe Dashboard and Linear (calibrated system type, hairline structure, keyboard-first flow); the familiarity bar is Brazilian condominium apps such as TownSq and uCondo (side menu, per-unit package lists). Nothing is decorative. Every visible element either takes input, reports state, or names the API route the screen calls.

Density is moderate-high and tuned for a doorman at a counter and a projector in a classroom: 15px body, 40px controls, 52px oversized unit fields where the scanner flow starts, and tables at 14px with tabular numerals. Surfaces are white cards on a cool gray ground, separated by 1px hairlines rather than shadows.

The one product-specific element is the three-step status stepper: amber, blue and green bars that fill in place as polling sees a package move from RECEBIDO_PORTARIA to PROTOCOLO_GERADO to NOTIFICADO. The same trio recurs as status pills, the drawer timeline, the peak-simulation stacked bar, and the chart's notified line, so the asynchronous flow reads the same everywhere.

**Key Characteristics:**
- White surfaces on a cool gray ground, 1px hairlines for structure.
- One action blue; three fixed status hues, always paired with an icon and a word.
- System UI stack throughout; monospace only for codes, IDs, routes and receipts.
- Tabular numerals in every table, counter and metric.
- Two-step radius: 6px controls, 8px containers; pills for counts, routes and status.
- Short ease-out motion (120-240ms), removed entirely under reduced motion.

## Colors

A cool, near-neutral slate palette with one saturated action blue and a fixed amber/blue/green status trio.

### Primary
- **Action Blue** (acento): primary buttons, the current nav item's icon, the brand mark, links, focus outlines, switch "on", the sort indicator and the text caret.
- **Pressed Blue** (acento-forte): primary button hover and the current nav item's label.
- **Selection Wash** (acento-suave): current nav item background and the one-time flash on a newly added table row.
- **Focus Halo** (foco): the 3px ring around focused inputs.

### Secondary (status trio)
Each status has three tiers: text (dark, for pill and timeline text), fundo (pale wash behind pills, confirmations and timeline markers), cheio (saturated fill for stepper bars, stacked bar segments, chart lines and legend swatches).
- **Received Amber** (recebido / recebido-fundo / recebido-cheio): RECEBIDO_PORTARIA, step 1, clock icon. The cheio tone at 12% alpha also fills the chart's "in queue" area.
- **Protocol Blue** (protocolo / protocolo-fundo / protocolo-cheio): PROTOCOLO_GERADO, step 2, file icon. Deliberately a different blue from Action Blue.
- **Notified Green** (notificado / notificado-fundo / notificado-cheio): NOTIFICADO, step 3, check icon. Also the success confirmation after a 202 and the "LocalStack conectado" dot.

### Tertiary
- **Error Red** (erro / erro-fundo): invalid input border, error confirmation, failed environment dot, error legend item.

### Neutral
- **Cool Ground** (fundo): page background behind all cards.
- **Paper** (superficie): cards, side menu, inputs, drawer, selected segment.
- **Soft Paper** (superficie-2): table header band, hover fill for nav items and ghost/secondary buttons, segment track, empty-state code chips.
- **Hairline** (borda): card borders, card-head and filter-bar dividers, side menu edge, timeline connector.
- **Strong Hairline** (borda-forte): input and secondary button borders, switch "off" track, scrollbar thumb, hovered result cards.
- **Row Rule** (linha-tabela): the lighter divider between table rows, the stacked bar track and chart grid lines. Currently a literal in the stylesheet, not a custom property.
- **Ink** (texto): headings, table values, unit numbers; also the toast background.
- **Secondary Ink** (texto-2): descriptions, field labels, nav labels, ghost button text.
- **Tertiary Ink** (texto-3): column headers, hints, timestamps, axis ticks, inactive nav icons.
- **Receipt Night** (codigo-fundo): the dark block that shows the raw S3 receipt JSON in the detail drawer.

### Named Rules
**The One Blue Rule.** Action Blue marks only what the user can act on or has selected: the primary action, the current place, focus and links. It never fills a decorative area, and no second accent hue exists.

**The Status Trio Rule.** Amber, Protocol Blue and green belong to the three package statuses, in that order, and to nothing else. A status is always shown as icon plus word (or a labeled step), never as color alone.

## Typography

**Display Font:** System UI stack (-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial)
**Body Font:** the same system UI stack
**Label/Mono Font:** ui-monospace stack (SF Mono, Menlo, Consolas, Liberation Mono)

**Character:** Native, calibrated and invisible: one sans in tight weight steps (400, 550, 600, 650, 700) with slight negative tracking on large sizes, plus a monospace that appears only where a value must be read character by character.

### Hierarchy
- **Display** (700, 28px, -0.02em): the unit number (e.g. "B-202") heading the detail drawer.
- **Headline** (650, 24px, line-height 1.2, -0.02em): the page title in each page head, followed by one sentence of description in Secondary Ink capped at 68ch.
- **Metric** (650, 22px, tabular): peak-simulation counters and the oversized Bloco/Apartamento inputs (600, uppercase); the resident card's protocol number uses the mono stack at the same size.
- **Title** (600, 15px; 16px in the drawer head): card titles, group titles, drawer title.
- **Body** (400, 15px, line-height 1.5): default text.
- **Body small** (400, 14px, tabular): table cells, confirmations, drawer data lists, toasts.
- **Label** (550, 13px): field labels, section titles inside the drawer, hints (400).
- **Column header** (600, 12px, 0.04em, uppercase): table column headers only.
- **Mono** (400, 13px; 12.5px for route pills and receipts; 15px in the tracking-code input): tracking codes, encomenda IDs, protocol numbers, API routes, the S3 receipt.

### Named Rules
**The Mono Means Machine Rule.** Monospace appears only on machine values: tracking codes, IDs, protocol numbers, API routes, environment versions and receipt JSON. Human text is never set in mono.

**The Tabular Numbers Rule.** Every table, counter, metric, legend count and axis tick uses tabular numerals so live-updating digits do not shift.

## Layout

A two-column app shell: a fixed 232px white side menu (wordmark at top, four nav items, LocalStack environment status pinned at the foot) and a content area padded 32px 40px 56px with views capped at 1240px and centered. Each view opens with a page head: headline plus one sentence on the left, the API route pill on the right, aligned to the bottom edge, 24px above the content.

The Portaria view is a two-column grid (form column 300-360px, sticky 24px from the top; session table filling the rest; 24px gap). Encomendas is one full-width table card with a filter bar on top. Morador is a query bar card above a responsive grid of result cards (auto-fill, min 300px, 12px gap). Simular pico is a query bar above one panel holding a five-cell metric strip, a stacked status bar, a legend and a line chart.

Spacing steps observed: 4, 8, 12, 16, 20, 24, 32, 40px. Card heads pad 16px 20px; card bodies 20px; table cells 12px 14px with 10px 14px headers.

Responsive behavior: at 1080px and below the Portaria grid stacks, the metric strip becomes three columns and optional table columns hide. At 760px and below the side menu becomes a sticky top bar with the four nav items in an icon-over-label grid, the API route pill hides, the session table becomes two-row cards with the stepper spanning full width, segment filters become a two-column grid and content padding drops to 20px 16px.

## Elevation & Depth

A hairline-first, nearly flat system. Depth comes from white cards on the cool gray ground and 1px borders; shadows are a whisper at rest and become real only for things that float above the page.

### Shadow Vocabulary
- **Whisper** (`box-shadow: 0 1px 2px rgba(16, 24, 40, 0.05)`): every resting card. Primary buttons carry a slightly stronger variant (0.12 alpha) and the selected segment pairs it with a 1px hairline ring.
- **Lift on hover** (`box-shadow: 0 4px 12px -6px rgba(16, 24, 40, 0.15)`): clickable result cards on the Morador view, together with a Strong Hairline border.
- **Float** (`box-shadow: 0 16px 40px -12px rgba(16, 24, 40, 0.22), 0 4px 10px -4px rgba(16, 24, 40, 0.08)`): the detail drawer and toasts only. The drawer sits over a 28% Ink scrim.

### Named Rules
**The Float Is Earned Rule.** Only layers that sit above the page (drawer, toasts) get the Float shadow. In-flow cards stay at Whisper, however important they are.

## Shapes

Rectangles with gently rounded corners on a two-step scale: 6px for controls (buttons, inputs, nav items, confirmations, the receipt block) and 8px for containers (cards, the segment track, metric strip, environment box, toasts). 4px covers small inline pieces (kbd, code chips, copy buttons, the focus outline). Full pills (999px) are reserved for status pills, counters and API route pills; circles for timeline markers and status dots. Borders are always 1px; the only thicker lines are the 6px stepper bars, the 12px stacked status bar (6px radius) and the 2px timeline connector.

## Components

### Buttons
Quiet, compact, native-feeling.
- **Shape:** 6px corners, 40px tall, 550 weight, icon gap 8px; small size 32px tall at 13.5px; the Portaria submit is full-width at 46px with an inline Enter key hint (kbd on a translucent white chip).
- **Primary:** Action Blue fill, white text, Whisper shadow.
- **Hover / Focus:** hover darkens to Pressed Blue; press nudges down 1px; focus shows the global 2px Action Blue outline at 2px offset; disabled drops to 55% opacity.
- **Secondary:** Paper fill with Strong Hairline border; hover to Soft Paper.
- **Ghost:** transparent with Secondary Ink text; hover fills Soft Paper and darkens text. Icon buttons are 34px squares in the same style.

### Chips (status pills, counters, route pills)
- **Status pill:** full pill, 12.5px 600, 14px leading icon, pale status wash with dark status text: clock + "Recebido", file + "Protocolo gerado", check + "Notificado".
- **Counter:** 12px 600 tabular in a Soft Paper pill with a hairline border, beside card titles.
- **Route pill:** 12.5px mono in a Paper pill with a hairline border, at the right of every page head (e.g. "POST /encomendas").

### Cards / Containers
- **Corner Style:** 8px.
- **Background:** Paper on the Cool Ground.
- **Shadow Strategy:** Whisper at rest (see Elevation & Depth).
- **Border:** 1px Hairline; card heads separated by a Hairline rule.
- **Internal Padding:** 20px body, 16px 20px head; result cards 16px.

### Inputs / Fields
- **Style:** label above (13px 550 Secondary Ink, 6px gap), 40px field, Paper fill, Strong Hairline border, 6px corners; hover border darkens slightly. Unit fields (Bloco, Apartamento) are 52px at 22px 600 uppercase; the tracking-code field is mono 15px.
- **Focus:** border turns Action Blue with a 3px Focus Halo ring (no outline).
- **Error / Disabled:** invalid fields take an Error Red border with a pale red ring; field-level errors are reported in the confirmation box below the form.

### Navigation
- **Side menu:** 232px white column with a right hairline; items are 18px stroke icon plus label, 500 weight, 8px 10px padding, 6px corners. Hover fills Soft Paper; the current item fills Selection Wash with Pressed Blue text and an Action Blue icon.
- **Segmented filter:** a Soft Paper track (8px corners, 3px inset) of 30px buttons with a tabular count; the selected segment turns Paper with Whisper shadow and hairline ring.
- **Mobile:** the side menu becomes a sticky top bar; nav becomes a four-column grid with icon above a 12px label.

### Status Stepper (signature)
Three equal 6px bars with labels underneath ("Recebido", "Protocolo", "Notificado"), min 190px wide, 4px gaps. Each completed step fills left-to-right with its cheio color in 200ms; the current pending step pulses its track gray; labels of completed steps darken to Secondary Ink at 550. Exposed to assistive tech as one image labeled "Andamento: <status>". Progress reads by position as well as color.

### Status Timeline (drawer)
A vertical list of three 28px circular markers joined by a 2px hairline: "Recebida na portaria", "Protocolo emitido", "Morador notificado", each with its timestamp. Completed markers take the status wash, a matching tinted border and the status icon in dark status text; pending markers stay Soft Paper and gray.

### Confirmation and Toast
- **Confirmation:** an inline box under the Portaria form (6px corners, 12px padding, 14px text) in the Notified wash for success ("202 Accepted · 43 ms · …") or Error wash for failure, announced politely to screen readers.
- **Toast:** Ink background, white 14px text, 8px corners, Float shadow, bottom-right, with a pale red or pale green leading icon.

### Detail Drawer
Right-side panel, up to 480px wide, Float shadow over a 28% Ink scrim, sliding in 24px. Head with title and close icon button over a hairline; body padded 20px with 24px between sections: unit display + status pill, the Status Timeline, a two-column data list (120px term column) with copy buttons on machine values, and the S3 receipt in a Receipt Night mono block followed by an "Abrir arquivo" link.

### Empty States
Centered column with a 28px Tertiary Ink icon and one bolded sentence plus a hint that says what to do next ("Nenhum pacote bipado nesta sessão." …), max 46ch.

## Do's and Don'ts

### Do:
- **Do** open every view with the page head: a 24px/650 headline, one sentence of Secondary Ink description, and the mono API route pill on the right.
- **Do** pair every status color with its icon and its Portuguese word ("Recebido", "Protocolo gerado", "Notificado"), and keep the amber, blue, green order.
- **Do** set every digit that can change in tabular numerals and every machine value in the mono stack.
- **Do** use 6px corners on controls and 8px on containers, with 1px Hairline borders for structure.
- **Do** keep motion to short ease-out (cubic-bezier(0.16, 1, 0.3, 1)) transitions of 120-240ms and remove all of it under prefers-reduced-motion.
- **Do** draw icons as inline 24-grid stroke SVGs (1.75 stroke, round caps), sized 18px by default and 14-15px inside pills and inline actions.

### Don't:
- **Don't** introduce a second accent hue, or use Action Blue as a decorative fill.
- **Don't** use the status colors for anything other than package status.
- **Don't** put the Float shadow on in-flow cards; it belongs to the drawer and toasts.
- **Don't** add a label or eyebrow line above page or card titles; the headline stands alone.
- **Don't** load web fonts or set human text in monospace.
- **Don't** show status by color alone, in a bar, dot or row tint.
