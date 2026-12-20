import React, { useCallback, useEffect, useState } from 'react';
import type { GuildCommandConfigView, ModuleDefinition } from '@bot/database/catalog';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  X,
} from 'lucide-react';
import {
  ApiError,
  AuthUser,
  GuildConfigPatch,
  GuildConfigView,
  GuildSummary,
  LogItem,
  ReportItem,
  StatsResponse,
  TicketRow,
  fetchAuthMe,
  fetchGuildCommands,
  fetchGuildConfig,
  fetchGuilds,
  fetchLogs,
  fetchModeratorStats,
  fetchReports,
  fetchTickets,
  logout,
  patchGuildConfig,
} from './api.js';
import { AccessDeniedView } from './components/AccessDeniedView.js';
import { CommandsConfiguratorTab } from './components/CommandsConfiguratorTab.js';
import { CustomCommandsSnippetsTab } from './components/CustomCommandsSnippetsTab.js';
import { EmbedBuilderTab } from './components/EmbedBuilderTab.js';
import { GuildPicker } from './components/GuildPicker.js';
import { GuildRail } from './components/GuildRail.js';
import { LoginGate } from './components/LoginGate.js';
import { LogsStatsTab } from './components/LogsStatsTab.js';
import { ModuleSidebar, TabId } from './components/ModuleSidebar.js';
import { ModulesSettingsTab } from './components/ModulesSettingsTab.js';
import { OverviewTab } from './components/OverviewTab.js';
import { ReportsTicketsTab } from './components/ReportsTicketsTab.js';
import { TopNavbar } from './components/TopNavbar.js';

function parseGuildIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/guilds\/([^/]+)(?:\/.*)?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export default function App() {
  // Auth state
  const [authStatus, setAuthStatus] = useState<'loading' | 'unauthenticated' | 'authenticated'>('loading');
  const [authError, setAuthError] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);

  // Navigation & Guild Picker state
  const [routeGuildId, setRouteGuildId] = useState<string | null>(() =>
    parseGuildIdFromPath(window.location.pathname),
  );
  const [guilds, setGuilds] = useState<GuildSummary[]>([]);
  const [guildsLoading, setGuildsLoading] = useState<boolean>(false);
  const [demoMode, setDemoMode] = useState<boolean>(false);

  // Guild Dashboard state
  const [tab, setTab] = useState<TabId>('overview');
  const [guildLoading, setGuildLoading] = useState<boolean>(false);
  const [accessDeniedReason, setAccessDeniedReason] = useState<string | null>(null);
  const [guildLoadError, setGuildLoadError] = useState<string | null>(null);

  const [config, setConfig] = useState<GuildConfigView | null>(null);
  const [modules, setModules] = useState<ModuleDefinition[]>([]);
  const [commands, setCommands] = useState<GuildCommandConfigView[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [logsTotal, setLogsTotal] = useState(0);
  const [logsPage, setLogsPage] = useState(1);
  const [logsTotalPages, setLogsTotalPages] = useState(1);
  const [logAction, setLogAction] = useState('ALL');
  const [logSearch, setLogSearch] = useState('');
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [statsRange, setStatsRange] = useState('30d');

  // Toast notifications
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const notify = useCallback((msg: { type: 'success' | 'error'; text: string }) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  // Sync browser back/forward navigation
  useEffect(() => {
    function handlePopState() {
      setRouteGuildId(parseGuildIdFromPath(window.location.pathname));
      setAccessDeniedReason(null);
      setGuildLoadError(null);
    }
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigateTo = useCallback((path: string) => {
    if (window.location.pathname !== path) {
      window.history.pushState(null, '', path);
    }
    setRouteGuildId(parseGuildIdFromPath(path));
    setAccessDeniedReason(null);
    setGuildLoadError(null);
  }, []);

  const loadAuthorizedGuilds = useCallback(async () => {
    setGuildsLoading(true);
    try {
      const res = await fetchGuilds();
      setGuilds(res.guilds ?? []);
      setDemoMode(Boolean(res.demoMode));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthStatus('unauthenticated');
        setUser(null);
        setAuthError(err.message);
      }
    } finally {
      setGuildsLoading(false);
    }
  }, []);

  // Auth gate on mount
  useEffect(() => {
    let active = true;
    setAuthStatus('loading');
    fetchAuthMe()
      .then((res) => {
        if (!active) return;
        if (res.authenticated && res.user) {
          setUser(res.user);
          setAuthStatus('authenticated');
          setAuthError(null);
          void loadAuthorizedGuilds();
        } else {
          setAuthStatus('unauthenticated');
          setUser(null);
        }
      })
      .catch((err) => {
        if (!active) return;
        setAuthStatus('unauthenticated');
        setUser(null);
        if (err instanceof ApiError && err.status !== 401) {
          setAuthError(err.message);
        }
      });

    return () => {
      active = false;
    };
  }, [loadAuthorizedGuilds]);

  // Load guild config, commands, reports, tickets when routeGuildId changes
  const loadGuildDashboard = useCallback(async (guildId: string) => {
    setGuildLoading(true);
    setAccessDeniedReason(null);
    setGuildLoadError(null);

    try {
      const [cfgRes, cmdsRes, repRes, tktRes] = await Promise.all([
        fetchGuildConfig(guildId),
        fetchGuildCommands(guildId),
        fetchReports(guildId).catch(() => ({ reports: [] as ReportItem[] })),
        fetchTickets(guildId).catch(() => ({ tickets: [] as TicketRow[] })),
      ]);
      setConfig(cfgRes.config);
      setModules(cfgRes.modules ?? []);
      setCommands(cmdsRes.commands ?? []);
      setReports(repRes.reports ?? []);
      setTickets(tktRes.tickets ?? []);
      setLogsPage(1);
    } catch (err) {
      setConfig(null);
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setAuthStatus('unauthenticated');
          setUser(null);
          setAuthError(err.message);
          return;
        }
        if (err.status === 403) {
          setAccessDeniedReason(err.message);
          return;
        }
        setGuildLoadError(err.message);
      } else {
        setGuildLoadError('Impossible de charger la configuration du serveur.');
      }
    } finally {
      setGuildLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authStatus !== 'authenticated' || !routeGuildId) return;
    void loadGuildDashboard(routeGuildId);
  }, [authStatus, routeGuildId, loadGuildDashboard]);

  // Load logs on filter/page change
  useEffect(() => {
    if (authStatus !== 'authenticated' || !routeGuildId || !config) return;
    fetchLogs(routeGuildId, {
      action: logAction,
      search: logSearch,
      page: logsPage,
      limit: 50,
    })
      .then((res) => {
        setLogs(res.logs ?? []);
        setLogsTotal(res.total ?? 0);
        setLogsTotalPages(res.totalPages ?? 1);
      })
      .catch(() => null);
  }, [authStatus, routeGuildId, config, logAction, logSearch, logsPage]);

  // Load stats on range change
  useEffect(() => {
    if (authStatus !== 'authenticated' || !routeGuildId || !config) return;
    fetchModeratorStats(routeGuildId, statsRange)
      .then(setStats)
      .catch(() => null);
  }, [authStatus, routeGuildId, config, statsRange]);

  async function handleLogout() {
    try {
      await logout();
    } catch {
      // Ignore network errors on logout and clear local session state
    }
    setUser(null);
    setAuthStatus('unauthenticated');
    setGuilds([]);
    setConfig(null);
    setCommands([]);
    setAccessDeniedReason(null);
    window.history.pushState(null, '', '/');
    setRouteGuildId(null);
  }

  async function handleSaveGuildConfig(patch: GuildConfigPatch) {
    if (!routeGuildId) return;
    const res = await patchGuildConfig(routeGuildId, patch);
    setConfig(res.config);
    if (res.modules) setModules(res.modules);
  }

  // 1. Loading Auth Gate
  if (authStatus === 'loading') {
    return (
      <div className="min-h-screen bg-[#1e2026] text-slate-200 flex flex-col items-center justify-center gap-3">
        <Loader2 size={28} className="animate-spin text-sky-400" />
        <p className="text-sm text-slate-400">Vérification de votre session Discord...</p>
      </div>
    );
  }

  // 2. Unauthenticated -> Discord OAuth2 Login Gate
  if (authStatus === 'unauthenticated' || !user) {
    return <LoginGate errorMessage={authError} />;
  }

  // 3. No guild selected -> Guild Picker
  if (!routeGuildId) {
    return (
      <GuildPicker
        user={user}
        guilds={guilds}
        loading={guildsLoading}
        onSelectGuild={(id) => {
          setTab('overview');
          navigateTo(`/guilds/${encodeURIComponent(id)}`);
        }}
        onRefresh={() => void loadAuthorizedGuilds()}
        onLogout={() => void handleLogout()}
      />
    );
  }

  // 4. Direct `/guilds/:id` Access Denied (403)
  if (accessDeniedReason) {
    return (
      <AccessDeniedView
        guildId={routeGuildId}
        reason={accessDeniedReason}
        onBackToGuilds={() => {
          navigateTo('/');
          void loadAuthorizedGuilds();
        }}
        onRetry={() => void loadGuildDashboard(routeGuildId)}
        onLogout={() => void handleLogout()}
      />
    );
  }

  // 5. Loading Guild Dashboard
  if (guildLoading || (!config && !guildLoadError)) {
    return (
      <div className="min-h-screen bg-[#1e2026] text-slate-200 flex flex-col items-center justify-center gap-3">
        <Loader2 size={28} className="animate-spin text-sky-400" />
        <p className="text-sm text-slate-400">Chargement du serveur {routeGuildId}...</p>
      </div>
    );
  }

  // 6. Unexpected error (e.g. 500)
  if (guildLoadError || !config) {
    return (
      <div className="min-h-screen bg-[#1e2026] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-white/[0.08] bg-[#282c36] p-6 space-y-4 text-center shadow-2xl">
          <AlertTriangle size={32} className="mx-auto text-amber-400" />
          <h2 className="text-lg font-bold">Erreur de chargement</h2>
          <p className="text-sm text-slate-400">{guildLoadError ?? 'Serveur introuvable.'}</p>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={() => navigateTo('/')}
              className="rounded-xl border border-white/10 bg-[#1c1e25] hover:bg-[#323642] px-4 py-2 text-xs font-semibold text-slate-200 transition cursor-pointer"
            >
              Retour aux serveurs
            </button>
            <button
              type="button"
              onClick={() => void loadGuildDashboard(routeGuildId)}
              className="rounded-xl bg-sky-500 hover:bg-sky-400 px-4 py-2 text-xs font-semibold text-slate-950 transition cursor-pointer"
            >
              Réessayer
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-[#23262e] text-slate-100 overflow-hidden">
      {/* Top Navbar */}
      <TopNavbar
        user={user}
        onGoHome={() => navigateTo('/')}
        onLogout={() => void handleLogout()}
        onRefreshGuilds={() => void loadAuthorizedGuilds()}
        showGuildLinks
        onNavigateTab={(t) => setTab(t)}
      />

      {/* 3-Zone Workspace: Guild Rail + Module Sidebar + Main Content */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <GuildRail
          guilds={guilds}
          activeGuildId={routeGuildId}
          activeGuildName={config.name}
          onSelectGuild={(id) => {
            if (id !== routeGuildId) {
              setTab('overview');
              navigateTo(`/guilds/${encodeURIComponent(id)}`);
            }
          }}
          onAddOrSwitchGuild={() => navigateTo('/')}
        />

        <ModuleSidebar
          activeTab={tab}
          guildName={config.name ?? routeGuildId}
          demoMode={demoMode}
          onSelectTab={setTab}
        />

        {/* Main content */}
        <main className="flex-1 bg-[#23262e] p-6 md:p-8 overflow-y-auto">
          <div className="max-w-7xl mx-auto">
          {tab === 'overview' && (
            <OverviewTab
              config={config}
              modules={modules}
              commands={commands}
              stats={stats}
              tickets={tickets}
              reports={reports}
              onNavigateTab={(target) => setTab(target)}
            />
          )}

          {tab === 'modules' && (
            <ModulesSettingsTab
              guildId={routeGuildId}
              config={config}
              modules={modules}
              onSaveConfig={handleSaveGuildConfig}
              onNotify={notify}
            />
          )}

          {tab === 'commands' && (
            <CommandsConfiguratorTab
              guildId={routeGuildId}
              config={config}
              commands={commands}
              onCommandsUpdated={setCommands}
              onNotify={notify}
            />
          )}

          {tab === 'custom' && (
            <CustomCommandsSnippetsTab
              guildId={routeGuildId}
              config={config}
              onNotify={notify}
            />
          )}

          {tab === 'reports' && (
            <ReportsTicketsTab
              guildId={routeGuildId}
              reports={reports}
              tickets={tickets}
              onReportsUpdated={setReports}
              onNotify={notify}
            />
          )}

          {tab === 'logs' && (
            <LogsStatsTab
              logs={logs}
              logsTotal={logsTotal}
              logsPage={logsPage}
              logsTotalPages={logsTotalPages}
              logAction={logAction}
              logSearch={logSearch}
              onLogActionChange={(a) => {
                setLogAction(a);
                setLogsPage(1);
              }}
              onLogSearchChange={(s) => {
                setLogSearch(s);
                setLogsPage(1);
              }}
              onLogsPageChange={setLogsPage}
              stats={stats}
              statsRange={statsRange}
              onStatsRangeChange={setStatsRange}
            />
          )}

          {tab === 'embed' && <EmbedBuilderTab />}
          </div>
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-semibold shadow-2xl ${
            toast.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/90 text-rose-200'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-2 text-slate-400 hover:text-white cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
