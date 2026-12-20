import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  LayoutDashboard,
  MessageSquarePlus,
  ScrollText,
  Search,
  Settings2,
  ShieldCheck,
  Ticket as TicketIcon,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

type TabId = 'overview' | 'modules' | 'logs' | 'stats' | 'tickets' | 'embed';

interface GuildSummary {
  id: string;
  name: string | null;
}

interface GuildConfig {
  id: string;
  name: string | null;
  modModeration: boolean;
  modAutomod: boolean;
  modLevels: boolean;
  modEconomy: boolean;
  modTickets: boolean;
  modWelcome: boolean;
  modGiveaways: boolean;
  modSuggestions: boolean;
  modBirthdays: boolean;
  modTempVoice: boolean;
  modGames: boolean;
  logChannelId: string | null;
  welcomeChannelId: string | null;
  welcomeMessage: string;
  currencyName: string;
  currencySymbol: string;
}

interface LogItem {
  id: string;
  action: string;
  moderatorId: string;
  moderatorTag: string;
  targetTag: string | null;
  reason: string | null;
  createdAt: string;
}

interface ModeratorStat {
  moderatorId: string;
  moderatorTag: string;
  total: number;
  byAction: Record<string, number>;
  ticketsClosed: number;
  movesCount: number;
}

interface StatsResponse {
  range: string;
  totalActions: number;
  moderators: ModeratorStat[];
  totalsByAction: Record<string, number>;
  dailySeries: Array<{ date: string; total: number; sanctions: number; moves: number; tickets: number }>;
}

interface TicketRow {
  id: string;
  channelId: string;
  creatorTag: string;
  claimedTag: string | null;
  category: string;
  status: string;
  transcript: string;
  createdAt: string;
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
};

const MODULE_LIST: Array<{ key: keyof GuildConfig; title: string; desc: string }> = [
  { key: 'modModeration', title: 'Modération & Moves', desc: 'Sanctions, move vocal simplifié et déplacement de messages.' },
  { key: 'modAutomod', title: 'Auto-Modération', desc: 'Anti-spam, anti-invitations, anti-liens, anti-majuscules et anti-raid.' },
  { key: 'modLevels', title: 'Niveaux (XP)', desc: 'Progression texte, classement paginé et rôles de récompense.' },
  { key: 'modEconomy', title: 'Économie & Boutique', desc: 'Crédits, /journalier avec série, /travailler et inventaire.' },
  { key: 'modTickets', title: 'Tickets de Support', desc: 'Salons privés, prise en charge staff et transcripts archivés.' },
  { key: 'modWelcome', title: 'Bienvenue & Au revoir', desc: 'Messages personnalisés avec variables et auto-rôles.' },
  { key: 'modGiveaways', title: 'Concours (Giveaways)', desc: 'Tirages au sort interactifs avec bouton de participation.' },
  { key: 'modSuggestions', title: 'Suggestions', desc: 'Votes communautaires Pour/Contre et décisions staff.' },
  { key: 'modBirthdays', title: 'Anniversaires', desc: 'Enregistrement et liste des anniversaires du serveur.' },
  { key: 'modTempVoice', title: 'Vocaux Temporaires', desc: 'Création automatique + panneau de contrôle par boutons.' },
  { key: 'modGames', title: 'Mini-Jeux', desc: 'Morpion, Pierre-Feuille-Ciseaux et Quiz culture générale.' },
];

