---
name: omd-erp
description: Run, operate and extend the .omd operational ERP (Apex Precision Fasteners and the ni-msme artisan clusters). Use when someone needs to run the app, do a supply-chain task in it (raise or receive a PO, log or complete a batch, clear a QC hold, send work to a vendor, dispatch or invoice an order, approve a correction), understand an error the system shows, or change a module's fields, rules or workflow.
---

# SKILL.md: using the `.omd` ERP

The ERP runs a manufacturing business from purchase to payment: buy raw material, make batches on machines, send work out to vendors, sell finished goods and collect the money. Every screen is a declarative `.omd` module (see [LANG.md](LANG.md)). The engine underneath keeps stock honest: material leaves inventory when it is issued, finished goods arrive when a batch completes, and stock leaves only when an order is dispatched.

## 1. Run it

```bash
npm install
npm run dev            # http://localhost:5173
npm test               # 60 tests: parser, engine, access, tenancy, supply-chain flows
npm run build          # type-check + production bundle in dist/
npm run omd -- check <file.omd>   # compile a module from the terminal (see LANG.md §1)
```

Use the sun/moon button in the top bar to switch between **light and dark mode**. The first visit follows your system setting; after that your choice is remembered.

All data lives in your browser's IndexedDB, one database per branch (`omd_branch_<branch>`). The demo data is seeded on first load and re-seeded whenever `SEED_VERSION` in `src/db/seedData.ts` goes up, which **wipes local demo edits**.

## 2. Sign in

The login screen is a picker of demo accounts. Pick a person and the role comes with them.

| Person | Workspace | Role | Can |
|---|---|---|---|
| Aarav Mehta | Apex | admin (HQ) | everything, every plant; configure modules and zones |
| Vikram Patel | Apex | owner (Plant A) | everything in data, every plant; accept QC holds; approve changes; no module config |
| Ramesh Nair | Apex | floor_supervisor (Plant A) | start, complete and hold batches; receive POs; vendor handoffs; no prices, no payments |
| Priya Deshmukh | Apex | outlet_manager (Outlet B) | Outlet B sales and expenses only; sees FG stock |
| Srinivas Rao | Clusters | admin (HQ) | both clusters; configure |
| Lakshmi Devi | Clusters | cluster_lead | Mothkur Handloom only |
| Narasimha Chary | Clusters | cluster_lead | Pembarthy Metalware only |

Plants and clusters are separated by a **strict wall**: a confined user cannot see, write or point a lookup at another tenant's records. The engine enforces this, not just the screen.

## 3. Set up the masters first

Yield, reorder alerts and costing only work once these are filled in:

| Module | Field | Why |
|---|---|---|
| Raw Materials | **Reorder Threshold (kg)** | Drives Low_Stock / In_Stock and the red stock alert. |
| Raw Materials | **Cost / kg** | Auto-filled into POs and batch material lines. |
| Finished Goods | **Std Material / pc (kg)** | The weight of material one good piece should use: 0.020 kg for an M8×30 bolt, 0.55 kg for a cotton saree. Batches copy it, and scrap % is measured against it. Without it, scrap is blank and nothing goes on QC hold automatically. |
| Finished Goods | **Selling Price / pc** | Auto-filled into sales orders. |
| Machines | code, bay, status | Only *Operational* machines can start a batch. |
| 3rd-Party Vendors | process, phone, turnaround hrs | Due dates for vendor handoffs come from the turnaround. |

## 4. Daily work, step by step

Most of this is done on **2D Control Tower**. Every module also has its own records table and entry form in the sidebar:

- The **records table** comes first. Click a column header to sort (again for descending, a third time for the default). The action buttons stay pinned at the right edge of each row, however wide the table is.
- The **New Entry** form starts folded. Click its header or press **Alt+N** to open it. **Alt+1…9** jumps to a field and **Ctrl+Enter** saves. Your open/folded choice is remembered.

### Buy (Purchase Orders)

1. **New PO**: pick the raw material. Supplier and rate fill in from the material master.
2. While it is on the road: **Mark In Transit** or **Flag Delay**. A PO past its ETA shows red on the tower.
3. At the gate: type the **kg actually weighed in** next to **Receive & Restock**. Stock goes up by that figure, not by the ordered figure. A short delivery is fine. More than **10% over** the PO is refused: amend the PO first.
4. **Mark Paid** stamps the payment time (owner/admin only).

### Make (Daily Batch Log / Cluster Production Log)

