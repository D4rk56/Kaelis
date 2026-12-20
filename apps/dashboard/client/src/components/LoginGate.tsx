import React from 'react';
import { Bot, Lock, ShieldCheck, Sliders, Sparkles } from 'lucide-react';

interface LoginGateProps {
  errorMessage?: string | null;
}

export function LoginGate({ errorMessage }: LoginGateProps) {
  return (
    <div className="min-h-screen bg-[#0b0e14] text-slate-100 flex items-center justify-center p-6 relative overflow-hidden">
      {/* Subtle radial glow */}
      <div className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 h-[420px] w-[720px] rounded-full bg-indigo-600/15 blur-3xl" />

      <div className="relative w-full max-w-lg rounded-2xl border border-slate-800/90 bg-[#111622]/95 p-8 shadow-2xl">
        <div className="flex items-center gap-3.5 mb-6">
          <div className="h-12 w-12 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-400">
            <Bot size={26} />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">Kaelis Dashboard</h1>
            <p className="text-xs text-slate-400">Administration Discord 100% en français</p>
          </div>
        </div>

        <h2 className="text-2xl font-bold text-white leading-snug">
          Connectez-vous avec Discord pour gérer vos serveurs
        </h2>
        <p className="text-sm text-slate-400 mt-2 leading-relaxed">
          L’accès est strictement réservé aux membres disposant de la permission Discord{' '}
          <span className="text-indigo-300 font-medium">Administrateur</span> sur les serveurs où Kaelis est installé.
        </p>

        {errorMessage && (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            {errorMessage}
          </div>
        )}

        <div className="mt-6 space-y-3 text-xs text-slate-300">
          <div className="flex items-start gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
            <ShieldCheck size={18} className="text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-slate-200">Vérification OAuth2 & Permissions</p>
              <p className="text-slate-400 mt-0.5">
                Contrôle automatique de votre session Discord et de la présence du bot sur chaque serveur.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
            <Sliders size={18} className="text-indigo-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-slate-200">Configuration complète par commande</p>
              <p className="text-slate-400 mt-0.5">
                Activez/désactivez chaque commande, restreignez les rôles/salons, cooldowns et paramètres avancés.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
            <Sparkles size={18} className="text-cyan-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-slate-200">Modération, Économie, Niveaux & Logs</p>
              <p className="text-slate-400 mt-0.5">
                Pilotez l’ensemble des 18 modules Kaelis en temps réel avec persistance en base de données.
              </p>
            </div>
          </div>
        </div>

        <a
          href="/auth/login"
          className="mt-7 w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-[#5865F2] hover:bg-[#4752C4] active:bg-[#3C45A5] px-5 py-3.5 text-sm font-semibold text-white transition shadow-lg shadow-indigo-950/50"
        >
          <Lock size={17} />
          Se connecter avec Discord
        </a>

        <p className="mt-4 text-center text-[11px] text-slate-500">
          Authentification sécurisée via Discord OAuth2 (portées : identify, guilds).
        </p>
      </div>
    </div>
  );
}
