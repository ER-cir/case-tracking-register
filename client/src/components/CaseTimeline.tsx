import { Clock, MessageSquare, User as UserIcon } from 'lucide-react';
import type { TimelineEntry } from '../types';
import { formatThaiDateTime, ROLE_META, STATUS_META } from '../utils/status';

export function CaseTimeline({
  entries,
  emptyText = 'ยังไม่มีประวัติการดำเนินการ',
}: {
  entries: TimelineEntry[];
  emptyText?: string;
}) {
  if (!entries || entries.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center text-sm text-slate-500">
        {emptyText}
      </div>
    );
  }

  return (
    <ol className="relative ml-3 space-y-5 border-l-2 border-slate-200 pl-6">
      {entries.map((entry, idx) => {
        const meta = STATUS_META[entry.to_status] || STATUS_META.SUBMITTED;
        const actorName = entry.action_by_name || entry.actor_name;
        const actorRole = entry.action_by_role || entry.actor_role;
        const isLatest = idx === entries.length - 1;
        const isExpedite = Boolean(entry.comment?.includes('[เร่งรัดใบคดี]'));

        return (
          <li key={entry.id ?? idx} className="relative">
            <span
              className={`absolute -left-[31px] top-1 flex h-4 w-4 items-center justify-center rounded-full ring-4 ring-white ${
                isExpedite ? 'bg-rose-600' : isLatest ? meta.dotClass : 'bg-slate-300'
              }`}
            />
            <div
              className={`rounded-xl border p-3.5 shadow-sm transition-colors ${
                isExpedite
                  ? 'border-rose-300 bg-rose-50/70 hover:border-rose-400'
                  : 'border-slate-200/80 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                {isExpedite ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-bold text-white">
                    🚨 เร่งรัดใบคดี
                  </span>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.badgeClass}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                    {meta.label}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                  <Clock className="h-3.5 w-3.5" />
                  {formatThaiDateTime(entry.created_at)}
                </span>
              </div>

              {entry.comment && (
                <div
                  className={`mt-2.5 flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${
                    isExpedite
                      ? 'bg-white/90 font-medium text-rose-950 ring-1 ring-rose-200/70'
                      : 'bg-slate-50 text-slate-700'
                  }`}
                >
                  <MessageSquare
                    className={`mt-0.5 h-4 w-4 shrink-0 ${isExpedite ? 'text-rose-500' : 'text-slate-400'}`}
                  />
                  <p className="whitespace-pre-line leading-relaxed">{entry.comment}</p>
                </div>
              )}

              {(actorName || actorRole) && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <UserIcon className="h-3.5 w-3.5 text-slate-400" />
                  <span className="font-medium text-slate-700">{actorName || 'ระบบ'}</span>
                  {actorRole && ROLE_META[actorRole] && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                      {ROLE_META[actorRole].label}
                    </span>
                  )}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
