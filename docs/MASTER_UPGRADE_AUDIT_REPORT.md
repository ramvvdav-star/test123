# Royal International School ERP — Master Upgrade & Audit Report

**Institution:** Royal International School, Kotla Vihar Phase II, Baprola, New Delhi – 110043 (CBSE Affiliation `2730806`, Delhi DOE `1617241`)  
**Foundation:** Original `nakshit4-coder/school-erp-` frontend design preserved verbatim (`#0F294A`, `#F7F6F1`, `#D4AD60`, `#B68F43`, `Playfair Display` + `Manrope` + `IBM Plex Mono`).  
**AI Features:** None. Zero LLM calls, chatbots, or AI analysis panels are included.

---

## 1. Repository Comparison Checklist

| Source | Status in Workspace | Notes |
| --- | --- | --- |
| **OLD Repository (`nakshit4-coder/school-erp-`)** | Restored verbatim as primary foundation | All 9 role portals, public CMS, Tailwind theme, typography, sidebars, rounded-2xl cards, tables, modals, and Framer Motion animations preserved unchanged. |
| **NEW Repository** | **Not provided as a separate GitHub URL in the retained session** | The only secondary codebase present in the workspace is the standalone Express/server hardening layer (`server.ts`, `src/shared/{rbac,types}.ts`, `src/server/{analytics,auth,ledger,provisioning,rfid,store,timetable}.ts`, `tests/erp-hardening.test.ts`). Its RBAC, provisioning, RFID idempotency/cooldown, ledger, timetable, early-warning analytics, and formula-safe export rules have been integrated/aligned into the primary codebase. |

---

## 2. Files Added & Modified in This Master Upgrade

### New Files
- `src/components/accounting/CashbookTab.tsx` — Running-balance Cashbook Ledger (opening/inflows/outflows/closing across Cash, UPI, Cheque, Bank Transfer, Online Gateway), day-end physical cash verification lock, CSV & Excel `.xls` export.
- `src/services/ptmComplaintsEngine.ts` — Pure domain helpers and RBAC/scoping validation for PTM bookings, parent complaints/grievances, and maker-checker RFID attendance correction requests.
- `src/components/erp/PtmAndComplaintsModule.tsx` — PTM slot booking & parent grievance resolution UI following the original design language (dual-mode: live Supabase tables when configured, honest `localStorage` fallback in Demo Mode).
- `supabase/migrations/20261228_master_upgrade_ptm_complaints_cashbook_rls.sql` — Idempotent migration creating `ptm_bookings`, `parent_complaints`, immutable `cashbook_closings`, maker-checker `rfid_correction_requests`, active-account RLS helpers, composite indexes, and tightened RLS on `payment_submissions` and `offline_payments`.
- `tests/master-upgrade.test.ts` — Automated tests for cashbook ledger math, formula-injection neutralization, PTM/complaint parent-child isolation, accountant complaint scoping, and RFID maker-checker enforcement.
- `docs/MASTER_UPGRADE_AUDIT_REPORT.md` — This report.

### Modified Files
- `src/services/accountingEngine.ts` — Added `CashbookEntry`, `CashbookClosingRecord`, `sanitizeSpreadsheetFormula`, and `computeCashbookLedger`.
- `src/services/repository.ts` — Neutralized spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) in `exportCsvReport` and `escapeHtmlCell`; fixed live Supabase query from nonexistent `rfid_events` to `rfid_attendance_events`.
- `src/components/accounting/AccountingWorkspace.tsx` — Mounted `'cashbook'` (`Cashbook & Day-End`) sub-tab.
- `src/pages/portals/AccountantPortalPage.tsx` — Exposed `'cashbook'` (`Cashbook & Day-End`) directly in the Accountant sidebar.
- `src/pages/portals/ParentPortalPage.tsx` — Mounted `PtmAndComplaintsModule` (`ptm_complaints` tab) strictly scoped to linked children; prevented production-mode fallback to unrelated students when a parent has zero linked records.
- `src/pages/portals/TeacherPortalPage.tsx` — Mounted `PtmAndComplaintsModule` (`ptm` tab) scoped to assigned teacher/sections.
- `src/pages/portals/PrincipalPortalPage.tsx` — Mounted `PtmAndComplaintsModule` (`ptm_complaints` tab).
- `src/pages/portals/AdminPortalPage.tsx` — Mounted `PtmAndComplaintsModule` (`ptm_complaints` tab).
- `src/pages/portals/SuperAdminPortalPage.tsx` — Mounted `PtmAndComplaintsModule` (`ptm_complaints` tab).
- `src/components/erp/RfidManagementModule.tsx` — Added `Correction Requests` sub-tab with manual RFID attendance correction submission and maker-checker review (blocks self-approval and non-approver roles; updates attendance on approval).
- `src/components/erp/NotificationManagerModule.tsx` — Added color-coded truthful delivery status badges (`awaiting_config`, `simulated`, `queued`, `delivered`, `sent`, `failed`, `retrying`) and labeled SMS clearly as `SMS (awaiting_config)`.
- `package.json` — Added `tests/master-upgrade.test.ts` to the `test` script.
- `README.md` — Added migration `20261228` and referenced `docs/MASTER_UPGRADE_AUDIT_REPORT.md`.

---

## 3. Feature Status Classification (Honest Matrix)

