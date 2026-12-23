# Operational Markdown (`.omd`) Platform

Built by [Gagan Labs](https://gaganlabs.co.in).

A browser-based modular operational data platform ("Notion meets SAP") where teams define operational screens, isolated local databases, cross-branch correlations, validation constraints, approval governance, and workflows using declarative `.omd` files — backed locally by isolated child-branch IndexedDB databases via Dexie.js.

## Key Capabilities

- **Child-Branch Database Isolation (`@database` + Dexie.js)**: Each module mounts only its own isolated IndexedDB database (`omd_branch_<branch>`) on open, keeping screens fast while resolving `@correlations` and `@automation` triggers across branches on demand.
- **Declarative `.omd` Compiler & Studio**: Supports `@meta`, `@tenancy`, `@database`, `@access`, `@schema`, `@sub_schema`, `@correlations`, `@constraints`, `@workflow`, `@governance`, `@sla_timers`, `@automation`, `@views`, and `@sub_pages`.
- **Two Seeded Operational Environments**:
  - **Apex Precision Fasteners**: 11 connected modules (`daily_batch_log`, `machines`, `raw_materials`, `purchase_orders`, `finished_goods`, `outlet_sales`, `customer_returns`, `stock_counts`, `expenses_ledger`, `vendors`, `vendor_works`).
  - **ni-msme Artisan Clusters**: Strict tenant wall (`@tenancy`) separating **Mothkur Handloom** (`MOTHKUR_HANDLOOM`) and **Pembarthy Metalware** (`PEMBARTHY_METALWARE`), with a Regional Cluster Manager role able to view and record data across both clusters.
- **2D Interactive Control Tower**: Live 4-zone shop-floor overview (Inbound Raw Materials & POs, 2D Machine/Loom Tiles, Active Batches & QC Holds, Finished Goods, Pending Payments), timestamped asset logs, a Guided Visual Tap Pad, and a Multi-Line Notebook Register.
- **Editable Alert Command Center**: Cross-branch KPIs, PO/QC/maintenance/unpaid alerts, and custom KPI/alert widget builder.
- **Light & dark mode**: a toggle in the top bar; the first visit follows the system setting.
- **Supply-chain controls in the engine**: goods receipt with incoming QC (accepted vs rejected kg, debit note) and heat/lot capture; coil-lot traceability from supplier to customer (**Lot Trace**); moving-average material cost; stock counts with reason codes and a second approver; stock that never goes below zero; FG held separately while at a vendor; customer returns with credit notes.
- **GST and money**: HSN and GST rate on every item, CGST/SGST or IGST by place of supply, e-way bill check above ₹50,000, part payments with balance due, receivables ageing, and Tally XML with GST ledgers.
- **Static vs. Dynamic Change Ledger**: `tier: "static"` fields archive immutable previous-record snapshots & diffs with timestamps before mutation.
- **Migration & Accounting Exports**: Excel/CSV spreadsheet import & `.omd` generator (`Excel-to-.omd`), plus CSV, JSON, and Tally XML export.

## Tech Stack

- React 19 + TypeScript + Vite
- Tailwind CSS v4
- Dexie.js (IndexedDB)
- Lucide React Icons
- SheetJS (`xlsx`) & Vitest

## Getting Started

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in your browser and select any demo account from the login screen to explore role permissions, strict tenant walls, or admin `.omd` configuration.

## Scripts

- `npm run dev` — Start Vite development server
- `npm test` — Run Vitest unit & `.omd` parser/evaluator test suite
- `npm run build` — Type-check with `tsc` and build production bundle into `dist/`
- `npm run preview` — Preview the production build locally
- `npm run omd -- check|fmt|export|capture` — Compile, format, export or try `.omd` modules from the terminal (see LANG.md)
