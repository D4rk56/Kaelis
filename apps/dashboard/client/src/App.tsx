import React, { useCallback, useEffect, useState } from 'react';
import type { GuildCommandConfigView, ModuleDefinition } from '@bot/database/catalog';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  LayoutDashboard,
  Loader2,
  LogOut,
  MessageSquarePlus,
  ScrollText,
  Settings2,
  Sliders,
  Terminal,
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
  getDiscordAvatarUrl,
  logout,
  patchGuildConfig,
} from './api.js';
import { AccessDeniedView } from './components/AccessDeniedView.js';
import { CommandsConfiguratorTab } from './components/CommandsConfiguratorTab.js';
import { CustomCommandsSnippetsTab } from './components/CustomCommandsSnippetsTab.js';
import { EmbedBuilderTab } from './components/EmbedBuilderTab.js';
import { GuildPicker } from './components/GuildPicker.js';
import { LoginGate } from './components/LoginGate.js';
import { LogsStatsTab } from './components/LogsStatsTab.js';
import { ModulesSettingsTab } from './components/ModulesSettingsTab.js';
import { OverviewTab } from './components/OverviewTab.js';
import { ReportsTicketsTab } from './components/ReportsTicketsTab.js';

type TabId = 'overview' | 'modules' | 'commands' | 'custom' | 'reports' | 'logs' | 'embed';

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
      <div className="min-h-screen bg-[#0b0e14] text-slate-200 flex flex-col items-center justify-center gap-3">
        <Loader2 size={28} className="animate-spin text-indigo-400" />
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
      <div className="min-h-screen bg-[#0b0e14] text-slate-200 flex flex-col items-center justify-center gap-3">
        <Loader2 size={28} className="animate-spin text-indigo-400" />
        <p className="text-sm text-slate-400">Chargement du serveur {routeGuildId}...</p>
      </div>
    );
  }

  // 6. Unexpected error (e.g. 500)
  if (guildLoadError || !config) {
    return (
      <div className="min-h-screen bg-[#0b0e14] text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-[#121722] p-6 space-y-4 text-center">
          <AlertTriangle size={32} className="mx-auto text-amber-400" />
          <h2 className="text-lg font-bold">Erreur de chargement</h2>
          <p className="text-sm text-slate-400">{guildLoadError ?? 'Serveur introuvable.'}</p>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={() => navigateTo('/')}
              className="rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              Retour aux serveurs
            </button>
            <button
              type="button"
              onClick={() => void loadGuildDashboard(routeGuildId)}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Réessayer
            </button>
          </div>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Vue d’ensemble', icon: <LayoutDashboard size={18} /> },
    { id: 'modules', label: 'Modules & Paramètres', icon: <Settings2 size={18} /> },
    { id: 'commands', label: 'Commandes', icon: <Sliders size={18} /> },
    { id: 'custom', label: 'Perso & Snippets', icon: <Terminal size={18} /> },
    { id: 'reports', label: 'Signalements & Tickets', icon: <AlertTriangle size={18} /> },
    { id: 'logs', label: 'Logs & Stats Staff', icon: <ScrollText size={18} /> },
    { id: 'embed', label: 'Constructeur d’Embed', icon: <MessageSquarePlus size={18} /> },
  ];

  const avatarUrl = getDiscordAvatarUrl(user);

  return (
    <div className="flex min-h-screen bg-[#0b0e14] text-slate-100">
      {/* Sidebar */}
      <aside className="w-72 shrink-0 border-r border-slate-800/80 bg-[#0f131b] p-4 flex flex-col">
        <div className="flex items-center justify-between px-2 py-2 mb-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-400">
              <Bot size={22} />
            </div>
            <div>
              <h1 className="font-bold text-base tracking-tight text-white">Kaelis</h1>
              <p className="text-[11px] text-slate-400">Dashboard Production FR</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigateTo('/')}
            title="Changer de serveur"
            className="rounded-lg border border-slate-800 bg-slate-900/70 hover:bg-slate-800 p-2 text-slate-400 hover:text-white cursor-pointer"
          >
            <ArrowLeft size={15} />
          </button>
        </div>

        {/* Guild switcher */}
        <div className="mb-5">
          {guilds.length > 0 ? (
            <select
              value={routeGuildId}
              onChange={(e) => {
                setTab('overview');
                navigateTo(`/guilds/${encodeURIComponent(e.target.value)}`);
              }}
              className="w-full rounded-xl bg-slate-900 border border-slate-700/70 px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
            >
              {!guilds.some((g) => g.id === routeGuildId) && (
                <option value={routeGuildId}>{config.name ?? routeGuildId}</option>
              )}
              {guilds.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name ?? g.id}
                </option>
              ))}
            </select>
          ) : (
            <div className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-sm font-medium text-slate-200 truncate">
              {config.name ?? routeGuildId}
            </div>
          )}
        </div>

        <nav className="space-y-1 flex-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                tab === item.id
                  ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                  : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200 border border-transparent'
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </nav>

        {demoMode && (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            Mode démo activé (authentifié).
          </div>
        )}

        {/* User profile + Logout */}
        <div className="mt-4 pt-4 border-t border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {avatarUrl ? (
              <img src={avatarUrl} alt={user.username} className="h-8 w-8 rounded-full object-cover shrink-0" />
            ) : (
              <div className="h-8 w-8 rounded-full bg-indigo-600/30 flex items-center justify-center text-xs font-bold text-indigo-300 shrink-0">
                {user.username.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">{user.globalName || user.username}</p>
              <p className="text-[10px] text-emerald-400">Administrateur</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
            title="Se déconnecter"
            className="rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 p-2 text-rose-300 transition cursor-pointer shrink-0"
          >
            <LogOut size={15} />
          </button>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 p-6 md:p-8 overflow-auto">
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
