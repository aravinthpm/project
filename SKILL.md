---
name: omd-erp
description: Run, operate and extend the .omd operational ERP (Apex Precision Fasteners and the ni-msme artisan clusters). Use when someone needs to run the app, do a supply-chain task in it (raise or receive a PO with incoming QC, log or complete a batch with its coil lot, clear a QC hold, send work to a vendor, dispatch or invoice an order with GST, record a payment, take back a return, count stock, trace a lot, approve a correction), understand an error the system shows, or change a module's fields, rules or workflow.
---

# SKILL.md: using the `.omd` ERP

Built by [Gagan Labs](https://gaganlabs.co.in).

The ERP runs a manufacturing business from purchase to payment: buy raw material, make batches on machines, send work out to vendors, sell finished goods and collect the money. Every screen is a declarative `.omd` module (see [LANG.md](LANG.md)). The engine underneath keeps stock honest: material leaves inventory when it is issued, finished goods arrive when a batch completes, and stock leaves only when an order is dispatched.

## 1. Run it

```bash
npm install
npm run dev            # http://localhost:5173
npm test               # 100 tests: parser, engine, access, tenancy, supply-chain flows
npm run build          # type-check + production bundle in dist/
npm run omd -- check <file.omd>   # compile a module from the terminal (see LANG.md §1)
```

Use the sun/moon button in the top bar to switch between **light and dark mode**. The first visit follows your system setting; after that your choice is remembered.

All data lives in your browser's IndexedDB, one database per branch (`omd_branch_<branch>`). The demo data is seeded on first load. When a newer app raises `SEED_VERSION` in `src/db/seedData.ts`, the records already in the browser are **kept** and a red notice says the demo is out of date; only an admin's **Reset Demo Data** erases them and loads the new demo.

## 2. Sign in

The login screen is a picker of demo accounts. Pick a person and the role comes with them. On a phone, the menu button at the top left opens the sidebar.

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
| Raw Materials | **Cost / kg** | Auto-filled into POs and batch material lines. After that each receipt re-averages it (moving average of what was actually paid). |
| Raw Materials & Finished Goods | **HSN Code, GST Rate %** | Copied onto every PO and invoice. A PO or order for an item without a rate is refused. Demo rates are examples; confirm yours with your CA. |
| Raw Materials | **Supplier State** | Decides CGST+SGST (same state) or IGST on the supplier's bill. |
| Raw Materials & Finished Goods | **Stock** | Typed once when the item is created (opening balance). After that it moves only through receipts, issues, dispatches, returns and **stock counts**; the form locks it. |
| Finished Goods | **Std Material / pc (kg)** | The weight of material one good piece should use: 0.020 kg for an M8×30 bolt, 0.55 kg for a cotton saree. Batches copy it, and scrap % is measured against it. Without it, scrap is blank and nothing goes on QC hold automatically. |
| Finished Goods | **Selling Price / pc** | Auto-filled into sales orders. |
| Machines | code, bay, status | Only *Operational* machines can start a batch. |
| 3rd-Party Vendors | process, phone, turnaround hrs | Due dates for vendor handoffs come from the turnaround. |

## 4. Daily work, step by step

Most of this is done on **2D Control Tower**. Every module also has its own records table and entry form in the sidebar:

- The **records table** comes first. Click a column header to sort (again for descending, a third time for the default). The action buttons stay pinned at the right edge of each row, however wide the table is.
- The **New Entry** form starts folded. Click its header or press **Alt+N** to open it. **Alt+1…9** jumps to a field and **Ctrl+Enter** saves. Your open/folded choice is remembered.

### Buy (Purchase Orders)

1. **New PO**: pick the raw material. Supplier, rate, HSN, GST rate and supplier state fill in from the material master.
2. While it is on the road: **Mark In Transit** or **Flag Delay**. A PO past its ETA shows red on the tower.
3. At the gate, on the tower's PO card (or **Receive & Restock** in the table), enter three things:
   - **Rcvd**: the kg weighed in. A short delivery is fine; more than **10% over** the PO is refused (amend the PO first).
   - **OK**: the kg that passed incoming QC. Only this goes into stock. The rest shows as **Rejected at Receipt** with a **debit note** value to claim from the supplier.
   - **Heat / lot no.** from the coil tag (Apex; optional in clusters). It identifies this delivery as a **coil lot** that batches draw from.
4. The receipt books the supplier's **bill** on the accepted kg: taxable value, CGST+SGST or IGST, and total. It also re-averages the material's cost/kg.
5. Pay the bill with **Record Payment** (part or full) or **Mark Paid** (the whole balance) on the PO, or from the tower's Payments Pending. A received PO is closed: only payments, the **Mill Test Cert No.** (it often comes later) and the rejection reason can still be changed, through **Edit notes**.

### Make (Daily Batch Log / Cluster Production Log)

1. **Start a batch** using one of:
   - **Tap Pad**: tap a ready machine, one or more materials with kg, and the product.
   - **Notebook Register**: one line per batch, e.g. `CH-01 RM-001 40kg RM-002 5kg FG-001` (syntax in LANG.md §7). Every line is checked first, including the **total kg per material across all lines against stock**. If any line is wrong, nothing is logged and the error says which line. If the engine still refuses a line part-way, the message lists the batches already logged and leaves only the unlogged lines in the box, so nothing gets entered twice.
   - The module's **New** form.

   Starting a batch issues the material (stock goes down) and marks the machine **Busy**. On the Tap Pad you can pick each material's **coil lot** right away.
   - **Before a batch can be completed, every material line needs its coil lot** (the received PO / heat no. it came from). Without it, a complaint can't be traced back to the steel. Add it on the batch in Daily Batch Log if it wasn't picked at the start. The lot list only offers deliveries of that line's own material.
2. **Complete**: enter the **good pieces** and press **Complete & Stock FG**.
   - Scrap % = (kg issued − good pcs × std material/pc) ÷ kg issued.
   - Scrap **up to 5%** (10% in clusters): the batch completes, FG stock goes up and the machine is freed. The machine's **run hours** grow by the real time the batch held it.
   - Scrap **above 5%**: the batch goes to **QC_Hold** instead. No stock is added, and the 2-hour QC clock starts.
   - The system refuses a completion with **no product chosen**, or with **more good pieces than the material can physically make**. Recount, or fix the product's standard.
3. **QC hold (Apex)**: the floor cannot release its own held lot. The owner or admin either presses **QC Accept & Stock FG**, entering the pieces that passed (only those go to stock), or **Resume Run** in the Daily Batch Log table to send it back to the floor. In clusters, the cluster lead closes held lots.
4. **Flag QC** puts a running batch on hold by hand.

### Outsource (3rd-Party Works & Handoffs)

1. **Dispatch Next Handoff**: pick the batch, where the pieces come from, the vendor and the quantity. The due time comes from the vendor's turnaround.
   - **From the plant**: pieces of a completed batch **leave FG stock** and are counted as **At Vendors** on the product. They can't be sold while they are out. A sample from a lot still on QC hold doesn't touch FG.
   - **From a vendor**: pick the open leg that holds them (e.g. the coater sending a sample to the lab). No FG change; the first leg's count of pieces "sent on" goes up.
2. **Log Call / WhatsApp Update**: the note is kept on the hop and in the Comment Center. Each stage (received, in process, ready, delayed) is a workflow step.
3. **Mark Returned**: enter the pieces that came back in-house. They return to FG stock; any shortfall shows as **Lost / Rejected at Vendor**. It defaults to what the vendor still holds (sent minus sent on).
4. The vendor table shows turnaround against promise and delayed hops.

### Sell (Outlet & Bulk Sales)

1. **New order** (Draft): pick the FG; price, HSN and GST rate fill in. Set the **Place of Supply** (and the customer's **GSTIN** for B2B). Inside the home state the invoice charges CGST + SGST; across states, IGST. The order cannot be bigger than the stock on hand.
2. Before dispatch:
   - **Bulk orders** need the **batch (lot) shipped**, so a complaint can be traced to the batch and its coil.
   - Consignments over **₹50,000** need the 12-digit **e-way bill no.**
3. **Dispatch & Deduct FG**: stock is checked **again at this moment**, because another order may have shipped since this one was written. Then it is deducted.
4. **Lock Invoice (CA)**: only after dispatch. An undispatched order cannot be invoiced. An invoiced order is closed except for payments.
5. **Record Payment** for each amount received (UPI, bank, cash, cheque). The order shows **Paid**, **Balance Due** and Unpaid / Partial / Paid. Paying more than the balance is refused.

If a dispatched quantity is corrected (15 instead of 20), the difference goes back into stock automatically.

### Returns (Customer Returns / RMA)

1. **New RMA** against a shipped invoice; outlet, customer, item, price and GST fill in. All RMAs on one invoice together can't take back more than was shipped. The quantity is fixed once the RMA is made (only the reason stays editable); delete a wrong RMA and enter it again.
2. **Inspect, Restock & Credit** (owner/admin): enter the pieces that passed. Only those go back to FG stock. The invoice is **credited** for everything returned, so its balance due falls.

### Money

- **Operating Expenses** holds electricity, maintenance, rent and wages, with part payments like invoices.
- The tower's **Payments Pending** zone lists every balance due: customer invoices to collect (from dispatch on) and supplier bills and expenses to pay. **Mark Paid** settles the whole balance.
- The **Command Center** shows **Receivables Ageing** (0–30, 31–60, 61–90 and 90+ days since invoice or dispatch) and **Bills to Pay**.
- **Tally XML** exports carry GST on its own ledgers (Output/Input CGST, SGST, IGST), with the party GSTIN, place of supply and HSN, for GSTR-1 and input credit. Only what has happened is exported: dispatched or invoiced sales, received POs, inspected returns (credit notes that reverse their GST) and expenses (journals against Expenses Payable). Masters and production logs have no Tally export. The vouchers carry the company name from **Workspace Settings → Branding**; make it match the company's name in Tally. CSV exports put a `'` before text that starts with `=`, `+`, `-` or `@`, so Excel shows it instead of running it.

### Count stock (Stock Counts & Adjustments)

1. **New count**: pick a raw material or finished good. The system fills the **book qty** at that moment (you can't type it). Enter the **counted qty** and a **reason** (cycle count, damage, theft/loss, data-entry error, scrap write-off, found stock, opening balance). Damage, loss and scrap need a note.
2. **Approve & Post** (owner/admin, and **not the person who counted**) posts the variance to stock. **Reject (Recount)** closes it without posting. Approved counts can't be edited.
3. If stock moved down meanwhile and the write-off would take it below zero, approval is refused: recount.

### Trace a lot (Change & Asset Logs → Lot Trace)

Type a heat no., PO, batch, invoice or customer. You get the whole chain: the coil lots (supplier, mill cert, rejects), the batches that used them (with outside processes), and the customers they shipped to. Use it for a complaint (customer → batch → coil) or a recall (coil → every customer).

### Corrections and approvals

- A status changes **only through its action buttons**. The status buttons in edit forms are greyed out, so stock can never be skipped by editing.
- Completed batches and invoiced orders are locked. An edit becomes a **change request** in **Change Approvals**, which needs a reason. When the owner approves a corrected quantity, the stock difference is posted. For example, a batch recount from 2,330 to 2,365 adds 35 pieces to FG.
- **Maker-checker**: the person who raised a change request cannot approve it; a second approver must. Approving runs the same checks as an edit (for example, output the material couldn't make is refused).
- **Editing the material issued** on a running batch moves raw stock by the difference: the old lines go back and the new lines are issued.
- Once a record has posted to a machine or product, the field that points there is frozen. A running batch can't be moved to another machine (the first would stay Busy for ever), and a completed batch can't be re-pointed to another FG. Delete and re-enter instead.
- **Delete** (admin only, with a confirmation) **reverses everything the record posted**. Deleting a running batch returns its material and frees its machine; deleting a dispatched order puts its pieces back in stock. A delete that would take stock below zero (a completed batch whose pieces were sold) is refused.
- **No stock goes below zero, ever.** Any save that would take a stock figure negative is refused before anything is written.
- **Excel import** brings history in as it was (states kept, nothing posted to stock, existing records never overwritten). Importing into a module with a workflow or stock postings needs an admin.
- Changes to master (static) fields ask for a reason and keep the old record in **Change & Asset Logs**.

## 5. The Control Tower

| Zone | Shows | Acts |
|---|---|---|
| 1. Raw Materials & POs | stock bars vs reorder level, POs still to arrive | receive (received kg, accepted kg, heat / lot no.) |
| 2. Shop Floor | every machine or loom tile: Ready / Busy / Maintenance, run time | start/finish maintenance, asset history |
| 3. Active Batches & Mistakes | running and held batches | complete, QC accept (owner/admin), flag QC |
| 4. Finished Goods | stock per product, plus pieces out at vendors | dispatch orders |
| 5. Payments Pending | balances to collect (dispatched invoices) and to pay (supplier bills, expenses) | mark paid (whole balance) |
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
| `Record the coil lot (PO / heat no.) on every material line` | A batch can't complete without its lots. | Edit the batch and pick each line's lot. |
| `That coil lot (PO) is a delivery of a different raw material` | Wrong lot on a line. | Pick a lot of that material. |
| `Not enough on RM-003: … Nothing was saved.` | The save would take stock below zero. | Receive stock, issue less, or recount. |
| `… can't be typed over: it changes only through postings` | You edited a stock figure. | Record a stock count instead. |
| `… is Received and locked: … can't be edited` | The record is closed. | Only payments and notes change now; use a change request where the module has one. |
| `You created STC-…; someone else … must Approve & Post` | Maker-checker. | Ask another approver. |
| `Goods worth more than ₹50,000 need an e-way bill` | Dispatch without an e-way bill. | Enter the 12-digit number on the order. |
| `Bulk orders ship with their batch (lot) number` | Bulk order without a batch. | Pick the batch on the order. |
| `"Customer GSTIN" … doesn't look right` | Wrong GSTIN format. | 15 characters, e.g. 27ABCDE1234F1Z5. |
| `More pieces are coming back than are left on this invoice` | Earlier RMAs already took back most of the invoice. | Check the invoice's other RMAs; delete a wrong one first. |
| `Cannot transition from "Dispatched" via …` | Someone, or a second click, already ran this step. | Nothing was posted twice; refresh the screen. |
| `… has ₹X outstanding; ₹Y is more than that` | Overpayment. | Pay at most the balance. |
| `Only an admin can import into …` | Import would skip the workflow. | Ask an admin. |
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
- **A new process**: start from the closest demo module (`npm run omd -- export ./modules` writes all 20 out). LANG.md §9 walks through Customer Returns as an example.

### Code map

| Path | What |
|---|---|
| `src/omd/parser.ts` | `.omd` tokenizer and parser to `OmdConfig` |
| `src/omd/evaluator.ts` | expression language, formulas, KPIs, SLA |
| `src/omd/serializer.ts` | `OmdConfig` back to `.omd` (used by every GUI builder) |
| `src/db/branchManager.ts` | the engine: create, update, transition, constraints, triggers, tenancy, governance |
| `src/db/seedData.ts` | the 20 demo modules (as `.omd` strings) and demo records; `SEED_VERSION` |
| `src/components/ControlTower.tsx` | the 2D tower |
| `src/utils/quickCapture.ts` | quick-capture line syntax |
| `scripts/omd.ts` | terminal CLI |
| `src/components/LotTrace.tsx` | coil → batch → customer trace |
| `src/utils/tallyExport.ts` | Tally XML with GST ledgers |
| `src/omd/__tests__/` | tests; `supplychain.test.ts` and `gaps.test.ts` cover the flows in §4 |

### Rules for agents changing this repo

1. Put business rules in `.omd` (in `seedData.ts` for the demo modules), not in React. The screens only call the engine.
2. Enforce permissions and stock rules in `branchManager.ts`. A hidden button is not a control.
3. Stock moves only through triggers (`record_created` for material issue, `state_changed` for everything else). The engine records which triggers posted for each record in `_posted_triggers`, and uses it to re-post edits, reverse deletes and freeze match keys. Put a constraint scoped with `on:` in front of any trigger that removes stock.
4. After changing demo modules or records, raise `SEED_VERSION` (browsers that already hold data keep it and are told to reset), run `npm test`, `npx tsc --noEmit` and `npm run omd -- check` on exported modules, and click the flow in the browser.
5. Keep `serializeOmd` lossless. `roundtrip.test.ts` fails if a GUI save would drop anything.
6. Stock on hand is `posted_only`; values copied from a master (tax rate, book qty, std weight) are `readonly`. Don't add a screen that writes them directly: post through a trigger (a stock count, a receipt) so the engine's below-zero check and the posting history apply.
