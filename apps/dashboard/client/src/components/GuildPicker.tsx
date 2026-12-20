import React from 'react';
import { Bot, ChevronRight, LogOut, RefreshCw, Server, ShieldCheck } from 'lucide-react';
import { canManageGuild } from '@bot/database/permissions';
import { AuthUser, GuildSummary, getDiscordAvatarUrl, getDiscordGuildIconUrl } from '../api.js';

interface GuildPickerProps {
  user: AuthUser;
  guilds: GuildSummary[];
  loading: boolean;
  onSelectGuild: (guildId: string) => void;
  onRefresh: () => void;
  onLogout: () => void;
}

export function GuildPicker({
  user,
  guilds,
  loading,
  onSelectGuild,
  onRefresh,
  onLogout,
}: GuildPickerProps) {
  const avatarUrl = getDiscordAvatarUrl(user);

  return (
    <div className="min-h-screen bg-[#0b0e14] text-slate-100 p-6 md:p-10">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-[#111622] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-400">
              <Bot size={22} />
            </div>
            <div>
              <h1 className="font-bold text-base text-white">Kaelis Dashboard</h1>
              <p className="text-xs text-slate-400">Sélectionnez un serveur à configurer</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2.5 rounded-xl bg-slate-900/80 border border-slate-800 px-3 py-1.5">
              {avatarUrl ? (
                <img src={avatarUrl} alt={user.username} className="h-7 w-7 rounded-full object-cover" />
              ) : (
                <div className="h-7 w-7 rounded-full bg-indigo-600/30 flex items-center justify-center text-xs font-bold text-indigo-300">
                  {user.username.slice(0, 1).toUpperCase()}
                </div>
              )}
              <span className="text-sm font-medium text-slate-200">
                {user.globalName || user.username}
              </span>
            </div>

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/60 hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              Actualiser
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-2 text-xs font-medium text-rose-200 transition cursor-pointer"
            >
              <LogOut size={14} />
              Déconnexion
            </button>
          </div>
        </header>

        {/* Info */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-white">Vos serveurs administrables</h2>
            <p className="text-sm text-slate-400 mt-1">
              Seuls les serveurs où vous êtes <span className="text-indigo-300">Administrateur</span> et où Kaelis est présent apparaissent ici.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
            <ShieldCheck size={14} />
            {guilds.length} serveur{guilds.length > 1 ? 's' : ''} éligible{guilds.length > 1 ? 's' : ''}
          </span>
        </div>

        {/* Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-32 rounded-2xl border border-slate-800 bg-[#121722] animate-pulse" />
            ))}
          </div>
        ) : guilds.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-[#121722] p-10 text-center space-y-3">
            <Server size={36} className="mx-auto text-slate-500" />
            <h3 className="text-lg font-semibold text-white">Aucun serveur disponible</h3>
            <p className="text-sm text-slate-400 max-w-md mx-auto">
              Assurez-vous que le bot Kaelis a bien rejoint votre serveur Discord et que votre compte y dispose de la permission{' '}
              <strong className="text-slate-200">Administrateur</strong>.
            </p>
            <button
              type="button"
              onClick={onRefresh}
              className="mt-2 inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-sm font-medium text-white transition cursor-pointer"
            >
              <RefreshCw size={15} />
              Revérifier mes serveurs
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {guilds.map((g) => {
              const iconUrl = getDiscordGuildIconUrl(g);
              const clientAuthorized =
                g.permissions !== undefined || g.owner !== undefined
                  ? canManageGuild({
                      permissions: g.permissions,
                      isOwner: g.owner,
                      botInstalled: g.botInstalled ?? true,
                    })
                  : true;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => onSelectGuild(g.id)}
                  className="group text-left rounded-2xl border border-slate-800 bg-[#121722] hover:border-indigo-500/60 hover:bg-[#151c2c] p-5 transition flex items-center gap-4 cursor-pointer"
                >
                  {iconUrl ? (
                    <img
                      src={iconUrl}
                      alt={g.name ?? g.id}
                      className="h-12 w-12 rounded-xl object-cover shrink-0 border border-slate-700"
                    />
                  ) : (
                    <div className="h-12 w-12 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-base font-bold text-indigo-300 shrink-0">
                      {(g.name ?? 'S').slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-white truncate group-hover:text-indigo-300 transition">
                      {g.name ?? `Serveur ${g.id}`}
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5 truncate">ID : {g.id}</p>
                    <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                      <ShieldCheck size={12} />
                      {clientAuthorized ? 'Administrateur • Bot actif' : 'Vérification requise'}
                    </span>
                  </div>
                  <ChevronRight size={18} className="text-slate-500 group-hover:text-indigo-400 transition shrink-0" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