export default function App() {
  const [tab, setTab] = useState<TabId>('overview');
  const [guilds, setGuilds] = useState<GuildSummary[]>([]);
  const [guildId, setGuildId] = useState<string>('');
  const [config, setConfig] = useState<GuildConfig | null>(null);
  const [logs, setLogs] = useState<LogItem[]>([]);
  const [logAction, setLogAction] = useState<string>('ALL');
  const [logSearch, setLogSearch] = useState<string>('');
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [statsRange, setStatsRange] = useState<string>('30d');
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [selectedTicket, setSelectedTicket] = useState<TicketRow | null>(null);
  const [demoMode, setDemoMode] = useState<boolean>(false);

  // Aperçu Embed
  const [embedTitle, setEmbedTitle] = useState('Annonce importante');
  const [embedDesc, setEmbedDesc] = useState('Bienvenue sur **Kaelis** ! Configurez vos modules et suivez toute l’activité de votre staff depuis ce panel.');
  const [embedColor, setEmbedColor] = useState('#5865f2');

  useEffect(() => {
    fetch('/api/guilds')
      .then((r) => r.json())
      .then((d) => {
        setGuilds(d.guilds ?? []);
        setDemoMode(Boolean(d.demoMode));
        if (d.guilds?.[0]?.id) setGuildId(d.guilds[0].id);
      })
      .catch(() => null);
  }, []);

  useEffect(() => {
    if (!guildId) return;
    fetch(`/api/guilds/${guildId}/config`)
      .then((r) => r.json())
      .then(setConfig)
      .catch(() => null);
    fetch(`/api/guilds/${guildId}/tickets`)
      .then((r) => r.json())
      .then((d) => setTickets(d.tickets ?? []))
      .catch(() => null);
  }, [guildId]);

  useEffect(() => {
    if (!guildId) return;
    const qs = new URLSearchParams({ action: logAction, search: logSearch, limit: '60' });
    fetch(`/api/guilds/${guildId}/logs?${qs}`)
      .then((r) => r.json())
      .then((d) => setLogs(d.logs ?? []))
      .catch(() => null);
  }, [guildId, logAction, logSearch]);

  useEffect(() => {
    if (!guildId) return;
    fetch(`/api/guilds/${guildId}/stats/moderators?range=${statsRange}`)
      .then((r) => r.json())
      .then(setStats)
      .catch(() => null);
  }, [guildId, statsRange]);

  async function toggleModule(key: keyof GuildConfig) {
    if (!config || !guildId) return;
    const nextVal = !config[key];
    setConfig({ ...config, [key]: nextVal });
    await fetch(`/api/guilds/${guildId}/config`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [key]: nextVal }),
    });
  }

  const activeModulesCount = useMemo(() => {
    if (!config) return 0;
    return MODULE_LIST.filter((m) => Boolean(config[m.key])).length;
  }, [config]);

  const navItems: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Vue d’ensemble', icon: <LayoutDashboard size={18} /> },
    { id: 'modules', label: 'Modules', icon: <Settings2 size={18} /> },
    { id: 'logs', label: 'Centre de Logs', icon: <ScrollText size={18} /> },
    { id: 'stats', label: 'Stats Modérateurs', icon: <BarChart3 size={18} /> },
    { id: 'tickets', label: 'Tickets', icon: <TicketIcon size={18} /> },
    { id: 'embed', label: 'Embed Builder', icon: <MessageSquarePlus size={18} /> },
  ];

  return (
    <div className="flex min-h-screen bg-[#0b0e14] text-slate-100">
      {/* Sidebar */}
      <aside className="w-64 shrink-0 border-r border-slate-800/80 bg-[#0f131b] p-4 flex flex-col">
        <div className="flex items-center gap-3 px-2 py-3 mb-4">
          <div className="h-10 w-10 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-400">
            <Bot size={22} />
          </div>
          <div>
            <h1 className="font-bold text-base tracking-tight">Kaelis</h1>
            <p className="text-xs text-slate-400">Dashboard 100% FR</p>
          </div>
        </div>

        {guilds.length > 0 && (
          <select
            value={guildId}
            onChange={(e) => setGuildId(e.target.value)}
            className="mb-5 w-full rounded-lg bg-slate-900 border border-slate-700/70 px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
          >
            {guilds.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name ?? g.id}
              </option>
            ))}
          </select>
        )}

        <nav className="space-y-1 flex-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${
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
          <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
            Mode démo local actif avec données d’exemple.
          </div>
        )}
      </aside>

      {/* Main */}
      <main className="flex-1 p-8 overflow-auto">
        {tab === 'overview' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold">Vue d’ensemble</h2>
              <p className="text-sm text-slate-400 mt-1">Pilotage complet de votre serveur Discord et suivi de la modération.</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <StatCard title="Actions enregistrées" value={stats?.totalActions ?? 0} icon={<Activity size={18} className="text-indigo-400" />} />
              <StatCard title="Modules actifs" value={`${activeModulesCount} / ${MODULE_LIST.length}`} icon={<Settings2 size={18} className="text-emerald-400" />} />
              <StatCard title="Modérateurs actifs" value={stats?.moderators.length ?? 0} icon={<ShieldCheck size={18} className="text-amber-400" />} />
              <StatCard title="Tickets archivés/ouverts" value={tickets.length} icon={<TicketIcon size={18} className="text-cyan-400" />} />
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#121722] p-5">
              <h3 className="font-semibold mb-4">Activité récente de la modération</h3>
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
          </div>
        )}

        {tab === 'modules' && config && (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold">Modules & Fonctionnalités</h2>
              <p className="text-sm text-slate-400 mt-1">Activez ou désactivez chaque module en un clic (synchronisé avec SQLite).</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {MODULE_LIST.map((m) => {
                const enabled = Boolean(config[m.key]);
                return (
                  <div key={m.key} className="rounded-xl border border-slate-800 bg-[#121722] p-5 flex flex-col justify-between gap-4">
                    <div>
                      <h3 className="font-semibold text-base">{m.title}</h3>
                      <p className="text-sm text-slate-400 mt-1">{m.desc}</p>
                    </div>
                    <button
                      onClick={() => void toggleModule(m.key)}
                      className={`self-start px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                        enabled
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                          : 'bg-slate-800 text-slate-400 border-slate-700'
                      }`}
                    >
                      {enabled ? '🟢 Activé' : '🔴 Désactivé'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'logs' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold">Centre de Logs</h2>
                <p className="text-sm text-slate-400 mt-1">Consultez et filtrez toutes les actions de modération, moves et auto-mod.</p>
              </div>
              <div className="flex gap-3">
                <div className="relative">
                  <Search size={16} className="absolute left-3 top-2.5 text-slate-500" />
                  <input
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="Rechercher raison, modérateur..."
                    className="pl-9 pr-3 py-2 rounded-lg bg-[#121722] border border-slate-700 text-sm focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <select
                  value={logAction}
                  onChange={(e) => setLogAction(e.target.value)}
                  className="rounded-lg bg-[#121722] border border-slate-700 px-3 py-2 text-sm focus:outline-none focus:border-indigo-500"
                >
                  <option value="ALL">Toutes les actions</option>
                  {Object.entries(ACTION_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#121722] overflow-hidden">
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
                    const meta = ACTION_META[log.action] ?? { label: log.action, color: 'bg-slate-700 text-slate-200 border-slate-600' };
                    return (
                      <tr key={log.id} className="hover:bg-slate-800/30">
                        <td className="px-4 py-3">
                          <span className={`inline-block px-2 py-0.5 rounded-md text-xs font-medium border ${meta.color}`}>
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-medium">{log.moderatorTag}</td>
                        <td className="px-4 py-3 text-slate-300">{log.targetTag ?? '—'}</td>
                        <td className="px-4 py-3 text-slate-300">{log.reason ?? '—'}</td>
                        <td className="px-4 py-3 text-slate-400 text-xs">
                          {new Date(log.createdAt).toLocaleString('fr-FR')}
                        </td>
                      </tr>
                    );
                  })}
                  {logs.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        Aucun log ne correspond à vos filtres.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'stats' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-bold">Statistiques des Modérateurs</h2>
                <p className="text-sm text-slate-400 mt-1">Analyse de l’activité du staff (sanctions, moves, tickets traités).</p>
              </div>
              <div className="flex gap-2">
                {[
                  { id: '7d', label: '7 jours' },
                  { id: '30d', label: '30 jours' },
                  { id: 'all', label: 'Tout' },
                ].map((r) => (
                  <button
                    key={r.id}
                    onClick={() => setStatsRange(r.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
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

            <div className="rounded-xl border border-slate-800 bg-[#121722] p-5">
              <h3 className="font-semibold mb-4">Nombre d’actions par modérateur</h3>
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

            <div className="rounded-xl border border-slate-800 bg-[#121722] overflow-hidden">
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
                      <td className="px-4 py-3 font-medium">{m.moderatorTag}</td>
                      <td className="px-4 py-3 font-semibold">{m.total}</td>
                      <td className="px-4 py-3">{(m.byAction.BAN ?? 0) + (m.byAction.KICK ?? 0)}</td>
                      <td className="px-4 py-3">{(m.byAction.WARN ?? 0) + (m.byAction.TIMEOUT ?? 0)}</td>
                      <td className="px-4 py-3">{m.movesCount}</td>
                      <td className="px-4 py-3">{m.ticketsClosed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'tickets' && (
          <div className="space-y-5">
            <h2 className="text-2xl font-bold">Tickets & Transcripts</h2>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-3">
                {tickets.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setSelectedTicket(t)}
                    className={`w-full text-left rounded-xl border p-4 transition ${
                      selectedTicket?.id === t.id
                        ? 'border-indigo-500 bg-indigo-500/10'
                        : 'border-slate-800 bg-[#121722] hover:border-slate-700'
                    }`}
                  >
                    <div className="flex justify-between items-center">
                      <span className="font-semibold">{t.category} — {t.creatorTag}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-md ${t.status === 'OPEN' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-700 text-slate-300'}`}>
                        {t.status === 'OPEN' ? 'Ouvert' : 'Fermé'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">Pris en charge par : {t.claimedTag ?? 'En attente'}</p>
                  </button>
                ))}
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#121722] p-5">
                <h3 className="font-semibold mb-3">Transcript</h3>
                {selectedTicket ? (
                  <div className="space-y-3">
                    {(() => {
                      try {
                        const msgs = JSON.parse(selectedTicket.transcript) as Array<{ authorTag: string; content: string; createdAt: string }>;
                        if (msgs.length === 0) return <p className="text-sm text-slate-500">Aucun message archivé.</p>;
                        return msgs.map((m, i) => (
                          <div key={i} className="rounded-lg bg-slate-900/70 p-3 text-sm">
                            <div className="flex justify-between text-xs text-slate-400 mb-1">
                              <span className="font-semibold text-indigo-300">{m.authorTag}</span>
                              <span>{new Date(m.createdAt).toLocaleString('fr-FR')}</span>
                            </div>
                            <p>{m.content}</p>
                          </div>
                        ));
                      } catch {
                        return <p className="text-sm text-slate-500">Transcript illisible.</p>;
                      }
                    })()}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">Sélectionnez un ticket à gauche pour lire son transcript.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'embed' && (
          <div className="space-y-5">
            <h2 className="text-2xl font-bold">Constructeur d’Embeds</h2>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-xl border border-slate-800 bg-[#121722] p-5 space-y-4">
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Titre</label>
                  <input
                    value={embedTitle}
                    onChange={(e) => setEmbedTitle(e.target.value)}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Description</label>
                  <textarea
                    value={embedDesc}
                    onChange={(e) => setEmbedDesc(e.target.value)}
                    rows={5}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-400 block mb-1">Couleur</label>
                  <input
                    type="color"
                    value={embedColor}
                    onChange={(e) => setEmbedColor(e.target.value)}
                    className="h-10 w-20 rounded bg-slate-900 border border-slate-700 cursor-pointer"
                  />
                </div>
                <p className="text-xs text-slate-400">
                  Astuce : vous pouvez aussi créer un embed directement dans Discord avec la commande <code>/embed</code>.
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-[#313338] p-6">
                <p className="text-xs text-slate-300 mb-3">Aperçu style Discord</p>
                <div className="rounded bg-[#2b2d31] p-4 border-l-4" style={{ borderLeftColor: embedColor }}>
                  <h4 className="font-bold text-white text-sm">{embedTitle || 'Sans titre'}</h4>
                  <p className="text-sm text-slate-200 mt-1 whitespace-pre-wrap">{embedDesc}</p>
                  <p className="text-[11px] text-slate-400 mt-3">Kaelis • Bot Discord Moderne FR</p>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function StatCard({ title, value, icon }: { title: string; value: string | number; icon: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-[#121722] p-5">
      <div className="flex items-center justify-between text-slate-400 text-sm">
        <span>{title}</span>
        {icon}
      </div>
      <p className="text-2xl font-bold mt-2">{value}</p>
    </div>
  );
}