1. **Start a batch** using one of:
   - **Tap Pad**: tap a ready machine, one or more materials with kg, and the product.
   - **Notebook Register**: one line per batch, e.g. `CH-01 RM-001 40kg RM-002 5kg FG-001` (syntax in LANG.md §7). Every line is checked first, including the **total kg per material across all lines against stock**. If any line is wrong, nothing is logged and the error says which line. If the engine still refuses a line part-way, the message lists the batches already logged and leaves only the unlogged lines in the box, so nothing gets entered twice.
   - The module's **New** form.

   Starting a batch issues the material (stock goes down) and marks the machine **Busy**.
2. **Complete**: enter the **good pieces** and press **Complete & Stock FG**.
   - Scrap % = (kg issued − good pcs × std material/pc) ÷ kg issued.
   - Scrap **up to 5%** (10% in clusters): the batch completes, FG stock goes up and the machine is freed. The machine's **run hours** grow by the real time the batch held it.
   - Scrap **above 5%**: the batch goes to **QC_Hold** instead. No stock is added, and the 2-hour QC clock starts.
   - The system refuses a completion with **no product chosen**, or with **more good pieces than the material can physically make**. Recount, or fix the product's standard.
3. **QC hold (Apex)**: the floor cannot release its own held lot. The owner or admin either presses **QC Accept & Stock FG**, entering the pieces that passed (only those go to stock), or **Resume Run** in the Daily Batch Log table to send it back to the floor. In clusters, the cluster lead closes held lots.
4. **Flag QC** puts a running batch on hold by hand.

### Outsource (3rd-Party Works & Handoffs)

1. **Dispatch Next Handoff**: pick the batch, the vendor and the quantity. You cannot send more pieces than the batch made, and the due time comes from the vendor's turnaround.
2. **Log Call / WhatsApp Update**: the note is kept on the hop and in the Comment Center.
3. **Mark Returned**: enter the pieces that came back. Leave it blank for "all of them"; it cannot be more than were sent.
4. The vendor table shows turnaround against promise and delayed hops.

### Sell (Outlet & Bulk Sales)

1. **New order** (Draft): pick the FG and the price fills in. The order cannot be bigger than the stock on hand.
2. **Dispatch & Deduct FG**: stock is checked **again at this moment**, because another order may have shipped since this one was written. Then it is deducted.
3. **Lock Invoice (CA)**: only after dispatch. An undispatched order cannot be invoiced.
4. **Mark Paid** when the money is in.

If a dispatched quantity is corrected (15 instead of 20), the difference goes back into stock automatically.

### Money

**Operating Expenses** holds electricity, maintenance, rent and wages. The tower's **Payments Pending** zone lists unpaid sales and expenses (unpaid POs sit on their cards in zone 1), with **Mark Paid** for those allowed to pay.

### Corrections and approvals

