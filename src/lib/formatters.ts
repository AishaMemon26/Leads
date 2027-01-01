export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const datePart = value.slice(0, 10);
  const parsed = new Date(`${datePart}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTimeShort(value: string | null | undefined): string {
  if (!value) return 'Never';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function getPriorityTextClass(priority: string): string {
  switch (priority) {
    case 'High':
      return 'text-[#B42318] font-semibold';
    case 'Medium':
      return 'text-[#B54708] font-medium';
    case 'Low':
      return 'text-[#52647C] font-medium';
    default:
      return 'text-[#52647C]';
  }
}

export function getSalesStatusTextClass(status: string): string {
  switch (status) {
    case 'Converted':
      return 'text-[#067647] font-semibold';
    case 'Demo Scheduled':
      return 'text-[#007594] font-semibold';
    case 'Negotiation':
      return 'text-[#020B2D] font-semibold';
    case 'Interested':
      return 'text-[#1D4ED8] font-medium';
    case 'Not Interested':
      return 'text-[#667085] font-medium';
    default:
      return 'text-[#344054] font-medium';
  }
}

export function getFollowUpStatusTextClass(status: string): string {
  switch (status) {
    case 'Overdue':
      return 'text-[#B42318] font-semibold';
    case 'Pending':
      return 'text-[#B54708] font-medium';
    case 'Rescheduled':
      return 'text-[#007594] font-medium';
    case 'Completed':
      return 'text-[#067647] font-medium';
    default:
      return 'text-[#667085]';
  }
}

export function humanizeFieldName(key: string): string {
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (s) => s.toUpperCase())
    .trim();
}
