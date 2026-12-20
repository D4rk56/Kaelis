import React, { useMemo, useRef, useState } from 'react';
import {
  TEMPLATE_VARIABLES,
  resolveTemplateVariables,
  type EmbedFieldConfig,
  type EmbedTemplateConfig,
  type TemplateVariableContext,
} from '@bot/database/catalog';
import { Image as ImageIcon, Plus, Sparkles, Trash2, User } from 'lucide-react';

export interface EmbedEditorProps {
  value: EmbedTemplateConfig;
  onChange: (next: EmbedTemplateConfig) => void;
  guildName?: string;
  guildIconUrl?: string;
  sampleUser?: {
    username: string;
    avatarUrl: string;
    tag?: string;
    id?: string;
  };
  commandName?: string;
  showEnableToggle?: boolean;
  presetMode?: 'welcome' | 'goodbye' | 'command';
  enableLabel?: string;
  enableDescription?: string;
}

const COLOR_SWATCHES = ['#5865f2', '#22c55e', '#ef4444', '#f59e0b', '#3b82f6', '#a855f7', '#ec4899', '#1e1f22'];

const DEFAULT_AVATAR = 'https://cdn.discordapp.com/embed/avatars/0.png';
const DEFAULT_GUILD_ICON = '/kaelis-logo.webp';

function getPreset(mode: 'welcome' | 'goodbye' | 'command', commandName?: string): EmbedTemplateConfig {
  if (mode === 'welcome') {
    return {
      enabled: true,
      content: 'Bienvenue {mention} !',
      color: '#22c55e',
      authorName: '{membre} a rejoint {serveur}',
      authorIconUrl: '{avatar}',
      title: 'Bienvenue sur {serveur} !',
      description: 'Salut {mention} ! Nous sommes ravis de t’accueillir parmi nous.\nNous sommes maintenant **{compteur}** membres.',
      thumbnailUrl: '{avatar}',
      imageUrl: '',
      footerText: 'ID : {id} • {date}',
      footerIconUrl: '{serveur_icone}',
      timestamp: true,
      fields: [
        { name: 'Membre', value: '{mention} (`{tag}`)', inline: true },
        { name: 'Effectif', value: '{compteur} membres', inline: true },
      ],
    };
  }
  if (mode === 'goodbye') {
    return {
      enabled: true,
      content: '',
      color: '#1e1f22',
      authorName: 'Départ de {membre}',
      authorIconUrl: '{avatar}',
      title: 'Au revoir {membre}...',
      description: '**{membre}** (`{tag}`) a quitté **{serveur}**.\nNous sommes désormais **{compteur}** membres.',
      thumbnailUrl: '{avatar}',
      imageUrl: '',
      footerText: 'ID : {id} • {date}',
      footerIconUrl: '{serveur_icone}',
      timestamp: true,
      fields: [],
    };
  }
  return {
    enabled: true,
    content: '',
    color: '#5865f2',
    authorName: '{membre}',
    authorIconUrl: '{avatar}',
    title: commandName ? `Réponse de /${commandName}` : 'Titre personnalisé',
    description: 'Salut {mention}, voici la réponse personnalisée sur **{serveur}**.',
    thumbnailUrl: '{avatar}',
    imageUrl: '',
    footerText: '{serveur} • {date}',
    footerIconUrl: '{serveur_icone}',
    timestamp: true,
    fields: [],
  };
}

