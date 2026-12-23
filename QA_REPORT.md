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
- `bulkImportRecords` (Excel import) does not check `can_create` yet. *(Fixed in the QA pass below.)*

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
9. **Excel import** doesn't go through the workflow. It now checks `can_create` (fixed in the QA pass below). Bypassing the workflow is useful for migrating history, but import should probably be admin-only.
10. **Partial payments.** "Partial" exists as a status but there is no amount-received field, so receivables can't be aged correctly.

---

# QA pass: bugs, redundancy, speed of use, light/dark mode

- **Branch:** `qa-efficiency-theme`, on top of `supply-chain-review` (PR #4)
- **Date:** 2026-12-22
- **Method:**
  - Read the engine and every screen.
  - Screenshot tour of every page for all 7 demo users, in light and dark mode, with console capture.
  - Scripted browser runs of each fixed flow.
  - New engine tests, each checked to fail on the old code.

## Verdict

The supply-chain pass made the normal flows honest. This pass went after the *correction* paths: edit, clone, delete and approve. That is where a real plant's stock goes wrong, and four of them could still move stock in ways nobody could see. Those are now fixed in the engine.

The screens were also slower to work with than they needed to be:

- On module pages the records table started about 1,000 px down, below a full-screen entry form.
- Row actions sat off-screen at the right of wide tables.
- The Command Center repeated half of the sidebar and the Control Tower.

All three are fixed, and the app has a light/dark toggle.

## Bugs fixed (most severe first)

| # | Bug | Fix |
|---|---|---|
| 1 | **Delete left stock and machines wrong.** Deleting a running batch kept its raw material deducted and its machine Busy for good, and deleting a dispatched order didn't return its pieces. The engine also didn't check `can_delete` (only the button was hidden), and one click deleted with no confirmation. | Delete now checks `can_delete`, asks for confirmation, and **reverses everything the record posted**: material returns, the machine is freed, and shipped pieces go back to stock. |
| 2 | **Correcting the material on a running batch didn't move stock.** Changing 20 kg to 25 kg, or adding a second material, left raw stock at the old figure. | The old lines are put back and the new lines are issued. |
| 3 | **A posted record could be re-pointed.** Moving a running batch to another machine left the first machine Busy and the new one free. Changing the FG of a completed batch sent later corrections to the wrong product. | A field that a posted trigger matched on is frozen, and the error says what to do instead (delete and re-enter). |
| 4 | **Change approvals had no checker.** The engine let any role approve (the UI hid the button but didn't enforce it), a requester could approve their own change, and approvals skipped constraints, so an approved recount could exceed what the material can make. | Approvals need an `approver_roles` role and a second person (maker-checker). They also run the `update` constraints, and `output_within_material` now also runs on update. |
| 5 | **Clone copied what it shouldn't.** Cloning a paid invoice created a new invoice already marked Paid, and a clone carried the source's postings and timestamps. | A clone copies only what a person types. Payment status resets, and the engine starts every new record with its own posting list. |
| 6 | **Switching modules quickly could show one module's rows under another's columns.** A slow load could also overwrite the module you'd switched to, and every switch logged a React duplicate-key warning. | Rows are tagged with their module, and late results are dropped. 0 warnings now. |
| 7 | **The Notebook Register could half-log a shift.** Stock was checked line by line as each batch saved, so a shortage on line 3 left lines 1–2 saved behind a generic error, inviting a double entry. | It now checks **total kg per material across the whole register** before saving anything. If the engine still refuses a line, the message lists exactly what was logged and leaves only the unlogged lines in the box. |
| 8 | **Failures looked like successes.** "Could not mark X as Paid" appeared in the green success banner, a failed workflow action used a blocking browser alert, and a failed approval showed nothing at all. | One red error banner, announced to screen readers (`role="alert"`). |
| 9 | **Excel import ignored `can_create`.** | Enforced. The import screen shows the refusal. |
| 10 | **The activity feed carried over between users.** After a user switch in the same tab, the DB Inspector showed the previous user's record IDs and changed values, including the other tenant's. | The feed is cleared on every user switch. The .omd Studio and DB Inspector tabs are admin-only. |
| 11 | **Alt+1…9 field shortcuts did nothing on a Mac** (Alt+digit types a symbol there). | Keys are matched by position, so they work on every keyboard. |
| 12 | **Std material 0.025 kg/pc showed as 0.03.** | Shown to 3 decimals. |
| 13 | **Control Tower zone 1 hid the PO "Receive & Restock" button** inside a 460 px scroll box, with empty space below it. | The box can now grow to 720 px. |
| 14 | A `state_changed` trigger would post again if a record re-entered a state. None of the demo flows do this; a new module could. | A posting happens once per record. |

## Redundancy removed

- **Command Center:** removed the hero buttons that repeated the sidebar (Control Tower, Visual DB Flow, Excel-to-.omd), the vendor scorecard and comment feed (both also on the Control Tower, next to the handoffs they belong to), and the 9-card "Operational Ledgers" grid that repeated the sidebar list. It is now alerts, KPIs and approvals. About 280 lines came out of `Dashboard.tsx`.
- **Module header:** there were two copies of the Workspace / .omd Studio / DB Inspector switcher, one for each screen size. Now there is one, shown only to admins.
- **Sidebar:** six copy-pasted nav buttons became one `NavItem`, and each module is parsed once per render instead of twice.
- **App:** five copies of the "open a module" logic became one `openModule`. This also fixes a table filter that stuck around when you jumped in from the Command Center.
- **Control Tower:** the "Task Breakdown (0)" panel is hidden when no steps are set up.
- **Wording:** "Frictionless Direct Data Entry (Zero-Confusion Guided Mode)" is now "Start a Batch", and "Stored Records" is now "Records". The save banner says "Saved BTH-2026-0005" instead of naming the database branch.

## Faster to work with

- **Records first:** on Daily Batch Log the table now starts at 390 px instead of about 1,100 px.
  - The entry form starts folded. Click its header or press **Alt+N** to open it.
  - The open/folded choice is remembered.
  - Edit and Clone open it automatically.
- **Sort by any column:** click a header (ascending, descending, back to default).
- **Row actions pinned to the right edge,** so Receive, Dispatch and Complete are always on screen.
- **Workflow prompts name the action and the record,** e.g. "Receive & Restock PO-2026-0002: Received Qty (kg)", instead of a bare field label.

## Light and dark mode

- A sun/moon button in the top bar switches between light and dark.
- The first visit follows the system setting; after that the choice is saved.
- A tiny script in `index.html` applies the theme before first paint, so dark mode never flashes white.
- **How it works:** `src/index.css` remaps the colour palette under `.dark`. Slate is inverted, pale tints become dark tints, and deep text shades become light ones. No component needed new classes.
- Panels designed dark in both themes (sidebar, shop-floor map, code editor, ID chips) carry a `keep-dark` class that keeps their original look.
- **For new screens:** write the usual light-theme classes. Add `keep-dark` only to a panel that should stay dark in both modes.

## Verification

- **Unit tests:** 55 → **60**. The new tests cover:
  - re-posting edited material lines
  - the frozen machine
  - delete permission and reversal for a batch and an order
  - an empty posting list on a copied draft
  - maker-checker
  - the import permission
  - deleting a seeded invoiced order (seed records now note what they already posted)

  The ledger tests fail on the previous engine.
- `npx tsc --noEmit` is clean, and `npm run build` passes (chunk-size warning only).
- **Browser, new checks:** 18/18 for this pass and 2/2 for the register-wide stock check:
  - theme persistence
  - rapid module switching
  - folded form and Alt+N
  - sorting
  - pinned actions
  - delete returning 45 kg of RM-004 and freeing CG-02
  - the red error banner
  - the Notebook Register stock check
- **Browser, earlier suites:** still pass. Login 21/21, flow verification 29/29, supply chain 7/7, and the Control Tower renders for all 7 users.
- **Screenshot tour:** every page for all 7 users, in both light and dark mode: **0 console errors or warnings**.

## Still open

The ten items in "Still open" above stand, except that Excel import now checks `can_create`. New from this pass:

1. After a deleted batch, the machine's "last batch" note reads "Completed BTH-…". Stock and status are right; only the note is wrong.
2. A `decrement` that would go below zero still stops at 0 (item 7 above). Re-posting an edit can hit this: raising a running batch's material above what's in stock is clamped instead of refused.
3. In dark mode, the pinned actions cell doesn't take the row's hover tint.
4. `SEED_VERSION` is now 8, so merging re-seeds everyone's local demo data.


---

# Closing the open gaps, then the audit fixes

- **Branch:** `close-open-gaps`, on top of `main` (19946d5, after PRs #4 and #5)
- **Date:** 2026-12-23
- **Method:**
  - Closed the ten "Still open" items and the four QA-pass leftovers above.
  - Then ran a whole-repo audit and a review of this change, and fixed every finding.
  - Each engine fix has a test that fails without it. Each flow was also clicked through in the browser.

## Verdict

The gaps a plant controller would hit first are closed: stock counts, GST, coil-to-customer traceability, stock at vendors, moving-average cost, returns, part payments and the below-zero check. The audit then found three ways the new work could still lose money or data: a double-click that posted stock twice, an app update that wiped the browser, and Tally exports of sales that never happened. Those are fixed too.

## The open gaps, closed

1. **Stock counts.** New *Stock Counts & Adjustments* module for both companies:
   - The book figure comes from the system, never from the form.
   - A reason code is required, and a write-off also needs a note.
   - A second person approves (`not_by_creator`), and only then is the variance posted.
   - Stock figures on the masters are `posted_only`, so they change only through postings.
2. **GST.**
   - HSN code and GST rate are kept on every item.
   - Inside the home state the tax is split into CGST + SGST; across states it is IGST. The place of supply (sales) or the supplier's state (POs) decides.
   - Dispatches above ₹50,000 need an e-way bill.
   - GSTIN and HSN are format-checked.
   - Tally XML carries GST on its own ledgers.
3. **Lot / heat traceability.**
   - A received PO is a coil lot: the heat no. is recorded at receipt, and the mill cert can be added later.
   - Each batch material line records its lot, and a batch can't complete without one.
   - A bulk order ships with its batch.
   - A new **Lot Trace** tab follows any link in the chain to the whole chain.
4. **Goods at vendors.** Pieces sent out from a completed batch leave sellable FG and are held as `at_vendor_pcs`. They come back as they return, and can be forwarded from one vendor to the next.
5. **Moving-average cost.** A receipt re-averages the material's cost/kg before restocking.
6. **Returns and rejections.**
   - Customer Returns (RMA) inspects returned pieces, restocks only the good ones and credits the invoice.
   - At a PO receipt, received and accepted kg are separate, and the rejected kg raise a debit note.
7. **No clamp at 0.** Every posting a save would make is added up per target row first. A save that would take anything below zero is refused before anything is written. This covers create, steps, edits, deletes and approvals.
8. **Locks are enforced.** In a `lock_editing_in` state only `editable_when_locked` fields change, through **Edit notes**.
9. **Excel import is history.**
   - Imported rows keep their states and post nothing.
   - Import never overwrites an existing record.
   - Importing into a module with a workflow or triggers needs an admin.
10. **Part payments.**
    - **Record Payment** adds a line each time money comes in, and refuses more than the balance.
    - Balance due and payment status follow the payments.
    - The dashboard ages receivables in 0–30, 31–60, 61–90 and 90+ day buckets.

QA-pass leftovers:

- A deleted batch's machine now reads "Freed: … was deleted".
- An edit that would clamp at zero is now refused (item 7).
- The pinned actions cell takes the hover tint in dark mode.
- An app update no longer wipes the browser's data (A2 below).

New language: `readonly`, `posted_only`, `pattern`, `editable_when_locked`, `not_by_creator`, text `requires`, `target.<col>` in trigger values, and `compute_when` leaving a field empty. All are in LANG.md. There are 20 modules, four of them new.

## Audit and review fixes

1. **A double-click posted stock twice (A1).**
   - Saves now run one at a time.
   - A workflow step reads the stored status, so the second click is refused and nothing posts twice.
   - Before the fix, two quick Dispatch clicks took FG-003 from 3,400 to 3,200 for a 100-piece order.
2. **An app update wiped the browser (A2).** Raising `SEED_VERSION` used to delete every record. Now the records are kept, a red notice says the demo is out of date, and only **Reset Demo Data** erases.
3. **Tally exported sales that never happened (A3).** Only dispatched or invoiced sales, received POs and inspected returns become vouchers. Draft INV-2026-0003 is no longer booked as a ₹7,552 sale.
4. **CSV formula injection (A4).** Text that starts with `=`, `+`, `-` or `@` gets a leading `'`, so Excel shows it instead of running it. Numbers stay numbers.
5. **The sales import template couldn't be imported (A5).** It had made-up columns (`items`, `order_date`, `payment_terms`). Every module's template now lists its own typed fields. The Tally branch that read the `items` field nobody has is deleted.
6. **IDs said 2026 forever (A6).** The nine hard-coded formats now use `{YYYY}`, and a test guards that no module hard-codes a year again.
7. **Payments weren't protected (R1).**
   - Cloning a paid invoice no longer copies its payment. The clone was saved as Paid with nothing received.
   - A save or step from an older screen can no longer drop a recorded payment.
   - Totals are recomputed from the stored payments.
8. **CGST + SGST didn't add up to the GST (R2).**
   - SGST is now the GST minus the CGST, on sales and POs.
   - Before, 1 pc at ₹6.50 gave halves of ₹0.59 each against ₹1.17 of GST.
   - A sweep of 240 cases per module now checks it.
9. **Returns could exceed the shipment (R3).**
   - The invoice counts the pieces each RMA takes back, and an RMA above what's left is refused.
   - The RMA's quantity is fixed once made. Deleting an RMA gives its count back.
   - Found while fixing this: an admin's RMA for an Outlet-B invoice was stamped Outlet-A, so its credit note never reached the invoice. The RMA's outlet now comes from the invoice.
10. **"Mark Returned" offered 0 pieces (R4).** The prompt starts blank, and an empty answer is refused. Before, Enter wrote every piece at the vendor off as lost.
11. **Lot trace had no test (R5).** The chain logic is now `src/utils/lotTrace.ts`, with a recall test from JSL-H23117 to BTH-2026-0001 and INV-2026-0001.
12. **Duplicate returns example (R6).** `docs/examples/customer_returns.omd` and its test are removed. LANG.md §9 now points at the shipped module.

## Verification

- **Unit tests:** 60 → **95**. The new tests cover:
  - the double-click
  - clone and stale-screen payments
  - the GST sweep
  - the returns cap
  - the outlet taken from the invoice
  - which records reach Tally
  - CSV formulas
  - the template columns
  - ID years
  - lot trace
  - keeping data across a version bump

  With main's engine, 14 of the gap tests fail. Undoing each audit engine fix fails its test: the queue, the stored status, the payments guard and the payments in a step.
- `npx tsc --noEmit` is clean, and `npm run build` passes (chunk-size warning only).
- `npm run omd -- export` then `check`: 20/20 modules compile.
- **Browser, these fixes: 12/12.**
  - an outdated-data notice that keeps records
  - a clone that starts unpaid
  - the new year in new IDs
  - a double-click that dispatches once
  - a Tally export without the draft
  - an RMA that takes Outlet-B from the invoice
  - an RMA cap refusal
  - a blank Mark Returned prompt
  - the template columns
- **Browser, earlier suites:** still pass.
  - gaps 14/14
  - login 21/21
  - flow verification 29/29
  - supply chain 7/7
  - efficiency 18/18
  - notebook 2/2
  - the Control Tower for all 7 users, with 0 console errors

## Second round: the open items, fixed

1. **Expenses in Tally.** They now export as Journal vouchers: the expense head (for example "Electricity Bill A/c") is debited and "Expenses Payable" credited, with the amount and no stock line.
2. **Credit-note GST.** A return now splits its GST the way the sale did: CGST + SGST, or IGST, using the invoice's supply type. The credit note reverses the output tax on its own lines.
3. **Steps from an older screen.** A workflow step now starts from the saved record, not the screen's copy, so it can't put back an old name or note. The vendor stage helper passes its note and channel as values of the step.
4. **Two tabs.** Saves now queue across all of the browser's tabs using Web Locks. Where those are missing (plain http off localhost), each tab still queues on its own.
5. **Reset warnings.** These came from a real leak: screens loading together each opened their own connection to the same branch database, and only the last one was tracked. Each branch now opens one at a time. The warnings are gone, both after a reload and after a reset.

Found and fixed while doing these:

- **Junk Tally vouchers.** Tally was offered for every module, so masters and production logs became empty or junk "Stock Journal" vouchers. Only sales, purchase, return and expense registers offer it now.
- **Wrong Tally company and ledger names.** Exports always named the Apex company, even for the clusters. They now carry the company name from Workspace Settings → Branding. "Fasteners Sales" and "Raw Material Purchases" became the generic "Sales A/c" and "Purchases A/c".
- **Phone layout.** On a phone the sidebar took about three-quarters of the screen. Below tablet width it is now a drawer opened from the header's menu button. Every main screen fits at 390 px with no sideways scrolling.

Verification for this round:

- **Unit tests:** 95 → **100**. The new tests cover:
  - every exported voucher balancing, for both companies
  - the expense journal
  - credit-note GST
  - the module kinds that export
  - a step from an older screen
  - the vendor stage note
  - one database connection when screens load together
  - the double-click, with and without Web Locks

  Undoing each engine change fails its test.
- **Browser, this round: 7/7.**
  - no warnings on reset after a reload
  - two tabs pressing Dispatch together dispatch once
  - no Tally button on Raw Materials, and the hub says why
  - expense journals
  - the Apex and cluster company names
- **Browser, all earlier suites:** still pass. The audit suite now logs 0 warnings, where it logged 11 before.
- **Phone, 390 px:** login, Command Center, Control Tower, Sales, Returns, Stock Counts and Logs all fit, and the drawer closes after each pick.

## Still open

- **Never tried against real Tally.** A real Tally import hasn't been tried. In particular, the sign of the stock line and stock items missing from Tally's masters can only be checked against a real company file.
- **Stock in Tally.** Production isn't sent to Tally as a stock journal. It would need consumption and output lines checked in Tally first.
