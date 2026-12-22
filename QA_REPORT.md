# QA Report: Login & 2D Control Tower

- **Build tested:** `main` @ `464fdd2` (vendor routes, Admin controls, Comment Center)
- **Date:** 2026-12-21
- **Method:** `npm test`, `npm run build`, and scripted end-to-end runs in headless Chrome (Playwright) against `npm run dev`, one fresh browser profile per run. Every failure below was reproduced in the browser and traced to the code.

## Summary

| Area | Result |
|---|---|
| Unit tests | 22/22 pass |
| Build (`tsc && vite build`) | Pass (bundle 1.2 MB, chunk-size warning only) |
| Login | 19/19 checks pass, no bugs found |
| Control Tower | 5 bugs: 2 high, 3 medium, plus 13 more found during the fix pass. **All fixed in this PR** (see "Fixes") |

## Login: all checks pass

- All 7 demo accounts (Apex ×4, ni-msme ×3) sign in with no console errors and get the correct role-filtered sidebar.
- The session survives a reload (`sessionStorage`), sign-out survives a reload, and an unknown stored user id falls back to the login screen.
- A cross-company switch (Apex admin → Mothkur lead), including a rapid A→B→A→B switch, never shows the other company's modules.
- Login cards are reachable by keyboard.
- Only console noise: a 404 for `/favicon.ico` (there is no favicon).

## Control Tower bugs

### 1. HIGH: Outlet B manager sees Plant A's factory and can start batches on it
**Steps:** Sign in as Priya Deshmukh (`outlet_manager`, OUTLET-B), open 2D Control Tower, tap `RM-001`, then **Start Batch on CH-01**.
**Expected:** The factory zones are hidden ("Factory modules hidden" on her login card), and the write is refused.
**Actual:** She sees machines CH-01/TR-04/CG-02/HT-01, raw materials and PO-2026-0001. The batch is created, stamped `outlet_id: OUTLET-B`, on a Plant A machine, and it deducts Plant A's RM-001 stock.
**Cause:** `findCfg` in `src/components/ControlTower.tsx` (line ~215) does not filter modules by `config.access.screen_view`, unlike Sidebar, Dashboard, VisualDbFlow and ImportExportHub. `branchManager.createRecordWithAutomation` has no role check either, so UI hiding is the only guard.
**Suggested fix:** In `findCfg`, return `{}` when `!parsed.config.access.screen_view.includes(currentUser.role)`. Separately, consider a role check on create in `branchManager`.

### 2. HIGH: Comments cross the cluster tenant wall
**Steps:** Sign in as Narasimha Chary (Pembarthy lead) and open 2D Control Tower → Comment & Vendor Check-in Center.
**Actual:** The Mothkur comment `CLB-2026-0001` ("Mothkur Shed A (LOOM-01)… Zari border loom") is visible.
**Cause:** `branchManager.getComments(companyId)` (`src/db/branchManager.ts` line ~302) filters only by company. `OperationalComment` has no tenant field.
**Suggested fix:** Store the tenant on each comment and filter it the same way as `getAssetLogs`.

### 3. MEDIUM: Saving Workspace Settings un-hides Control Tower zones
**Steps:** As admin, Customize zones → hide "5. Payments". Open any workspace gear (sidebar) → **Save Changes**. Return to the Control Tower.
**Actual:** Payments is visible again.
**Cause:** `onSaveWorkspace` in `src/App.tsx` (line ~967) spreads `dashboardLayout`, which was loaded at login, so it overwrites `hiddenTowerZones` / `towerZoneOrder` written since.
**Suggested fix:** Always `await branchManager.getDashboardLayout(...)` there instead of using the cached state.

### 4. MEDIUM: Any role can change the company-wide tower layout
**Steps:** As Ramesh Nair (`floor_supervisor`), hide "1. Raw Materials & POs". Sign in as admin.
**Actual:** The admin's tower also has Raw Materials hidden.
**Cause:** "Customize zones" is shown to every role, and `persistTowerLayout` saves one layout per company.
**Decision needed:** Restrict it to `canConfigureSystem`, or store the layout per user.

