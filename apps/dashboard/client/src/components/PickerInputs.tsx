import React, { useState } from 'react';
import type { CachedChannelInfo, CachedRoleInfo } from '@bot/database/catalog';
import { Hash, Plus, Volume2, Folder, X } from 'lucide-react';

const SNOWFLAKE_RE = /^\d{17,20}$/;

function roleHexColor(color: number): string {
  if (!color || color <= 0) return '#94a3b8';
  return `#${color.toString(16).padStart(6, '0')}`;
}

function channelTypeBadge(type: number): string {
  if (type === 2 || type === 13) return '🔊';
  if (type === 4) return '📁';
  if (type === 5) return '📣';
  return '#';
}

interface ChannelSelectProps {
  label: string;
  value: string | null;
  channels: CachedChannelInfo[];
  onChange: (value: string | null) => void;
  filterTypes?: number[]; // e.g. [0, 5] for text, [2] for voice, [4] for category
  placeholder?: string;
  helpText?: string;
}

export function ChannelSelect({
  label,
  value,
  channels,
  onChange,
  filterTypes,
  placeholder = 'Non défini',
  helpText,
}: ChannelSelectProps) {
  const [manualId, setManualId] = useState('');
  const filtered = filterTypes ? channels.filter((c) => filterTypes.includes(c.type)) : channels;
  const sorted = [...filtered].sort((a, b) => a.position - b.position);
  const currentKnown = value ? sorted.some((c) => c.id === value) : true;

  return (
    <div className="space-y-1.5">
      <label className="text-xs font-medium text-slate-300 block">{label}</label>
      {sorted.length > 0 ? (
        <select
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value ? e.target.value : null)}
          className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
        >
          <option value="">{placeholder}</option>
          {!currentKnown && value && (
            <option value={value}>ID actuel : {value}</option>
          )}
          {sorted.map((ch) => (
            <option key={ch.id} value={ch.id}>
              {channelTypeBadge(ch.type)} {ch.name}
            </option>
          ))}
        </select>
      ) : (
        <div className="flex gap-2">
          <input
            value={value ?? ''}
            onChange={(e) => onChange(e.target.value.trim() ? e.target.value.trim() : null)}
            placeholder="ID Discord du salon (17-20 chiffres)"
            className="flex-1 rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
          />
          {value && (
            <button
              type="button"
              onClick={() => onChange(null)}
              className="rounded-lg border border-white/[0.10] px-2.5 text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Effacer
            </button>
          )}
        </div>
      )}

      {sorted.length > 0 && (
        <div className="flex items-center gap-1.5">
          <input
            value={manualId}
            onChange={(e) => setManualId(e.target.value)}
            placeholder="Ou saisir un ID manuel..."
            className="flex-1 rounded-md bg-slate-950/70 border border-white/[0.07] px-2.5 py-1 text-xs text-slate-300 focus:outline-none focus:border-sky-500"
          />
          <button
            type="button"
            onClick={() => {
              const trimmed = manualId.trim();
              if (SNOWFLAKE_RE.test(trimmed)) {
                onChange(trimmed);
                setManualId('');
              }
            }}
            disabled={!SNOWFLAKE_RE.test(manualId.trim())}
            className="rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-2 py-1 text-[11px] text-slate-200 cursor-pointer"
          >
            Appliquer ID
          </button>
        </div>
      )}
      {helpText && <p className="text-[11px] text-slate-500">{helpText}</p>}
    </div>
  );
}

interface RoleSelectProps {
  label: string;
  value: string | null;
  roles: CachedRoleInfo[];
  onChange: (value: string | null) => void;
  placeholder?: string;
}

export function RoleSelect({
  label,
  value,
  roles,
  onChange,
  placeholder = 'Aucun rôle',
}: RoleSelectProps) {
  const sorted = [...roles].filter((r) => r.name !== '@everyone').sort((a, b) => b.position - a.position);
  const currentKnown = value ? sorted.some((r) => r.id === value) : true;

  return (
    <div className="space-y-1.5">
      <label className="text-xs font-medium text-slate-300 block">{label}</label>
      {sorted.length > 0 ? (
        <select
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value ? e.target.value : null)}
          className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
        >
          <option value="">{placeholder}</option>
          {!currentKnown && value && <option value={value}>ID actuel : {value}</option>}
          {sorted.map((role) => (
            <option key={role.id} value={role.id}>
              @{role.name}
            </option>
          ))}
        </select>
      ) : (
        <input
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value.trim() ? e.target.value.trim() : null)}
          placeholder="ID Discord du rôle (17-20 chiffres)"
          className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
        />
      )}
    </div>
  );
}