function renderDiscordText(text: string): React.ReactNode[] {
  // Minimal bold (**text**) and inline code (`text`) preview renderer
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={i} className="rounded bg-[#1e1f22] px-1 py-0.5 text-[11px] font-mono text-sky-200">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export function EmbedEditor({
  value,
  onChange,
  guildName = 'Kaelis Community',
  guildIconUrl,
  sampleUser,
  commandName,
  showEnableToggle = true,
  presetMode = 'command',
  enableLabel = 'Activer l’embed personnalisé',
  enableDescription = 'Remplace l’apparence par défaut avec vos variables ({avatar}, {mention}, etc.).',
}: EmbedEditorProps) {
  const [activeField, setActiveField] = useState<'content' | 'title' | 'description' | 'authorName' | 'footerText'>('description');
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const inputRefs = useRef<Partial<Record<string, HTMLInputElement | HTMLTextAreaElement | null>>>({});

  const previewCtx: TemplateVariableContext = useMemo(
    () => ({
      username: sampleUser?.username ?? 'Alex',
      mention: `@${sampleUser?.username ?? 'Alex'}`,
      tag: sampleUser?.tag ?? `${(sampleUser?.username ?? 'Alex').toLowerCase()}#0`,
      userId: sampleUser?.id ?? '123456789012345678',
      avatarUrl: sampleUser?.avatarUrl || DEFAULT_AVATAR,
      serverName: guildName || 'Kaelis Community',
      serverIconUrl: guildIconUrl || DEFAULT_GUILD_ICON,
      memberCount: 128,
      channelName: '#bienvenue',
      commandName: commandName ?? 'bienvenue',
    }),
    [guildIconUrl, guildName, sampleUser, commandName],
  );

  const fields = value.fields ?? [];
  const color = value.color || '#5865f2';

  function patch(partial: Partial<EmbedTemplateConfig>) {
    onChange({ ...value, ...partial });
  }

  function insertVariable(token: string) {
    const isImageVar = token === '{avatar}' || token === '{serveur_icone}' || token === '{server_icon}';
    if (isImageVar) {
      // Quick-apply avatar/server icon to thumbnail if empty, otherwise copy
      if (!value.thumbnailUrl) {
        patch({ thumbnailUrl: token });
      } else {
        void navigator.clipboard?.writeText(token).catch(() => null);
      }
      setCopiedToken(token);
      setTimeout(() => setCopiedToken(null), 1500);
      return;
    }

    const current = String(value[activeField] ?? '');
    const el = inputRefs.current[activeField];
    if (el && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
      const next = current.slice(0, el.selectionStart) + token + current.slice(el.selectionEnd);
      patch({ [activeField]: next });
    } else {
      patch({ [activeField]: current + token });
    }
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 1500);
  }

  function updateField(idx: number, update: Partial<EmbedFieldConfig>) {
    const nextFields = fields.map((f, i) => (i === idx ? { ...f, ...update } : f));
    patch({ fields: nextFields });
  }

  function addField() {
    if (fields.length >= 25) return;
    patch({ fields: [...fields, { name: 'Nouveau champ', value: 'Valeur', inline: true }] });
  }

  function removeField(idx: number) {
    patch({ fields: fields.filter((_, i) => i !== idx) });
  }

  const resolvedContent = value.content ? resolveTemplateVariables(value.content, previewCtx) : '';
  const resolvedAuthor = value.authorName ? resolveTemplateVariables(value.authorName, previewCtx) : '';
  const resolvedAuthorIcon = value.authorIconUrl ? resolveTemplateVariables(value.authorIconUrl, previewCtx) : '';
  const resolvedTitle = value.title ? resolveTemplateVariables(value.title, previewCtx) : '';
  const resolvedDesc = value.description ? resolveTemplateVariables(value.description, previewCtx) : '';
  const resolvedThumb = value.thumbnailUrl ? resolveTemplateVariables(value.thumbnailUrl, previewCtx) : '';
  const resolvedImage = value.imageUrl ? resolveTemplateVariables(value.imageUrl, previewCtx) : '';
  const resolvedFooter = value.footerText ? resolveTemplateVariables(value.footerText, previewCtx) : '';
  const resolvedFooterIcon = value.footerIconUrl ? resolveTemplateVariables(value.footerIconUrl, previewCtx) : '';

  const textVars = TEMPLATE_VARIABLES.filter((v) => v.kind === 'text').filter((v) =>
    ['{mention}', '{membre}', '{tag}', '{id}', '{serveur}', '{compteur}', '{date}', '{salon}', '{commande}'].includes(v.token),
  );
  const imageVars = TEMPLATE_VARIABLES.filter((v) => v.kind === 'image').filter((v) =>
    ['{avatar}', '{serveur_icone}'].includes(v.token),
  );

  return (
    <div className="space-y-4">
      {showEnableToggle && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#282c36] p-4">
          <div>
            <p className="text-sm font-semibold text-white">{enableLabel}</p>
            <p className="text-xs text-slate-400">{enableDescription}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChange(getPreset(presetMode, commandName))}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-300 transition cursor-pointer"
            >
              <Sparkles size={13} />
              Charger un modèle
            </button>
            <button
              type="button"
              onClick={() => patch({ enabled: !value.enabled })}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                value.enabled
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-800 text-slate-400 border-white/[0.10]'
              }`}
            >
              {value.enabled ? 'Activé' : 'Désactivé'}
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Editor form */}
        <div className="rounded-xl border border-white/[0.07] bg-[#282c36] p-4 space-y-4">
          {/* Variables chips */}
          <div className="space-y-2 rounded-lg bg-[#1c1e25] border border-white/[0.06] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Variables dynamiques (cliquez pour insérer dans « {activeField} »)
              </span>
              {copiedToken && (
                <span className="text-[11px] font-medium text-emerald-400">Inséré : {copiedToken}</span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {textVars.map((v) => (
                <button
                  key={v.token}
                  type="button"
                  title={v.description}
                  onClick={() => insertVariable(v.token)}
                  className="rounded-md border border-white/[0.10] bg-slate-900 hover:border-sky-500/50 hover:text-sky-300 px-2 py-1 text-[11px] font-mono text-slate-200 transition cursor-pointer"
                >
                  {v.token}
                </button>
              ))}
              {imageVars.map((v) => (
                <button
                  key={v.token}
                  type="button"
                  title={v.description}
                  onClick={() => insertVariable(v.token)}
                  className="inline-flex items-center gap-1 rounded-md border border-violet-500/30 bg-violet-500/10 hover:bg-violet-500/20 px-2 py-1 text-[11px] font-mono text-violet-300 transition cursor-pointer"
                >
                  <ImageIcon size={11} />
                  {v.token}
                </button>
              ))}
            </div>
          </div>

          {/* Content above embed */}
          <div>
            <label className="text-xs font-medium text-slate-300 block mb-1">
              Message hors embed (ex: <code>Bienvenue {'{mention}'} !</code>)
            </label>
            <input
              ref={(el) => {
                inputRefs.current.content = el;
              }}
              onFocus={() => setActiveField('content')}
              value={value.content ?? ''}
              onChange={(e) => patch({ content: e.target.value })}
              maxLength={2000}
              placeholder="Bienvenue {mention} !"
              className="w-full rounded-lg bg-[#181a20] border border-white/[0.10] px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
            />
          </div>

          {/* Author */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">Auteur</label>
              <input
                ref={(el) => {
                  inputRefs.current.authorName = el;
                }}
                onFocus={() => setActiveField('authorName')}
                value={value.authorName ?? ''}
                onChange={(e) => patch({ authorName: e.target.value })}
                maxLength={256}
                placeholder="{membre} a rejoint !"
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10] px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-300">Icône auteur (URL / variable)</label>
                <button
                  type="button"
                  onClick={() => patch({ authorIconUrl: '{avatar}' })}
                  className="text-[10px] text-violet-300 hover:text-violet-200 cursor-pointer"
                >
                  Avatar membre
                </button>
              </div>
              <input
                value={value.authorIconUrl ?? ''}
                onChange={(e) => patch({ authorIconUrl: e.target.value })}
                placeholder="{avatar} ou https://..."
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10] px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          {/* Title + Color */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-3">
              <label className="text-xs font-medium text-slate-300 block mb-1">Titre de l’embed</label>
              <input
                ref={(el) => {
                  inputRefs.current.title = el;
                }}
                onFocus={() => setActiveField('title')}
                value={value.title ?? ''}
                onChange={(e) => patch({ title: e.target.value })}
                maxLength={256}
                placeholder="Bienvenue sur {serveur} !"
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10] px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">Couleur</label>
              <input
                type="color"
                value={color}
                onChange={(e) => patch({ color: e.target.value })}
                className="h-[34px] w-full rounded-lg bg-[#181a20] border border-white/[0.10] cursor-pointer"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {COLOR_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Couleur ${hex}`}
                onClick={() => patch({ color: hex })}
                className={`h-5 w-5 rounded-full border cursor-pointer transition ${
                  color.toLowerCase() === hex ? 'border-white scale-110' : 'border-white/20'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>

          {/* Description */}
          <div>
            <label className="text-xs font-medium text-slate-300 block mb-1">Description</label>
            <textarea
              ref={(el) => {
                inputRefs.current.description = el;
              }}
              onFocus={() => setActiveField('description')}
              value={value.description ?? ''}
              onChange={(e) => patch({ description: e.target.value })}
              maxLength={4096}
              rows={4}
              placeholder="Bienvenue {mention} sur **{serveur}** ! Nous sommes maintenant **{compteur}** membres."
              className="w-full rounded-lg bg-[#181a20] border border-white/[0.10] px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
            />
          </div>

          {/* Thumbnail & Image */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-300">Miniature (Thumbnail)</label>
                <div className="flex gap-1.5 text-[10px]">
                  <button
                    type="button"
                    onClick={() => patch({ thumbnailUrl: '{avatar}' })}
                    className="inline-flex items-center gap-0.5 text-violet-300 hover:text-violet-200 cursor-pointer"
                  >
                    <User size={10} />
                    {'{avatar}'}
                  </button>
                  <button
                    type="button"
                    onClick={() => patch({ thumbnailUrl: '{serveur_icone}' })}
                    className="text-sky-300 hover:text-sky-200 cursor-pointer"
                  >
                    Serveur
                  </button>
                </div>
              </div>
              <input
                value={value.thumbnailUrl ?? ''}
                onChange={(e) => patch({ thumbnailUrl: e.target.value })}
                placeholder="{avatar} ou https://..."
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10] px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-300">Grande Image / Bannière</label>
                <button
                  type="button"
                  onClick={() => patch({ imageUrl: '{avatar}' })}
                  className="text-[10px] text-violet-300 hover:text-violet-200 cursor-pointer"
                >
                  {'{avatar}'}
                </button>
              </div>
              <input
                value={value.imageUrl ?? ''}
                onChange={(e) => patch({ imageUrl: e.target.value })}
                placeholder="https://... ou {avatar}"
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10] px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          {/* Footer + Timestamp */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">Pied de page (Footer)</label>
              <input
                ref={(el) => {
                  inputRefs.current.footerText = el;
                }}
                onFocus={() => setActiveField('footerText')}
                value={value.footerText ?? ''}
                onChange={(e) => patch({ footerText: e.target.value })}
                maxLength={2048}
                placeholder="ID : {id} • {date}"
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10] px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-300">Icône footer</label>
                <button
                  type="button"
                  onClick={() => patch({ footerIconUrl: '{serveur_icone}' })}
                  className="text-[10px] text-sky-300 hover:text-sky-200 cursor-pointer"
                >
                  Icône serveur
                </button>
              </div>
              <input
                value={value.footerIconUrl ?? ''}
                onChange={(e) => patch({ footerIconUrl: e.target.value })}
                placeholder="{serveur_icone} ou https://..."
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10] px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(value.timestamp)}
              onChange={(e) => patch({ timestamp: e.target.checked })}
            />
            Afficher l’horodatage (Timestamp)
          </label>

          {/* Fields */}
          <div className="space-y-2 pt-2 border-t border-white/[0.06]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Champs ({fields.length}/25)</span>
              <button
                type="button"
                disabled={fields.length >= 25}
                onClick={addField}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-xs text-slate-200 cursor-pointer disabled:opacity-40"
              >
                <Plus size={12} />
                Ajouter
              </button>
            </div>
            {fields.map((f, idx) => (
              <div key={idx} className="rounded-lg border border-white/[0.07] bg-[#1c1e25] p-2.5 space-y-2">
                <div className="flex gap-2 items-center">
                  <input
                    value={f.name}
                    maxLength={256}
                    onChange={(e) => updateField(idx, { name: e.target.value })}
                    placeholder="Nom du champ"
                    className="flex-1 rounded bg-slate-950 border border-white/[0.10] px-2 py-1 text-xs text-white"
                  />
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={f.inline}
                      onChange={(e) => updateField(idx, { inline: e.target.checked })}
                    />
                    Aligné
                  </label>
                  <button
                    type="button"
                    onClick={() => removeField(idx)}
                    className="text-slate-400 hover:text-rose-400 p-1 cursor-pointer"
                    aria-label="Supprimer le champ"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <input
                  value={f.value}
                  maxLength={1024}
                  onChange={(e) => updateField(idx, { value: e.target.value })}
                  placeholder="Valeur (variables supportées)"
                  className="w-full rounded bg-slate-950 border border-white/[0.10] px-2 py-1 text-xs text-white"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Live Discord Preview */}
        <div className="space-y-3">
          <div className="rounded-xl border border-white/[0.07] bg-[#313338] p-5 sticky top-4">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-semibold text-slate-300">Aperçu Discord en direct</p>
              <span className="text-[10px] rounded bg-white/[0.08] px-2 py-0.5 text-slate-300">
                Exemple : {previewCtx.username}
              </span>
            </div>

            <div className="flex items-start gap-3">
              <img
                src={guildIconUrl || DEFAULT_GUILD_ICON}
                alt="Kaelis"
                className="h-9 w-9 rounded-full object-cover shrink-0 bg-slate-800"
              />
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-white">Kaelis</span>
                  <span className="rounded bg-[#5865f2] px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                    APP
                  </span>
                  <span className="text-[11px] text-slate-400">Aujourd’hui à 22:56</span>
                </div>

                {resolvedContent && (
                  <p className="text-sm text-slate-100 whitespace-pre-wrap break-words">
                    {renderDiscordText(resolvedContent)}
                  </p>
                )}

                <div
                  className="rounded bg-[#2b2d31] p-3.5 border-l-4 space-y-2 max-w-full"
                  style={{ borderLeftColor: color }}
                >
                  <div className="flex justify-between gap-3">
                    <div className="space-y-1.5 flex-1 min-w-0">
                      {resolvedAuthor && (
                        <div className="flex items-center gap-1.5">
                          {resolvedAuthorIcon && (
                            <img
                              src={resolvedAuthorIcon}
                              alt="Icône auteur"
                              className="h-5 w-5 rounded-full object-cover shrink-0 bg-slate-800"
                            />
                          )}
                          <span className="text-xs font-semibold text-white truncate">{resolvedAuthor}</span>
                        </div>
                      )}
                      {resolvedTitle && (
                        <h4 className="font-bold text-white text-sm break-words">{resolvedTitle}</h4>
                      )}
                      {resolvedDesc && (
                        <p className="text-xs text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                          {renderDiscordText(resolvedDesc)}
                        </p>
                      )}
                    </div>
                    {resolvedThumb && (
                      <img
                        src={resolvedThumb}
                        alt="Miniature"
                        className="h-16 w-16 rounded-lg object-cover shrink-0 bg-slate-800 border border-white/10"
                      />
                    )}
                  </div>

                  {fields.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1.5">
                      {fields.map((f, idx) => (
                        <div key={idx} className={f.inline ? 'col-span-1' : 'sm:col-span-3'}>
                          <p className="text-[11px] font-semibold text-white break-words">
                            {resolveTemplateVariables(f.name, previewCtx)}
                          </p>
                          <p className="text-[11px] text-slate-300 break-words">
                            {renderDiscordText(resolveTemplateVariables(f.value, previewCtx))}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {resolvedImage && (
                    <img
                      src={resolvedImage}
                      alt="Image embed"
                      className="rounded-lg max-h-56 w-full object-cover mt-2 bg-slate-800"
                    />
                  )}

                  {(resolvedFooter || value.timestamp) && (
                    <div className="flex items-center gap-1.5 pt-1.5 text-[11px] text-slate-400">
                      {resolvedFooterIcon && (
                        <img
                          src={resolvedFooterIcon}
                          alt="Icône footer"
                          className="h-4 w-4 rounded-full object-cover shrink-0 bg-slate-800"
                        />
                      )}
                      <span className="truncate">
                        {resolvedFooter}
                        {resolvedFooter && value.timestamp ? ' • ' : ''}
                        {value.timestamp ? "Aujourd’hui à 22:56" : ''}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
