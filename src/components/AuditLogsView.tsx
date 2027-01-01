import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import { formatDateTime, humanizeFieldName } from '../lib/formatters.ts';
import type { AuditLogRecord } from '../shared/crm-constants.ts';

const ACTION_FILTERS = [
  '',
  'CREATE',
  'UPDATE',
  'SOFT_DELETE',
  'RESTORE',
  'BULK_IMPORT',
  'EXPORT',
  'BACKUP_EXPORT',
  'BACKUP_RESTORE',
  'CONFLICT_BLOCKED',
  'LOGIN',
  'USER_CREATE',
  'USER_UPDATE',
] as const;

export function AuditLogsView({ refreshSignal }: { refreshSignal: number }) {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [action, setAction] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (action) params.set('action', action);
    params.set('limit', '120');

    apiFetch<{ logs: AuditLogRecord[] }>(`/api/audit-logs?${params.toString()}`)
      .then((res) => {
        if (active) setLogs(res.logs);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load audit trail.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [action, refreshSignal]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#020B2D] tracking-[-0.02em]">
            Audit Logs
          </h1>
          <p className="text-[13.5px] text-[#52647C] mt-1">
            Immutable history of create, update, archive, import, export, backup, and sign-in actions.
          </p>
        </div>

        <select
          value={action}
          onChange={(e) => setAction(e.target.value)}
          aria-label="Filter audit logs by action"
          className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white text-[13px] text-[#020B2D]"
        >
          <option value="">All actions</option>
          {ACTION_FILTERS.filter(Boolean).map((a) => (
            <option key={a} value={a}>
              {a.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-[13px] text-red-800">{error}</div>
      )}

      <div className="bg-white border border-[#DCE6F2] rounded-xl overflow-hidden">
        {loading && logs.length === 0 ? (
          <div className="p-8 space-y-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-5 bg-[#E8F0F8] rounded animate-pulse" />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="p-12 text-center text-[13.5px] text-[#7386A3]">
            No audit log entries match this filter.
          </div>
        ) : (
          <div className="divide-y divide-[#EEF3F9]">
            {logs.map((log) => {
              const hasDiff = log.changes && Object.keys(log.changes).length > 0;
              const isOpen = expandedId === log.id;
              return (
                <div key={log.id} className="px-5 py-3.5 text-[13px]">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] font-semibold text-[#007594] mr-2">
                        {log.action.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[#020B2D] font-medium">{log.summary}</span>
                    </div>
                    <span className="font-mono text-[11.5px] text-[#7386A3] shrink-0 tabular-nums">
                      {formatDateTime(log.createdAt)}
                    </span>
                  </div>
                  <div className="text-[12px] text-[#647690] mt-1 flex flex-wrap items-center gap-2">
                    <span>{log.actorName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{log.actorEmail}</span>
                    {log.ipAddress && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{log.ipAddress}</span>
                      </>
                    )}
                    {hasDiff && (
                      <>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? null : log.id)}
                          className="text-[#007594] hover:text-[#020B2D] font-medium cursor-pointer"
                        >
                          {isOpen ? 'Hide changes' : 'View changes'}
                        </button>
                      </>
                    )}
                  </div>
                  {isOpen && log.changes && (
                    <div className="mt-2.5 p-3 rounded-lg bg-[#F7FAFD] border border-[#E6EEF7] space-y-1 text-[12px]">
                      {Object.entries(log.changes).map(([k, val]) => {
                        const v = val as { before?: unknown; after?: unknown };
                        if (v && typeof v === 'object' && ('before' in v || 'after' in v)) {
                          return (
                            <div key={k} className="text-[#52647C]">
                              <span className="font-medium text-[#020B2D]">{humanizeFieldName(k)}:</span>{' '}
                              <span className="line-through text-[#8A9BB5]">{String(v.before ?? 'empty')}</span> →{' '}
                              <span className="text-[#020B2D]">{String(v.after ?? 'empty')}</span>
                            </div>
                          );
                        }
                        return (
                          <div key={k} className="text-[#52647C]">
                            <span className="font-medium text-[#020B2D]">{humanizeFieldName(k)}:</span>{' '}
                            {String(val)}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
