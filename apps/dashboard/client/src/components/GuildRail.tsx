import React from 'react';
import { Plus } from 'lucide-react';
import { GuildSummary, getDiscordGuildIconUrl } from '../api.js';

interface GuildRailProps {
  guilds: GuildSummary[];
  activeGuildId: string;
  activeGuildName?: string | null;
  onSelectGuild: (guildId: string) => void;
  onAddOrSwitchGuild: () => void;
}

export function GuildRail({
  guilds,
  activeGuildId,
  activeGuildName,
  onSelectGuild,
  onAddOrSwitchGuild,
}: GuildRailProps) {
  const displayGuilds: Array<{ id: string; name: string | null; icon: string | null }> =
    guilds.some((g) => g.id === activeGuildId)
      ? guilds
      : [{ id: activeGuildId, name: activeGuildName ?? activeGuildId, icon: null }, ...guilds];

  return (
    <aside
      aria-label="Serveurs Discord"
      className="w-16 shrink-0 bg-[#14161b] border-r border-white/[0.06] py-3 flex flex-col items-center gap-2 overflow-y-auto"
    >
      {displayGuilds.map((guild) => {
        const isActive = guild.id === activeGuildId;
        const iconUrl = getDiscordGuildIconUrl(guild);
        const label = guild.name ?? guild.id;
        const initials = label
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((w) => w[0])
          .join('')
          .toUpperCase()
          .slice(0, 2) || 'S';

        return (
          <div key={guild.id} className="relative group w-full flex justify-center">
            {/* Active / hover left indicator pill */}
            <span
              className={`absolute left-0 top-1/2 -translate-y-1/2 w-1 rounded-r-full bg-sky-400 transition-all ${
                isActive ? 'h-8 opacity-100' : 'h-0 opacity-0 group-hover:h-4 group-hover:opacity-60'
              }`}
            />

            <button
              type="button"
              onClick={() => onSelectGuild(guild.id)}
              title={label}
              className={`h-11 w-11 flex items-center justify-center overflow-hidden transition-all cursor-pointer ${
                isActive
                  ? 'rounded-2xl ring-2 ring-sky-400/70 bg-sky-500/20 text-sky-200 shadow-md shadow-sky-500/20'
                  : 'rounded-full hover:rounded-2xl bg-[#23262e] hover:bg-sky-500/20 text-slate-300 hover:text-sky-200'
              }`}
            >
              {iconUrl ? (
                <img src={iconUrl} alt={label} className="h-full w-full object-cover" />
              ) : (
                <span className="text-xs font-bold">{initials}</span>
              )}
            </button>
          </div>
        );
      })}

      <div className="w-8 h-px bg-white/[0.08] my-1 shrink-0" />

      <button
        type="button"
        onClick={onAddOrSwitchGuild}
        title="Tous mes serveurs"
        className="h-11 w-11 rounded-full hover:rounded-2xl bg-[#23262e] hover:bg-sky-500/20 text-slate-400 hover:text-sky-300 flex items-center justify-center transition-all cursor-pointer shrink-0"
      >
        <Plus size={19} />
      </button>
    </aside>
  );
}
