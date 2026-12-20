import React from 'react';
import { ArrowLeft, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';

interface AccessDeniedViewProps {
  guildId: string;
  reason?: string | null;
  onBackToGuilds: () => void;
  onRetry: () => void;
  onLogout: () => void;
}

export function AccessDeniedView({
  guildId,
  reason,
  onBackToGuilds,
  onRetry,
  onLogout,
}: AccessDeniedViewProps) {
  return (
    <div className="min-h-screen bg-[#0b0e14] text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-2xl border border-rose-500/30 bg-[#121722] p-8 shadow-2xl">
        <div className="flex items-center gap-3.5 mb-5">
          <div className="h-12 w-12 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
            <ShieldAlert size={26} />
          </div>
          <div>
            <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-rose-400">
              Erreur 403
            </span>
            <h1 className="text-xl font-bold text-white">403 Accès refusé</h1>
          </div>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed">
          Vous n’êtes pas autorisé à accéder à la configuration du serveur{' '}
          <code className="rounded bg-slate-900 px-1.5 py-0.5 text-xs text-slate-200">{guildId}</code>.
        </p>

        {reason && (
          <div className="mt-4 rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            {reason}
          </div>
        )}

        <div className="mt-5 rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-2 text-xs text-slate-300">
          <p className="font-semibold text-slate-200">Conditions requises pour administrer un serveur :</p>
          <ul className="list-disc list-inside space-y-1 text-slate-400">
            <li>
              Le bot <strong className="text-slate-200">Kaelis</strong> doit être installé et présent sur ce serveur Discord.
            </li>
            <li>
              Votre compte Discord doit posséder la permission{' '}
              <strong className="text-slate-200">Administrateur</strong> (bit <code className="text-indigo-300">0x8</code>) ou être propriétaire du serveur.
            </li>
          </ul>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onBackToGuilds}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2.5 text-sm font-medium text-white transition cursor-pointer"
          >
            <ArrowLeft size={16} />
            Mes serveurs autorisés
          </button>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800/70 hover:bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-200 transition cursor-pointer"
          >
            <RefreshCw size={15} />
            Réessayer
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="ml-auto inline-flex items-center gap-2 rounded-xl border border-slate-800 hover:border-slate-700 px-3.5 py-2.5 text-xs font-medium text-slate-400 hover:text-slate-200 transition cursor-pointer"
          >
            <LogOut size={14} />
            Déconnexion
          </button>
        </div>
      </div>
    </div>
  );
}
