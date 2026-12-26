# Royal International School ERP — Deployment & Audit Report

**Design Preservation:** This upgrade preserves the original Royal International School frontend (`#0F294A` royal navy, `#F7F6F1` ivory, `#D4AD60` gold, `Playfair Display` + `Manrope` + `IBM Plex Mono`, exact portal layouts, sidebars, cards, tables, icons, and responsive breakpoints). The new Academic Early Warning panel reuses those exact tokens inside the existing Principal portal overview.

---

## 1. Completed Code & Schema Hardening

| Area | Status | Summary |
|---|---|---|
| **Auth Entity Lookup (`src/context/AuthContext.tsx`)** | Completed | Fixed `lookupEntity()` to query real `is_active` and `account_status` columns instead of nonexistent `status` column on `teachers`, `students`, and `employees` (prevents live login failure). |
| **Account Provisioning (`supabase/functions/manage-accounts`)** | Completed | Added `super_admin` to `ROLE_CAN_CREATE`/`ROLE_CAN_RESET`, pre-validates required fields (`section_id`, `date_of_birth`, parent `phone`), creates linked records in `students`, `teachers` (+ `teacher_assignments`), `parents` (+ `student_parents`), or `employees`, rolls back Auth + profile on failure, aligns lowercase `account_status`, and writes valid `account_audit_logs` columns. |
| **Financial Adjustments (`supabase/functions/process-financial-adjustment`)** | Completed | Enforces active account status (`is_active` + `account_status = 'active'`), restricts approval roles to `super_admin`/`admin`/`accountant` (excluding `principal`), matches exact SQL RPC parameters (`p_decision: 'Approved' | 'Rejected'`, `p_notes`), and eliminates duplicate audit insert. |
| **Payment Webhook (`supabase/functions/payment-webhook`)** | Completed | Replaced raw `.or()` filter string interpolation with parameterized `.eq()` idempotency checks; aligned `payment_transactions`, `fee_receipts`, and `account_audit_logs` inserts to exact SQL schema columns. |
| **RFID Gateway & Cooldown (`rfid-gateway`, `rfidEngine.ts`, UI & Docs)** | Completed | Fixed table name (`rfid_attendance_events`), checks active `rfid_devices` + `rfid_cards` + `students`, enforces event-ID idempotency and unified **3-minute (180-second)** cross-reader cooldown across `rfid-gateway`, `rfidEngine.ts`, `RfidManagementModule.tsx`, `SystemConfigPage.tsx`, and docs; upserts `attendance` and queues parent alerts with truthful status (`queued` vs `awaiting_config`). |
| **Notification Dispatch (`dispatch-notifications`, `notificationProviders.ts`)** | Completed | Added real JWT verification (`auth.getUser()`) and active staff role check; returns truthful `awaiting_config` status (HTTP 503) instead of falsely reporting `sent`/`delivered` or retrying indefinitely when provider keys are missing. |
| **CORS & Active-Account Checks (`security-health`, `sync-google-sheets`)** | Completed | Replaced wildcard `*` CORS on authenticated Edge Functions with origin allowlist (`ALLOWED_ORIGINS` / `SITE_URL` / `APP_URL` + `Vary: Origin`) and added `is_active` + `account_status = 'active'` verification. |
| **Principal Early Warning (`analyticsEngine.ts`, `PrincipalPortalPage.tsx`)** | Completed | Added deterministic `computeEarlyWarningAlerts()` flagging repeated absences, low/declining exam averages, and overdue homework, rendered inside the original Principal overview tab with links to student profiles. |
| **SQL Migration (`20261227_hardening_idempotency_and_rfid_pipeline.sql`)** | Completed | Fixes index target to `rfid_attendance_events`, creates `notification_deliveries`, widens `notification_delivery_attempts.status` and `fee_receipts.payment_source` CHECK constraints, tightens `is_ris_admin_or_owner()` and `approve_financial_adjustment_atomic`. |

---

