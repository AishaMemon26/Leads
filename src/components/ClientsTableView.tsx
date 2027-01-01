import { useCallback, useEffect, useState } from 'react';
import {
  ArchiveRestore,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Eye,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../lib/api.ts';
import {
  formatDate,
  getFollowUpStatusTextClass,
  getPriorityTextClass,
  getSalesStatusTextClass,
} from '../lib/formatters.ts';
import {
  CLIENT_TYPES,
  FOLLOW_UP_STATUSES,
  LEAD_PRIORITIES,
  SALES_STATUSES,
  type ClientRecord,
} from '../shared/crm-constants.ts';

export interface InitialClientFilter {
  salesStatus?: string;
  priority?: string;
  followUpStatus?: string;
  city?: string;
}

interface ClientsTableViewProps {
  refreshSignal: number;
  initialFilter?: InitialClientFilter | null;
  onClearInitialFilter?: () => void;
  userRole: string;
  onAddClient: () => void;
  onEditClient: (client: ClientRecord) => void;
  onViewClient: (clientId: number) => void;
  onImportExcel: () => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onDataChanged: () => void;
}

export function ClientsTableView({
  refreshSignal,
  initialFilter,
  onClearInitialFilter,
  userRole,
  onAddClient,
  onEditClient,
  onViewClient,
  onImportExcel,
  onNotify,
  onDataChanged,
}: ClientsTableViewProps) {
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [city, setCity] = useState(initialFilter?.city || '');
  const [clientType, setClientType] = useState('');
  const [priority, setPriority] = useState(initialFilter?.priority || '');
  const [salesStatus, setSalesStatus] = useState(initialFilter?.salesStatus || '');
  const [followUpStatus, setFollowUpStatus] = useState(initialFilter?.followUpStatus || '');
  const [showArchived, setShowArchived] = useState(false);

  const [sortBy, setSortBy] = useState<'updatedAt' | 'meetingDate' | 'followUpDate' | 'hospitalName' | 'leadPriority'>('updatedAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ClientRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canWrite = userRole === 'admin' || userRole === 'manager' || userRole === 'sales';
  const canArchive = userRole === 'admin' || userRole === 'manager';
  const isAdmin = userRole === 'admin';

  useEffect(() => {
    if (initialFilter) {
      setCity(initialFilter.city || '');
      setPriority(initialFilter.priority || '');
      setSalesStatus(initialFilter.salesStatus || '');
      setFollowUpStatus(initialFilter.followUpStatus || '');
      setPage(1);
      onClearInitialFilter?.();
    }
  }, [initialFilter, onClearInitialFilter]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const loadClients = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (city) params.set('city', city);
    if (clientType) params.set('clientType', clientType);
    if (priority) params.set('priority', priority);
    if (salesStatus) params.set('salesStatus', salesStatus);
    if (followUpStatus) params.set('followUpStatus', followUpStatus);
    if (showArchived && isAdmin) params.set('deleted', 'true');
    params.set('sortBy', sortBy);
    params.set('sortDir', sortDir);
    params.set('page', String(page));
    params.set('pageSize', '25');

    try {
      const res = await apiFetch<{
        clients: ClientRecord[];
        pagination: { page: number; pageSize: number; total: number; totalPages: number };
        facets: { cities: string[] };
      }>(`/api/clients?${params.toString()}`);
      setClients(res.clients);
      setTotal(res.pagination.total);
      setTotalPages(res.pagination.totalPages);
      setCities(res.facets.cities || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load client records.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, city, clientType, priority, salesStatus, followUpStatus, showArchived, isAdmin, sortBy, sortDir, page]);

  useEffect(() => {
    loadClients();
  }, [loadClients, refreshSignal]);

  const hasFilters = Boolean(search || city || clientType || priority || salesStatus || followUpStatus);

  function resetFilters() {
    setSearch('');
    setDebouncedSearch('');
    setCity('');
    setClientType('');
    setPriority('');
    setSalesStatus('');
    setFollowUpStatus('');
    setPage(1);
  }

  function toggleSort(column: typeof sortBy) {
    if (sortBy === column) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir(column === 'hospitalName' ? 'asc' : 'desc');
    }
    setPage(1);
  }

  async function handleExport(format: 'xlsx' | 'csv') {
    setExporting(format);
    const params = new URLSearchParams();
    params.set('format', format);
    if (city) params.set('city', city);
    if (salesStatus) params.set('salesStatus', salesStatus);
    if (priority) params.set('priority', priority);
    if (clientType) params.set('clientType', clientType);
    try {
      await downloadAuthenticatedFile(`/api/clients/export?${params.toString()}`, `TAQVION_IHub_Clients.${format}`);
      onNotify('success', `Exported ${format.toUpperCase()} file successfully.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(null);
    }
  }

  async function handleSoftDelete() {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/clients/${confirmDelete.id}`, { method: 'DELETE' });
      onNotify('success', `Archived ${confirmDelete.hospitalName}. You can restore it anytime from Archived.`);
      setConfirmDelete(null);
      onDataChanged();
      loadClients();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to archive client.');
    } finally {
      setDeleting(false);
    }
  }

  async function handleRestore(client: ClientRecord) {
    try {
      await apiFetch(`/api/clients/${client.id}/restore`, { method: 'POST' });
      onNotify('success', `Restored ${client.hospitalName} to active leads.`);
      onDataChanged();
      loadClients();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to restore client.');
    }
  }

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#020B2D] tracking-[-0.02em]">
            I-Hub Interested Clients
          </h1>
          <p className="text-[13.5px] text-[#52647C] mt-1 tabular-nums">
            {total.toLocaleString('en-IN')} {showArchived ? 'archived' : 'active'} {total === 1 ? 'record' : 'records'} stored in PostgreSQL
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport('csv')}
            className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] text-[#020B2D] text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting === 'csv' ? 'Exporting…' : 'CSV'}</span>
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport('xlsx')}
            className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] text-[#020B2D] text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exporting === 'xlsx' ? 'Exporting…' : 'Export Excel'}</span>
          </button>
          {canWrite && (
            <>
              <button
                type="button"
                onClick={onImportExcel}
                className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] text-[#020B2D] text-[13px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import Excel</span>
              </button>
              <button
                type="button"
                onClick={onAddClient}
                className="h-9 px-4 rounded-lg bg-[#020B2D] hover:bg-[#0A1845] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4 text-[#12D9FF]" />
                <span>Add Client</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Search & Filters Toolbar */}
      <div className="bg-white border border-[#DCE6F2] rounded-xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#7386A3] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by client name, hospital, mobile number, email, city, or lead code…"
              className="w-full h-10 pl-10 pr-8 rounded-lg border border-[#CFDCEB] bg-[#F9FBFD] focus:bg-white text-[13.5px] text-[#020B2D] placeholder:text-[#8A9BB5] focus:outline-none focus:border-[#0095B8] focus:ring-2 focus:ring-[#12D9FF]/20"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7386A3] hover:text-[#020B2D] p-1"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {isAdmin && (
            <div className="inline-flex items-center p-1 bg-[#EFF4F9] rounded-lg shrink-0 self-start">
              <button
                type="button"
                onClick={() => {
                  setShowArchived(false);
                  setPage(1);
                }}
                className={`h-8 px-3 rounded-md text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  !showArchived ? 'bg-white text-[#020B2D] shadow-xs' : 'text-[#52647C] hover:text-[#020B2D]'
                }`}
              >
                Active Leads
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowArchived(true);
                  setPage(1);
                }}
                className={`h-8 px-3 rounded-md text-[12.5px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  showArchived ? 'bg-white text-[#020B2D] shadow-xs' : 'text-[#52647C] hover:text-[#020B2D]'
                }`}
              >
                Archived
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <select
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by city"
            className="h-9 px-2.5 rounded-lg border border-[#CFDCEB] bg-white text-[13px] text-[#1F314F] focus:outline-none focus:border-[#0095B8]"
          >
            <option value="">All cities</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={clientType}
            onChange={(e) => {
              setClientType(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by client type"
            className="h-9 px-2.5 rounded-lg border border-[#CFDCEB] bg-white text-[13px] text-[#1F314F] focus:outline-none focus:border-[#0095B8]"
          >
            <option value="">All client types</option>
            {CLIENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            value={priority}
            onChange={(e) => {
              setPriority(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by priority"
            className="h-9 px-2.5 rounded-lg border border-[#CFDCEB] bg-white text-[13px] text-[#1F314F] focus:outline-none focus:border-[#0095B8]"
          >
            <option value="">All priorities</option>
            {LEAD_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={salesStatus}
            onChange={(e) => {
              setSalesStatus(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by sales status"
            className="h-9 px-2.5 rounded-lg border border-[#CFDCEB] bg-white text-[13px] text-[#1F314F] focus:outline-none focus:border-[#0095B8]"
          >
            <option value="">All sales statuses</option>
            {SALES_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={followUpStatus}
            onChange={(e) => {
              setFollowUpStatus(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by follow-up status"
            className="h-9 px-2.5 rounded-lg border border-[#CFDCEB] bg-white text-[13px] text-[#1F314F] focus:outline-none focus:border-[#0095B8]"
          >
            <option value="">All follow-ups</option>
            {FOLLOW_UP_STATUSES.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-2">
            <select
              value={`${sortBy}:${sortDir}`}
              onChange={(e) => {
                const [col, dir] = e.target.value.split(':');
                setSortBy(col as typeof sortBy);
                setSortDir(dir === 'asc' ? 'asc' : 'desc');
                setPage(1);
              }}
              aria-label="Sort clients"
              className="h-9 px-2.5 rounded-lg border border-[#CFDCEB] bg-white text-[13px] text-[#1F314F] focus:outline-none focus:border-[#0095B8] flex-1 min-w-0"
            >
              <option value="updatedAt:desc">Recently updated</option>
              <option value="meetingDate:desc">Meeting date (newest)</option>
              <option value="meetingDate:asc">Meeting date (oldest)</option>
              <option value="followUpDate:asc">Follow-up (soonest)</option>
              <option value="followUpDate:desc">Follow-up (latest)</option>
              <option value="leadPriority:desc">Priority (high first)</option>
              <option value="hospitalName:asc">Hospital name (A–Z)</option>
            </select>
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                title="Reset all filters"
                className="h-9 px-2.5 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] text-[#52647C] hover:text-[#020B2D] text-[12px] whitespace-nowrap cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-xl text-[13px] text-red-800">
          {error}
        </div>
      )}

      {/* Desktop Data Grid */}
      <div className="bg-white border border-[#DCE6F2] rounded-xl overflow-hidden">
        {loading && clients.length === 0 ? (
          <div className="divide-y divide-[#EEF3F9]">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="px-5 py-4 flex items-center gap-6">
                <div className="h-4 w-24 bg-[#E8F0F8] rounded animate-pulse" />
                <div className="h-4 w-48 bg-[#E8F0F8] rounded animate-pulse" />
                <div className="h-4 w-28 bg-[#E8F0F8] rounded animate-pulse" />
                <div className="h-4 w-24 bg-[#E8F0F8] rounded animate-pulse ml-auto" />
              </div>
            ))}
          </div>
        ) : clients.length === 0 ? (
          <div className="p-12 text-center">
            <h3 className="font-display text-base font-semibold text-[#020B2D]">
              {hasFilters
                ? 'No matching client records found'
                : showArchived
                  ? 'No archived client records'
                  : 'No I-Hub clients registered yet'}
            </h3>
            <p className="text-[13.5px] text-[#52647C] mt-1.5 max-w-md mx-auto">
              {hasFilters
                ? 'Try clearing your search term or relaxing one of the active filters.'
                : showArchived
                  ? 'Soft-deleted client records will appear here for safe restoration by administrators.'
                  : 'Add interested hospitals, doctors, and clinics during your I-Hub meetings to build a permanent centralized database.'}
            </p>
            {hasFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-5 h-9 px-4 rounded-lg border border-[#CFDCEB] text-[13px] font-medium text-[#020B2D] hover:bg-[#F4F8FC] cursor-pointer"
              >
                Clear filters
              </button>
            ) : (
              canWrite &&
              !showArchived && (
                <button
                  type="button"
                  onClick={onAddClient}
                  className="mt-5 h-9 px-4 rounded-lg bg-[#020B2D] hover:bg-[#0A1845] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-[#12D9FF]" />
                  <span>Add First Client</span>
                </button>
              )
            )}
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#DCE6F2] bg-[#F7FAFD] text-[12px] font-semibold text-[#52647C]">
                    <th className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('hospitalName')}
                        className="inline-flex items-center gap-1 hover:text-[#020B2D] cursor-pointer"
                      >
                        <span>Hospital / Client</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-4 whitespace-nowrap">Contact</th>
                    <th className="py-3 px-4 whitespace-nowrap">City &amp; Type</th>
                    <th className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('meetingDate')}
                        className="inline-flex items-center gap-1 hover:text-[#020B2D] cursor-pointer"
                      >
                        <span>Meeting</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('followUpDate')}
                        className="inline-flex items-center gap-1 hover:text-[#020B2D] cursor-pointer"
                      >
                        <span>Follow-up</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('leadPriority')}
                        className="inline-flex items-center gap-1 hover:text-[#020B2D] cursor-pointer"
                      >
                        <span>Priority</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-4 whitespace-nowrap">Sales Status</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F9] text-[13.5px]">
                  {clients.map((client) => (
                    <tr
                      key={client.id}
                      onClick={() => onViewClient(client.id)}
                      className="hover:bg-[#F7FBFF] transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 min-w-[210px]">
                        <div className="font-semibold text-[#020B2D]">{client.hospitalName}</div>
                        <div className="text-[12.5px] text-[#52647C] mt-0.5 flex items-center gap-1.5">
                          <span>{client.fullName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11.5px] text-[#7386A3]">{client.leadCode}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-[12.5px] text-[#0F1C36] tabular-nums">{client.mobileNumber}</div>
                        {client.email && (
                          <div className="text-[12px] text-[#647690] truncate max-w-[180px]">{client.email}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="text-[#0F1C36]">{client.city}</div>
                        <div className="text-[12px] text-[#647690]">
                          {client.clientType}
                          {client.numberOfBeds ? ` · ${client.numberOfBeds} beds` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap font-mono text-[12.5px] text-[#52647C] tabular-nums">
                        {formatDate(client.meetingDate)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-[12.5px] text-[#0F1C36] tabular-nums">
                          {formatDate(client.followUpDate)}
                        </div>
                        <div className={`text-[11.5px] ${getFollowUpStatusTextClass(client.followUpStatus)}`}>
                          {client.followUpStatus}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-[12.5px]">
                        <span className={getPriorityTextClass(client.leadPriority)}>{client.leadPriority}</span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-[12.5px]">
                        <span className={getSalesStatusTextClass(client.salesStatus)}>{client.salesStatus}</span>
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onViewClient(client.id)}
                            title="View profile"
                            aria-label={`View ${client.hospitalName}`}
                            className="p-1.5 rounded-md text-[#52647C] hover:text-[#020B2D] hover:bg-[#EAF1F8] cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {!showArchived && canWrite && (
                            <button
                              type="button"
                              onClick={() => onEditClient(client)}
                              title="Edit client"
                              aria-label={`Edit ${client.hospitalName}`}
                              className="p-1.5 rounded-md text-[#52647C] hover:text-[#020B2D] hover:bg-[#EAF1F8] cursor-pointer"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          )}
                          {!showArchived && canArchive && (
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(client)}
                              title="Archive client"
                              aria-label={`Archive ${client.hospitalName}`}
                              className="p-1.5 rounded-md text-[#7386A3] hover:text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                          {showArchived && isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleRestore(client)}
                              title="Restore client"
                              aria-label={`Restore ${client.hospitalName}`}
                              className="px-2 py-1 rounded-md text-[12px] font-medium text-[#067647] hover:bg-emerald-50 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ArchiveRestore className="w-3.5 h-3.5" />
                              <span>Restore</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Scannable Card List */}
            <div className="md:hidden divide-y divide-[#EEF3F9]">
              {clients.map((client) => (
                <div
                  key={client.id}
                  onClick={() => onViewClient(client.id)}
                  className="p-4 hover:bg-[#F7FBFF] active:bg-[#F0F6FC] cursor-pointer space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-[15px] text-[#020B2D] truncate">
                        {client.hospitalName}
                      </div>
                      <div className="text-[13px] text-[#52647C] mt-0.5">
                        {client.fullName} · {client.city}
                      </div>
                    </div>
                    <span className={`text-[12px] shrink-0 ${getPriorityTextClass(client.leadPriority)}`}>
                      {client.leadPriority}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-[#647690]">
                    <span className="font-mono text-[#0F1C36] tabular-nums">{client.mobileNumber}</span>
                    <span aria-hidden="true">·</span>
                    <span className={getSalesStatusTextClass(client.salesStatus)}>{client.salesStatus}</span>
                    {client.followUpDate && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[12px] tabular-nums">
                          Follow-up {formatDate(client.followUpDate)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Pagination Bar */}
            <div className="px-4 py-3 border-t border-[#E6EEF7] bg-[#F9FBFD] flex items-center justify-between text-[12.5px] text-[#52647C]">
              <span className="tabular-nums">
                Page {page} of {totalPages} · {total.toLocaleString('en-IN')} total
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-2.5 rounded-md border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] disabled:opacity-45 inline-flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="h-8 px-2.5 rounded-md border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] disabled:opacity-45 inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Soft Delete Confirmation Dialog */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-[#020B2D]/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#DCE6F2] max-w-md w-full p-6">
            <h3 className="font-display text-lg font-bold text-[#020B2D]">Archive client record?</h3>
            <p className="text-[13.5px] text-[#52647C] mt-2 leading-relaxed">
              <strong className="text-[#020B2D]">{confirmDelete.hospitalName}</strong> ({confirmDelete.leadCode}) will be moved to the Archived list using soft deletion. No data is permanently deleted, and administrators can restore this record anytime.
            </p>
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                disabled={deleting}
                className="h-9 px-4 rounded-lg border border-[#CFDCEB] text-[13px] font-medium text-[#020B2D] hover:bg-[#F4F8FC] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSoftDelete}
                disabled={deleting}
                className="h-9 px-4 rounded-lg bg-red-700 hover:bg-red-800 text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'Archiving…' : 'Archive Record'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
