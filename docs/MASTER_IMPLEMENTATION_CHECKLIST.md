# Royal International School ERP — Master Implementation Checklist

This document provides an honest, engineering-verified status of all modules, deployment modes, database migrations, and configuration requirements. No AI features exist anywhere in this platform.

---

## 1. Visual Design & Dual-Mode Guarantee
- **Original Identity Preserved**: Navy (`#0F294A`), Ivory (`#F7F6F1`), Gold (`#D4AD60` / `#B68F43`), `Playfair Display` + `Manrope` + `IBM Plex Mono`, sidebar layouts, rounded cards, and transitions preserved verbatim across all 9 portals and the public website.
- **Demo Mode (Vercel Zero-Config)**: Runs entirely in browser IndexedDB (`ris_demo_erp_v1`) with `localStorage` fallback when `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are omitted. Sample login accounts work immediately for all 9 roles.
- **Production Mode (Supabase)**: Strictly isolated when Supabase env vars are set. Zero fallback to demo student/parent/teacher profiles or synthetic records.

---

## 2. Feature-by-Feature Implementation Status

| Feature / Workflow | Status | Notes |
| --- | --- | --- |
| Public School Website & CMS | Completed | Preserved verbatim; managed from Admin/Super Admin CMS tabs |
| 9 Role-Based Portals & Route Guards | Completed | Production fallbacks to `students[0]` / `parents[0]` / `teachers[0]` eliminated |
| Unified Student Admission Wizard (`UnifiedAdmissionWizard.tsx`) | Completed | 5-step admission + sibling guardian search + deferred RFID + transport + initial fee assignment + printable ID & acknowledgement |
| Incomplete Onboarding Dashboard | Completed | Flags active students missing parent link, auth account, RFID card, or fee assignment |
| Class–Subject Teacher Allocation Matrix (`TeacherAllocationMatrix.tsx`) | Completed | Multi-class/multi-subject mapping, vacancy highlights, duplicate class teacher & weekly overload warnings |
| Teacher Portal Upgrades | Completed | Authorized Class/Section/Subject dropdowns, multi-section homework publishing, Copy Previous Homework, explicit Mark All Present confirmation |
| Student Portal Hardening | Completed | Strict section-level timetable/homework/material isolation, Today vs Full Week timetable, PDF/image homework attachment upload via private bucket |
| Parent Portal Hardening | Completed | Strict guardian/child isolation, EN/HI quick label toggle, targeted per-guardian notifications (no cross-family broadcasts) |
| Unified Collect Fees Counter (`CollectFeesWizard.tsx`) | Completed | No default student pre-selected, no arbitrary prefilled amount, explicit component checkboxes, live immutable allocation preview, official receipt print |
| Cashbook Ledger & Day-End Closing | Completed | Immutable day-end closing lock, mode breakdown, formula-safe CSV/XLS exports |
| PTM Booking & Parent Complaints/Grievances | Completed | Wired across Parent, Teacher, Principal, Admin, and Super Admin portals |
| Manual RFID Correction (Maker-Checker) | Completed | Enforces `maker !== checker` inside RFID Management module |
| Notification Delivery Badges | Completed | Honest `awaiting_config`, `simulated`, `queued`, `delivered`, `failed` badges; zero fake SMS/WhatsApp delivery claims |
| Google Sheets Sync Edge Function | Awaiting Configuration | Upgraded to Web Crypto **RS256 Service Account JWT** + formula-safe `valueInputOption=RAW`; returns HTTP `503 awaiting_config` until secrets are set |
| SMS / WhatsApp / Email Gateways | Awaiting Configuration | Server-side dispatch ready; requires provider API keys in Supabase Edge Function secrets |
| Physical ESP32 RFID Readers | Hardware Required | Gateway pipeline & 180s cooldown verified in software; requires physical reader provisioning |
| Live Supabase Staging & Load Test (1,500+ students) | Awaiting Live DB | Migration chain fixed for clean sequential run; real PostgreSQL concurrency/latency requires a live Supabase project |

---

## 3. Clean Ordered Supabase Migration Sequence (Zero Manual Line Skipping)
Run these SQL files **in exact order** inside the Supabase SQL Editor (or `supabase db push`):

1. `supabase/schema.sql`
2. `supabase/migrations/20261213_accounting_fee_system.sql`
3. `supabase/migrations/20261217_erp_rfid_hr_transport_certs.sql`
4. `supabase/migrations/20261218_advanced_erp_modules.sql`
5. `supabase/migrations/20261219_production_hardening.sql` *(fixed stale index references on `students.is_active`, `rfid_attendance_events`, and `expenses.department_id/approval_status`)*
6. `supabase/migrations/20261221_erp_backup_storage_whatsapp.sql`
7. `supabase/migrations/20261225_hierarchical_rbac_immutable_ledger.sql`
8. `supabase/migrations/20261226_centralized_profiles_rls_and_history.sql`
9. `supabase/migrations/20261227_hardening_idempotency_and_rfid_pipeline.sql`
10. `supabase/migrations/20261228_master_upgrade_ptm_complaints_cashbook_rls.sql`

### Edge Function Secrets (Production Mode Only)
- `ALLOWED_ORIGINS` (comma-separated frontend URLs)
- `GOOGLE_SHEETS_SPREADSHEET_ID`
- `GOOGLE_SERVICE_ACCOUNT_JSON` (full Service Account JSON key; **never** expose in `VITE_*`)
- Optional notification gateway keys (`TWILIO_*`, `RESEND_API_KEY`, etc.)

---

## 4. Critical Bugs Fixed in This Implementation Pass
1. **`supabase/migrations/20261219_production_hardening.sql`**: Fixed 4 broken composite index definitions (`students.status` → `is_active`, `rfid_events` → `rfid_attendance_events`, `expenses.department/status` → `department_id/approval_status`).
2. **`src/context/SchoolDataContext.tsx`**: Fixed remaining stale `'rfid_events'` write table name → `'rfid_attendance_events'`.
3. **Cross-Family Notification Privacy Leak**: Replaced all student-specific `target_role: 'parent', target_user_id: null` broadcasts (attendance alerts, UPI approval/rejection, offline receipts, cheque bounce/clearance, fee reminders, and RFID gate scans) with per-guardian targeted notifications via `resolveParentUserIdsForStudent` and `pushStudentParentNotifications`.
4. **Section-Level Visibility Isolation**: Enforced strict `section_id` matching for timetable, homework, and study materials in both `StudentPortalPage.tsx` and `ParentPortalPage.tsx`.
5. **Production-Mode Demo Fallback Removed**: Eliminated fallback to `data.students[0]`, `data.parents[0]`, and `data.teachers[0]` when `isSupabaseConfigured` is `true`.
6. **Google Sheets Formula Injection & Expiring Token**: Upgraded `sync-google-sheets` to RS256 Service Account JWT minting + `valueInputOption=RAW` + cell formula neutralization.
