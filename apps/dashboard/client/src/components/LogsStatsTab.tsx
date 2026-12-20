import React, { useState } from 'react';
import { BarChart3, ChevronLeft, ChevronRight, ScrollText, Search } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { LogItem, StatsResponse } from '../api.js';

interface LogsStatsTabProps {
  logs: LogItem[];
  logsTotal: number;
  logsPage: number;
  logsTotalPages: number;
  logAction: string;
  logSearch: string;
  onLogActionChange: (action: string) => void;
  onLogSearchChange: (search: string) => void;
  onLogsPageChange: (page: number) => void;
  stats: StatsResponse | null;
  statsRange: string;
  onStatsRangeChange: (range: string) => void;
}

const ACTION_META: Record<string, { label: string; color: string }> = {
  BAN: { label: 'Ban', color: 'bg-red-500/15 text-red-300 border-red-500/30' },
  UNBAN: { label: 'Déban', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  KICK: { label: 'Kick', color: 'bg-orange-500/15 text-orange-300 border-orange-500/30' },
  TIMEOUT: { label: 'Exclusion', color: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  WARN: { label: 'Warn', color: 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30' },
  CLEAR: { label: 'Purge', color: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  VOICE_MOVE: { label: 'Move Vocal', color: 'bg-violet-500/15 text-violet-300 border-violet-500/30' },
  MESSAGE_MOVE: { label: 'Move Msg', color: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  TICKET_CLOSE: { label: 'Ticket Fermé', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  AUTOMOD: { label: 'Auto-Mod', color: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  LOCK: { label: 'Verrouillage', color: 'bg-slate-600/30 text-slate-200 border-slate-500/40' },
  UNLOCK: { label: 'Déverrouillage', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  SLOWMODE: { label: 'Mode lent', color: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
};

export function LogsStatsTab({
  logs,
  logsTotal,
  logsPage,
  logsTotalPages,
  logAction,
  logSearch,
  onLogActionChange,
  onLogSearchChange,
  onLogsPageChange,
  stats,
  statsRange,
  onStatsRangeChange,
}: LogsStatsTabProps) {
  const [view, setView] = useState<'logs' | 'stats'>('logs');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white">Logs & Statistiques Modérateurs</h2>
          <p className="text-sm text-slate-400 mt-1">
            Historique complet des sanctions, déplacements et performance du staff.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setView('logs')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold border transition cursor-pointer ${
              view === 'logs'
                ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                : 'bg-[#121722] text-slate-400 border-slate-800'
            }`}
          >
            <ScrollText size={15} />
            Centre de Logs ({logsTotal})
          </button>
          <button
            type="button"
            onClick={() => setView('stats')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold border transition cursor-pointer ${
              view === 'stats'
                ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                : 'bg-[#121722] text-slate-400 border-slate-800'
            }`}
          >
            <BarChart3 size={15} />
            Statistiques Staff
          </button>
        </div>
      </div>

      {view === 'logs' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[240px] max-w-md">
              <Search size={16} className="absolute left-3 top-2.5 text-slate-500" />
              <input
                value={logSearch}
                onChange={(e) => onLogSearchChange(e.target.value)}
                placeholder="Rechercher raison, modérateur, cible..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#121722] border border-slate-700 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <select
              value={logAction}
              onChange={(e) => onLogActionChange(e.target.value)}
              className="rounded-xl bg-[#121722] border border-slate-700 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-indigo-500"
            >
              <option value="ALL">Toutes les actions</option>
              {Object.entries(ACTION_META).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#121722] overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-900/70 text-slate-400 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Modérateur</th>
                  <th className="px-4 py-3">Cible</th>
                  <th className="px-4 py-3">Raison / Détails</th>
                  <th className="px-4 py-3">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {logs.map((log) => {
                  const meta = ACTION_META[log.action] ?? {
                    label: log.action,
                    color: 'bg-slate-700 text-slate-200 border-slate-600',
                  };
                  return (
                    <tr key={log.id} className="hover:bg-slate-800/30">
                      <td className="px-4 py-3">
                        <span className={`inline-block px-2 py-0.5 rounded-md text-xs font-medium border ${meta.color}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-medium text-white">{log.moderatorTag}</td>
                      <td className="px-4 py-3 text-slate-300">{log.targetTag ?? '—'}</td>
                      <td className="px-4 py-3 text-slate-300">{log.reason ?? '—'}</td>
                      <td className="px-4 py-3 text-slate-400 text-xs whitespace-nowrap">
                        {new Date(log.createdAt).toLocaleString('fr-FR')}
                      </td>
                    </tr>
                  );
                })}
                {logs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                      Aucun log ne correspond à vos filtres.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {logsTotalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>
                Page {logsPage} sur {logsTotalPages} ({logsTotal} entrées)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={logsPage <= 1}
                  onClick={() => onLogsPageChange(logsPage - 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#121722] px-3 py-1.5 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft size={14} />
                  Précédent
                </button>
                <button
                  type="button"
                  disabled={logsPage >= logsTotalPages}
                  onClick={() => onLogsPageChange(logsPage + 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#121722] px-3 py-1.5 disabled:opacity-40 cursor-pointer"
                >
                  Suivant
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {view === 'stats' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <p className="text-sm text-slate-400">
              Total sur la période : <strong className="text-white">{stats?.totalActions ?? 0}</strong> actions
            </p>
            <div className="flex gap-2">
              {[
                { id: '7d', label: '7 jours' },
                { id: '30d', label: '30 jours' },
                { id: 'all', label: 'Tout' },
              ].map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onStatsRangeChange(r.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    statsRange === r.id
                      ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                      : 'bg-[#121722] text-slate-400 border-slate-700'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#121722] p-5">
            <h3 className="font-semibold text-white mb-4">Nombre d’actions par modérateur</h3>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats?.moderators ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                  <XAxis dataKey="moderatorTag" stroke="#94a3b8" fontSize={12} />
                  <YAxis stroke="#94a3b8" fontSize={12} />
                  <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 8 }} />
                  <Bar dataKey="total" name="Actions totales" fill="#6366f1" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="movesCount" name="Déplacements" fill="#06b6d4" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="ticketsClosed" name="Tickets fermés" fill="#10b981" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#121722] overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-900/70 text-slate-400 text-xs uppercase">
                <tr>
                  <th className="px-4 py-3">Rang</th>
                  <th className="px-4 py-3">Modérateur</th>
                  <th className="px-4 py-3">Total</th>
                  <th className="px-4 py-3">Bans / Kicks</th>
                  <th className="px-4 py-3">Warns / Exclusions</th>
                  <th className="px-4 py-3">Moves</th>
                  <th className="px-4 py-3">Tickets fermés</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {(stats?.moderators ?? []).map((m, idx) => (
                  <tr key={m.moderatorId} className="hover:bg-slate-800/30">
                    <td className="px-4 py-3 font-bold text-indigo-400">#{idx + 1}</td>
                    <td className="px-4 py-3 font-medium text-white">{m.moderatorTag}</td>
                    <td className="px-4 py-3 font-semibold text-white">{m.total}</td>
                    <td className="px-4 py-3">{(m.byAction.BAN ?? 0) + (m.byAction.KICK ?? 0)}</td>
                    <td className="px-4 py-3">{(m.byAction.WARN ?? 0) + (m.byAction.TIMEOUT ?? 0)}</td>
                    <td className="px-4 py-3">{m.movesCount}</td>
                    <td className="px-4 py-3">{m.ticketsClosed}</td>
                  </tr>
                ))}
                {(stats?.moderators ?? []).length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      Aucune statistique disponible sur cette période.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
