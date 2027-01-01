import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArchiveRestore,
  ArrowLeft,
  Edit3,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import {
  formatDate,
  formatDateTime,
  getFollowUpStatusTextClass,
  getPriorityTextClass,
  getSalesStatusTextClass,
  humanizeFieldName,
} from '../lib/formatters.ts';
import {
  FOLLOW_UP_ENTRY_TYPES,
  FOLLOW_UP_STATUSES,
  LEAD_PRIORITIES,
  SALES_STATUSES,
  type AuditLogRecord,
  type ClientContactRecord,
  type ClientFollowUpRecord,
  type ClientRecord,
} from '../shared/crm-constants.ts';

interface ClientProfileViewProps {
  clientId: number;
  refreshSignal: number;
  userRole: string;
  onBack: () => void;
  onEdit: (client: ClientRecord) => void;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onDataChanged: () => void;
}

export function ClientProfileView({
  clientId,
  refreshSignal,
  userRole,
  onBack,
  onEdit,
  onNotify,
  onDataChanged,
}: ClientProfileViewProps) {
  const [client, setClient] = useState<ClientRecord | null>(null);
  const [contacts, setContacts] = useState<ClientContactRecord[]>([]);
  const [followUps, setFollowUps] = useState<ClientFollowUpRecord[]>([]);
  const [activity, setActivity] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showAddContact, setShowAddContact] = useState(false);
  const [ctName, setCtName] = useState('');
  const [ctRole, setCtRole] = useState('');
  const [ctMobile, setCtMobile] = useState('');
  const [ctWhatsapp, setCtWhatsapp] = useState('');
  const [ctEmail, setCtEmail] = useState('');
  const [savingContact, setSavingContact] = useState(false);

  const [fuType, setFuType] = useState('Call');
  const [fuSummary, setFuSummary] = useState('');
  const [fuNotes, setFuNotes] = useState('');
  const [fuOutcome, setFuOutcome] = useState('');
  const [fuNextDate, setFuNextDate] = useState('');
  const [fuStatus, setFuStatus] = useState('Completed');
  const [fuSalesStatus, setFuSalesStatus] = useState('');
  const [fuPriority, setFuPriority] = useState('');
  const [savingFu, setSavingFu] = useState(false);

  const canWrite = userRole === 'admin' || userRole === 'manager' || userRole === 'sales';
  const canArchive = userRole === 'admin' || userRole === 'manager';
  const isAdmin = userRole === 'admin';

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        client: ClientRecord;
        contacts: ClientContactRecord[];
        followUps: ClientFollowUpRecord[];
        activityHistory: AuditLogRecord[];
      }>(`/api/clients/${clientId}`);
      setClient(res.client);
      setContacts(res.contacts);
      setFollowUps(res.followUps);
      setActivity(res.activityHistory);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load client profile.');
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail, refreshSignal]);

  async function handleAddContact(e: FormEvent) {
    e.preventDefault();
    if (!ctName.trim() || !ctMobile.trim()) return;
    setSavingContact(true);
    try {
      await apiFetch(`/api/clients/${clientId}/contacts`, {
        method: 'POST',
        body: JSON.stringify({
          fullName: ctName.trim(),
          designation: ctRole.trim() || null,
          mobileNumber: ctMobile.trim(),
          whatsappNumber: ctWhatsapp.trim() || null,
          email: ctEmail.trim() || null,
        }),
      });
      setCtName('');
      setCtRole('');
      setCtMobile('');
      setCtWhatsapp('');
      setCtEmail('');
      setShowAddContact(false);
      onNotify('success', 'Contact person saved to database.');
      onDataChanged();
      loadDetail();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to add contact.');
    } finally {
      setSavingContact(false);
    }
  }

  async function handleRemoveContact(contactId: number) {
    try {
      await apiFetch(`/api/clients/${clientId}/contacts/${contactId}`, { method: 'DELETE' });
      onNotify('success', 'Contact person removed.');
      onDataChanged();
      loadDetail();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to remove contact.');
    }
  }

  async function handleAddFollowUp(e: FormEvent) {
    e.preventDefault();
    if (!fuSummary.trim()) return;
    setSavingFu(true);
    try {
      await apiFetch(`/api/clients/${clientId}/follow-ups`, {
        method: 'POST',
        body: JSON.stringify({
          entryType: fuType,
          summary: fuSummary.trim(),
          detailedNotes: fuNotes.trim() || null,
          outcome: fuOutcome.trim() || null,
          nextFollowUpDate: fuNextDate || null,
          followUpStatus: fuStatus,
          ...(fuSalesStatus ? { updateClientSalesStatus: fuSalesStatus } : {}),
          ...(fuPriority ? { updateClientPriority: fuPriority } : {}),
        }),
      });
      setFuSummary('');
      setFuNotes('');
      setFuOutcome('');
      setFuNextDate('');
      setFuSalesStatus('');
      setFuPriority('');
      onNotify('success', 'Follow-up saved and synced across devices.');
      onDataChanged();
      loadDetail();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save follow-up.');
    } finally {
      setSavingFu(false);
    }
  }

  async function handleArchive() {
    if (!client) return;
    try {
      await apiFetch(`/api/clients/${client.id}`, { method: 'DELETE' });
      onNotify('success', `${client.hospitalName} archived safely.`);
      onDataChanged();
      loadDetail();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to archive record.');
    }
  }

  async function handleRestore() {
    if (!client) return;
    try {
      await apiFetch(`/api/clients/${client.id}/restore`, { method: 'POST' });
      onNotify('success', `${client.hospitalName} restored.`);
      onDataChanged();
      loadDetail();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to restore record.');
    }
  }

  if (loading && !client) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-40 bg-[#E8F0F8] rounded animate-pulse" />
        <div className="h-44 bg-white border border-[#DCE6F2] rounded-xl animate-pulse" />
        <div className="h-64 bg-white border border-[#DCE6F2] rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error || !client) {
    return (
      <div className="space-y-4">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-[#52647C] hover:text-[#020B2D] cursor-pointer">
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Clients</span>
        </button>
        <div className="p-6 bg-white border border-red-200 rounded-xl text-red-800 text-sm">
          {error || 'Client record not found.'}
        </div>
      </div>
    );
  }

  const whatsappDigits = (client.whatsappNumber || client.mobileNumber).replace(/\D/g, '');
  const telHref = `tel:${client.mobileNumber.replace(/[^\d+]/g, '')}`;
  const waHref = whatsappDigits.length >= 10 ? `https://wa.me/${whatsappDigits.length === 10 ? `91${whatsappDigits}` : whatsappDigits}` : null;

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-[#52647C] hover:text-[#020B2D] self-start cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Clients</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={telHref}
            className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] text-[#020B2D] text-[13px] font-medium inline-flex items-center gap-1.5"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Call</span>
          </a>
          {waHref && (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] text-[#020B2D] text-[13px] font-medium inline-flex items-center gap-1.5"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </a>
          )}
          {client.email && (
            <a
              href={`mailto:${client.email}`}
              className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] text-[#020B2D] text-[13px] font-medium inline-flex items-center gap-1.5"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Email</span>
            </a>
          )}
          {canWrite && !client.isDeleted && (
            <button
              type="button"
              onClick={() => onEdit(client)}
              className="h-9 px-4 rounded-lg bg-[#020B2D] hover:bg-[#0A1845] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5 text-[#12D9FF]" />
              <span>Edit Profile</span>
            </button>
          )}
          {!client.isDeleted && canArchive && (
            <button
              type="button"
              onClick={handleArchive}
              className="h-9 px-3 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Archive</span>
            </button>
          )}
          {client.isDeleted && isAdmin && (
            <button
              type="button"
              onClick={handleRestore}
              className="h-9 px-3 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArchiveRestore className="w-3.5 h-3.5" />
              <span>Restore</span>
            </button>
          )}
        </div>
      </div>

      {/* Hero Summary Card */}
      <div className="bg-white border border-[#DCE6F2] rounded-xl p-6">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 pb-5 border-b border-[#EEF3F9]">
          <div>
            <div className="text-[12.5px] font-mono text-[#647690] mb-1">
              {client.leadCode} · v{client.version} · {client.leadSource}
              {client.isDeleted ? ' · Archived' : ''}
            </div>
            <h1 className="font-display text-2xl font-bold text-[#020B2D] tracking-[-0.02em]">
              {client.hospitalName}
            </h1>
            <p className="text-[14px] text-[#52647C] mt-1">
              {client.fullName} · {client.clientType} · {client.city}
              {client.state ? `, ${client.state}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
            <div>
              <div className="text-[11.5px] text-[#7386A3]">Priority</div>
              <div className={getPriorityTextClass(client.leadPriority)}>{client.leadPriority}</div>
            </div>
            <div>
              <div className="text-[11.5px] text-[#7386A3]">Sales Status</div>
              <div className={getSalesStatusTextClass(client.salesStatus)}>{client.salesStatus}</div>
            </div>
            <div>
              <div className="text-[11.5px] text-[#7386A3]">Follow-up</div>
              <div className={getFollowUpStatusTextClass(client.followUpStatus)}>
                {client.followUpDate ? `${formatDate(client.followUpDate)} (${client.followUpStatus})` : client.followUpStatus}
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-5 pt-5 text-[13px]">
          <div>
            <div className="text-[11.5px] text-[#7386A3]">Mobile / WhatsApp</div>
            <div className="font-mono text-[#020B2D] mt-0.5 tabular-nums">{client.mobileNumber}</div>
            {client.whatsappNumber && client.whatsappNumber !== client.mobileNumber && (
              <div className="font-mono text-[12px] text-[#647690] tabular-nums">WA: {client.whatsappNumber}</div>
            )}
          </div>
          <div>
            <div className="text-[11.5px] text-[#7386A3]">Facility Size</div>
            <div className="text-[#020B2D] mt-0.5 tabular-nums">
              {client.hospitalType}
              {client.numberOfBeds !== null ? ` · ${client.numberOfBeds} beds` : ''}
              {client.numberOfDoctors !== null ? ` · ${client.numberOfDoctors} doctors` : ''}
            </div>
          </div>
          <div>
            <div className="text-[11.5px] text-[#7386A3]">Budget Range</div>
            <div className="text-[#020B2D] mt-0.5">{client.budgetRange || 'To be discussed'}</div>
          </div>
          <div>
            <div className="text-[11.5px] text-[#7386A3]">Assigned Team Member</div>
            <div className="text-[#020B2D] mt-0.5">{client.assignedTo || 'Unassigned'}</div>
          </div>
        </div>
      </div>

      {/* Main Two-Column Content */}
      <div className="grid lg:grid-cols-12 gap-5">
        {/* Left Column: Complete Details & Contacts */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white border border-[#DCE6F2] rounded-xl p-5 space-y-4">
            <h2 className="font-display text-[15px] font-semibold text-[#020B2D]">Hospital &amp; Requirement Details</h2>
            <dl className="space-y-3 text-[13px]">
              <div>
                <dt className="text-[#7386A3] text-[12px]">Email</dt>
                <dd className="text-[#0F1C36] mt-0.5">{client.email || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#7386A3] text-[12px]">Complete Address</dt>
                <dd className="text-[#0F1C36] mt-0.5">{client.completeAddress || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#7386A3] text-[12px]">Current HMS Software</dt>
                <dd className="text-[#0F1C36] mt-0.5">{client.currentSoftware || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#7386A3] text-[12px]">Meeting Date</dt>
                <dd className="font-mono text-[#0F1C36] mt-0.5 tabular-nums">{formatDate(client.meetingDate)}</dd>
              </div>
              <div>
                <dt className="text-[#7386A3] text-[12px]">Interested Features</dt>
                <dd className="text-[#0F1C36] mt-0.5 leading-relaxed">
                  {client.interestedFeatures.length > 0 ? client.interestedFeatures.join(' · ') : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[#7386A3] text-[12px]">HMS Requirements</dt>
                <dd className="text-[#0F1C36] mt-0.5 whitespace-pre-line leading-relaxed">{client.hmsRequirements || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#7386A3] text-[12px]">Discussion Notes</dt>
                <dd className="text-[#0F1C36] mt-0.5 whitespace-pre-line leading-relaxed">{client.discussionNotes || '—'}</dd>
              </div>
              <div>
                <dt className="text-[#7386A3] text-[12px]">Additional Remarks</dt>
                <dd className="text-[#0F1C36] mt-0.5 whitespace-pre-line leading-relaxed">{client.additionalRemarks || '—'}</dd>
              </div>
              <div className="pt-2 border-t border-[#EEF3F9] flex items-center justify-between text-[11.5px] text-[#7386A3]">
                <span>Created {formatDateTime(client.createdAt)}</span>
                <span>Updated {formatDateTime(client.updatedAt)}</span>
              </div>
            </dl>
          </div>

          {/* Multiple Contact Persons */}
          <div className="bg-white border border-[#DCE6F2] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6EEF7] flex items-center justify-between">
              <div>
                <h2 className="font-display text-[15px] font-semibold text-[#020B2D]">
                  Additional Contacts ({contacts.length})
                </h2>
                <p className="text-[12px] text-[#647690]">Other stakeholders at this hospital</p>
              </div>
              {canWrite && (
                <button
                  type="button"
                  onClick={() => setShowAddContact((v) => !v)}
                  className="h-8 px-2.5 rounded-lg border border-[#CFDCEB] text-[12px] font-medium text-[#020B2D] hover:bg-[#F4F8FC] inline-flex items-center gap-1 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{showAddContact ? 'Close' : 'Add'}</span>
                </button>
              )}
            </div>

            {showAddContact && (
              <form onSubmit={handleAddContact} className="p-4 border-b border-[#E6EEF7] bg-[#F9FBFD] space-y-2.5">
                <input
                  type="text"
                  required
                  value={ctName}
                  onChange={(e) => setCtName(e.target.value)}
                  placeholder="Contact full name *"
                  className="w-full h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white text-[13px]"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={ctRole}
                    onChange={(e) => setCtRole(e.target.value)}
                    placeholder="Designation"
                    className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white text-[13px]"
                  />
                  <input
                    type="tel"
                    required
                    value={ctMobile}
                    onChange={(e) => setCtMobile(e.target.value)}
                    placeholder="Mobile *"
                    className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white text-[13px] font-mono"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="tel"
                    value={ctWhatsapp}
                    onChange={(e) => setCtWhatsapp(e.target.value)}
                    placeholder="WhatsApp"
                    className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white text-[13px] font-mono"
                  />
                  <input
                    type="email"
                    value={ctEmail}
                    onChange={(e) => setCtEmail(e.target.value)}
                    placeholder="Email"
                    className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white text-[13px]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingContact}
                  className="h-9 px-4 rounded-lg bg-[#020B2D] text-white text-[12.5px] font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingContact ? 'Saving…' : 'Save Contact Person'}
                </button>
              </form>
            )}

            {contacts.length === 0 ? (
              <div className="p-6 text-center text-[13px] text-[#7386A3]">
                No additional contacts added yet.
              </div>
            ) : (
              <div className="divide-y divide-[#EEF3F9]">
                {contacts.map((ct) => (
                  <div key={ct.id} className="px-5 py-3.5 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-[13.5px] font-semibold text-[#020B2D]">
                        {ct.fullName}
                        {ct.designation ? <span className="font-normal text-[#52647C]"> · {ct.designation}</span> : null}
                      </div>
                      <div className="text-[12.5px] text-[#52647C] font-mono mt-0.5 tabular-nums">
                        {ct.mobileNumber}
                        {ct.email ? ` · ${ct.email}` : ''}
                      </div>
                    </div>
                    {canArchive && (
                      <button
                        type="button"
                        onClick={() => handleRemoveContact(ct.id)}
                        className="p-1.5 text-[#8A9BB5] hover:text-red-700 cursor-pointer"
                        aria-label={`Remove ${ct.fullName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Follow-up History & Audit Timeline */}
        <div className="lg:col-span-7 space-y-5">
          {/* Add Follow-up Form */}
          {canWrite && (
            <form onSubmit={handleAddFollowUp} className="bg-white border border-[#DCE6F2] rounded-xl p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-[15px] font-semibold text-[#020B2D]">
                  Log Follow-up / Discussion Note
                </h2>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <select
                  value={fuType}
                  onChange={(e) => setFuType(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-[#CFDCEB] bg-white text-[13px]"
                >
                  {FOLLOW_UP_ENTRY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={fuSummary}
                  onChange={(e) => setFuSummary(e.target.value)}
                  placeholder="Summary (e.g. Demo completed with director)"
                  className="sm:col-span-2 h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white text-[13px]"
                />
              </div>
              <textarea
                rows={2}
                value={fuNotes}
                onChange={(e) => setFuNotes(e.target.value)}
                placeholder="Detailed discussion notes, pricing feedback, questions asked…"
                className="w-full p-3 rounded-lg border border-[#CFDCEB] bg-white text-[13px]"
              />
              <div className="grid sm:grid-cols-4 gap-2.5">
                <input
                  type="date"
                  value={fuNextDate}
                  onChange={(e) => setFuNextDate(e.target.value)}
                  title="Next follow-up date"
                  className="h-9 px-2.5 rounded-lg border border-[#CFDCEB] bg-white text-[12.5px] font-mono"
                />
                <select
                  value={fuStatus}
                  onChange={(e) => setFuStatus(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-[#CFDCEB] bg-white text-[12.5px]"
                >
                  {FOLLOW_UP_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <select
                  value={fuSalesStatus}
                  onChange={(e) => setFuSalesStatus(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-[#CFDCEB] bg-white text-[12.5px]"
                >
                  <option value="">Keep sales status</option>
                  {SALES_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      Set: {s}
                    </option>
                  ))}
                </select>
                <select
                  value={fuPriority}
                  onChange={(e) => setFuPriority(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-[#CFDCEB] bg-white text-[12.5px]"
                >
                  <option value="">Keep priority</option>
                  {LEAD_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      Set: {p}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingFu}
                  className="h-9 px-4 rounded-lg bg-[#020B2D] hover:bg-[#0A1845] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5 text-[#12D9FF]" />
                  <span>{savingFu ? 'Saving…' : 'Save Follow-up'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Follow-up History List */}
          <div className="bg-white border border-[#DCE6F2] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6EEF7]">
              <h2 className="font-display text-[15px] font-semibold text-[#020B2D]">
                Follow-up History ({followUps.length})
              </h2>
            </div>
            {followUps.length === 0 ? (
              <div className="p-8 text-center text-[13px] text-[#7386A3]">
                No follow-up interactions logged yet.
              </div>
            ) : (
              <div className="divide-y divide-[#EEF3F9]">
                {followUps.map((f) => (
                  <div key={f.id} className="px-5 py-4 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[13.5px] font-semibold text-[#020B2D]">
                        {f.entryType}: {f.summary}
                      </div>
                      <span className="font-mono text-[11.5px] text-[#7386A3] tabular-nums">
                        {formatDateTime(f.createdAt)}
                      </span>
                    </div>
                    {f.detailedNotes && (
                      <p className="text-[13px] text-[#3F516E] leading-relaxed whitespace-pre-line">
                        {f.detailedNotes}
                      </p>
                    )}
                    <div className="text-[12px] text-[#647690] flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span>Logged by {f.createdByName}</span>
                      <span aria-hidden="true">·</span>
                      <span className={getFollowUpStatusTextClass(f.followUpStatus)}>{f.followUpStatus}</span>
                      {f.nextFollowUpDate && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            Next: {formatDate(f.nextFollowUpDate)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Client Activity History / Audit Diff */}
          <div className="bg-white border border-[#DCE6F2] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6EEF7]">
              <h2 className="font-display text-[15px] font-semibold text-[#020B2D]">
                Audit &amp; Activity History ({activity.length})
              </h2>
            </div>
            {activity.length === 0 ? (
              <div className="p-8 text-center text-[13px] text-[#7386A3]">No activity recorded yet.</div>
            ) : (
              <div className="divide-y divide-[#EEF3F9]">
                {activity.map((item) => (
                  <div key={item.id} className="px-5 py-3.5 text-[13px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-[#020B2D]">{item.summary}</span>
                      <span className="font-mono text-[11.5px] text-[#7386A3] tabular-nums">
                        {formatDateTime(item.createdAt)}
                      </span>
                    </div>
                    <div className="text-[11.5px] text-[#647690] mt-0.5">
                      {item.actorName} ({item.actorEmail}) · {item.action}
                    </div>
                    {item.changes && (
                      <div className="mt-2 pt-2 border-t border-[#F0F5FA] space-y-1 text-[12px]">
                        {Object.entries(item.changes).map(([key, val]) => {
                          const v = val as { before?: unknown; after?: unknown };
                          return (
                            <div key={key} className="text-[#52647C]">
                              <span className="font-medium text-[#1F314F]">{humanizeFieldName(key)}:</span>{' '}
                              <span className="line-through text-[#8A9BB5]">{String(v?.before ?? 'empty')}</span>{' '}
                              → <span className="text-[#020B2D] font-medium">{String(v?.after ?? 'empty')}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
