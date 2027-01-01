import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, clearInMemorySession, setInMemorySession } from './lib/api.ts';
import { auth, signOutFirebase } from './lib/firebase.ts';
import { formatTimeShort } from './lib/formatters.ts';
import type { AuthUser, ClientRecord } from './shared/crm-constants.ts';
import { AuditLogsView } from './components/AuditLogsView.tsx';
import { ClientFormModal } from './components/ClientFormModal.tsx';
import { ClientProfileView } from './components/ClientProfileView.tsx';
import {
  ClientsTableView,
  type InitialClientFilter,
} from './components/ClientsTableView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ImportModal } from './components/ImportModal.tsx';
import { LoginView } from './components/LoginView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { TaqvionLogo } from './components/TaqvionLogo.tsx';

type NavView = 'dashboard' | 'clients' | 'audit' | 'settings';

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeView, setActiveView] = useState<NavView>('dashboard');
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const [clientInitialFilter, setClientInitialFilter] = useState<InitialClientFilter | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<ClientRecord | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Sync & persistence feedback state
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<'synced' | 'syncing' | 'error'>('synced');
  const lastRemoteUpdateRef = useRef<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const notify = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  // Restore active cookie session or Firebase Google Sign-In session on load
  useEffect(() => {
    let active = true;
    async function restoreSession() {
      try {
        const res = await apiFetch<{ user: AuthUser; serverTimestamp: string }>('/api/auth/me');
        if (!active) return;
        setUser(res.user);
        setLastSyncAt(res.serverTimestamp);
        return;
      } catch {
        // Fall through to check Firebase Google Sign-In state
      }

      try {
        await auth.authStateReady();
        if (auth.currentUser) {
          setInMemorySession(null, 'firebase');
          const res = await apiFetch<{ user: AuthUser; serverTimestamp: string }>('/api/auth/me');
          if (!active) return;
          setUser(res.user);
          setLastSyncAt(res.serverTimestamp);
          return;
        }
      } catch {
        clearInMemorySession();
      }

      if (active) setUser(null);
    }

    restoreSession().finally(() => {
      if (active) setAuthChecking(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const checkSync = useCallback(async (forceRefresh = false) => {
    setSyncState('syncing');
    try {
      const res = await apiFetch<{
        activeCount: number;
        lastUpdatedAt: string | null;
        serverTimestamp: string;
      }>('/api/sync/status');
      setLastSyncAt(res.serverTimestamp);
      setSyncState('synced');

      const watermark = `${res.activeCount}:${res.lastUpdatedAt ?? ''}`;
      if (forceRefresh || (lastRemoteUpdateRef.current && lastRemoteUpdateRef.current !== watermark)) {
        setRefreshSignal((s) => s + 1);
      }
      lastRemoteUpdateRef.current = watermark;
    } catch {
      setSyncState('error');
    }
  }, []);

  // Multi-device auto synchronization (checks every 15s + on tab focus)
  useEffect(() => {
    if (!user) return;
    checkSync(false);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        checkSync(false);
      }
    }, 15000);
    const onFocus = () => checkSync(false);
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [user, checkSync]);

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Proceed cleanly
    }
    await signOutFirebase().catch(() => {});
    clearInMemorySession();
    lastRemoteUpdateRef.current = null;
    setUser(null);
    setSelectedClientId(null);
    setActiveView('dashboard');
  }

  function openAddClient() {
    setEditingClient(null);
    setFormModalOpen(true);
  }

  function openEditClient(client: ClientRecord) {
    setEditingClient(client);
    setFormModalOpen(true);
  }

  function navigate(view: NavView) {
    setActiveView(view);
    setSelectedClientId(null);
    setMobileMenuOpen(false);
  }

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F4F8FC] flex items-center justify-center">
        <div className="text-center space-y-3">
          <TaqvionLogo variant="dark" />
          <p className="text-[13px] text-[#52647C]">Verifying secure session…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        onAuthenticated={(loggedInUser, serverTs) => {
          setUser(loggedInUser);
          setLastSyncAt(serverTs);
          setSyncState('synced');
          setRefreshSignal((s) => s + 1);
        }}
      />
    );
  }

  const canWrite = user.role === 'admin' || user.role === 'manager' || user.role === 'sales';
  const canViewAudit = user.role === 'admin' || user.role === 'manager';

  const navItems: Array<{ id: NavView; label: string; icon: typeof LayoutDashboard; show: boolean }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, show: true },
    { id: 'clients', label: 'I-Hub Clients', icon: Users, show: true },
    { id: 'audit', label: 'Audit Logs', icon: ClipboardList, show: canViewAudit },
    { id: 'settings', label: 'Access & Backups', icon: ShieldCheck, show: true },
  ];

  const pageTitle =
    selectedClientId !== null
      ? 'Client Profile'
      : activeView === 'dashboard'
        ? 'Dashboard'
        : activeView === 'clients'
          ? 'I-Hub Clients'
          : activeView === 'audit'
            ? 'Audit Logs'
            : 'Access & Backups';

  return (
    <div className="min-h-screen bg-[#F4F8FC] flex">
      {/* Desktop Navy Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-[248px] shrink-0 bg-[#020B2D] text-white sticky top-0 h-screen">
        <div className="h-16 px-5 flex items-center border-b border-white/10">
          <TaqvionLogo variant="light" />
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          {navItems
            .filter((item) => item.show)
            .map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id && selectedClientId === null;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`w-full h-10 px-3 rounded-lg text-[13.5px] font-medium flex items-center gap-3 transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[#0C1D56] text-white'
                      : 'text-[#A9BCDD] hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#12D9FF]' : 'text-[#7F97C2]'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-white truncate">{user.fullName}</div>
            <div className="text-[11.5px] text-[#9FB4D9] truncate">{user.email}</div>
            <div className="text-[11px] text-[#12D9FF] mt-0.5 capitalize">{user.role} account</div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full h-9 px-3 rounded-lg border border-white/15 hover:bg-white/10 text-[12.5px] font-medium text-[#D4E2F6] flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-[#020B2D]/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 w-[264px] max-w-[82vw] bg-[#020B2D] text-white flex flex-col h-full">
            <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
              <TaqvionLogo variant="light" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="p-1.5 text-[#A9BCDD] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {navItems
                .filter((item) => item.show)
                .map((item) => {
                  const Icon = item.icon;
                  const isActive = activeView === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate(item.id)}
                      className={`w-full h-11 px-3 rounded-lg text-[14px] font-medium flex items-center gap-3 ${
                        isActive ? 'bg-[#0C1D56] text-white' : 'text-[#A9BCDD]'
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${isActive ? 'text-[#12D9FF]' : 'text-[#7F97C2]'}`} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
            </nav>
            <div className="p-4 border-t border-white/10 space-y-3">
              <div>
                <div className="text-[13px] font-semibold text-white truncate">{user.fullName}</div>
                <div className="text-[12px] text-[#9FB4D9] truncate">{user.email}</div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full h-10 rounded-lg border border-white/15 text-[13px] font-medium text-white flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-[#DCE6F2] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-[#020B2D] hover:bg-[#F0F5FA]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-[13.5px] min-w-0">
              <span className="hidden sm:inline text-[#7386A3] whitespace-nowrap">I-Hub CRM</span>
              <span className="hidden sm:inline text-[#B8CBE0]" aria-hidden="true">/</span>
              <span className="font-display font-semibold text-[#020B2D] truncate">{pageTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => checkSync(true)}
              title="Synchronize with centralized PostgreSQL database"
              className="h-8 px-2.5 rounded-lg border border-[#DCE6F2] bg-[#F8FBFF] hover:bg-[#EEF5FC] text-[12px] text-[#344767] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncState === 'syncing' ? 'animate-spin text-[#0095B8]' : syncState === 'error' ? 'text-red-600' : 'text-[#067647]'}`} />
              <span className="hidden sm:inline tabular-nums">
                {syncState === 'error'
                  ? 'Sync error'
                  : syncState === 'syncing'
                    ? 'Syncing…'
                    : `Synced ${formatTimeShort(lastSyncAt)}`}
              </span>
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Body */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {selectedClientId !== null ? (
            <ClientProfileView
              clientId={selectedClientId}
              refreshSignal={refreshSignal}
              userRole={user.role}
              onBack={() => setSelectedClientId(null)}
              onEdit={openEditClient}
              onNotify={notify}
              onDataChanged={() => checkSync(true)}
            />
          ) : activeView === 'dashboard' ? (
            <DashboardView
              refreshSignal={refreshSignal}
              canWrite={canWrite}
              onAddClient={openAddClient}
              onImportExcel={() => setImportModalOpen(true)}
              onOpenClient={(id) => setSelectedClientId(id)}
              onNavigateClients={(filter) => {
                setClientInitialFilter(filter || null);
                setActiveView('clients');
              }}
            />
          ) : activeView === 'clients' ? (
            <ClientsTableView
              refreshSignal={refreshSignal}
              initialFilter={clientInitialFilter}
              onClearInitialFilter={() => setClientInitialFilter(null)}
              userRole={user.role}
              onAddClient={openAddClient}
              onEditClient={openEditClient}
              onViewClient={(id) => setSelectedClientId(id)}
              onImportExcel={() => setImportModalOpen(true)}
              onNotify={notify}
              onDataChanged={() => checkSync(true)}
            />
          ) : activeView === 'audit' && canViewAudit ? (
            <AuditLogsView refreshSignal={refreshSignal} />
          ) : (
            <SettingsView
              currentUser={user}
              lastSyncAt={lastSyncAt}
              onManualSync={() => checkSync(true)}
              onNotify={notify}
              onDataChanged={() => checkSync(true)}
            />
          )}
        </main>
      </div>

      {/* Registration / Edit Client Modal */}
      {formModalOpen && (
        <ClientFormModal
          existingClient={editingClient}
          defaultAssigneeName={user.fullName}
          isAdmin={user.role === 'admin'}
          onClose={() => {
            setFormModalOpen(false);
            setEditingClient(null);
          }}
          onSaved={(savedClient, savedAt) => {
            setFormModalOpen(false);
            setEditingClient(null);
            setLastSyncAt(savedAt);
            setSyncState('synced');
            setRefreshSignal((s) => s + 1);
            notify(
              'success',
              `Saved ${savedClient.hospitalName} (${savedClient.leadCode}) permanently to PostgreSQL.`,
            );
          }}
        />
      )}

      {/* Bulk Excel Import Modal */}
      {importModalOpen && (
        <ImportModal
          onClose={() => setImportModalOpen(false)}
          onImported={() => {
            checkSync(true);
            notify('success', 'Excel leads imported and synced across authorized devices.');
          }}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-[60] max-w-sm rounded-lg border px-4 py-3 text-[13px] font-medium flex items-start gap-2.5 shadow-sm ${
            toast.type === 'success'
              ? 'bg-[#020B2D] text-white border-[#0A1845]'
              : 'bg-red-50 text-red-900 border-red-200'
          }`}
        >
          {toast.type === 'success' && <CheckCircle2 className="w-4 h-4 text-[#12D9FF] shrink-0 mt-0.5" />}
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss message"
            className="ml-1 opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
