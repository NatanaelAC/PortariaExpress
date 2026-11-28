---
version: 1
slug: "frontend-index-html"
primary_target: "frontend/index.html"
related_targets: ["frontend/app.js","frontend/styles.css"]
---

# Frontend PortariaExpress

Scope: the whole web frontend (frontend/index.html, app.js, styles.css), served from S3 on LocalStack. Visitor mode: Operate.

Audience and jobs: porteiro registers packages at peak time (keyboard/scanner); síndico follows every package and opens receipts; morador checks own unit; professor watches the asynchronous flow during the presentation.

Screens: Portaria (register + live session feed), Encomendas (table, status filters, detail drawer with receipt), Morador (lookup by block/apartment), Simular pico (burst of N packages and the batch draining).

## Direction contract

THESIS: The category-standard operations dashboard, played straight at Stripe Dashboard / Linear craft and familiar to users of TownSq and uCondo: side menu, one work area per job, dense clean tables. It refuses only sloppiness; the one product-specific element is the live three-step status stepper that makes the asynchronous processing visible.

OWN-WORLD: White surfaces on a cool gray ground, slate ink, one blue accent for primary actions, selection and focus. Status trio amber RECEBIDO, blue PROTOCOLO GERADO, green NOTIFICADO, always icon plus label. System UI stack with tabular numerals; monospace only for tracking codes and IDs. 1px hairlines, 8px radii, soft offset shadows only on floating drawer and toasts.

STORY: The doorman registers without waiting and watches each package advance by itself; the síndico filters, opens the receipt and audits; the resident sees what is ready to pick up; the professor watches a burst drain through the queue.

FIRST VIEWPORT: Portaria. Side menu 232px at left (wordmark, four items, LocalStack status at the foot). Header with page title and endpoint. Left column ~400px: registration form (Bloco, Apartamento, Código de rastreio, primary "Registrar" with Enter hint) and the last confirmation (202, latency). Right column: "Bipagens desta sessão" table with unit, tracking code, time, live stepper per row and processing time.

FORM: canon (category standard, chosen by the user; references Stripe Dashboard, Linear, TownSq, uCondo). seed:b28945bc05bac4a8
Signature interaction: Enter registers, the tracking field clears and refocuses while block/apartment stay; the row's stepper fills step by step as polling sees the status change. Motion grammar: 180-220ms ease-out fills and row entrance, none under prefers-reduced-motion.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
