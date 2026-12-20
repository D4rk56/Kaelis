import React from 'react';
import type { GuildCommandConfigView, ModuleDefinition } from '@bot/database/catalog';
import {
  Activity,
  AlertTriangle,
  Settings2,
  ShieldCheck,
  Terminal,
  Ticket as TicketIcon,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { GuildConfigView, ReportItem, StatsResponse, TicketRow } from '../api.js';

interface OverviewTabProps {
  config: GuildConfigView;
  modules: ModuleDefinition[];
  commands: GuildCommandConfigView[];
  stats: StatsResponse | null;
  tickets: TicketRow[];
  reports: ReportItem[];
  onNavigateTab: (tab: 'modules' | 'commands' | 'reports' | 'logs') => void;
}

export function OverviewTab({
  config,
  modules,
  commands,
  stats,
  tickets,
  reports,
  onNavigateTab,
}: OverviewTabProps) {
  const activeModulesCount = modules.filter((m) => Boolean(config[m.key])).length;
  const enabledCommandsCount = commands.filter((c) => c.enabled).length;
  const customizedCommandsCount = commands.filter(
    (c) =>
      !c.enabled ||
      c.cooldownSeconds > 0 ||
      c.allowedRoleIds.length > 0 ||
      c.blockedRoleIds.length > 0 ||
      c.allowedChannelIds.length > 0 ||
      c.blockedChannelIds.length > 0 ||
      Object.entries(c.customParams).some(([k, v]) => c.meta.defaultParams[k] !== v),
  ).length;
  const openReportsCount = reports.filter((r) => r.status === 'OPEN' || r.status === 'CLAIMED').length;
  const openTicketsCount = tickets.filter((t) => t.status === 'OPEN').length;

  return (
    <div className="space-y-6">
      {/* Guild header */}
      <div className="rounded-2xl border border-slate-800 bg-[#121722] p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-2xl font-bold text-white">{config.name ?? `Serveur ${config.id}`}</h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
              <ShieldCheck size={13} />
              Bot actif
            </span>
          </div>
          <p className="text-sm text-slate-400 mt-1">
            ID : <code className="text-slate-300">{config.id}</code> • {config.cachedRolesParsed.length} rôles et{' '}
            {config.cachedChannelsParsed.length} salons synchronisés
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigateTab('commands')}
            className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white transition cursor-pointer"
          >
            Configurer les commandes
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('modules')}
            className="rounded-xl border border-slate-700 bg-slate-800/70 hover:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 transition cursor-pointer"
          >
            Paramètres des modules
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          title="Modules actifs"
          value={`${activeModulesCount} / ${modules.length}`}
          sub="18 modules DraftBot intégrés"
          icon={<Settings2 size={18} className="text-emerald-400" />}
        />
        <StatCard
          title="Commandes actives"
          value={`${enabledCommandsCount} / ${commands.length}`}
          sub={`${customizedCommandsCount} personnalisée${customizedCommandsCount > 1 ? 's' : ''}`}
          icon={<Terminal size={18} className="text-indigo-400" />}
        />
        <StatCard
          title="Actions modération"
          value={stats?.totalActions ?? 0}
          sub={`${stats?.moderators.length ?? 0} modérateur(s) actifs`}
          icon={<Activity size={18} className="text-cyan-400" />}
        />
        <StatCard
          title="File Tickets & Signalements"
          value={`${openTicketsCount} / ${openReportsCount}`}
          sub="Tickets ouverts / Signalements en attente"
          icon={<AlertTriangle size={18} className="text-amber-400" />}
        />
      </div>

      {/* Activity Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-[#121722] p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-semibold text-white">Activité récente de la modération (30j)</h3>
            <button
              type="button"
              onClick={() => onNavigateTab('logs')}
              className="text-xs text-indigo-400 hover:text-indigo-300 cursor-pointer"
            >
              Voir les logs →
            </button>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={stats?.dailySeries ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                <XAxis dataKey="date" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#94a3b8" fontSize={12} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 8 }} />
                <Line type="monotone" dataKey="sanctions" name="Sanctions" stroke="#f43f5e" strokeWidth={2} />
                <Line type="monotone" dataKey="moves" name="Moves" stroke="#8b5cf6" strokeWidth={2} />
                <Line type="monotone" dataKey="tickets" name="Tickets" stroke="#10b981" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Module quick summary */}
        <div className="rounded-2xl border border-slate-800 bg-[#121722] p-5 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-white">État des modules</h3>
            <button
              type="button"
              onClick={() => onNavigateTab('modules')}
              className="text-xs text-indigo-400 hover:text-indigo-300 cursor-pointer"
            >
              Gérer →
            </button>
          </div>
          <div className="space-y-1.5 overflow-y-auto max-h-64 pr-1">
            {modules.map((mod) => {
              const active = Boolean(config[mod.key]);
              return (
                <div
                  key={mod.key}
                  className="flex items-center justify-between rounded-lg bg-slate-900/60 px-3 py-2 text-xs"
                >
                  <span className="text-slate-200 truncate">
                    <span className="mr-1.5">{mod.emoji}</span>
                    {mod.name}
                  </span>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded font-medium ${
                      active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {active ? 'Actif' : 'Inactif'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Quick actions footer */}
      {(openReportsCount > 0 || openTicketsCount > 0) && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-sm text-amber-100">
            <TicketIcon size={18} className="text-amber-300 shrink-0" />
            <span>
              Vous avez <strong>{openReportsCount}</strong> signalement(s) et <strong>{openTicketsCount}</strong> ticket(s) ouvert(s) en attente de traitement.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('reports')}
            className="rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 px-3.5 py-1.5 text-xs font-semibold text-amber-100 transition cursor-pointer"
          >
            Ouvrir la file
          </button>
        </div>
      )}
    </div>
  );
}

function StatCard({
  title,
  value,
  sub,
  icon,
}: {
  title: string;
  value: string | number;
  sub: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-[#121722] p-5">
      <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
        <span>{title}</span>
        {icon}
      </div>
      <p className="text-2xl font-bold text-white mt-2">{value}</p>
      <p className="text-[11px] text-slate-400 mt-1">{sub}</p>
    </div>
  );
}
