import React from 'react';
import { Printer, X } from 'lucide-react';
import type { FeeReceipt, SchoolProfile, StudentRecord } from '../shared/types';
import { formatDateTime, formatINR, getSemanticTextColor } from '../lib/format';

export const CREST_IMAGE_URL = '/src/assets/images/royal_school_crest_1798268926049.jpg';
export const CAMPUS_HERO_URL = '/src/assets/images/royal_campus_hero_1798268926208.jpg';
export const LIBRARY_HALL_URL = '/src/assets/images/royal_library_hall_1798268927618.jpg';

export function SectionHeading({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight text-[#0B1F3A] dark:text-white">
          {title}
        </h2>
        {description && (
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            {description}
          </p>
        )}
      </div>
      {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
    </div>
  );
}

export function KpiStrip({
  items,
}: {
  items: Array<{ label: string; value: string | number; meta?: string }>;
}) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1E35] rounded-lg overflow-hidden">
      {items.map((item, idx) => (
        <div
          key={item.label}
          className={`p-5 ${
            idx > 0 ? 'border-t lg:border-t-0 border-slate-200 dark:border-slate-800' : ''
          } ${idx % 2 === 1 ? 'border-l border-slate-200 dark:border-slate-800' : ''} ${
            idx >= 2 ? 'lg:border-l lg:border-slate-200 lg:dark:border-slate-800' : ''
          }`}
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {item.label}
          </p>
          <p className="mt-1.5 text-2xl font-semibold text-[#0B1F3A] dark:text-white tabular-nums font-mono">
            {item.value}
          </p>
          {item.meta && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {item.meta}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Unboxed semantic status text (strictly adheres to zero-pill metadata policy).
 */
export function StatusText({ label }: { label: string }) {
  return (
    <span className={`text-xs font-semibold whitespace-nowrap ${getSemanticTextColor(label)}`}>
      {label}
    </span>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-12 px-6 text-center border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-[#0D1E35]">
      <p className="text-sm font-semibold text-[#0B1F3A] dark:text-white">{title}</p>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ToastNotice({
  notice,
  onDismiss,
}: {
  notice: { type: 'success' | 'error' | 'info'; message: string } | null;
  onDismiss: () => void;
}) {
  if (!notice) return null;
  const color =
    notice.type === 'success'
      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
      : notice.type === 'error'
        ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/60 text-red-900 dark:text-red-200'
        : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200';
  return (
    <div
      role="status"
      className={`fixed bottom-5 right-5 z-50 max-w-md px-4 py-3 rounded-lg border text-sm flex items-start gap-3 shadow-sm ${color}`}
    >
      <span className="flex-1">{notice.message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="p-0.5 opacity-70 hover:opacity-100"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

export function ReceiptModal({
  receipt,
  student,
  school,
  onClose,
}: {
  receipt: FeeReceipt | null;
  student: StudentRecord | undefined;
  school: SchoolProfile;
  onClose: () => void;
}) {
  if (!receipt) return null;
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg max-w-lg w-full p-6 space-y-5">
        <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <img
              src={CREST_IMAGE_URL}
              alt="Royal International School crest"
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded object-cover border border-slate-200 dark:border-slate-700"
            />
            <div>
              <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">
                {school.name}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {school.board} · Affiliation {school.affiliation_code}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white no-print"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-y-3 text-sm">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Receipt Number</p>
            <p className="font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
              {receipt.receipt_number}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-500 dark:text-slate-400">Status</p>
            <StatusText label={`${receipt.status} · Locked`} />
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Student</p>
            <p className="font-medium text-[#0B1F3A] dark:text-white">
              {student?.full_name ?? receipt.student_id}
            </p>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {student?.admission_number}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-500 dark:text-slate-400">Issued At</p>
            <p className="text-[#0B1F3A] dark:text-white">{formatDateTime(receipt.issued_at)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Method & Reference</p>
            <p className="font-mono text-xs text-[#0B1F3A] dark:text-white">
              {receipt.method} · {receipt.reference_number}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-500 dark:text-slate-400">Verified By</p>
            <p className="text-[#0B1F3A] dark:text-white">{receipt.issued_by_name}</p>
          </div>
        </div>

        <div className="flex items-center justify-between py-4 border-y border-slate-200 dark:border-slate-800">
          <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
            Total Confirmed Amount
          </span>
          <span className="text-xl font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
            {formatINR(receipt.amount)}
          </span>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          This receipt is permanently locked in the institutional ledger. Alterations require a linked maker-checker refund or reversal entry.
        </p>

        <div className="flex justify-end gap-2 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Receipt
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-md bg-[#0B1F3A] text-white hover:bg-[#152D4F] dark:bg-[#B48A3E] dark:text-[#0B1F3A] whitespace-nowrap shrink-0"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