### 5. MEDIUM: Garbled characters (mojibake) in seed data
`src/db/seedData.ts` has 40 lines with `â‚¹` (should be `₹`), `â†’` (`→`) and `â€”` (`—`). They are visible in the Command Center (`60,500 â‚¹`), the Control Tower vendor hops and comments, and the Purchase Orders column headers. They were introduced in `464fdd2`; the file was clean at `5150bde`. The file was likely re-saved in a non-UTF-8 encoding.

## Minor issues

- Machines carry no `outlet_id`, so the admin scope switcher shows all 4 machines under "Plant A" and under "Outlet B".
- The Notebook Register accepts a batch on CH-01 while it is on QC hold; the tap pad only offers `Operational` machines.
- Unparseable notebook text is rejected correctly (nothing is saved), but the user sees "Add at least one raw material." rather than the more helpful "Could not parse notebook lines…" message.

## Verified working

- Tap pad: Start is disabled with no material; a batch is created, appears in zone 3, and deducts stock.
- Notebook Register: two valid lines create two batches.
- Zone hide/reorder persists across reload, and hiding every zone still leaves them restorable.
- The admin Plant/Cluster scope switcher filters batches and invoices.
- **Mark Paid** records the payment.

## Not covered

Vendor handoff actions (Log Call, Mark Returned, Dispatch Next Handoff), Excel/Tally import and export, Change Approvals, and mobile viewports. Only the cluster admin's Control Tower was spot-checked.

## Fixes (this PR)

Verified after the fixes: `npm test` 28/28 (6 new tests in `access.test.ts`), `npm run build` passes, and a 29-check browser run passes along with the original 19 login checks. There are zero console errors across all 7 accounts.

### Issues 1 to 5 above

| # | Fix |
|---|---|
| 1 | The Control Tower shows a zone only if the role can view one of its modules (`access.screen_view`, same rule as the Sidebar). Each action is gated by `can_create`, `can_edit` or the transition's `allowed_roles` plus its `from` state. Raw materials still feed the tap pad as a lookup, so the floor supervisor can start batches without seeing the stock screen. **The data layer also enforces it:** `createRecordWithAutomation` checks `can_create` and `updateRecordWithAutomation` (and so Mark Paid and vendor updates) checks `can_edit`. |
| 2 | `OperationalComment.tenantId` is new. `getComments(companyId, user)` applies the same wall as asset logs. New comments are stamped with the tenant of the batch or handoff they're about, seed comments are tagged, and the admin scope switcher also filters comments. |
| 3 | `onSaveWorkspace` re-reads the stored layout instead of reusing the copy loaded at login. |
| 4 | "Customize zones" and "Edit Command Center" are admin-only (`canConfigureSystem`), because both layouts are company-wide. |
| 5 | All 40 garbled characters in `seedData.ts` are repaired. `SEED_VERSION` is bumped from 5 to 6 so existing browsers reseed; this resets their local demo data, the same as **Reset Demo Data**. |

### Further bugs found and fixed

6. **Mark Paid ignored `can_edit`.** The floor supervisor could mark the Plant A electricity bill and PO payments as paid from the Control Tower, and DataTable's Mark Paid had the same gap. App's Mark Paid handler also had no error handling.
7. **The Notebook Register could write the wrong data:**
   - It accepted another tenant's machine code (the Mothkur lead could log a batch on `PMB-01`, stamped as Mothkur).
   - It silently dropped lines it couldn't read, and accepted machines in maintenance and the same machine twice.
   - It wrote some lines before failing on others.

   Now every line is checked first, nothing is written unless all lines pass, and the error names the bad line (e.g. `Line 2: TR-04 already used on line 1`).
