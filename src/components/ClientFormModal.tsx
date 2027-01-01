import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Check, Plus, Trash2, X } from 'lucide-react';
import { ApiError, apiFetch } from '../lib/api.ts';
import {
  BUDGET_RANGES,
  CLIENT_TYPES,
  FOLLOW_UP_STATUSES,
  HMS_FEATURES,
  HOSPITAL_TYPES,
  LEAD_PRIORITIES,
  SALES_STATUSES,
  type ClientRecord,
} from '../shared/crm-constants.ts';

interface DuplicateMatch {
  id: number;
  leadCode: string;
  fullName: string;
  hospitalName: string;
  mobileNumber: string;
  email: string | null;
  city: string;
  salesStatus: string;
  isDeleted: boolean;
  reasons: string[];
}

interface ExtraContactDraft {
  fullName: string;
  designation: string;
  mobileNumber: string;
  whatsappNumber: string;
  email: string;
  notes: string;
}

interface ClientFormModalProps {
  existingClient: ClientRecord | null;
  defaultAssigneeName: string;
  isAdmin: boolean;
  onClose: () => void;
  onSaved: (client: ClientRecord, savedAt: string) => void;
}

export function ClientFormModal({
  existingClient,
  defaultAssigneeName,
  isAdmin,
  onClose,
  onSaved,
}: ClientFormModalProps) {
  const isEditing = Boolean(existingClient);
  const today = new Date().toISOString().slice(0, 10);

  const [fullName, setFullName] = useState(existingClient?.fullName || '');
  const [hospitalName, setHospitalName] = useState(existingClient?.hospitalName || '');
  const [mobileNumber, setMobileNumber] = useState(existingClient?.mobileNumber || '');
  const [whatsappNumber, setWhatsappNumber] = useState(existingClient?.whatsappNumber || '');
  const [email, setEmail] = useState(existingClient?.email || '');
  const [city, setCity] = useState(existingClient?.city || '');
  const [stateName, setStateName] = useState(existingClient?.state || '');
  const [completeAddress, setCompleteAddress] = useState(existingClient?.completeAddress || '');

  const [clientType, setClientType] = useState(existingClient?.clientType || 'Hospital Owner');
  const [hospitalType, setHospitalType] = useState(existingClient?.hospitalType || 'Multi-specialty');
  const [numberOfBeds, setNumberOfBeds] = useState(existingClient?.numberOfBeds?.toString() || '');
  const [numberOfDoctors, setNumberOfDoctors] = useState(existingClient?.numberOfDoctors?.toString() || '');
  const [currentSoftware, setCurrentSoftware] = useState(existingClient?.currentSoftware || '');

  const [hmsRequirements, setHmsRequirements] = useState(existingClient?.hmsRequirements || '');
  const [interestedFeatures, setInterestedFeatures] = useState<string[]>(existingClient?.interestedFeatures || []);
  const [budgetRange, setBudgetRange] = useState(existingClient?.budgetRange || '');
  const [discussionNotes, setDiscussionNotes] = useState(existingClient?.discussionNotes || '');

  const [meetingDate, setMeetingDate] = useState(existingClient?.meetingDate || today);
  const [leadSource, setLeadSource] = useState(existingClient?.leadSource || 'I-Hub Event');
  const [assignedTo, setAssignedTo] = useState(existingClient?.assignedTo || defaultAssigneeName);
  const [followUpDate, setFollowUpDate] = useState(existingClient?.followUpDate || '');
  const [followUpStatus, setFollowUpStatus] = useState(existingClient?.followUpStatus || 'Pending');
  const [leadPriority, setLeadPriority] = useState(existingClient?.leadPriority || 'Medium');
  const [salesStatus, setSalesStatus] = useState(existingClient?.salesStatus || 'New');
  const [additionalRemarks, setAdditionalRemarks] = useState(existingClient?.additionalRemarks || '');

  const [extraContacts, setExtraContacts] = useState<ExtraContactDraft[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicateMatch[]>([]);
  const [allowDuplicate, setAllowDuplicate] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictClient, setConflictClient] = useState<ClientRecord | null>(null);

  // Live duplicate check against PostgreSQL
  useEffect(() => {
    const mobileClean = mobileNumber.replace(/\D/g, '');
    const emailClean = email.trim();
    const hospClean = hospitalName.trim();
    if (mobileClean.length < 7 && !emailClean.includes('@') && hospClean.length < 3) {
      setDuplicates([]);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (mobileClean.length >= 7) params.set('mobile', mobileNumber);
        if (emailClean.includes('@')) params.set('email', emailClean);
        if (hospClean.length >= 3 && city.trim().length >= 2) {
          params.set('hospitalName', hospClean);
          params.set('city', city.trim());
        }
        if (existingClient?.id) params.set('excludeId', String(existingClient.id));
        const res = await apiFetch<{ duplicates: DuplicateMatch[] }>(
          `/api/clients/check-duplicate?${params.toString()}`,
        );
        setDuplicates(res.duplicates || []);
      } catch {
        // Silent background check
      }
    }, 450);

    return () => clearTimeout(timer);
  }, [mobileNumber, email, hospitalName, city, existingClient?.id]);

  function toggleFeature(feature: string) {
    setInterestedFeatures((prev) =>
      prev.includes(feature) ? prev.filter((f) => f !== feature) : [...prev, feature],
    );
  }

  function addContactRow() {
    setExtraContacts((prev) => [
      ...prev,
      { fullName: '', designation: '', mobileNumber: '', whatsappNumber: '', email: '', notes: '' },
    ]);
  }

  function updateContactRow(index: number, key: keyof ExtraContactDraft, value: string) {
    setExtraContacts((prev) => prev.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  }

  function removeContactRow(index: number) {
    setExtraContacts((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setConflictClient(null);

    if (!fullName.trim() || !hospitalName.trim() || !mobileNumber.trim() || !city.trim()) {
      setError('Client Name, Hospital Name, Mobile Number, and City are required.');
      return;
    }

    const basePayload = {
      fullName: fullName.trim(),
      hospitalName: hospitalName.trim(),
      mobileNumber: mobileNumber.trim(),
      whatsappNumber: whatsappNumber.trim() || null,
      email: email.trim() || null,
      city: city.trim(),
      state: stateName.trim() || null,
      completeAddress: completeAddress.trim() || null,
      clientType,
      hospitalType,
      numberOfBeds: numberOfBeds.trim() ? Number(numberOfBeds) : null,
      numberOfDoctors: numberOfDoctors.trim() ? Number(numberOfDoctors) : null,
      currentSoftware: currentSoftware.trim() || null,
      hmsRequirements: hmsRequirements.trim() || null,
      interestedFeatures,
      budgetRange: budgetRange || null,
      discussionNotes: discussionNotes.trim() || null,
      meetingDate: meetingDate || null,
      leadSource: leadSource.trim() || 'I-Hub Event',
      assignedTo: assignedTo.trim() || null,
      followUpDate: followUpDate || null,
      followUpStatus,
      leadPriority,
      salesStatus,
      additionalRemarks: additionalRemarks.trim() || null,
    };

    setSaving(true);
    try {
      if (isEditing && existingClient) {
        const res = await apiFetch<{ client: ClientRecord; savedAt: string; persisted: boolean }>(
          `/api/clients/${existingClient.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              ...basePayload,
              expectedVersion: existingClient.version,
            }),
          },
        );
        if (!res.persisted) {
          throw new Error('Server did not confirm database persistence.');
        }
        onSaved(res.client, res.savedAt);
      } else {
        const validContacts = extraContacts
          .filter((ct) => ct.fullName.trim() && ct.mobileNumber.trim())
          .map((ct) => ({
            fullName: ct.fullName.trim(),
            designation: ct.designation.trim() || null,
            mobileNumber: ct.mobileNumber.trim(),
            whatsappNumber: ct.whatsappNumber.trim() || null,
            email: ct.email.trim() || null,
            notes: ct.notes.trim() || null,
            isPrimary: false,
          }));

        const res = await apiFetch<{ client: ClientRecord; savedAt: string; persisted: boolean }>(
          '/api/clients',
          {
            method: 'POST',
            body: JSON.stringify({
              ...basePayload,
              contacts: validContacts,
              allowDuplicate,
            }),
          },
        );
        if (!res.persisted) {
          throw new Error('Server did not confirm database persistence.');
        }
        onSaved(res.client, res.savedAt);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        const latest = err.payload?.latestClient as ClientRecord | undefined;
        if (latest) setConflictClient(latest);
        setError(err.message);
      } else if (err instanceof ApiError && err.code === 'DUPLICATE_DETECTED') {
        const dups = err.payload?.duplicates as DuplicateMatch[] | undefined;
        if (dups) setDuplicates(dups);
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Database save failed. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  }

  function applyReloadedClient(latest: ClientRecord) {
    setFullName(latest.fullName);
    setHospitalName(latest.hospitalName);
    setMobileNumber(latest.mobileNumber);
    setWhatsappNumber(latest.whatsappNumber || '');
    setEmail(latest.email || '');
    setCity(latest.city);
    setStateName(latest.state || '');
    setCompleteAddress(latest.completeAddress || '');
    setClientType(latest.clientType);
    setHospitalType(latest.hospitalType);
    setNumberOfBeds(latest.numberOfBeds?.toString() || '');
    setNumberOfDoctors(latest.numberOfDoctors?.toString() || '');
    setCurrentSoftware(latest.currentSoftware || '');
    setHmsRequirements(latest.hmsRequirements || '');
    setInterestedFeatures(latest.interestedFeatures || []);
    setBudgetRange(latest.budgetRange || '');
    setDiscussionNotes(latest.discussionNotes || '');
    setMeetingDate(latest.meetingDate || today);
    setLeadSource(latest.leadSource);
    setAssignedTo(latest.assignedTo || '');
    setFollowUpDate(latest.followUpDate || '');
    setFollowUpStatus(latest.followUpStatus);
    setLeadPriority(latest.leadPriority);
    setSalesStatus(latest.salesStatus);
    setAdditionalRemarks(latest.additionalRemarks || '');
    setConflictClient(null);
    setError(null);
    onSaved(latest, latest.updatedAt);
  }

  const inputClass =
    'w-full h-10 px-3 rounded-lg border border-[#CFDCEB] bg-white text-[13.5px] text-[#020B2D] placeholder:text-[#8A9BB5] focus:outline-none focus:border-[#0095B8] focus:ring-2 focus:ring-[#12D9FF]/20';
  const labelClass = 'block text-[12.5px] font-medium text-[#2A3B59] mb-1.5';

  return (
    <div className="fixed inset-0 z-50 bg-[#020B2D]/50 flex items-center justify-end sm:justify-center sm:p-4">
      <div className="bg-white w-full max-w-4xl h-full sm:h-auto sm:max-h-[92vh] sm:rounded-xl border border-[#DCE6F2] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-[#E6EEF7] flex items-center justify-between shrink-0 bg-white">
          <div>
            <h2 className="font-display text-lg font-bold text-[#020B2D]">
              {isEditing ? `Edit Client — ${existingClient?.leadCode}` : 'Register I-Hub Interested Client'}
            </h2>
            <p className="text-[12.5px] text-[#52647C] mt-0.5">
              Changes are saved directly to the centralized PostgreSQL database.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close form"
            className="p-2 rounded-lg text-[#52647C] hover:text-[#020B2D] hover:bg-[#F0F5FA] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-7">
          {error && (
            <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-[13px] text-red-800 space-y-2">
              <div className="font-medium">{error}</div>
              {conflictClient && (
                <button
                  type="button"
                  onClick={() => applyReloadedClient(conflictClient)}
                  className="px-3 py-1.5 rounded-md bg-white border border-red-300 text-red-800 text-[12px] font-semibold hover:bg-red-100 cursor-pointer"
                >
                  Reload Latest Server Version (v{conflictClient.version})
                </button>
              )}
            </div>
          )}

          {duplicates.length > 0 && (
            <div className="p-4 rounded-lg border border-amber-300 bg-amber-50 text-[13px] text-amber-950 space-y-2">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>Possible duplicate record detected in database</span>
              </div>
              <div className="space-y-1 pl-6">
                {duplicates.map((d) => (
                  <div key={d.id} className="text-[12.5px]">
                    <span className="font-semibold">{d.hospitalName}</span> — {d.fullName} ({d.mobileNumber}) ·{' '}
                    <span className="font-mono text-[11.5px]">{d.leadCode}</span> ·{' '}
                    <span className="text-amber-800">{d.reasons.join(', ')}</span>
                    {d.isDeleted ? ' (currently archived)' : ''}
                  </div>
                ))}
              </div>
              {!isEditing && isAdmin && (
                <label className="flex items-center gap-2 pl-6 pt-1 cursor-pointer text-[12.5px] font-medium">
                  <input
                    type="checkbox"
                    checked={allowDuplicate}
                    onChange={(e) => setAllowDuplicate(e.target.checked)}
                    className="rounded border-amber-400"
                  />
                  <span>Admin override: save as a separate record anyway</span>
                </label>
              )}
            </div>
          )}

          {/* Section 1: Contact & Hospital */}
          <section className="space-y-4">
            <h3 className="font-display text-[14px] font-bold text-[#020B2D] pb-2 border-b border-[#EEF3F9]">
              1. Client &amp; Hospital Information
            </h3>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Client Full Name *</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Dr. / Mr. / Ms. full name"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Hospital / Clinic Name *</label>
                <input
                  type="text"
                  required
                  value={hospitalName}
                  onChange={(e) => setHospitalName(e.target.value)}
                  placeholder="Hospital or clinic name"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Mobile Number *</label>
                <input
                  type="tel"
                  required
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  placeholder="+91 XXXXX XXXXX"
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className={labelClass}>WhatsApp Number</label>
                <input
                  type="tel"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  placeholder="Same as mobile or alternate"
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className={labelClass}>Email Address</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="contact@hospital.com"
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelClass}>City *</label>
                  <input
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="City"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>State</label>
                  <input
                    type="text"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    placeholder="State"
                    className={inputClass}
                  />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>Complete Address</label>
                <input
                  type="text"
                  value={completeAddress}
                  onChange={(e) => setCompleteAddress(e.target.value)}
                  placeholder="Street, area, landmark, pincode"
                  className={inputClass}
                />
              </div>
            </div>
          </section>

          {/* Section 2: Facility Profile */}
          <section className="space-y-4">
            <h3 className="font-display text-[14px] font-bold text-[#020B2D] pb-2 border-b border-[#EEF3F9]">
              2. Facility Profile &amp; Classification
            </h3>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className={labelClass}>Client Type</label>
                <select value={clientType} onChange={(e) => setClientType(e.target.value)} className={inputClass}>
                  {CLIENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Hospital Type</label>
                <select value={hospitalType} onChange={(e) => setHospitalType(e.target.value)} className={inputClass}>
                  {HOSPITAL_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Number of Beds</label>
                <input
                  type="number"
                  min={0}
                  value={numberOfBeds}
                  onChange={(e) => setNumberOfBeds(e.target.value)}
                  placeholder="e.g. 50"
                  className={`${inputClass} tabular-nums`}
                />
              </div>
              <div>
                <label className={labelClass}>Number of Doctors</label>
                <input
                  type="number"
                  min={0}
                  value={numberOfDoctors}
                  onChange={(e) => setNumberOfDoctors(e.target.value)}
                  placeholder="e.g. 12"
                  className={`${inputClass} tabular-nums`}
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4">
                <label className={labelClass}>Current Hospital Management Software</label>
                <input
                  type="text"
                  value={currentSoftware}
                  onChange={(e) => setCurrentSoftware(e.target.value)}
                  placeholder="Existing software name, paper-based, Excel, etc."
                  className={inputClass}
                />
              </div>
            </div>
          </section>

          {/* Section 3: Requirements & Features */}
          <section className="space-y-4">
            <h3 className="font-display text-[14px] font-bold text-[#020B2D] pb-2 border-b border-[#EEF3F9]">
              3. HMS Requirements &amp; Interested Features
            </h3>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Budget Range</label>
                <select value={budgetRange} onChange={(e) => setBudgetRange(e.target.value)} className={inputClass}>
                  <option value="">Select budget range</option>
                  {BUDGET_RANGES.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Lead Source</label>
                <input
                  type="text"
                  value={leadSource}
                  onChange={(e) => setLeadSource(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>Interested HMS Features</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
                  {HMS_FEATURES.map((feat) => {
                    const selected = interestedFeatures.includes(feat);
                    return (
                      <button
                        key={feat}
                        type="button"
                        onClick={() => toggleFeature(feat)}
                        className={`text-left px-3 py-2 rounded-lg border text-[12.5px] flex items-center gap-2 transition-colors cursor-pointer ${
                          selected
                            ? 'border-[#020B2D] bg-[#F0F7FC] text-[#020B2D] font-medium'
                            : 'border-[#DCE6F2] bg-white text-[#52647C] hover:border-[#A9BDD6]'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded shrink-0 flex items-center justify-center border ${
                            selected ? 'bg-[#020B2D] border-[#020B2D] text-[#12D9FF]' : 'border-[#B8CBE0]'
                          }`}
                        >
                          {selected && <Check className="w-3 h-3" />}
                        </span>
                        <span className="truncate">{feat}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>HMS Requirements</label>
                <textarea
                  rows={2}
                  value={hmsRequirements}
                  onChange={(e) => setHmsRequirements(e.target.value)}
                  placeholder="Key modules, migration needs, integrations, or compliance requirements"
                  className="w-full p-3 rounded-lg border border-[#CFDCEB] bg-white text-[13.5px] text-[#020B2D] placeholder:text-[#8A9BB5] focus:outline-none focus:border-[#0095B8] focus:ring-2 focus:ring-[#12D9FF]/20"
                />
              </div>
              <div className="sm:col-span-2">
                <label className={labelClass}>Client Requirements / Discussion Notes</label>
                <textarea
                  rows={3}
                  value={discussionNotes}
                  onChange={(e) => setDiscussionNotes(e.target.value)}
                  placeholder="Capture key points discussed during the I-Hub meeting…"
                  className="w-full p-3 rounded-lg border border-[#CFDCEB] bg-white text-[13.5px] text-[#020B2D] placeholder:text-[#8A9BB5] focus:outline-none focus:border-[#0095B8] focus:ring-2 focus:ring-[#12D9FF]/20"
                />
              </div>
            </div>
          </section>

          {/* Section 4: Pipeline & Follow-up */}
          <section className="space-y-4">
            <h3 className="font-display text-[14px] font-bold text-[#020B2D] pb-2 border-b border-[#EEF3F9]">
              4. Pipeline, Ownership &amp; Follow-up
            </h3>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className={labelClass}>Meeting Date</label>
                <input
                  type="date"
                  value={meetingDate}
                  onChange={(e) => setMeetingDate(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className={labelClass}>Follow-up Date</label>
                <input
                  type="date"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>
              <div>
                <label className={labelClass}>Assigned Team Member</label>
                <input
                  type="text"
                  value={assignedTo}
                  onChange={(e) => setAssignedTo(e.target.value)}
                  placeholder="Team member name"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Follow-up Status</label>
                <select value={followUpStatus} onChange={(e) => setFollowUpStatus(e.target.value)} className={inputClass}>
                  {FOLLOW_UP_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Lead Priority</label>
                <select value={leadPriority} onChange={(e) => setLeadPriority(e.target.value)} className={inputClass}>
                  {LEAD_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Sales Status</label>
                <select value={salesStatus} onChange={(e) => setSalesStatus(e.target.value)} className={inputClass}>
                  {SALES_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className={labelClass}>Additional Remarks</label>
                <textarea
                  rows={2}
                  value={additionalRemarks}
                  onChange={(e) => setAdditionalRemarks(e.target.value)}
                  placeholder="Decision timeline, branch count, demo preferences, or other notes"
                  className="w-full p-3 rounded-lg border border-[#CFDCEB] bg-white text-[13.5px] text-[#020B2D] placeholder:text-[#8A9BB5] focus:outline-none focus:border-[#0095B8] focus:ring-2 focus:ring-[#12D9FF]/20"
                />
              </div>
            </div>
          </section>

          {/* Section 5: Additional Contact Persons (Create mode) */}
          {!isEditing && (
            <section className="space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-[#EEF3F9]">
                <div>
                  <h3 className="font-display text-[14px] font-bold text-[#020B2D]">
                    5. Additional Hospital Contact Persons
                  </h3>
                  <p className="text-[12px] text-[#647690]">Add IT head, administrator, purchase manager, or co-directors for the same hospital.</p>
                </div>
                <button
                  type="button"
                  onClick={addContactRow}
                  className="h-8 px-3 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] text-[#020B2D] text-[12.5px] font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Contact</span>
                </button>
              </div>
              {extraContacts.length === 0 ? (
                <p className="text-[12.5px] text-[#7386A3] py-1">
                  Optional — you can also add more contact persons later from the client profile.
                </p>
              ) : (
                <div className="space-y-3">
                  {extraContacts.map((ct, idx) => (
                    <div key={idx} className="p-4 rounded-lg border border-[#DCE6F2] bg-[#F9FBFD] space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[12.5px] font-semibold text-[#020B2D]">Contact Person #{idx + 1}</span>
                        <button
                          type="button"
                          onClick={() => removeContactRow(idx)}
                          className="text-[#7386A3] hover:text-red-700 p-1 cursor-pointer"
                          aria-label="Remove contact"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid sm:grid-cols-3 gap-3">
                        <input
                          type="text"
                          value={ct.fullName}
                          onChange={(e) => updateContactRow(idx, 'fullName', e.target.value)}
                          placeholder="Full name"
                          className={inputClass}
                        />
                        <input
                          type="text"
                          value={ct.designation}
                          onChange={(e) => updateContactRow(idx, 'designation', e.target.value)}
                          placeholder="Designation (e.g. IT Head)"
                          className={inputClass}
                        />
                        <input
                          type="tel"
                          value={ct.mobileNumber}
                          onChange={(e) => updateContactRow(idx, 'mobileNumber', e.target.value)}
                          placeholder="Mobile number"
                          className={`${inputClass} font-mono`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </form>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-[#E6EEF7] bg-[#F9FBFD] flex items-center justify-between gap-3 shrink-0">
          <div className="text-[12px] text-[#647690]">
            {isEditing ? `Editing version v${existingClient?.version}` : 'Required fields marked with *'}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="h-10 px-4 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] text-[#020B2D] text-[13.5px] font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={(e) => handleSubmit(e as unknown as FormEvent)}
              disabled={saving}
              className="h-10 px-5 rounded-lg bg-[#020B2D] hover:bg-[#0A1845] disabled:opacity-60 text-white text-[13.5px] font-semibold cursor-pointer"
            >
              {saving ? 'Saving to PostgreSQL…' : isEditing ? 'Save Changes' : 'Save Client Lead'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
