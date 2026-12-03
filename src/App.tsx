import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Code2,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  Sun,
  Terminal,
  X,
} from 'lucide-react';
import type {
  AdminEndpoint,
  AdminStatus,
  ApiKeyRecord,
  PublicEndpoint,
  RequestLogEntry,
} from './types/api';
import { AdminAuthGate } from './components/AdminAuthGate';
import { ApiKeysView } from './components/ApiKeysView';
import { EndpointsStudioView } from './components/EndpointsStudioView';
import { LogsView } from './components/LogsView';
import { ServerGuideView } from './components/ServerGuideView';
import { TesterView } from './components/TesterView';

type NavTab = 'tester' | 'endpoints' | 'keys' | 'logs' | 'guide';

const ROUTE_TO_TAB: Record<string, NavTab> = {
  '/': 'tester',
  '/tester': 'tester',
  '/endpoints': 'endpoints',
  '/keys': 'keys',
  '/logs': 'logs',
  '/guide': 'guide',
};

const TAB_TO_ROUTE: Record<NavTab, string> = {
  tester: '/tester',
  endpoints: '/endpoints',
  keys: '/keys',
  logs: '/logs',
  guide: '/guide',
};

const TAB_TITLES: Record<NavTab, string> = {
  tester: 'API Tester',
  endpoints: 'Endpoint Studio',
  keys: 'API Keys',
  logs: 'Request Logs',
  guide: 'Server Guide',
};