8. **The tap pad kept stale picks:** after a scope switch, or after the selected machine went busy, it still offered the old machine, materials and product.
9. **Vendor check-in recorded a returned qty of 0 as the full qty sent.** Returned qty is now checked to be a whole number from 0 to the qty sent. "Save Update" and "Mark Returned" could also be double-submitted.
10. **Dispatch Next Handoff:** an empty qty silently became 500, and the hop's outlet came from the scope filter (always `OUTLET-A` under "All Plants") instead of from the batch.
11. **Comments posted on cluster batches were filed under `daily_batch_log`** instead of `cl_batch_log`.
12. **The task breakdown listed steps for modules the user can't open,** so "Enter Piece" bounced them back to the Command Center.
13. **The grid left a gap** when the shop floor was hidden (5 + 5 of 12 columns); now it's 6 + 6.
14. **An empty output column was still drawn** when zones 3 to 5 were all hidden.
15. **The sales payment button said "Paid",** which reads like a status badge; it now says "Mark Paid" like the others.
16. **A missing favicon caused a 404** in the console on every load.

### Left as is (by design)

- Apex machines have no `@tenancy`, so they count as shared, and the scope switcher shows them under every plant. Add `@tenancy` to the machines module if they should be per-plant.
- `bulkImportRecords` (Excel import) does not check `can_create` yet.

---

# Supply-chain review: the ERP as a plant would use it

The second pass walked the full cycle (buy → receive → issue → make → QC → outsource → sell → dispatch → invoice → collect) as a floor supervisor and a plant controller would, asking "would the stock figures still be true at month-end?"

## Verdict

**Before this pass:** a solid, well-built demo whose screens looked right, but where the stock ledger could drift from the physical stock in about ten everyday ways. **After this pass:** the core material flow is sound and the integrity rules sit in the engine, so neither the UI nor a mis-click can bypass them. It is ready for a pilot on one plant. It is not yet ready to be the statutory book of record; see the gaps below (GST, lot traceability, stock counts).

| Area | Before | After | What it now does |
|---|---|---|---|
| Goods receipt | ✗ | ✓ | Books the weighed-in kg, refuses more than 10% over the PO, has an In-Transit step |
| Material issue | ✓ | ✓ | Already blocked overdraw and busy machines; multi-material lines |
| Yield / scrap | ✗ | ✓ | Measured against a per-product standard (kg per piece), with impossible output refused |
| QC hold | ✗ | ✓ | The floor cannot release its own held lot; the owner accepts only the pieces that passed |
| Finished-goods credit | ~ | ✓ | Cannot complete without a product; approved recounts post the difference |
| Dispatch | ✗ | ✓ | Stock re-checked at the moment of dispatch |
| Invoicing | ✗ | ✓ | Only after dispatch |
| Status integrity | ✗ | ✓ | Statuses move only through workflow actions, so stock can't be skipped by editing |
| Machine hours | ✗ | ✓ | Real hours per batch, not a flat 2.5 h at start |
| Reorder alerts | ~ | ✓ | Use each material's own reorder level |
| Vendor job work | ✓ | ✓ | Qty sent cannot exceed what the batch made |
| Tenancy / access | ✓ | ✓ | (fixed in the first pass) |

## Fixed in this pass

1. **A plain edit could change any status, skipping every stock trigger.** Clicking "Received" on a PO's edit form added no stock. "Dispatched" on a sales order deducted no finished goods. "Completed" on a batch credited nothing and left the machine Busy for good. A new record could also be created straight into a later state. The engine now refuses status changes outside workflow actions and always starts new records in the initial state, and the form greys the status buttons out.
2. **POs restocked the ordered quantity, not the received quantity.** Short and over deliveries were invisible. Receipt now asks for the weighed-in kg (Control Tower box, or a prompt from the table), restocks that, and refuses more than 10% over the PO.
3. **Scrap % assumed 100 pieces per kg for every fastener and 5 per kg for every saree and brass bowl.** An M8×30 SS bolt is about 20 g (50/kg) and a brass urli is about 2.4 kg each, so the old formula reported nonsense, and the QC-hold rule fired on the wrong batches. Finished goods now carry **Std Material / pc (kg)**, batches copy it, and scrap = (kg issued − good pcs × std) ÷ kg issued. The seed batches were recalculated to match (BTH-0001: 50 kg → 2,440 pcs, 2.4% scrap).
4. **Good output above what the material can physically make was accepted.** That's the classic way to inflate yield. It is now refused at completion.
5. **A batch could be completed with no product**, so its output went nowhere. Completion now requires the FG.
6. **The floor supervisor could complete a lot that was on QC hold**, which is self-certifying their own quality. A new **QC Accept & Stock FG** step (owner/admin) closes held lots and takes the accepted count, so only good pieces reach stock.
7. **Finished goods were checked only when the order was written, not when it shipped.** Two orders could each pass, then both dispatch and oversell. Stock is now re-checked at dispatch.
8. **Orders could be invoiced straight from Draft**, raising revenue on goods that never left and never came off stock. Invoicing now requires dispatch.
9. **Constraints ran on every edit**, causing two bugs:
   - An admin could not edit a running batch, because it was blocked by its *own* machine lock.
   - **Mark Paid on a dispatched order failed with "Insufficient stock"** once later orders had drawn the stock down.

   The language gained `on:` so each rule runs only at the moment it makes sense (see LANG.md).