interface RoleMultiSelectProps {
  label: string;
  selectedIds: string[];
  roles: CachedRoleInfo[];
  onChange: (ids: string[]) => void;
  emptyHint?: string;
}

export function RoleMultiSelect({
  label,
  selectedIds,
  roles,
  onChange,
  emptyHint = 'Aucun rôle sélectionné',
}: RoleMultiSelectProps) {
  const [manualId, setManualId] = useState('');
  const [selectedToAdd, setSelectedToAdd] = useState('');

  const roleMap = new Map(roles.map((r) => [r.id, r]));
  const available = [...roles]
    .filter((r) => r.name !== '@everyone' && !selectedIds.includes(r.id))
    .sort((a, b) => b.position - a.position);

  function addId(id: string) {
    const trimmed = id.trim();
    if (!SNOWFLAKE_RE.test(trimmed)) return;
    if (!selectedIds.includes(trimmed)) {
      onChange([...selectedIds, trimmed]);
    }
  }

  return (
    <div className="space-y-2">
      <label className="text-xs font-medium text-slate-300 block">{label}</label>

      {selectedIds.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {selectedIds.map((id) => {
            const role = roleMap.get(id);
            const dotColor = role ? roleHexColor(role.color) : '#64748b';
            return (
              <span
                key={id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.10] bg-[#181a20] px-2.5 py-1 text-xs text-slate-200"
              >
                <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: dotColor }} />
                <span>{role ? `@${role.name}` : id}</span>
                <button
                  type="button"
                  onClick={() => onChange(selectedIds.filter((x) => x !== id))}
                  className="text-slate-400 hover:text-rose-400 cursor-pointer"
                  aria-label={`Retirer ${role?.name ?? id}`}
                >
                  <X size={12} />
                </button>
              </span>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-slate-500 italic">{emptyHint}</p>
      )}

      <div className="flex flex-wrap gap-2">
        {available.length > 0 && (
          <div className="flex flex-1 min-w-[200px] gap-1.5">
            <select
              value={selectedToAdd}
              onChange={(e) => setSelectedToAdd(e.target.value)}
              className="flex-1 rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
            >
              <option value="">Choisir un rôle...</option>
              {available.map((r) => (
                <option key={r.id} value={r.id}>
                  @{r.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selectedToAdd}
              onClick={() => {
                if (selectedToAdd) {
                  addId(selectedToAdd);
                  setSelectedToAdd('');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-600/80 hover:bg-sky-600 disabled:opacity-40 px-2.5 py-1.5 text-xs font-medium text-white cursor-pointer"
            >
              <Plus size={13} />
              Ajouter
            </button>
          </div>
        )}

        <div className="flex flex-1 min-w-[200px] gap-1.5">
          <input
            value={manualId}
            onChange={(e) => setManualId(e.target.value)}
            placeholder="ID rôle manuel (17-20 chiffres)"
            className="flex-1 rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
          />
          <button
            type="button"
            disabled={!SNOWFLAKE_RE.test(manualId.trim())}
            onClick={() => {
              addId(manualId);
              setManualId('');
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-white/[0.10] bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-2.5 py-1.5 text-xs text-slate-200 cursor-pointer"
          >
            <Plus size={13} />
            ID
          </button>
        </div>
      </div>
    </div>
  );
}

interface ChannelMultiSelectProps {
  label: string;
  selectedIds: string[];
  channels: CachedChannelInfo[];
  onChange: (ids: string[]) => void;
  emptyHint?: string;
}

export function ChannelMultiSelect({
  label,
  selectedIds,
  channels,
  onChange,
  emptyHint = 'Aucun salon sélectionné',
}: ChannelMultiSelectProps) {
  const [manualId, setManualId] = useState('');
  const [selectedToAdd, setSelectedToAdd] = useState('');

  const chMap = new Map(channels.map((c) => [c.id, c]));
  const available = [...channels]
    .filter((c) => !selectedIds.includes(c.id))
    .sort((a, b) => a.position - b.position);

  function addId(id: string) {
    const trimmed = id.trim();
    if (!SNOWFLAKE_RE.test(trimmed)) return;
    if (!selectedIds.includes(trimmed)) {
      onChange([...selectedIds, trimmed]);
    }
  }

  return (
    <div className="space-y-2">
      <label className="text-xs font-medium text-slate-300 block">{label}</label>

      {selectedIds.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {selectedIds.map((id) => {
            const ch = chMap.get(id);
            const icon =
              ch?.type === 2 ? (
                <Volume2 size={12} className="text-emerald-400" />
              ) : ch?.type === 4 ? (
                <Folder size={12} className="text-amber-400" />
              ) : (
                <Hash size={12} className="text-sky-400" />
              );
            return (
              <span
                key={id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.10] bg-[#181a20] px-2.5 py-1 text-xs text-slate-200"
              >
                {icon}
                <span>{ch ? ch.name : id}</span>
                <button
                  type="button"
                  onClick={() => onChange(selectedIds.filter((x) => x !== id))}
                  className="text-slate-400 hover:text-rose-400 cursor-pointer"
                  aria-label={`Retirer ${ch?.name ?? id}`}
                >
                  <X size={12} />
                </button>
              </span>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-slate-500 italic">{emptyHint}</p>
      )}

      <div className="flex flex-wrap gap-2">
        {available.length > 0 && (
          <div className="flex flex-1 min-w-[200px] gap-1.5">
            <select
              value={selectedToAdd}
              onChange={(e) => setSelectedToAdd(e.target.value)}
              className="flex-1 rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
            >
              <option value="">Choisir un salon...</option>
              {available.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {channelTypeBadge(ch.type)} {ch.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selectedToAdd}
              onClick={() => {
                if (selectedToAdd) {
                  addId(selectedToAdd);
                  setSelectedToAdd('');
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-600/80 hover:bg-sky-600 disabled:opacity-40 px-2.5 py-1.5 text-xs font-medium text-white cursor-pointer"
            >
              <Plus size={13} />
              Ajouter
            </button>
          </div>
        )}

        <div className="flex flex-1 min-w-[200px] gap-1.5">
          <input
            value={manualId}
            onChange={(e) => setManualId(e.target.value)}
            placeholder="ID salon manuel (17-20 chiffres)"
            className="flex-1 rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
          />
          <button
            type="button"
            disabled={!SNOWFLAKE_RE.test(manualId.trim())}
            onClick={() => {
              addId(manualId);
              setManualId('');
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-white/[0.10] bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-2.5 py-1.5 text-xs text-slate-200 cursor-pointer"
          >
            <Plus size={13} />
            ID
          </button>
        </div>
      </div>
    </div>
  );
}

interface StringTagInputProps {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
}

export function StringTagInput({ label, values, onChange, placeholder = 'Ajouter un mot...' }: StringTagInputProps) {
  const [draft, setDraft] = useState('');

  function add() {
    const clean = draft.trim().toLowerCase();
    if (!clean) return;
    if (!values.includes(clean)) {
      onChange([...values, clean]);
    }
    setDraft('');
  }

  return (
    <div className="space-y-2">
      <label className="text-xs font-medium text-slate-300 block">{label}</label>
      <div className="flex flex-wrap gap-1.5">
        {values.map((word) => (
          <span
            key={word}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-200"
          >
            {word}
            <button
              type="button"
              onClick={() => onChange(values.filter((w) => w !== word))}
              className="text-rose-300 hover:text-white cursor-pointer"
            >
              <X size={12} />
            </button>
          </span>
        ))}
        {values.length === 0 && <span className="text-xs text-slate-500 italic">Aucun mot interdit</span>}
      </div>
      <div className="flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          placeholder={placeholder}
          className="flex-1 rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
        />
        <button
          type="button"
          onClick={add}
          className="rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/[0.10] px-3 py-1.5 text-xs font-medium text-slate-200 cursor-pointer"
        >
          Ajouter
        </button>
      </div>
    </div>
  );
}
