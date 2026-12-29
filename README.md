# MiladNova Inventory Intelligence 3.0

Enterprise-style inventory and supply planning for small and medium-sized businesses. This repository is a standalone HTML/CSS/vanilla JavaScript application intended for fictional demonstrations and review. It does not use a backend, paid service, framework, or third-party runtime dependency.

## Features

- Executive command center with stock, value, reservations, open purchase orders, inbound quantities, replenishment risk, and upcoming dated deliveries.
- Product and supplier master records, search and status filters, archive/restore (history is retained), and supplier performance based only on at least three completed, dated deliveries.
- Central inventory transaction engine for receipts, issues, adjustments, reservations, reservation releases, and PO receipts. Physical stock and reservation limits are checked before changes are persisted.
- Purchase order lifecycle: draft, approved, ordered, partially received, received, and cancelled; partial receipts create transaction records and over-receipts are rejected.
- Explainable reorder point, target stock, available stock, dated inbound supply, MOQ/order-multiple rounding, 60-day stock projections, and explicit shortage estimates.
- Recorded-demand analysis only includes issues explicitly marked as customer demand. General issues are excluded.
- Temporary scenario comparison; scenario inputs do not mutate inventory or orders.
- Live analytics for value, health, movements, supplier lead times, order statuses, and replenishment exposure.
- UTF-8 CSV import/export with quoted fields, comma/semicolon delimiters, and European decimal-comma input. Import previews validate all rows before apply.
- Full JSON backup and validated restore. The prior v2 local-storage key and v2 JSON backup shape are migrated without deleting the original v2 key.

## Architecture

- `index.html` — semantic application shell and shared dialogs.
- `css/styles.css` — responsive, accessible navy/slate design system.
- `js/app.js` — navigation, forms, rendering, event handling, and browser persistence.
- `js/data.js` — schema, fictional seed records, persistence, v2 migration, state validation, and centralized transaction processing.
- `js/inventory.js` — recorded demand analysis and inventory calculation exports.
- `js/replenishment.js` — reorder/target calculations and dated projections.
- `js/purchasing.js` — purchase order lifecycle and receipt handling.
- `js/analytics.js` — live aggregate views.
- `js/scenarios.js` — non-mutating base/adjusted calculations.
- `js/import-export.js` — CSV and JSON conversion, validation, and import previews.
- `tests/core.test.mjs` — focused Node.js tests for transaction, PO, replenishment, demand, scenario, CSV, and migration behavior.

Data is stored in browser `localStorage` under `miladnova-inventory-v3`. Browser storage is for demonstration only; it is device/browser-specific, can be cleared by the user or browser, has no multi-user synchronization, and is not suitable as a production system of record. Download and safeguard JSON backups. Purchase orders are records only and are never transmitted to suppliers.

## Calculation methodology

- Available stock = physical stock on hand − active reserved stock.
- Reorder point = estimated daily demand × product/supplier lead time + safety stock.
- Target stock = estimated daily demand × (lead time + review period) + safety stock.
- Inventory position = available stock + outstanding quantities on approved/ordered/partially received POs.
- Suggested quantity = target stock − inventory position, floored at zero, then raised to MOQ and rounded up to the configured order multiple.
- Coverage = available stock ÷ estimated daily demand when demand is above zero.
- Projections apply expected purchase order receipts on their expected dates, then subtract the manual daily demand estimate. Projection results are estimates, not forecasts.
- Supplier on-time rate and historical lead time are displayed only with at least three completed orders having actual and expected dates. No synthetic performance is fabricated.

## Run locally

Open `index.html` in a modern browser. ES modules generally require an HTTP origin; if direct file opening is blocked, run any local static HTTP server, for example `python3 -m http.server 8000`, then visit `http://localhost:8000`. No build step or runtime dependency is needed.

## GitHub Pages

The site is static and all asset paths are relative. It can be served from the repository root or a project subpath by the existing Pages configuration. This change does not modify deployment settings. Verify module loading on the intended Pages URL before publishing.

## Tests

Run `node --test tests/core.test.mjs` with Node.js 20 or newer. The test file uses deterministic fictional data and Node's built-in test runner. Browser layout, local-storage behavior, file-picker workflows, and assistive-technology behavior are not covered by the unit suite and should also be checked in target browsers.

## Version 2 migration

On startup, if the v3 storage key is absent but `miladnova-inventory-v2` exists, the app validates and migrates v2 products, suppliers, stock movements, and orders, then writes the converted schema to the v3 key. The v2 key is not removed or overwritten. A v2 JSON backup can also be selected through **Data Management → Restore / migrate backup**; a preview and explicit replacement confirmation are required. Invalid or incompatible backups are rejected as a whole; retain the original file and review the reported validation issue.

The current migration maps v2 purchase orders and movements into the v3 structures, defaults missing product/supplier fields, and retains SKU, supplier ID, PO number, movement quantities, and references where present. V2 backups do not contain explicit demand classification or reservation allocation history, so they cannot create v3 demand history or active reservation records from those absent fields.

## Known limitations and roadmap

This is a local, single-user demonstration, not production inventory infrastructure. There is no authentication, audit server, concurrency control, server-side backup, supplier integration, accounting integration, barcode scanning, real machine-learning model, or automated customer-demand inference. Daily demand and scenario inputs are assumptions supplied by the user. CSV handles product master data; active reservations, transactions, demand, and full PO history require JSON backup. Replace All is intentionally blocked when transactions, reservations, or POs refer to current products; use a clean workspace/backup workflow rather than silently discarding history.

Suggested future work: broader browser automation and accessibility tests; dedicated inventory reconciliation/import workflow with transaction-level previews; richer dated demand models and configurable projection calendars; multi-location stock; and production-grade authenticated storage and audit controls.

## Review / release preparation

Work is on `develop-v3`. No changes are made to `main`, the `v2.0.0` release tag, GitHub Pages settings, or published releases. Do not treat this implementation as a published v3.0.0 release; release notes, deployment review, browser QA, and business acceptance remain release-gate tasks.