10. **Approved recounts did not reach stock.** Approving "2,330 → 2,365 pcs" changed the batch but not finished goods; correcting a dispatched quantity did the same. Each record now remembers which stock postings it made, and corrections post the difference.
11. **Machine run hours were a flat +2.5 h when a batch started.** They are now the real hours the batch held the machine, booked at completion.
12. **Low-stock status ignored each material's reorder level** (hard-coded 150 kg; 40 kg in clusters). Clusters also had no Out_of_Stock rule and no reorder field.
13. **Auto-fill only ran in the form.** Batches started from the tap pad or the notebook never got the supplier, rate or standard weight. The engine now fills them on save.
14. **Seed data contradicted itself.**
    - Running batches already had output counts.
    - A held brass lot had 3,600 pcs sent to a zinc coater; brass isn't zinc-plated, and the lot only made 1,720. It is now a 40-piece sample sent to the testing lab.
15. **The Clusters PO module had no "Flag Delay" step,** although its seed data had delayed POs.
16. **The FG "Stock Value" was at selling price** with nothing saying so. It is now labelled "@ Sale Price", since inventory is normally valued at cost.

**Added:**

- `SKILL.md` (how to run and operate the ERP)
- `LANG.md` (the `.omd` language reference)
- `docs/examples/customer_returns.omd`
- a terminal CLI (`npm run omd -- check|fmt|export|capture`)

**Tests:** 38 → 55.

- `supplychain.test.ts` (11 tests) covers every fix above against the real engine; all 10 of its flow tests fail on the old code.
- `roundtrip.test.ts` proves that every GUI save (serialize → parse) loses nothing.
- In the browser: receive 380 of 400 kg, QC accept by the owner (FG +1,720), over-receipt refused, status buttons locked. 0 console errors.

## Still open (ranked by what bites first in a real plant)

1. **No stock count / adjustment with reason codes.** Admins can type a new stock figure straight into Raw Materials or FG with no reason and no audit row. A cycle-count module (counted vs book, reason, approver) is the next thing a plant controller asks for.
2. **No GST.** There are no HSN codes, tax rates, CGST/SGST/IGST split or e-way bill reference on sales and POs. The Tally XML carries amounts only.
3. **No lot / heat-number traceability.** A batch doesn't record the supplier lot or mill test certificate of the rod it consumed, so a field failure cannot be traced back to a coil.
4. **Goods at a vendor still count as sellable FG.** A batch completes, its FG is credited, and its pieces then go out for zinc coating while still showing as available stock. Either complete the batch after the last outside process, or hold "at vendor" stock separately.
5. **Material cost is the master rate, not the moving average.** Receiving a PO at a new rate doesn't update cost / kg, so batch costing drifts from what was paid.
6. **No customer returns or supplier rejections.** The worked example in LANG.md §9 is a ready starting point for returns.
7. **`decrement` triggers stop at 0** instead of failing. Every stock-out path now has a constraint in front of it, but a future module without one would hide an oversell.
8. **`lock_editing_in` only bites with `@governance`.** Received POs and other locked records without governance can still be edited (payments need this). A per-field lock would be cleaner.
9. **Excel import** neither checks `can_create` nor goes through the workflow. That's useful for migrating history, but it should be admin-only.
10. **Partial payments.** "Partial" exists as a status but there is no amount-received field, so receivables can't be aged correctly.
