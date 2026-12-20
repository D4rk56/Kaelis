import React from 'react';
import { ChevronRight, RefreshCw, Server, ShieldCheck } from 'lucide-react';
import { canManageGuild } from '@bot/database/permissions';
import { AuthUser, GuildSummary, getDiscordGuildIconUrl } from '../api.js';
import { TopNavbar } from './TopNavbar.js';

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
  return (
    <div className="min-h-screen flex flex-col bg-[#23262e] text-slate-100">
      <TopNavbar
        user={user}
        onGoHome={onRefresh}
        onLogout={onLogout}
        onRefreshGuilds={onRefresh}
      />

      <div className="flex-1 p-6 md:p-10">
        <div className="max-w-5xl mx-auto space-y-8">
          {/* Header Banner */}
          <div className="rounded-2xl border border-white/[0.06] bg-[#1c1e25] p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <img
                src="/kaelis-logo.webp"
                alt="Kaelis"
                className="h-14 w-14 rounded-2xl object-cover ring-1 ring-sky-400/40 shadow-md shadow-sky-500/20 shrink-0"
              />
              <div>
                <h2 className="text-2xl font-bold text-white">Vos serveurs administrables</h2>
                <p className="text-sm text-slate-400 mt-0.5">
                  Seuls les serveurs où vous êtes{' '}
                  <span className="text-sky-300 font-medium">Administrateur</span> et où Kaelis est présent apparaissent ici.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
                <ShieldCheck size={14} />
                {guilds.length} serveur{guilds.length > 1 ? 's' : ''} éligible{guilds.length > 1 ? 's' : ''}
              </span>

              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#282c36] hover:bg-[#323642] px-3.5 py-2 text-xs font-semibold text-slate-200 transition cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                Actualiser
              </button>
            </div>
          </div>

          {/* Grid */}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-2xl border border-white/[0.06] bg-[#1c1e25] animate-pulse"
                />
              ))}
            </div>
          ) : guilds.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.06] bg-[#1c1e25] p-10 text-center space-y-3">
              <Server size={36} className="mx-auto text-slate-500" />
              <h3 className="text-lg font-semibold text-white">Aucun serveur disponible</h3>
              <p className="text-sm text-slate-400 max-w-md mx-auto">
                Assurez-vous que le bot Kaelis a bien rejoint votre serveur Discord et que votre compte y dispose de la permission{' '}
                <strong className="text-slate-200">Administrateur</strong>.
              </p>
              <button
                type="button"
                onClick={onRefresh}
                className="mt-2 inline-flex items-center gap-2 rounded-xl bg-sky-500 hover:bg-sky-400 px-4 py-2 text-sm font-bold text-slate-950 transition cursor-pointer"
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
                    className="group text-left rounded-2xl border border-white/[0.06] bg-[#1c1e25] hover:border-sky-400/60 hover:bg-[#282c36] p-5 transition flex items-center gap-4 cursor-pointer"
                  >
                    {iconUrl ? (
                      <img
                        src={iconUrl}
                        alt={g.name ?? g.id}
                        className="h-12 w-12 rounded-xl object-cover shrink-0 border border-white/10"
                      />
                    ) : (
                      <div className="h-12 w-12 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-base font-bold text-sky-300 shrink-0">
                        {(g.name ?? 'S').slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h3 className="font-semibold text-white truncate group-hover:text-sky-300 transition">
                        {g.name ?? `Serveur ${g.id}`}
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5 truncate">ID : {g.id}</p>
                      <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                        <ShieldCheck size={12} />
                        {clientAuthorized ? 'Administrateur • Bot actif' : 'Vérification requise'}
                      </span>
                    </div>
                    <ChevronRight
                      size={18}
                      className="text-slate-500 group-hover:text-sky-400 transition shrink-0"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
