import type { CasePriority, CaseStatus, UserRole } from '../types';
import { PRIORITY_META, ROLE_META, STATUS_META } from '../utils/status';

export function StatusBadge({
  status,
  short = false,
  className = '',
}: {
  status: CaseStatus;
  short?: boolean;
  className?: string;
}) {
  const meta = STATUS_META[status] || STATUS_META.SUBMITTED;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${meta.badgeClass} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
      {short ? meta.shortLabel : meta.label}
    </span>
  );
}

export function PriorityBadge({
  priority,
  className = '',
}: {
  priority: CasePriority;
  className?: string;
}) {
  const meta = PRIORITY_META[priority] || PRIORITY_META.NORMAL;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${meta.badgeClass} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
      {meta.label}
    </span>
  );
}

export function RoleBadge({
  role,
  className = '',
}: {
  role: UserRole;
  className?: string;
}) {
  const meta = ROLE_META[role] || ROLE_META.POLICE;
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${meta.badgeClass} ${className}`}
    >
      {meta.label}
    </span>
  );
}