function resolveInitialTab(): NavTab {
  if (typeof window === 'undefined') return 'tester';
  const normalized = window.location.pathname.replace(/\/+$/, '') || '/';
  return ROUTE_TO_TAB[normalized] ?? 'tester';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>(resolveInitialTab);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  // Public state
  const [publicEndpoints, setPublicEndpoints] = useState<PublicEndpoint[]>([]);
  const [loadingPublic, setLoadingPublic] = useState(true);
  const [selectedEndpointId, setSelectedEndpointId] = useState<string | null>(null);
  const [activeApiKey, setActiveApiKey] = useState('');

  // Admin state (Bearer token stored strictly in React memory)
  const [adminToken, setAdminToken] = useState('');
  const [adminStatus, setAdminStatus] = useState<AdminStatus>({
    configured: false,
    envOverride: false,
    authenticated: false,
  });
  const [adminEndpoints, setAdminEndpoints] = useState<AdminEndpoint[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [logs, setLogs] = useState<RequestLogEntry[]>([]);
  const [loadingAdminData, setLoadingAdminData] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  useEffect(() => {
    const onPopState = () => {
      setActiveTab(resolveInitialTab());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTab = useCallback((tab: NavTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    const nextPath = TAB_TO_ROUTE[tab];
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
    }
  }, []);

  const fetchPublicEndpoints = useCallback(async () => {
    try {
      const res = await fetch('/api/public/endpoints');
      if (res.ok) {
        const data = await res.json();
        setPublicEndpoints(data.endpoints || []);
      }
    } finally {
      setLoadingPublic(false);
    }
  }, []);

  const fetchAdminStatus = useCallback(async (token: string) => {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch('/api/admin/status', { headers });
    if (res.ok) {
      const status = (await res.json()) as AdminStatus;
      setAdminStatus(status);
      if (!status.authenticated && token) {
        setAdminToken('');
      }
    }
  }, []);

  const fetchAdminData = useCallback(
    async (token: string) => {
      if (!token) return;
      setLoadingAdminData(true);
      try {
        const headers = { Authorization: `Bearer ${token}` };
        const [epRes, keysRes, logsRes] = await Promise.all([
          fetch('/api/admin/endpoints', { headers }),
          fetch('/api/admin/keys', { headers }),
          fetch('/api/admin/logs', { headers }),
        ]);

        if (epRes.status === 401 || keysRes.status === 401) {
          setAdminToken('');
          setAdminStatus((prev) => ({ ...prev, authenticated: false }));
          return;
        }

        if (epRes.ok) {
          const epData = await epRes.json();
          setAdminEndpoints(epData.endpoints || []);
        }
        if (keysRes.ok) {
          const keysData = await keysRes.json();
          setApiKeys(keysData.keys || []);
        }
        if (logsRes.ok) {
          const logsData = await logsRes.json();
          setLogs(logsData.logs || []);
        }
      } finally {
        setLoadingAdminData(false);
      }
    },
    [],
  );

  useEffect(() => {
    fetchPublicEndpoints();
    fetchAdminStatus(adminToken);
  }, [fetchPublicEndpoints, fetchAdminStatus, adminToken]);

  useEffect(() => {
    if (adminToken) {
      fetchAdminData(adminToken);
    }
  }, [adminToken, fetchAdminData]);

  async function handleLogout() {
    if (adminToken) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      }).catch(() => undefined);
    }
    setAdminToken('');
    setAdminEndpoints([]);
    setApiKeys([]);
    setLogs([]);
    setAdminStatus((prev) => ({ ...prev, authenticated: false }));
  }

  const refreshAll = useCallback(async () => {
    await fetchPublicEndpoints();
    if (adminToken) {
      await fetchAdminData(adminToken);
    }
  }, [fetchPublicEndpoints, fetchAdminData, adminToken]);

  const isAdminProtectedTab = activeTab === 'endpoints' || activeTab === 'keys' || activeTab === 'logs';
  const showAuthGate = isAdminProtectedTab && !adminToken;

  const navItems: { id: NavTab; label: string; icon: typeof Terminal }[] = [
    { id: 'tester', label: 'API Tester', icon: Terminal },
    { id: 'endpoints', label: 'Endpoint Studio', icon: Code2 },
    { id: 'keys', label: 'API Keys', icon: KeyRound },
    { id: 'logs', label: 'Request Logs', icon: Activity },
    { id: 'guide', label: 'Server Guide', icon: BookOpen },
  ];

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-16 px-6 flex items-center border-b border-slate-200 dark:border-slate-800">
          <a
            href="/tester"
            onClick={(e) => {
              e.preventDefault();
              navigateTab('tester');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            RouteGate
          </a>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
          <button
            type="button"
            onClick={() => setDarkMode((prev) => !prev)}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors whitespace-nowrap"
          >
            {darkMode ? <Sun className="w-4 h-4 shrink-0" /> : <Moon className="w-4 h-4 shrink-0" />}
            <span>{darkMode ? 'Light Appearance' : 'Dark Appearance'}</span>
          </button>

          {adminToken && (
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Lock Admin Session</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="text-lg font-bold tracking-tight">RouteGate</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTab(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      active
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
              <button
                type="button"
                onClick={() => setDarkMode((prev) => !prev)}
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                <span>{darkMode ? 'Light Appearance' : 'Dark Appearance'}</span>
              </button>
              {adminToken && (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Lock Admin Session</span>
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="h-16 px-4 sm:px-8 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline whitespace-nowrap">
                RouteGate
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {TAB_TITLES[activeTab]}
              </h1>
            </div>
          </div>

          <div className="shrink-0">
            {activeTab === 'tester' ? (
              <button
                type="button"
                onClick={() => navigateTab('endpoints')}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Manage Endpoints
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigateTab('tester')}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 transition-colors whitespace-nowrap shrink-0"
              >
                Open /tester
              </button>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-[1440px] w-full mx-auto">
          {showAuthGate ? (
            <AdminAuthGate
              status={adminStatus}
              onAuthenticated={(token, nextStatus) => {
                setAdminToken(token);
                setAdminStatus(nextStatus);
              }}
            />
          ) : activeTab === 'tester' ? (
            <TesterView
              endpoints={publicEndpoints}
              loading={loadingPublic}
              activeApiKey={activeApiKey}
              onApiKeyChange={setActiveApiKey}
              selectedEndpointId={selectedEndpointId}
              onSelectEndpoint={setSelectedEndpointId}
              onRequestCompleted={refreshAll}
            />
          ) : activeTab === 'endpoints' ? (
            <EndpointsStudioView
              endpoints={adminEndpoints}
              loading={loadingAdminData}
              adminToken={adminToken}
              onRefresh={refreshAll}
              onTestEndpoint={(id) => {
                setSelectedEndpointId(id);
                navigateTab('tester');
              }}
            />
          ) : activeTab === 'keys' ? (
            <ApiKeysView
              keys={apiKeys}
              endpoints={adminEndpoints}
              loading={loadingAdminData}
              adminToken={adminToken}
              onRefresh={refreshAll}
              onUseKeyInTester={(rawKey) => {
                setActiveApiKey(rawKey);
                navigateTab('tester');
              }}
            />
          ) : activeTab === 'logs' ? (
            <LogsView
              logs={logs}
              loading={loadingAdminData}
              adminToken={adminToken}
              onRefresh={refreshAll}
            />
          ) : (
            <ServerGuideView />
          )}
        </main>
      </div>
    </div>
  );
}