## 2. Deployment Guide (GitHub → Supabase → Vercel)

### A. Supabase SQL Migration Order
Run these in **Supabase SQL Editor** in exact order:
1. `supabase/schema.sql`
2. `supabase/migrations/20261213_accounting_fee_system.sql`
3. `supabase/migrations/20261217_erp_rfid_hr_transport_certs.sql`
4. `supabase/migrations/20261218_advanced_erp_modules.sql`
5. `supabase/migrations/20261219_production_hardening.sql` (note: skip lines 644–645 if `public.rfid_events` does not exist; `20261227` creates the corrected indexes on `public.rfid_attendance_events`)
6. `supabase/migrations/20261221_erp_backup_storage_whatsapp.sql`
7. `supabase/migrations/20261225_hierarchical_rbac_immutable_ledger.sql`
8. `supabase/migrations/20261226_centralized_profiles_rls_and_history.sql`
9. `supabase/migrations/20261227_hardening_idempotency_and_rfid_pipeline.sql`

### B. Edge Functions Deployment
```bash
supabase functions deploy manage-accounts
supabase functions deploy rfid-gateway
supabase functions deploy process-financial-adjustment
supabase functions deploy payment-webhook --no-verify-jwt
supabase functions deploy dispatch-notifications
supabase functions deploy security-health
supabase functions deploy sync-google-sheets
```
(`payment-webhook` verifies HMAC-SHA256 signature directly against `PAYMENT_WEBHOOK_SECRET`; `rfid-gateway` verifies device HMAC + nonce replay protection.)

### C. Required Environment Variables & Secrets
- **Vercel / Client (`VITE_*` — public only, NEVER service_role):**
  - `VITE_SUPABASE_URL`
  - `VITE_SUPABASE_ANON_KEY`
  - `VITE_SITE_URL`
- **Supabase Edge Function Secrets (server-side only):**
  - `ALLOWED_ORIGINS` (comma-separated production origins, e.g. `https://royalinternationalschooldelhi.in`)
  - `PAYMENT_WEBHOOK_SECRET`
  - `RFID_LATE_CUTOFF_TIME` (optional, default `08:15`)
  - Per-reader HMAC secret referenced by `rfid_device_credentials.secret_env_key`
  - `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`
  - `WHATSAPP_CLOUD_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`
  - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`
  - `GOOGLE_SHEETS_SPREADSHEET_ID`, `GOOGLE_OAUTH_ACCESS_TOKEN`

### D. Private Storage & Backup Drill
- Keep buckets `payment-screenshots` and `student-documents` **private** (`public = false`) and serve documents strictly via short-lived signed URLs.
- Run a staging restore drill before launch: export backup JSON + checksum, merge-restore into a staging database, verify row counts & receipt totals, and confirm `account_audit_logs` records the operation.

---

## 3. Honest Readiness Status & External Dependencies

- **Verified locally (`npm test`, `npm run lint`, `npm run build`):** Automated RBAC, immutable ledger, maker-checker, provisioning rollback, RFID HMAC/cooldown/idempotency, and Early Warning unit tests; TypeScript checks; production Vite bundle build.
- **Simulated in preview / Demo Mode:** Because live Cloud SQL quota is exhausted and Firebase setup was declined, preview runs in the original app's local Demo Mode (IndexedDB) until `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are supplied.
- **Pending external dependencies / live verification:**
  - Live Supabase project provisioning, applying migrations 1–9, and running RLS isolation tests across all 9 authenticated roles.
  - Physical ESP32 + PN532 reader testing against deployed `rfid-gateway` (live taps, offline queue sync, clock skew).
  - Live provider credentials for WhatsApp Cloud API, Email (Resend), Web Push (VAPID), Google Sheets, and Razorpay/gateway webhooks.
  - Staged load test (`loadtest/` k6 script) against live staging infrastructure for 1,500 concurrent users.
  - Desktop/mobile browser screenshot comparison against a live rendered instance (not available inside this shell environment).