- A status changes **only through its action buttons**. The status buttons in edit forms are greyed out, so stock can never be skipped by editing.
- Completed batches and invoiced orders are locked. An edit becomes a **change request** in **Change Approvals**, which needs a reason. When the owner approves a corrected quantity, the stock difference is posted. For example, a batch recount from 2,330 to 2,365 adds 35 pieces to FG.
- **Maker-checker**: the person who raised a change request cannot approve it; a second approver must. Approving runs the same checks as an edit (for example, output the material couldn't make is refused).
- **Editing the material issued** on a running batch moves raw stock by the difference: the old lines go back and the new lines are issued.
- Once a record has posted to a machine or product, the field that points there is frozen. A running batch can't be moved to another machine (the first would stay Busy for ever), and a completed batch can't be re-pointed to another FG. Delete and re-enter instead.
- **Delete** (admin only, with a confirmation) **reverses everything the record posted**. Deleting a running batch returns its material and frees its machine; deleting a dispatched order puts its pieces back in stock.
- Changes to master (static) fields ask for a reason and keep the old record in **Change & Asset Logs**.

## 5. The Control Tower

| Zone | Shows | Acts |
|---|---|---|
| 1. Raw Materials & POs | stock bars vs reorder level, incoming POs | receive (with kg), mark paid |
| 2. Shop Floor | every machine or loom tile: Ready / Busy / Maintenance, run time | start/finish maintenance, asset history |
| 3. Active Batches & Mistakes | running and held batches | complete, QC accept (owner/admin), flag QC |
| 4. Finished Goods | stock per product | – |
| 5. Payments Pending | unpaid sales and expenses | mark paid |
| 3rd-party route | every vendor handoff, by batch | dispatch, update, mark returned |

- The **Command Center** is the manager's page: alerts, KPIs and change requests waiting for approval. The vendor scorecard, the comment feed and the task steps live on the tower, next to the handoffs they belong to.
- The plant/cluster switcher at the top filters every zone.
- Admins can hide and reorder zones (**Customize zones**).
- Zones for modules your role cannot see are not shown.

## 6. Errors you will meet

| Message (start) | Meaning | Do this |
|---|---|---|
| `… can only change through a workflow action` | You edited a status directly. | Use the action button (Receive, Dispatch, Complete…). |
| `Received more than 10% over the PO quantity` | Over-delivery. | Amend the PO quantity, then receive. |
| `Insufficient finished goods stock` | Another order already shipped the stock. | Wait for production or reduce the order. |
| `Good output is more than the issued material can make` | Count or standard is wrong. | Recount, or correct Std Material / pc on the FG. |
| `Pick the finished good this batch makes` | Batch has no product. | Edit the batch (admin/owner) and set the FG. |
| `Selected machine is Busy or in Maintenance` | Machine is not free. | Complete its batch or finish maintenance first. |
| `Cannot issue more raw material (kg) than available` | Not enough stock. | Receive a PO, or issue less. |
| `Role "x" cannot create/edit …` | Your role is outside `@access`. | Ask someone with the role. |
| `Tenant isolation block` | The record belongs to another plant or cluster. | Switch to the right account. |
| `Nothing logged. Line N: …` / `RM-x: N kg asked across the register` | A notebook line is wrong, or the lines together need more stock than there is. | Fix it; nothing was saved. |
| `"Machine Key" can't change from …` | The record already posted against that machine or SKU. | Delete the record (stock is reversed) and enter it again. |
| `You raised CR-…; another approver … must approve it` | Maker-checker. | Ask the other approver (admin or owner). |
| `Role "x" cannot delete / cannot review …` | Delete is admin-only; approvals need an approver role. | Ask an admin or owner. |

## 7. Changing the system (admins and developers)

- **Change a module**: open it, go to **.omd Studio**, edit, then **Save & Compile**. The **.omd Studio** and **DB Inspector** tabs are shown only to users who can configure the system. Every block and rule is in [LANG.md](LANG.md). Check the result with `npm run omd -- check`.
- **Add a field without code**: use **Visual Data Flow** or a sub-page's **Add field**.
- **Move from spreadsheets**: **Excel-to-.omd & Tally** infers a module from an `.xlsx` or `.csv` and imports the rows. The same screen exports Tally Prime XML for the CA.
- **Branding and phases**: **Workspace Settings** (admin).
- **A new process** (e.g. customer returns): start from [`docs/examples/customer_returns.omd`](docs/examples/customer_returns.omd), which LANG.md §9 walks through.

### Code map

| Path | What |
|---|---|
| `src/omd/parser.ts` | `.omd` tokenizer and parser to `OmdConfig` |
| `src/omd/evaluator.ts` | expression language, formulas, KPIs, SLA |
| `src/omd/serializer.ts` | `OmdConfig` back to `.omd` (used by every GUI builder) |
| `src/db/branchManager.ts` | the engine: create, update, transition, constraints, triggers, tenancy, governance |
| `src/db/seedData.ts` | the 16 demo modules (as `.omd` strings) and demo records; `SEED_VERSION` |
| `src/components/ControlTower.tsx` | the 2D tower |
| `src/utils/quickCapture.ts` | quick-capture line syntax |
| `scripts/omd.ts` | terminal CLI |
| `src/omd/__tests__/` | tests; `supplychain.test.ts` covers the flows in §4 |

### Rules for agents changing this repo

1. Put business rules in `.omd` (in `seedData.ts` for the demo modules), not in React. The screens only call the engine.
2. Enforce permissions and stock rules in `branchManager.ts`. A hidden button is not a control.
3. Stock moves only through triggers (`record_created` for material issue, `state_changed` for everything else). The engine records which triggers posted for each record in `_posted_triggers`, and uses it to re-post edits, reverse deletes and freeze match keys. Put a constraint scoped with `on:` in front of any trigger that removes stock.
4. After changing demo modules or records, raise `SEED_VERSION`, run `npm test`, `npx tsc --noEmit` and `npm run omd -- check` on exported modules, and click the flow in the browser.
5. Keep `serializeOmd` lossless. `roundtrip.test.ts` fails if a GUI save would drop anything.
