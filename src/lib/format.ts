import type { OperationDeliveryStatus } from '../shared/types';

export function formatINR(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value || 0);
}

export function formatDate(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '—';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const DELIVERY_STATUS_LABEL: Record<OperationDeliveryStatus, string> = {
  successful: 'Successful',
  queued: 'Queued',
  processing: 'Processing',
  simulated: 'Simulated',
  failed: 'Failed',
  awaiting_config: 'Awaiting config',
};

export function getSemanticTextColor(status: string): string {
  const s = status.toLowerCase();
  if (
    s.includes('confirm') ||
    s.includes('active') ||
    s.includes('success') ||
    s.includes('approv') ||
    s.includes('present') ||
    s.includes('paid') ||
    s.includes('online') ||
    s.includes('issued') ||
    s.includes('accepted') ||
    s.includes('good')
  ) {
    return 'text-emerald-700 dark:text-emerald-400';
  }
  if (
    s.includes('pending') ||
    s.includes('awaiting') ||
    s.includes('late') ||
    s.includes('partial') ||
    s.includes('review') ||
    s.includes('maintenance') ||
    s.includes('queued') ||
    s.includes('invited') ||
    s.includes('simulated')
  ) {
    return 'text-amber-700 dark:text-amber-400';
  }
  if (
    s.includes('reject') ||
    s.includes('fail') ||
    s.includes('absent') ||
    s.includes('overdue') ||
    s.includes('denied') ||
    s.includes('lost') ||
    s.includes('suspended') ||
    s.includes('high') ||
    s.includes('unknown')
  ) {
    return 'text-red-700 dark:text-red-400';
  }
  return 'text-slate-600 dark:text-slate-300';
}