| Capability | Status | Notes |
| --- | --- | --- |
| Original OLD UI / design identity preserved | **Completed** | Exact palette, fonts, sidebars, cards, tables, modals, and animations kept intact. |
| Cashbook Ledger, running balance & formula-safe CSV/Excel exports | **Completed** | Verified by unit tests, `tsc`, and Vite build. Day-end lock persists to `cashbook_closings` in Supabase mode or `localStorage` in Demo Mode. |
| PTM Booking & Parent Complaints / Grievances | **Completed** | Wired into Parent, Teacher (PTM only), Principal, Admin, and Super Admin portals with strict parent-child isolation and SQL RLS. |
| Manual RFID Attendance Correction + Maker-Checker Approval | **Completed** | Wired into `RfidManagementModule.tsx` and enforced by both TypeScript policy and SQL `CHECK` constraint + RLS. |
| Production schema fixes (`rfid_attendance_events`, active-account checks, CORS allowlists) | **Completed** | Fixed in `repository.ts`, Edge Functions, and migrations `20261227`–`20261228`. |
| Academic Early Warning Queue (rule-based, zero AI) | **Completed** | Mounted in Principal Portal overview. |
| Notification delivery UI truthful status badges | **Completed** | Distinguishes in-app `Delivered`, Demo `Simulated`, and external `awaiting_config` / `queued`. |
| Live Supabase PostgreSQL + Edge Functions deployment | **Awaiting Configuration** | Requires target Supabase project URL, anon key, server secrets, and executing migrations `20261213`–`20261228`. |
| External SMS / WhatsApp / Email / Push dispatch | **Awaiting Configuration** | Server-side provider keys required; Edge Functions return truthful `awaiting_config` HTTP 503 when unset. |
| Google Sheets automatic attendance export | **Awaiting Configuration** | Requires service account credentials in Supabase Edge Function secrets. |
| Physical ESP32 + PN532 RFID gate reader validation | **Blocked (Hardware Required)** | Requires on-campus gate readers provisioned with per-device HMAC-SHA256 secrets and real MIFARE cards. |
| Live 300–500 concurrent user load test & browser screenshots | **Partially Completed / Not Executed in Container** | Existing `loadtest/` scripts are present, but live staging load testing and headless browser visual screenshot verification were not executed in this shell. |

---

## 4. Actual Executed Verification Results

All commands executed against the current workspace on **2026-12-26**:

| Check | Command | Result |
| --- | --- | --- |
| RBAC & payment integrity suite | `tsx tests/rbac_and_payment_integrity.test.ts` | **28 / 28 passed** |
| Server hardening & RFID suite | `tsx --test tests/erp-hardening.test.ts` | **9 / 9 passed** |
| Master upgrade suite (Cashbook, CSV formula safety, PTM/complaints scoping, RFID maker-checker) | `tsx --test tests/master-upgrade.test.ts` | **5 / 5 passed** |
| TypeScript typecheck | `npm run lint` (`tsc --noEmit`) | **Passed (0 errors)** |
| Production bundle build | `npm run build` (`vite build`) | **Build succeeded** |

**Total Automated Tests Executed & Passed:** **42 / 42**

---

## 5. Required External Credentials & Deployment Steps

1. **Supabase SQL Migrations** — Run in order in Supabase SQL Editor:
   `schema.sql` → `20261213` → `20261217` → `20261218` → `20261219` (skip lines 644–645 if `rfid_events` is absent) → `20261221` → `20261225` → `20261226` → `20261227` → `20261228`.
2. **Supabase Storage Buckets** — Private buckets `payment-screenshots` and `student-documents` (served via short-lived signed URLs). Public CMS buckets `school-media`, `disclosure-docs`, `academic-materials`.
3. **Frontend Env Vars (`.env.local` / Vercel)** — `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SITE_URL`. Never put `service_role` in any `VITE_*` variable.
4. **Edge Function Secrets (Supabase Secrets only)** — `ALLOWED_ORIGINS` (comma-separated domains), per-device RFID HMAC secrets, payment webhook secret (when enabling live gateway), SMS/WhatsApp/Email/Push provider keys, and Google Sheets service account JSON.
5. **Physical Gate Testing Checklist (ESP32 + PN532)** —
   - Provision each reader's unique `device_code` and HMAC-SHA256 secret in Edge Function secrets.
   - Test valid Entry/Exit tap, duplicate tap within 180s (must block), tap after 181s (must accept), lost/revoked card (must reject), unknown/revoked device (must reject), and offline queue replay (must deduplicate by `event_id`).

---

## 6. Known Limitations

- **Second GitHub repo URL:** Not supplied in the retained conversation; comparison reflects the restored OLD repository against the workspace's existing Express/server hardening layer.
- **No browser screenshot verification:** Visual verification via headless browser screenshots was not executed in this environment.
- **No live staging load test:** Multi-hundred concurrent user throughput and PostgreSQL `EXPLAIN ANALYZE` plans must be verified against the provisioned Supabase instance prior to school launch.
- **Demo Mode persistence:** Without Supabase credentials, new modules (`cashbook_closings`, `ptm_bookings`, `parent_complaints`, `rfid_correction_requests`) persist locally in browser `localStorage` and display explicit `DEMO LOCAL STORAGE` labels.
