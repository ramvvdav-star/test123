import React, { useEffect, useMemo, useState } from 'react';
import { BookOpenCheck, Download, Lock, Printer } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import {
  computeCashbookLedger,
  formatINR,
  roundCurrency,
  type CashbookClosingRecord,
  type CashbookEntry,
} from '../../services/accountingEngine';
import { exportCsvReport, exportExcelHtmlReport } from '../../services/repository';

const CLOSINGS_STORAGE_KEY = 'ris_cashbook_closings_v1';

export const CashbookTab: React.FC<{
  selectedSessionId: string;
  canMutate: boolean;
  notify: (msg: string) => void;
}> = ({ selectedSessionId, canMutate, notify }) => {
  const { user } = useAuth();
  const { data } = useSchoolData();

  const today = new Date().toISOString().slice(0, 10);
  const currentSession =
    data.academicSessions.find((s) => s.id === selectedSessionId) ||
    data.academicSessions.find((s) => s.is_current);

  const [dateFrom, setDateFrom] = useState<string>(`${today.slice(0, 7)}-01`);
  const [dateTo, setDateTo] = useState<string>(today);
  const [methodFilter, setMethodFilter] = useState<'all' | CashbookEntry['payment_method']>('all');
  const [openingOverride, setOpeningOverride] = useState<string>('');
  const [closingDate, setClosingDate] = useState<string>(today);
  const [physicalCash, setPhysicalCash] = useState<string>('');
  const [closingNotes, setClosingNotes] = useState<string>('');
  const [closings, setClosings] = useState<CashbookClosingRecord[]>(() => {
    if (isSupabaseConfigured) return [];
    try {
      const raw = window.localStorage.getItem(CLOSINGS_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as CashbookClosingRecord[]) : [];
    } catch {
      return [];
    }
  });
  const [savingClosing, setSavingClosing] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    let cancelled = false;
    supabase
      .from('cashbook_closings')
      .select('*')
      .order('closing_date', { ascending: false })
      .limit(90)
      .then(({ data: rows }) => {
        if (!cancelled && Array.isArray(rows)) {
          setClosings(rows as CashbookClosingRecord[]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const studentNameById = useMemo(
    () => new Map(data.students.map((s) => [s.id, s.full_name])),
    [data.students]
  );

  const ledger = useMemo(
    () =>
      computeCashbookLedger({
        receipts: data.feeReceipts,
        expenses: data.expenses,
        refunds: data.refundRequests,
        studentNameById,
        sessionId: selectedSessionId,
        dateFrom,
        dateTo,
        paymentMethod: methodFilter,
        openingBalanceOverride:
          openingOverride.trim() !== '' && Number.isFinite(Number(openingOverride))
            ? Number(openingOverride)
            : undefined,
      }),
    [
      data.feeReceipts,
      data.expenses,
      data.refundRequests,
      studentNameById,
      selectedSessionId,
      dateFrom,
      dateTo,
      methodFilter,
      openingOverride,
    ]
  );

  const dayClosingPreview = useMemo(
    () =>
      computeCashbookLedger({
        receipts: data.feeReceipts,
        expenses: data.expenses,
        refunds: data.refundRequests,
        studentNameById,
        sessionId: selectedSessionId,
        dateFrom: closingDate,
        dateTo: closingDate,
        paymentMethod: 'all',
      }),
    [data.feeReceipts, data.expenses, data.refundRequests, studentNameById, selectedSessionId, closingDate]
  );

  const existingDayClosing = closings.find((c) => c.closing_date === closingDate);

  const handleExport = (format: 'csv' | 'xls') => {
    const headers = [
      'Date',
      'Voucher No',
      'Type',
      'Category',
      'Description',
      'Method',
      'Reference',
      'Inflow (INR)',
      'Outflow (INR)',
      'Running Balance (INR)',
      'Status',
    ];
    const rows: Array<Array<string | number>> = [
      [
        dateFrom,
        'OPENING',
        'Balance',
        'Opening Balance',
        `Brought forward (${methodFilter})`,
        methodFilter === 'all' ? 'All Modes' : methodFilter,
        '—',
        0,
        0,
        ledger.openingBalance,
        'Verified',
      ],
      ...ledger.entries.map((e) => [
        e.date,
        e.voucher_no,
        e.entry_type,
        e.category,
        e.description,
        e.payment_method,
        e.reference_no,
        e.inflow,
        e.outflow,
        e.running_balance,
        e.source_status,
      ]),
      [
        dateTo,
        'CLOSING',
        'Balance',
        'Period Totals',
        `Closing Balance (${dateFrom} to ${dateTo})`,
        methodFilter === 'all' ? 'All Modes' : methodFilter,
        '—',
        ledger.totalInflow,
        ledger.totalOutflow,
        ledger.closingBalance,
        'Calculated',
      ],
    ];
    const baseName = `ris-cashbook-ledger-${dateFrom}-to-${dateTo}`;
    if (format === 'xls') {
      exportExcelHtmlReport(
        `${baseName}.xls`,
        `${data.settings.school_name} — Cashbook Ledger (${dateFrom} to ${dateTo})`,
        headers,
        rows
      );
    } else {
      exportCsvReport(`${baseName}.csv`, headers, rows);
    }
    notify(`Exported cashbook ledger (${format.toUpperCase()}).`);
  };

  const handleLockDayClosing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canMutate || !user) return;
    if (existingDayClosing) {
      notify(`Day-end cashbook for ${closingDate} is already locked.`);
      return;
    }

    const expectedCash = dayClosingPreview.byMethod.Cash.net;
    const counted =
      physicalCash.trim() !== '' && Number.isFinite(Number(physicalCash))
        ? roundCurrency(Number(physicalCash))
        : expectedCash;

    const record: CashbookClosingRecord = {
      id: `cbclose-${closingDate}-${Date.now()}`,
      closing_date: closingDate,
      opening_balance: dayClosingPreview.openingBalance,
      total_inflow: dayClosingPreview.totalInflow,
      total_outflow: dayClosingPreview.totalOutflow,
      closing_balance: dayClosingPreview.closingBalance,
      physical_cash_counted: counted,
      cash_variance: roundCurrency(counted - expectedCash),
      closed_by_id: user.id,
      closed_by_name: user.fullName || user.email,
      closed_by_role: user.role,
      notes: closingNotes.trim() || `Day-end cashbook closed for ${closingDate}.`,
      status: 'Locked',
      closed_at: new Date().toISOString(),
    };

    setSavingClosing(true);
    try {
      if (isSupabaseConfigured && supabase) {
        const { error } = await supabase.from('cashbook_closings').insert(record);
        if (error) {
          notify(`Unable to save day-end closing to database: ${error.message}`);
          return;
        }
      }
      const next = [record, ...closings.filter((c) => c.closing_date !== closingDate)].sort((a, b) =>
        b.closing_date.localeCompare(a.closing_date)
      );
      setClosings(next);
      if (!isSupabaseConfigured) {
        window.localStorage.setItem(CLOSINGS_STORAGE_KEY, JSON.stringify(next));
      }
      setClosingNotes('');
      setPhysicalCash('');
      notify(`Day-end cashbook locked for ${closingDate}.`);
    } finally {
      setSavingClosing(false);
    }
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Header & Controls */}
      <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-[#B68F43]">
              Double-Entry Cash &amp; Bank Register
            </p>
            <h3 className="font-serif text-xl font-semibold text-[#0F294A] flex items-center gap-2">
              <BookOpenCheck className="w-5 h-5 text-[#D4AD60]" aria-hidden="true" />
              <span>Cashbook Ledger &amp; Day-End Closing</span>
            </h3>
          </div>
          <div className="flex flex-wrap gap-2 no-print">
            <button
              type="button"
              onClick={() => handleExport('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white text-[#0F294A] font-semibold whitespace-nowrap shrink-0 cursor-pointer hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => handleExport('xls')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D4AD60] text-[#091B33] font-semibold whitespace-nowrap shrink-0 cursor-pointer hover:opacity-95"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Export Excel (.xls)</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F294A] text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Print Ledger</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-2 border-t border-[#0F294A]/10 no-print">
          <label className="block space-y-1">
            <span className="font-semibold text-[#525B66]">From Date</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono bg-white"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-semibold text-[#525B66]">To Date</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono bg-white"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-semibold text-[#525B66]">Account / Mode</span>
            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value as typeof methodFilter)}
              className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white"
            >
              <option value="all">All Payment Modes</option>
              <option value="Cash">Cash Register</option>
              <option value="UPI">UPI / QR</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="Cheque">Cheque Clearing</option>
              <option value="Online Gateway">Online Gateway</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="font-semibold text-[#525B66]">Opening Balance Override (INR)</span>
            <input
              type="number"
              step="0.01"
              value={openingOverride}
              onChange={(e) => setOpeningOverride(e.target.value)}
              placeholder="Auto from prior entries"
              className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono bg-white"
            />
          </label>
          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={() => {
                setDateFrom(today);
                setDateTo(today);
              }}
              className="px-3 py-2 rounded-lg bg-[#F7F6F1] border border-[#0F294A]/15 font-semibold text-[#0F294A] cursor-pointer"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => {
                setDateFrom(currentSession?.start_date || '2026-04-01');
                setDateTo(currentSession?.end_date || today);
              }}
              className="px-3 py-2 rounded-lg bg-[#F7F6F1] border border-[#0F294A]/15 font-semibold text-[#0F294A] cursor-pointer"
            >
              Session
            </button>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5">
          <p className="text-[11px] uppercase tracking-wider text-[#525B66]">Opening Balance</p>
          <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-[#0F294A]">
            {formatINR(ledger.openingBalance)}
          </p>
          <p className="text-[#525B66] mt-0.5">Before {dateFrom}</p>
        </div>
        <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5">
          <p className="text-[11px] uppercase tracking-wider text-[#525B66]">Total Inflows (Cr)</p>
          <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-emerald-800">
            {formatINR(ledger.totalInflow)}
          </p>
          <p className="text-[#525B66] mt-0.5">Issued fee receipts</p>
        </div>
        <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5">
          <p className="text-[11px] uppercase tracking-wider text-[#525B66]">Total Outflows (Dr)</p>
          <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-rose-700">
            {formatINR(ledger.totalOutflow)}
          </p>
          <p className="text-[#525B66] mt-0.5">Approved expenses &amp; refunds</p>
        </div>
        <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5">
          <p className="text-[11px] uppercase tracking-wider text-[#525B66]">Closing Balance</p>
          <p className="mt-1 font-mono tabular-nums text-2xl font-bold text-[#0F294A]">
            {formatINR(ledger.closingBalance)}
          </p>
          <p className="text-[#525B66] mt-0.5">As of {dateTo}</p>
        </div>
      </div>

      {/* Mode Breakdown */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {(Object.keys(ledger.byMethod) as Array<CashbookEntry['payment_method']>).map((m) => (
          <div key={m} className="bg-[#F7F6F1] border border-[#0F294A]/10 rounded-xl p-3">
            <p className="font-semibold text-[#0F294A]">{m}</p>
            <p className="font-mono tabular-nums text-emerald-800 mt-1">
              +{formatINR(ledger.byMethod[m].inflow)}
            </p>
            <p className="font-mono tabular-nums text-rose-700">
              -{formatINR(ledger.byMethod[m].outflow)}
            </p>
            <p className="font-mono tabular-nums font-bold text-[#0F294A] pt-1 border-t border-[#0F294A]/10 mt-1">
              Net {formatINR(ledger.byMethod[m].net)}
            </p>
          </div>
        ))}
      </div>

      {/* Running Balance Table */}
      <div className="bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-serif text-lg font-semibold text-[#0F294A]">
            Running Balance Register ({ledger.entries.length} Entries)
          </h4>
          <span className="font-mono text-[11px] text-[#525B66]">
            Formula-safe CSV/Excel export active
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F7F6F1] border-b border-[#0F294A]/12 text-[#525B66]">
                <th className="py-2.5 px-3">Date</th>
                <th className="py-2.5 px-3">Voucher No.</th>
                <th className="py-2.5 px-3">Category &amp; Particulars</th>
                <th className="py-2.5 px-3">Mode / Ref</th>
                <th className="py-2.5 px-3 text-right">Inflow (Cr)</th>
                <th className="py-2.5 px-3 text-right">Outflow (Dr)</th>
                <th className="py-2.5 px-3 text-right">Running Bal.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#0F294A]/10">
              <tr className="bg-[#F7F6F1]/50 font-semibold">
                <td className="py-2 px-3 font-mono">{dateFrom}</td>
                <td className="py-2 px-3 font-mono">OPENING</td>
                <td className="py-2 px-3">Opening Balance Brought Forward</td>
                <td className="py-2 px-3">{methodFilter === 'all' ? 'All Modes' : methodFilter}</td>
                <td className="py-2 px-3 text-right font-mono">—</td>
                <td className="py-2 px-3 text-right font-mono">—</td>
                <td className="py-2 px-3 text-right font-mono tabular-nums text-[#0F294A]">
                  {formatINR(ledger.openingBalance)}
                </td>
              </tr>
              {ledger.entries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-[#525B66]">
                    No verified inflows or approved outflows recorded in this date range.
                  </td>
                </tr>
              ) : (
                ledger.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-2.5 px-3 font-mono">{entry.date}</td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-[#0F294A]">
                      {entry.voucher_no}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="font-semibold text-[#0F294A]">{entry.category}</span>
                      <span className="block text-[#525B66]">{entry.description}</span>
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      {entry.payment_method}
                      <span className="block text-[11px] text-[#525B66]">{entry.reference_no}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-800 font-semibold">
                      {entry.inflow > 0 ? formatINR(entry.inflow) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700 font-semibold">
                      {entry.outflow > 0 ? formatINR(entry.outflow) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#0F294A]">
                      {formatINR(entry.running_balance)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Day-End Cashbook Closing Lock */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleLockDayClosing}
          className="lg:col-span-5 bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-serif text-lg font-semibold text-[#0F294A] flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#B68F43]" aria-hidden="true" />
              <span>Day-End Closing Verification</span>
            </h4>
            {!isSupabaseConfigured && (
              <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
                LOCAL DEMO
              </span>
            )}
          </div>
          <p className="text-[#525B66]">
            Reconcile physical cash drawer against verified day inflows and lock the day&apos;s
            register. Locked closings cannot be overwritten.
          </p>
          <label className="block space-y-1">
            <span className="font-semibold text-[#525B66]">Closing Date</span>
            <input
              type="date"
              value={closingDate}
              onChange={(e) => setClosingDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono bg-white"
            />
          </label>
          <div className="p-3 rounded-xl bg-[#F7F6F1] space-y-1 font-mono text-[11px]">
            <div className="flex justify-between">
              <span>Day Inflows</span>
              <span className="text-emerald-800">{formatINR(dayClosingPreview.totalInflow)}</span>
            </div>
            <div className="flex justify-between">
              <span>Day Outflows</span>
              <span className="text-rose-700">{formatINR(dayClosingPreview.totalOutflow)}</span>
            </div>
            <div className="flex justify-between font-bold text-[#0F294A] border-t border-[#0F294A]/10 pt-1">
              <span>Expected Cash Drawer Net</span>
              <span>{formatINR(dayClosingPreview.byMethod.Cash.net)}</span>
            </div>
          </div>
          <label className="block space-y-1">
            <span className="font-semibold text-[#525B66]">Physical Cash Counted (INR)</span>
            <input
              type="number"
              step="0.01"
              value={physicalCash}
              onChange={(e) => setPhysicalCash(e.target.value)}
              placeholder={String(dayClosingPreview.byMethod.Cash.net)}
              disabled={!canMutate || Boolean(existingDayClosing)}
              className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 font-mono bg-white disabled:opacity-60"
            />
          </label>
          <textarea
            rows={2}
            value={closingNotes}
            onChange={(e) => setClosingNotes(e.target.value)}
            placeholder="Verification remarks (cash handover, deposit slip ref, variance reason)..."
            disabled={!canMutate || Boolean(existingDayClosing)}
            className="w-full px-3 py-2 rounded-lg border border-[#0F294A]/20 bg-white disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!canMutate || savingClosing || Boolean(existingDayClosing)}
            className="w-full px-4 py-2.5 rounded-lg bg-[#0F294A] text-white font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {existingDayClosing
              ? `Locked on ${existingDayClosing.closed_at.slice(0, 10)}`
              : !canMutate
              ? 'Read-Only Oversight View'
              : savingClosing
              ? 'Locking Day-End Closing...'
              : `Lock Day-End Cashbook (${closingDate})`}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-[#0F294A]/12 rounded-2xl p-5 space-y-3">
          <h4 className="font-serif text-lg font-semibold text-[#0F294A]">
            Recent Locked Day-End Closings ({closings.length})
          </h4>
          {closings.length === 0 ? (
            <p className="p-4 rounded-xl bg-[#F7F6F1] text-[#525B66]">
              No day-end cashbook closings have been locked yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F7F6F1] border-b border-[#0F294A]/12 text-[#525B66]">
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3 text-right">Closing Bal.</th>
                    <th className="py-2 px-3 text-right">Cash Counted</th>
                    <th className="py-2 px-3 text-right">Variance</th>
                    <th className="py-2 px-3">Closed By</th>
                    <th className="py-2 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#0F294A]/10">
                  {closings.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2 px-3 font-mono font-semibold text-[#0F294A]">
                        {c.closing_date}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {formatINR(c.closing_balance)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {formatINR(c.physical_cash_counted)}
                      </td>
                      <td
                        className={`py-2 px-3 text-right font-mono tabular-nums font-semibold ${
                          c.cash_variance === 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {formatINR(c.cash_variance)}
                      </td>
                      <td className="py-2 px-3">{c.closed_by_name}</td>
                      <td className="py-2 px-3 font-mono font-bold text-[#0F294A]">{c.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
