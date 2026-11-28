# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Static HTML/CSS/JavaScript with no build step and no dependencies, published to an S3 bucket in LocalStack and served from the same origin as the API (`http://localhost:4566`).

## Users

- **Porteiro (doorman):** stands at the building entrance at the end of the afternoon while delivery trucks unload dozens of packages. Job: register each package (block, apartment, tracking code) as fast as possible and move on to the next box. Usually types the unit and scans the barcode with a USB reader that acts as a keyboard and ends with Enter.
- **Síndico / administração:** follows every package in the building, checks status and opens the digital receipt for auditing.
- **Morador (resident):** checks which packages arrived for their unit and the protocol number to pick them up.
- **Secondary audience:** the course professor, during the presentation of the Cloud Computing assignment (Computação em Nuvem 2026/2, ULBRA), who needs to see the asynchronous flow happening.

## Product Purpose

PortariaExpress removes the bottleneck at the building entrance: registering a package returns immediately (HTTP 202) and the receipt (S3) and resident notification (SNS) are produced in the background through SQS and Lambda. Success means the doorman never waits, and every package reaches `NOTIFICADO` without being lost.

## Positioning

Registration is decoupled from the slow work. The interface must make that visible: the doorman gets confirmation instantly while the status of each package advances on its own (`RECEBIDO_PORTARIA` → `PROTOCOLO_GERADO` → `NOTIFICADO`).

## Operating Context

- Doorman counter at peak time: repetitive, high-volume input, often keyboard/scanner only.
- Presentation in class: the system runs locally on LocalStack; the frontend is also used to demonstrate a burst of deliveries ("simular caminhão") and the queue draining.
- The whole backend is AWS emulated locally: API Gateway, Lambda (RegistrarPacote, ProcessarProtocolo, ConsultarEncomenda), SQS + DLQ, DynamoDB, S3, SNS.

## Capabilities and Constraints

- API: `POST /encomendas` (`rastreio`, `bloco`, `apartamento` → 202 + `encomenda_id`), `GET /encomendas/{id}`, `GET /encomendas` (list, optional `bloco`/`apartamento` filter).
- Package fields: `encomenda_id`, `rastreio`, `bloco`, `apartamento`, `status`, `recebido_em`, `protocolo`, `protocolo_s3`, `protocolo_emitido_em`, `notificado_em`.
- Receipts are JSON objects in the bucket `protocolos-portaria-express`.
- No authentication in scope; the resident view is a lookup by block/apartment.
- Interface language: Brazilian Portuguese.
- Real e-mail/SMS is not sent (LocalStack); notifications are confirmed by status only.

## Brand Commitments

Name: **PortariaExpress**. No logo or other brand assets exist.

Standing visual preference (user choice, 2026-11-28): the category-standard operations dashboard, executed straight, with no themed or metaphorical visual world. Quality bar: **Stripe Dashboard** and **Linear** for craft (dense clean tables, calibrated type, keyboard-first flow), and Brazilian condominium apps such as **TownSq** and **uCondo** for familiarity to doormen and síndicos (side menu, per-unit package lists).

## Evidence on Hand

No real users, metrics or testimonials. Do not fabricate them. Demo data comes from the scripts in `scripts/`.

## Product Principles

1. The doorman never waits: input is always ready for the next package.
2. Show the asynchronous flow honestly: status changes appear as they happen.
3. Easy to explain: every screen maps to one API route and one part of the architecture.
4. Works with keyboard and barcode scanner alone.

## Accessibility & Inclusion

Keyboard-only operation for the doorman flow; status must not rely on color alone.
