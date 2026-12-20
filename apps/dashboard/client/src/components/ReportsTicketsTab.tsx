import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Ticket as TicketIcon, UserCheck, XCircle } from 'lucide-react';
import { ReportItem, TicketRow, updateReportStatus } from '../api.js';

interface ReportsTicketsTabProps {
  guildId: string;
  reports: ReportItem[];
  tickets: TicketRow[];
  onReportsUpdated: (reports: ReportItem[]) => void;
  onNotify: (msg: { type: 'success' | 'error'; text: string }) => void;
}

const REPORT_STATUS_META: Record<string, { label: string; cls: string }> = {
  OPEN: { label: 'Ouvert', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  CLAIMED: { label: 'Pris en charge', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  RESOLVED: { label: 'Résolu', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  DISMISSED: { label: 'Classé sans suite', cls: 'bg-slate-700/60 text-slate-300 border-slate-600' },
};

export function ReportsTicketsTab({
  guildId,
  reports,
  tickets,
  onReportsUpdated,
  onNotify,
}: ReportsTicketsTabProps) {
  const [view, setView] = useState<'reports' | 'tickets'>('reports');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedTicket, setSelectedTicket] = useState<TicketRow | null>(tickets[0] ?? null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const filteredReports =
    statusFilter === 'ALL' ? reports : reports.filter((r) => r.status === statusFilter);

  async function handleStatusChange(
    reportId: string,
    status: 'OPEN' | 'CLAIMED' | 'RESOLVED' | 'DISMISSED',
  ) {
    setBusyId(reportId);
    try {
      const res = await updateReportStatus(guildId, reportId, status);
      onReportsUpdated(reports.map((r) => (r.id === reportId ? res.report : r)));
      onNotify({ type: 'success', text: `Signalement mis à jour (${REPORT_STATUS_META[status]?.label ?? status}).` });
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Impossible de mettre à jour le signalement.',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white">Signalements & Tickets</h2>
          <p className="text-sm text-slate-400 mt-1">
            Traitez la file des signalements membres/messages et consultez les transcripts de tickets.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setView('reports')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold border transition cursor-pointer ${
              view === 'reports'
                ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                : 'bg-[#121722] text-slate-400 border-slate-800'
            }`}
          >
            <AlertTriangle size={15} />
            Signalements ({reports.length})
          </button>
          <button
            type="button"
            onClick={() => setView('tickets')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold border transition cursor-pointer ${
              view === 'tickets'
                ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                : 'bg-[#121722] text-slate-400 border-slate-800'
            }`}
          >
            <TicketIcon size={15} />
            Tickets ({tickets.length})
          </button>
        </div>
      </div>

      {view === 'reports' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'ALL', label: 'Tous' },
              { id: 'OPEN', label: 'Ouverts' },
              { id: 'CLAIMED', label: 'Pris en charge' },
              { id: 'RESOLVED', label: 'Résolus' },
              { id: 'DISMISSED', label: 'Classés' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatusFilter(s.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium border cursor-pointer ${
                  statusFilter === s.id
                    ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                    : 'bg-[#121722] text-slate-400 border-slate-800'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {filteredReports.map((rep) => {
              const meta = REPORT_STATUS_META[rep.status] ?? {
                label: rep.status,
                cls: 'bg-slate-800 text-slate-300 border-slate-700',
              };
              return (
                <div
                  key={rep.id}
                  className="rounded-2xl border border-slate-800 bg-[#121722] p-5 flex flex-wrap items-start justify-between gap-4"
                >
                  <div className="space-y-1.5 flex-1 min-w-[260px]">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${meta.cls}`}>
                        {meta.label}
                      </span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                        {rep.targetType === 'MESSAGE' ? 'Message signalé' : 'Membre signalé'}
                      </span>
                      <span className="text-xs text-slate-400">
                        {new Date(rep.createdAt).toLocaleString('fr-FR')}
                      </span>
                    </div>

                    <p className="text-sm font-semibold text-white">
                      Cible : <span className="text-rose-300">{rep.targetUserTag}</span> • Signalé par{' '}
                      <span className="text-indigo-300">{rep.reporterTag}</span>
                    </p>
                    <p className="text-sm text-slate-300 bg-slate-900/70 rounded-xl p-3">{rep.reason}</p>

                    <div className="flex flex-wrap gap-3 text-xs text-slate-400">
                      {rep.source && <span>Source : {rep.source}</span>}
                      {rep.claimedByTag && <span>Pris en charge par : {rep.claimedByTag}</span>}
                      {rep.evidenceUrl && (
                        <a
                          href={rep.evidenceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-indigo-400 hover:underline"
                        >
                          Preuve <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 shrink-0">
                    {rep.status === 'OPEN' && (
                      <button
                        type="button"
                        disabled={busyId === rep.id}
                        onClick={() => void handleStatusChange(rep.id, 'CLAIMED')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/15 hover:bg-amber-500/25 px-3 py-1.5 text-xs font-semibold text-amber-200 cursor-pointer"
                      >
                        <UserCheck size={14} />
                        Prendre en charge
                      </button>
                    )}
                    {rep.status !== 'RESOLVED' && (
                      <button
                        type="button"
                        disabled={busyId === rep.id}
                        onClick={() => void handleStatusChange(rep.id, 'RESOLVED')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-1.5 text-xs font-semibold text-emerald-200 cursor-pointer"
                      >
                        <CheckCircle2 size={14} />
                        Résoudre
                      </button>
                    )}
                    {rep.status !== 'DISMISSED' && (
                      <button
                        type="button"
                        disabled={busyId === rep.id}
                        onClick={() => void handleStatusChange(rep.id, 'DISMISSED')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 cursor-pointer"
                      >
                        <XCircle size={14} />
                        Classer
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {filteredReports.length === 0 && (
              <div className="rounded-2xl border border-slate-800 bg-[#121722] p-10 text-center text-sm text-slate-500">
                Aucun signalement dans cette catégorie.
              </div>
            )}
          </div>
        </div>
      )}

      {view === 'tickets' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-3">
            {tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedTicket(t)}
                className={`w-full text-left rounded-2xl border p-4 transition cursor-pointer ${
                  selectedTicket?.id === t.id
                    ? 'border-indigo-500 bg-indigo-500/10'
                    : 'border-slate-800 bg-[#121722] hover:border-slate-700'
                }`}
              >
                <div className="flex justify-between items-center gap-2">
                  <span className="font-semibold text-white">
                    {t.category} — {t.creatorTag}
                  </span>
                  <span
                    className={`text-xs px-2 py-0.5 rounded-md ${
                      t.status === 'OPEN'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-700 text-slate-300'
                    }`}
                  >
                    {t.status === 'OPEN' ? 'Ouvert' : 'Fermé'}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  Pris en charge par : {t.claimedTag ?? 'En attente'} •{' '}
                  {new Date(t.createdAt).toLocaleString('fr-FR')}
                </p>
              </button>
            ))}

            {tickets.length === 0 && (
              <div className="rounded-2xl border border-slate-800 bg-[#121722] p-8 text-center text-sm text-slate-500">
                Aucun ticket enregistré.
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#121722] p-5">
            <h3 className="font-semibold text-white mb-3">Transcript du ticket</h3>
            {selectedTicket ? (
              <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
                {(() => {
                  try {
                    const msgs = JSON.parse(selectedTicket.transcript) as Array<{
                      authorTag: string;
                      content: string;
                      createdAt: string;
                    }>;
                    if (!Array.isArray(msgs) || msgs.length === 0) {
                      return <p className="text-sm text-slate-500">Aucun message archivé.</p>;
                    }
                    return msgs.map((m, i) => (
                      <div key={i} className="rounded-xl bg-slate-900/70 p-3 text-sm">
                        <div className="flex justify-between text-xs text-slate-400 mb-1">
                          <span className="font-semibold text-indigo-300">{m.authorTag}</span>
                          <span>{new Date(m.createdAt).toLocaleString('fr-FR')}</span>
                        </div>
                        <p className="text-slate-200 whitespace-pre-wrap">{m.content}</p>
                      </div>
                    ));
                  } catch {
                    return <p className="text-sm text-slate-500">Transcript illisible.</p>;
                  }
                })()}
              </div>
            ) : (
              <p className="text-sm text-slate-500">
                Sélectionnez un ticket à gauche pour lire son transcript.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
