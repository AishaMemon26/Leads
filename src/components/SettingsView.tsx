import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  DatabaseBackup,
  Laptop,
  RefreshCw,
  ShieldCheck,
  Upload,
  UserPlus,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { formatDateTime } from '../lib/formatters.ts';
import { USER_ROLES, type AuthUser, type UserRole } from '../shared/crm-constants.ts';

interface TeamMember {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  hasPassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

interface SessionItem {
  id: number;
  deviceLabel: string;
  ipAddress: string | null;
  lastActiveAt: string;
  expiresAt: string;
  createdAt: string;
  isCurrent: boolean;
}

interface BackupSnapshot {
  id: number;
  label: string;
  clientCount: number;
  contactCount: number;
  followUpCount: number;
  checksumSha256: string;
  createdByEmail: string;
  createdAt: string;
}

interface SettingsViewProps {
  currentUser: AuthUser;
  lastSyncAt: string | null;
  onManualSync: () => Promise<void>;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onDataChanged: () => void;
}

export function SettingsView({
  currentUser,
  lastSyncAt,
  onManualSync,
  onNotify,
  onDataChanged,
}: SettingsViewProps) {
  const isAdmin = currentUser.role === 'admin';
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [backups, setBackups] = useState<BackupSnapshot[]>([]);
  const [syncing, setSyncing] = useState(false);

  // Add user form
  const [showAddUser, setShowAddUser] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('sales');
  const [newPassword, setNewPassword] = useState('');
  const [savingUser, setSavingUser] = useState(false);

  // Admin set password for another team member
  const [resetUserId, setResetUserId] = useState<number | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [savingReset, setSavingReset] = useState(false);

  // Password change
  const [currentPassword, setCurrentPassword] = useState('');
  const [updatedPassword, setUpdatedPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);

  // Backup / restore
  const [exportingBackup, setExportingBackup] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [usersRes, sessRes] = await Promise.all([
        apiFetch<{ users: TeamMember[] }>('/api/users'),
        apiFetch<{ sessions: SessionItem[] }>('/api/auth/sessions'),
      ]);
      setTeam(usersRes.users);
      setSessions(sessRes.sessions);
      if (isAdmin) {
        const bkRes = await apiFetch<{ snapshots: BackupSnapshot[] }>('/api/backups');
        setBackups(bkRes.snapshots);
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to load settings data.');
    }
  }, [isAdmin, onNotify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleSyncClick() {
    setSyncing(true);
    try {
      await onManualSync();
      await loadAll();
    } finally {
      setSyncing(false);
    }
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setSavingUser(true);
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          email: newEmail.trim(),
          fullName: newName.trim(),
          role: newRole,
          password: newPassword.trim() || undefined,
        }),
      });
      setNewEmail('');
      setNewName('');
      setNewPassword('');
      setShowAddUser(false);
      onNotify('success', 'Authorized team member added.');
      loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to add team member.');
    } finally {
      setSavingUser(false);
    }
  }

  async function handleToggleUserActive(member: TeamMember) {
    try {
      await apiFetch(`/api/users/${member.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !member.isActive }),
      });
      onNotify('success', `${member.fullName} is now ${member.isActive ? 'deactivated' : 'active'}.`);
      loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update user status.');
    }
  }

  async function handleRevokeSession(id: number) {
    try {
      await apiFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });
      onNotify('success', 'Device session signed out.');
      loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to revoke session.');
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (updatedPassword !== confirmPassword) {
      onNotify('error', 'New password and confirmation do not match.');
      return;
    }
    setChangingPwd(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword,
          newPassword: updatedPassword,
          revokeOtherSessions: true,
        }),
      });
      setCurrentPassword('');
      setUpdatedPassword('');
      setConfirmPassword('');
      onNotify('success', 'Password updated securely. Other device sessions were signed out.');
      loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setChangingPwd(false);
    }
  }

  async function handleExportBackup() {
    setExportingBackup(true);
    try {
      const res = await apiFetch<{ backup: Record<string, unknown> }>('/api/backups/export', {
        method: 'POST',
      });
      const jsonText = JSON.stringify(res.backup, null, 2);
      const blob = new Blob([jsonText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `TAQVION_IHub_Backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify('success', 'Verified database backup downloaded with SHA-256 checksum.');
      loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Backup export failed.');
    } finally {
      setExportingBackup(false);
    }
  }

  async function handleRestoreBackupFile(file: File | null) {
    if (!file) return;
    setRestoringBackup(true);
    try {
      const text = await file.text();
      const backupObj = JSON.parse(text);
      const res = await apiFetch<{ restoredClients: number; skippedExisting: number }>(
        '/api/backups/restore',
        {
          method: 'POST',
          body: JSON.stringify({ backup: backupObj }),
        },
      );
      onNotify(
        'success',
        `Backup verified & restored: ${res.restoredClients} added, ${res.skippedExisting} existing records preserved.`,
      );
      onDataChanged();
      loadAll();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Invalid backup file or checksum mismatch.');
    } finally {
      setRestoringBackup(false);
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#020B2D] tracking-[-0.02em]">
          Access, Sync &amp; Backups
        </h1>
        <p className="text-[13.5px] text-[#52647C] mt-1">
          Manage authorized users, multi-device sessions, password security, and database recovery.
        </p>
      </div>

      {/* Sync Overview */}
      <div className="bg-white border border-[#DCE6F2] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[#067647] mt-0.5 shrink-0" />
          <div>
            <div className="font-display text-[15px] font-semibold text-[#020B2D]">
              Centralized PostgreSQL Synchronization
            </div>
            <p className="text-[13px] text-[#52647C] mt-0.5">
              Signed in as <strong className="text-[#020B2D]">{currentUser.email}</strong> ({currentUser.role}) · Last synced{' '}
              <span className="font-mono text-[12px] tabular-nums">{formatDateTime(lastSyncAt)}</span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleSyncClick}
          disabled={syncing}
          className="h-9 px-4 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] text-[#020B2D] text-[13px] font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
          <span>{syncing ? 'Syncing…' : 'Sync Now'}</span>
        </button>
      </div>

      {/* Authorized Team Members */}
      <div className="bg-white border border-[#DCE6F2] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E6EEF7] flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-[15px] font-semibold text-[#020B2D]">
              Authorized Team Members ({team.length})
            </h2>
            <p className="text-[12.5px] text-[#647690]">Role-based access across desktop and mobile devices.</p>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowAddUser((v) => !v)}
              className="h-9 px-3.5 rounded-lg bg-[#020B2D] hover:bg-[#0A1845] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5 text-[#12D9FF]" />
              <span>{showAddUser ? 'Close' : 'Add Member'}</span>
            </button>
          )}
        </div>

        {showAddUser && isAdmin && (
          <form onSubmit={handleCreateUser} className="p-5 border-b border-[#E6EEF7] bg-[#F9FBFD] grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full name *"
              className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white text-[13px]"
            />
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Email address *"
              className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white text-[13px]"
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className="h-9 px-2.5 rounded-lg border border-[#CFDCEB] bg-white text-[13px]"
            >
              {USER_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r.charAt(0).toUpperCase() + r.slice(1)}
                </option>
              ))}
            </select>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Password (optional for Google)"
              className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white text-[13px]"
            />
            <button
              type="submit"
              disabled={savingUser}
              className="h-9 px-4 rounded-lg bg-[#020B2D] text-white text-[13px] font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingUser ? 'Saving…' : 'Create Account'}
            </button>
          </form>
        )}

        <div className="divide-y divide-[#EEF3F9]">
          {team.map((m) => (
            <div key={m.id} className="px-5 py-3.5 space-y-2.5 text-[13px]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-[#020B2D]">
                    {m.fullName}
                    {m.id === currentUser.id ? <span className="text-[11.5px] font-normal text-[#007594] ml-2">(You)</span> : null}
                  </div>
                  <div className="text-[12.5px] text-[#647690]">
                    {m.email} · {m.role.toUpperCase()} · {m.hasPassword ? 'Password & Google' : 'Google Sign-In'} · {m.isActive ? 'Active' : 'Deactivated'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-[12px] text-[#647690]">
                  <span className="font-mono tabular-nums">
                    Last login: {m.lastLoginAt ? formatDateTime(m.lastLoginAt) : 'Never'}
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setResetUserId(resetUserId === m.id ? null : m.id);
                        setResetPasswordValue('');
                      }}
                      className="font-medium text-[#007594] hover:underline cursor-pointer"
                    >
                      {resetUserId === m.id ? 'Cancel' : m.hasPassword ? 'Reset password' : 'Set password'}
                    </button>
                  )}
                  {isAdmin && m.id !== currentUser.id && (
                    <button
                      type="button"
                      onClick={() => handleToggleUserActive(m)}
                      className={`font-medium cursor-pointer ${m.isActive ? 'text-red-700 hover:underline' : 'text-[#067647] hover:underline'}`}
                    >
                      {m.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  )}
                </div>
              </div>
              {isAdmin && resetUserId === m.id && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (resetPasswordValue.length < 8) {
                      onNotify('error', 'Password must be at least 8 characters.');
                      return;
                    }
                    setSavingReset(true);
                    try {
                      await apiFetch(`/api/users/${m.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ newPassword: resetPasswordValue }),
                      });
                      setResetUserId(null);
                      setResetPasswordValue('');
                      onNotify('success', `Password updated for ${m.email}.`);
                      loadAll();
                    } catch (err) {
                      onNotify('error', err instanceof Error ? err.message : 'Unable to set password.');
                    } finally {
                      setSavingReset(false);
                    }
                  }}
                  className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1"
                >
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={resetPasswordValue}
                    onChange={(e) => setResetPasswordValue(e.target.value)}
                    placeholder={`New password for ${m.email} (min 8 characters)`}
                    className="h-9 px-3 rounded-lg border border-[#CFDCEB] bg-[#F9FBFD] text-[13px] flex-1"
                  />
                  <button
                    type="submit"
                    disabled={savingReset}
                    className="h-9 px-4 rounded-lg bg-[#020B2D] hover:bg-[#0A1845] text-white text-[12.5px] font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {savingReset ? 'Saving…' : 'Save Password'}
                  </button>
                </form>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Active Sessions & Password */}
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white border border-[#DCE6F2] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6EEF7]">
            <h2 className="font-display text-[15px] font-semibold text-[#020B2D]">
              Active Device Sessions ({sessions.length})
            </h2>
            <p className="text-[12.5px] text-[#647690]">Laptops and mobile browsers currently signed in with your account.</p>
          </div>
          {sessions.length === 0 ? (
            <div className="p-6 text-[13px] text-[#7386A3]">
              Using Google Sign-In session on this browser.
            </div>
          ) : (
            <div className="divide-y divide-[#EEF3F9]">
              {sessions.map((s) => (
                <div key={s.id} className="px-5 py-3.5 flex items-center justify-between gap-3 text-[13px]">
                  <div className="flex items-center gap-3 min-w-0">
                    <Laptop className="w-4 h-4 text-[#52647C] shrink-0" />
                    <div className="min-w-0">
                      <div className="font-medium text-[#020B2D] truncate">
                        {s.deviceLabel}
                        {s.isCurrent && <span className="text-[11.5px] text-[#007594] ml-2">This device</span>}
                      </div>
                      <div className="text-[12px] text-[#647690] font-mono tabular-nums">
                        {s.ipAddress || 'unknown'} · Active {formatDateTime(s.lastActiveAt)}
                      </div>
                    </div>
                  </div>
                  {!s.isCurrent && (
                    <button
                      type="button"
                      onClick={() => handleRevokeSession(s.id)}
                      className="text-[12px] font-medium text-red-700 hover:underline shrink-0 cursor-pointer"
                    >
                      Sign out
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-[#DCE6F2] rounded-xl p-5">
          <h2 className="font-display text-[15px] font-semibold text-[#020B2D] mb-1">Change Password</h2>
          <p className="text-[12.5px] text-[#647690] mb-4">Updates your salted password hash securely on the server.</p>
          <form onSubmit={handleChangePassword} className="space-y-3">
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              className="w-full h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white text-[13px]"
            />
            <input
              type="password"
              required
              minLength={8}
              value={updatedPassword}
              onChange={(e) => setUpdatedPassword(e.target.value)}
              placeholder="New password (min 8 characters)"
              className="w-full h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white text-[13px]"
            />
            <input
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              className="w-full h-9 px-3 rounded-lg border border-[#CFDCEB] bg-white text-[13px]"
            />
            <button
              type="submit"
              disabled={changingPwd}
              className="w-full h-9 rounded-lg bg-[#020B2D] hover:bg-[#0A1845] disabled:opacity-60 text-white text-[13px] font-semibold cursor-pointer"
            >
              {changingPwd ? 'Updating…' : 'Update Password'}
            </button>
          </form>
        </div>
      </div>

      {/* Database Backup & Recovery (Admin Only) */}
      {isAdmin && (
        <div className="bg-white border border-[#DCE6F2] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E6EEF7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-[15px] font-semibold text-[#020B2D]">
                Database Backup &amp; Non-Destructive Recovery
              </h2>
              <p className="text-[12.5px] text-[#647690]">
                Export checksum-verified snapshots or restore missing leads safely without overwriting existing records.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={restoreInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => handleRestoreBackupFile(e.target.files?.[0] || null)}
              />
              <button
                type="button"
                disabled={restoringBackup}
                onClick={() => restoreInputRef.current?.click()}
                className="h-9 px-3.5 rounded-lg border border-[#CFDCEB] bg-white hover:bg-[#F4F8FC] text-[#020B2D] text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{restoringBackup ? 'Restoring…' : 'Restore Backup'}</span>
              </button>
              <button
                type="button"
                disabled={exportingBackup}
                onClick={handleExportBackup}
                className="h-9 px-3.5 rounded-lg bg-[#020B2D] hover:bg-[#0A1845] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <DatabaseBackup className="w-3.5 h-3.5 text-[#12D9FF]" />
                <span>{exportingBackup ? 'Creating…' : 'Download Backup'}</span>
              </button>
            </div>
          </div>

          {backups.length === 0 ? (
            <div className="p-6 text-[13px] text-[#7386A3]">
              No manual backup snapshots downloaded yet. Click &ldquo;Download Backup&rdquo; to create your first verified snapshot.
            </div>
          ) : (
            <div className="divide-y divide-[#EEF3F9]">
              {backups.map((b) => (
                <div key={b.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[12.5px]">
                  <div>
                    <span className="font-semibold text-[#020B2D]">{b.label}</span>
                    <span className="text-[#52647C] ml-2 tabular-nums">
                      {b.clientCount} clients · {b.contactCount} contacts · {b.followUpCount} follow-ups
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-[#7386A3] truncate max-w-[260px]">
                    SHA-256: {b.checksumSha256.slice(0, 16)}… · {b.createdByEmail}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
