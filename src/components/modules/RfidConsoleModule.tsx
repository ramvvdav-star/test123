import React, { useState } from 'react';
import { CreditCard, Radio } from 'lucide-react';
import { apiRequest, type PortalBootstrapPayload } from '../../lib/api';
import { DELIVERY_STATUS_LABEL, formatDateTime } from '../../lib/format';
import { SectionHeading, StatusText } from '../DataPrimitives';

interface Props {
  data: PortalBootstrapPayload;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function RfidConsoleModule({ data, onRefresh, onNotify }: Props) {
  const [deviceId, setDeviceId] = useState(data.rfid_devices[0]?.device_id ?? 'RIS-GATE-MAIN-01');
  const [scanUid, setScanUid] = useState('04:A2:7C:91');
  const [direction, setDirection] = useState<'IN' | 'OUT'>('IN');
  const [newUid, setNewUid] = useState('');
  const [assignStudentId, setAssignStudentId] = useState(data.students[0]?.id ?? '');
  const [busy, setBusy] = useState(false);

  async function handleSimulateTap(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/api/rfid/simulate-tap', {
        method: 'POST',
        body: JSON.stringify({
          device_id: deviceId,
          card_uid: scanUid,
          direction,
          event_timestamp: new Date().toISOString(),
        }),
      });
      const ev = res.event;
      onNotify(
        ev.outcome === 'accepted' ? 'success' : 'info',
        `[Simulated] ${ev.outcome.replace('_', ' ')}: ${ev.reason}`
      );
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignCard(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/api/rfid/cards', {
        method: 'POST',
        body: JSON.stringify({ card_uid: newUid, student_id: assignStudentId }),
      });
      onNotify('success', `Assigned card ${newUid.toUpperCase()} and replaced any prior active card.`);
      setNewUid('');
      await onRefresh();
    } catch (err: any) {
      onNotify('error', err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <SectionHeading
        title="RFID Attendance Gateway & Card Registry"
        description={`Unified ${data.school.rfid_cooldown_seconds}s duplicate cooldown policy, ${data.school.late_cutoff_time} late-arrival threshold, active card ownership validation, atomic attendance upsert, and truthful parent alert queueing.`}
      />

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Registered Hardware Readers
            </h3>
            <span className="text-xs font-mono text-slate-500">HMAC-SHA256</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.rfid_devices.map((dev) => (
              <div key={dev.id} className="py-3 flex items-start justify-between gap-4">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-[#0B1F3A] dark:text-white">
                    {dev.label}
                  </p>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {dev.device_id} · {dev.gate_location} · {dev.firmware_version}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Secret env: <span className="font-mono">{dev.secret_env_key}</span> · Cooldown {dev.duplicate_cooldown_seconds}s
                  </p>
                </div>
                <StatusText label={dev.connection_status} />
              </div>
            ))}
          </div>
        </div>

        <form
          onSubmit={handleSimulateTap}
          className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
        >
          <div>
            <h3 className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Sandbox Scan Tester (Simulated)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Exercises the exact atomic pipeline: card validation, 180s deduplication, attendance upsert, and alert queueing. Production endpoint <span className="font-mono">POST /api/rfid/gateway</span> strictly enforces HMAC signatures and replay nonces.
            </p>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <select
              value={deviceId}
              onChange={(e) => setDeviceId(e.target.value)}
              className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221] text-[#0B1F3A] dark:text-white"
            >
              {data.rfid_devices.map((d) => (
                <option key={d.id} value={d.device_id}>
                  {d.device_id}
                </option>
              ))}
            </select>
            <input
              value={scanUid}
              onChange={(e) => setScanUid(e.target.value)}
              placeholder="Card UID"
              className="px-3 py-2 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221] text-[#0B1F3A] dark:text-white"
            />
            <select
              value={direction}
              onChange={(e) => setDirection(e.target.value as 'IN' | 'OUT')}
              className="px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221] text-[#0B1F3A] dark:text-white"
            >
              <option value="IN">IN (Entry)</option>
              <option value="OUT">OUT (Exit)</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
            <span>Quick UIDs:</span>
            {[
              { label: 'Active (Riya)', uid: '04:A2:7C:91' },
              { label: 'Lost Card', uid: '04:FF:00:12' },
              { label: 'Unknown UID', uid: 'DE:AD:BE:EF' },
            ].map((q) => (
              <button
                key={q.uid}
                type="button"
                onClick={() => setScanUid(q.uid)}
                className="font-mono underline hover:text-[#0B1F3A] dark:hover:text-white"
              >
                {q.label}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-[#0B1F3A] text-white hover:bg-[#152D4F] dark:bg-[#B48A3E] dark:text-[#0B1F3A] whitespace-nowrap"
          >
            <Radio className="w-3.5 h-3.5" />
            Process Simulated Tap
          </button>
        </form>
      </div>

      <form
        onSubmit={handleAssignCard}
        className="bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-col sm:flex-row sm:items-end gap-3"
      >
        <label className="flex-1 space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
          <span>Issue / Replace Student RFID Card</span>
          <input
            required
            value={newUid}
            onChange={(e) => setNewUid(e.target.value)}
            placeholder="04:99:AB:12"
            className="w-full px-3 py-2 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221] text-[#0B1F3A] dark:text-white"
          />
        </label>
        <label className="flex-1 space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
          <span>Assign Student</span>
          <select
            value={assignStudentId}
            onChange={(e) => setAssignStudentId(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-[#FAF9F6] dark:bg-[#081221] text-[#0B1F3A] dark:text-white"
          >
            {data.students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.full_name} ({s.admission_number})
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 text-[#0B1F3A] dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          <CreditCard className="w-3.5 h-3.5" />
          Assign Card
        </button>
      </form>

      <div className="overflow-x-auto bg-white dark:bg-[#0D1E35] border border-slate-200 dark:border-slate-800 rounded-lg">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <th className="px-4 py-3 font-semibold">Event Time</th>
              <th className="px-4 py-3 font-semibold">Card UID</th>
              <th className="px-4 py-3 font-semibold">Outcome</th>
              <th className="px-4 py-3 font-semibold">Attendance</th>
              <th className="px-4 py-3 font-semibold">Parent Alert</th>
              <th className="px-4 py-3 font-semibold">Reason / Trace</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {data.rfid_events.map((ev) => (
              <tr key={ev.id}>
                <td className="px-4 py-2.5 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                  {formatDateTime(ev.event_timestamp)}
                </td>
                <td className="px-4 py-2.5 font-mono text-[#0B1F3A] dark:text-white whitespace-nowrap">
                  {ev.card_uid} · {ev.direction}
                </td>
                <td className="px-4 py-2.5">
                  <StatusText label={ev.outcome.replace('_', ' ')} />
                </td>
                <td className="px-4 py-2.5">
                  {ev.attendance_status ? <StatusText label={ev.attendance_status} /> : '—'}
                </td>
                <td className="px-4 py-2.5">
                  <StatusText label={DELIVERY_STATUS_LABEL[ev.notification_status]} />
                </td>
                <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                  {ev.reason}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
