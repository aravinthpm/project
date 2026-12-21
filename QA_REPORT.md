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
