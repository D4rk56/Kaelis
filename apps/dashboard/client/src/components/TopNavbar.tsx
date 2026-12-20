import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut, RefreshCw, Server } from 'lucide-react';
import { AuthUser, getDiscordAvatarUrl } from '../api.js';

interface TopNavbarProps {
  user: AuthUser;
  onGoHome: () => void;
  onLogout: () => void;
  onRefreshGuilds?: () => void;
  showGuildLinks?: boolean;
  onNavigateTab?: (tab: 'overview' | 'modules' | 'logs') => void;
}

export function TopNavbar({
  user,
  onGoHome,
  onLogout,
  onRefreshGuilds,
  showGuildLinks = false,
  onNavigateTab,
}: TopNavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const avatarUrl = getDiscordAvatarUrl(user);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  return (
    <header className="h-14 shrink-0 bg-[#181a20] border-b border-white/[0.06] px-4 flex items-center justify-between gap-4 z-30">
      {/* Left: Brand + Top Nav Links */}
      <div className="flex items-center gap-6 min-w-0">
        <button
          type="button"
          onClick={onGoHome}
          className="flex items-center gap-2.5 group cursor-pointer shrink-0"
        >
          <img
            src="/kaelis-logo.webp"
            alt="Kaelis"
            className="h-8 w-8 rounded-lg object-cover ring-1 ring-sky-400/40 shadow-sm shadow-sky-500/20"
          />
          <span className="font-black text-base tracking-[0.12em] uppercase bg-gradient-to-r from-sky-300 via-cyan-200 to-white bg-clip-text text-transparent group-hover:from-sky-200 group-hover:to-sky-100 transition">
            KAELIS
          </span>
        </button>

        <nav className="hidden md:flex items-center gap-5 text-[11px] font-bold tracking-[0.08em] uppercase text-slate-300">
          <button
            type="button"
            onClick={onGoHome}
            className="hover:text-sky-300 transition cursor-pointer"
          >
            Serveurs
          </button>
          {showGuildLinks && onNavigateTab && (
            <>
              <button
                type="button"
                onClick={() => onNavigateTab('overview')}
                className="hover:text-sky-300 transition cursor-pointer"
              >
                Vue d’ensemble
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('modules')}
                className="hover:text-sky-300 transition cursor-pointer"
              >
                Modules
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('logs')}
                className="hover:text-sky-300 transition cursor-pointer"
              >
                Statuts
              </button>
            </>
          )}
          <a
            href="https://github.com/D4rk56/Kaelis#readme"
            target="_blank"
            rel="noreferrer"
            className="hover:text-sky-300 transition"
          >
            Documentation
          </a>
        </nav>
      </div>

      {/* Right: Support pill + User dropdown */}
      <div className="flex items-center gap-3 shrink-0">
        <a
          href="https://github.com/D4rk56/Kaelis/issues"
          target="_blank"
          rel="noreferrer"
          className="hidden sm:inline-flex items-center justify-center rounded-full border border-sky-400/70 bg-sky-500/5 hover:bg-sky-500/15 px-4 py-1.5 text-[11px] font-bold tracking-[0.08em] uppercase text-sky-300 transition"
        >
          Support
        </a>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="flex items-center gap-2 rounded-full pl-1 pr-2.5 py-1 hover:bg-white/[0.06] transition cursor-pointer"
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={user.username}
                className="h-8 w-8 rounded-full object-cover ring-1 ring-sky-400/40"
              />
            ) : (
              <div className="h-8 w-8 rounded-full bg-sky-500/20 ring-1 ring-sky-400/40 flex items-center justify-center text-xs font-bold text-sky-300">
                {user.username.slice(0, 1).toUpperCase()}
              </div>
            )}
            <span className="hidden sm:inline text-sm font-semibold text-slate-100 max-w-[140px] truncate">
              {user.globalName || user.username}
            </span>
            <ChevronDown
              size={14}
              className={`text-slate-400 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-2 w-56 rounded-xl border border-white/[0.08] bg-[#1c1e25] p-1.5 shadow-2xl shadow-black/50 z-50">
              <div className="px-3 py-2 border-b border-white/[0.06] mb-1">
                <p className="text-xs font-bold text-white truncate">
                  {user.globalName || user.username}
                </p>
                <p className="text-[11px] text-sky-400 font-medium">Administrateur</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onGoHome();
                }}
                className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.06] transition cursor-pointer"
              >
                <Server size={14} className="text-slate-400" />
                Changer de serveur
              </button>
              {onRefreshGuilds && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onRefreshGuilds();
                  }}
                  className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.06] transition cursor-pointer"
                >
                  <RefreshCw size={14} className="text-slate-400" />
                  Actualiser les serveurs
                </button>
              )}
              <div className="my-1 border-t border-white/[0.06]" />
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onLogout();
                }}
                className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/10 transition cursor-pointer"
              >
                <LogOut size={14} />
                Se déconnecter
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
