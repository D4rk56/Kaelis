import React from 'react';
import { Lock, ShieldCheck, Sliders, Sparkles } from 'lucide-react';

interface LoginGateProps {
  errorMessage?: string | null;
}

export function LoginGate({ errorMessage }: LoginGateProps) {
  return (
    <div className="min-h-screen bg-[#181a20] text-slate-100 flex items-center justify-center p-6 relative overflow-hidden">
      {/* Subtle ice-blue radial glow */}
      <div className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 h-[420px] w-[760px] rounded-full bg-sky-500/10 blur-3xl" />

      <div className="relative w-full max-w-lg rounded-2xl border border-white/[0.08] bg-[#23262e] overflow-hidden shadow-2xl shadow-black/50">
        {/* Hero Banner */}
        <div className="relative h-44 w-full overflow-hidden bg-[#0e1420]">
          <img
            src="/kaelis-banner.webp"
            alt="Kaelis Bot Discord"
            className="h-full w-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#23262e] via-transparent to-transparent" />
        </div>

        <div className="p-7 pt-3">
          <div className="flex items-center gap-3 mb-4">
            <img
              src="/kaelis-logo.webp"
              alt="Kaelis"
              className="h-11 w-11 rounded-xl object-cover ring-1 ring-sky-400/50 shadow-md shadow-sky-500/20"
            />
            <div>
              <h1 className="text-lg font-black tracking-[0.08em] uppercase bg-gradient-to-r from-sky-300 via-cyan-200 to-white bg-clip-text text-transparent">
                Kaelis Dashboard
              </h1>
              <p className="text-xs text-slate-400">Administration Discord 100% en français</p>
            </div>
          </div>

          <h2 className="text-xl font-bold text-white leading-snug">
            Connectez-vous avec Discord pour gérer vos serveurs
          </h2>
          <p className="text-sm text-slate-400 mt-1.5 leading-relaxed">
            L’accès est strictement réservé aux membres disposant de la permission Discord{' '}
            <span className="text-sky-300 font-semibold">Administrateur</span> sur les serveurs où Kaelis est installé.
          </p>

          {errorMessage && (
            <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              {errorMessage}
            </div>
          )}

          <div className="mt-5 space-y-2.5 text-xs text-slate-300">
            <div className="flex items-start gap-3 rounded-xl border border-white/[0.06] bg-[#1c1e25] p-3">
              <ShieldCheck size={17} className="text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-slate-200">Vérification OAuth2 & Permissions</p>
                <p className="text-slate-400 mt-0.5">
                  Contrôle automatique de votre session Discord et de la présence du bot.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-xl border border-white/[0.06] bg-[#1c1e25] p-3">
              <Sliders size={17} className="text-sky-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-slate-200">Configuration complète par commande</p>
                <p className="text-slate-400 mt-0.5">
                  Activez/désactivez chaque commande, restrictions, cooldowns et paramètres avancés.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 rounded-xl border border-white/[0.06] bg-[#1c1e25] p-3">
              <Sparkles size={17} className="text-cyan-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-slate-200">Modération, Économie, Niveaux & Logs</p>
                <p className="text-slate-400 mt-0.5">
                  Pilotez l’ensemble des 18 modules Kaelis en temps réel.
                </p>
              </div>
            </div>
          </div>

          <a
            href="/auth/login"
            className="mt-6 w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 active:bg-sky-600 px-5 py-3.5 text-sm font-bold text-slate-950 transition shadow-lg shadow-sky-500/20"
          >
            <Lock size={17} />
            Se connecter avec Discord
          </a>

          <p className="mt-3.5 text-center text-[11px] text-slate-500">
            Authentification sécurisée via Discord OAuth2 (portées : identify, guilds).
          </p>
        </div>
      </div>
    </div>
  );
}
