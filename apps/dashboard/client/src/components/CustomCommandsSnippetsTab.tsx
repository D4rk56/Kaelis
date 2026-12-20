import React, { useEffect, useState } from 'react';
import { BookMarked, Edit3, Plus, Terminal, Trash2 } from 'lucide-react';
import {
  CustomCommandItem,
  GuildConfigView,
  SnippetItem,
  createCustomCommand,
  createSnippet,
  deleteCustomCommand,
  deleteSnippet,
  fetchCustomCommands,
  fetchSnippets,
  updateCustomCommand,
} from '../api.js';
import { ChannelMultiSelect, RoleMultiSelect } from './PickerInputs.js';

interface CustomCommandsSnippetsTabProps {
  guildId: string;
  config: GuildConfigView;
  onNotify: (msg: { type: 'success' | 'error'; text: string }) => void;
}

function parseIds(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function CustomCommandsSnippetsTab({
  guildId,
  config,
  onNotify,
}: CustomCommandsSnippetsTabProps) {
  const [subTab, setSubTab] = useState<'commands' | 'snippets'>('commands');

  // Custom commands state
  const [customCommands, setCustomCommands] = useState<CustomCommandItem[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [cmdName, setCmdName] = useState('');
  const [cmdDesc, setCmdDesc] = useState('');
  const [cmdResponse, setCmdResponse] = useState('');
  const [cmdEmbedTitle, setCmdEmbedTitle] = useState('');
  const [cmdEmbedColor, setCmdEmbedColor] = useState('#5865F2');
  const [cmdAllowedRoles, setCmdAllowedRoles] = useState<string[]>([]);
  const [cmdAllowedChannels, setCmdAllowedChannels] = useState<string[]>([]);
  const [cmdHidden, setCmdHidden] = useState(false);
  const [cmdEphemeral, setCmdEphemeral] = useState(false);

  // Snippets state
  const [snippets, setSnippets] = useState<SnippetItem[]>([]);
  const [snipName, setSnipName] = useState('');
  const [snipTitle, setSnipTitle] = useState('');
  const [snipContent, setSnipContent] = useState('');
  const [snipColor, setSnipColor] = useState('#5865F2');

  useEffect(() => {
    fetchCustomCommands(guildId)
      .then((d) => setCustomCommands(d.customCommands ?? []))
      .catch(() => null);
    fetchSnippets(guildId)
      .then((d) => setSnippets(d.snippets ?? []))
      .catch(() => null);
  }, [guildId]);

  function resetCommandForm() {
    setEditingId(null);
    setCmdName('');
    setCmdDesc('');
    setCmdResponse('');
    setCmdEmbedTitle('');
    setCmdEmbedColor('#5865F2');
    setCmdAllowedRoles([]);
    setCmdAllowedChannels([]);
    setCmdHidden(false);
    setCmdEphemeral(false);
  }

  function startEdit(item: CustomCommandItem) {
    setEditingId(item.id);
    setCmdName(item.name);
    setCmdDesc(item.description);
    setCmdResponse(item.response);
    setCmdEmbedTitle(item.embedTitle ?? '');
    setCmdEmbedColor(item.embedColor ?? '#5865F2');
    setCmdAllowedRoles(parseIds(item.allowedRoleIds));
    setCmdAllowedChannels(parseIds(item.allowedChannelIds));
    setCmdHidden(item.hiddenFromHelp);
    setCmdEphemeral(item.ephemeral);
  }

  async function handleSaveCommand(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = cmdName.trim().toLowerCase().replace(/\s+/g, '-');
    if (!cleanName || !cmdResponse.trim()) return;

    try {
      if (editingId) {
        const res = await updateCustomCommand(guildId, editingId, {
          name: cleanName,
          description: cmdDesc.trim() || `Commande personnalisée ${cleanName}`,
          response: cmdResponse,
          embedTitle: cmdEmbedTitle.trim() || null,
          embedColor: cmdEmbedTitle.trim() ? cmdEmbedColor : null,
          allowedRoleIds: cmdAllowedRoles,
          allowedChannelIds: cmdAllowedChannels,
          hiddenFromHelp: cmdHidden,
          ephemeral: cmdEphemeral,
        });
        setCustomCommands((prev) => prev.map((c) => (c.id === editingId ? res.customCommand : c)));
        onNotify({ type: 'success', text: `Commande /perso ${cleanName} mise à jour.` });
      } else {
        const res = await createCustomCommand(guildId, {
          name: cleanName,
          description: cmdDesc.trim() || `Commande personnalisée ${cleanName}`,
          response: cmdResponse,
          embedTitle: cmdEmbedTitle.trim() || null,
          embedColor: cmdEmbedTitle.trim() ? cmdEmbedColor : null,
          allowedRoleIds: cmdAllowedRoles,
          allowedChannelIds: cmdAllowedChannels,
          hiddenFromHelp: cmdHidden,
          ephemeral: cmdEphemeral,
        });
        setCustomCommands((prev) => [res.customCommand, ...prev]);
        onNotify({ type: 'success', text: `Commande /perso ${cleanName} créée.` });
      }
      resetCommandForm();
    } catch (err) {
      onNotify({ type: 'error', text: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.' });
    }
  }

  async function handleDeleteCommand(id: string) {
    try {
      await deleteCustomCommand(guildId, id);
      setCustomCommands((prev) => prev.filter((c) => c.id !== id));
      if (editingId === id) resetCommandForm();
      onNotify({ type: 'success', text: 'Commande personnalisée supprimée.' });
    } catch (err) {
      onNotify({ type: 'error', text: err instanceof Error ? err.message : 'Erreur lors de la suppression.' });
    }
  }

  async function handleCreateSnippet(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = snipName.trim().toLowerCase().replace(/\s+/g, '-');
    if (!cleanName || !snipContent.trim()) return;
    try {
      const res = await createSnippet(guildId, {
        name: cleanName,
        title: snipTitle.trim() || null,
        content: snipContent,
        embedColor: snipColor,
      });
      setSnippets((prev) => [res.snippet, ...prev]);
      setSnipName('');
      setSnipTitle('');
      setSnipContent('');
      onNotify({ type: 'success', text: `Snippet "${cleanName}" enregistré.` });
    } catch (err) {
      onNotify({ type: 'error', text: err instanceof Error ? err.message : 'Impossible de créer le snippet.' });
    }
  }

  async function handleDeleteSnippet(id: string) {
    try {
      await deleteSnippet(guildId, id);
      setSnippets((prev) => prev.filter((s) => s.id !== id));
      onNotify({ type: 'success', text: 'Snippet supprimé.' });
    } catch (err) {
      onNotify({ type: 'error', text: err instanceof Error ? err.message : 'Erreur suppression snippet.' });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white">Commandes Personnalisées & Snippets</h2>
          <p className="text-sm text-slate-400 mt-1">
            Créez des commandes <code>/perso &lt;nom&gt;</code> avec variables dynamiques et des réponses rapides (<code>/snippet</code>).
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSubTab('commands')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold border transition cursor-pointer ${
              subTab === 'commands'
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                : 'bg-[#282c36] text-slate-400 border-white/[0.07]'
            }`}
          >
            <Terminal size={15} />
            Commandes perso ({customCommands.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('snippets')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold border transition cursor-pointer ${
              subTab === 'snippets'
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                : 'bg-[#282c36] text-slate-400 border-white/[0.07]'
            }`}
          >
            <BookMarked size={15} />
            Snippets ({snippets.length})
          </button>
        </div>
      </div>

      {subTab === 'commands' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Form */}
          <form
            onSubmit={(e) => void handleSaveCommand(e)}
            className="lg:col-span-2 rounded-2xl border border-white/[0.07] bg-[#282c36] p-5 space-y-4 h-fit"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-white">
                {editingId ? 'Modifier la commande' : 'Nouvelle commande perso'}
              </h3>
              {editingId && (
                <button
                  type="button"
                  onClick={resetCommandForm}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Annuler
                </button>
              )}
            </div>

            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">Nom (sans slash)</label>
              <input
                required
                value={cmdName}
                onChange={(e) => setCmdName(e.target.value)}
                placeholder="ex: regles, discord, partenaire"
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">Description courte</label>
              <input
                value={cmdDesc}
                onChange={(e) => setCmdDesc(e.target.value)}
                placeholder="Affiche le lien d’invitation officiel"
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">Réponse</label>
              <textarea
                required
                rows={4}
                value={cmdResponse}
                onChange={(e) => setCmdResponse(e.target.value)}
                placeholder="Bonjour {utilisateur} ! Voici le lien du serveur {serveur}."
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="text-xs font-medium text-slate-300 block mb-1">Titre Embed (optionnel)</label>
                <input
                  value={cmdEmbedTitle}
                  onChange={(e) => setCmdEmbedTitle(e.target.value)}
                  placeholder="Laisser vide pour message texte"
                  className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-300 block mb-1">Couleur</label>
                <input
                  type="color"
                  value={cmdEmbedColor}
                  onChange={(e) => setCmdEmbedColor(e.target.value)}
                  className="h-9 w-full rounded bg-[#181a20] border border-white/[0.10] cursor-pointer"
                />
              </div>
            </div>

            <RoleMultiSelect
              label="Rôles autorisés (optionnel)"
              selectedIds={cmdAllowedRoles}
              roles={config.cachedRolesParsed}
              onChange={setCmdAllowedRoles}
              emptyHint="Accessible à tous"
            />
            <ChannelMultiSelect
              label="Salons autorisés (optionnel)"
              selectedIds={cmdAllowedChannels}
              channels={config.cachedChannelsParsed}
              onChange={setCmdAllowedChannels}
              emptyHint="Accessible dans tous les salons"
            />

            <div className="flex gap-4 text-xs text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cmdEphemeral}
                  onChange={(e) => setCmdEphemeral(e.target.checked)}
                />
                Réponse éphémère
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cmdHidden}
                  onChange={(e) => setCmdHidden(e.target.checked)}
                />
                Masquer de /aide
              </label>
            </div>

            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus size={15} />
              {editingId ? 'Mettre à jour' : 'Créer la commande'}
            </button>
          </form>

          {/* List */}
          <div className="lg:col-span-3 space-y-3">
            {customCommands.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-4 flex items-start justify-between gap-4"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-sky-300">/perso {item.name}</span>
                    {item.ephemeral && (
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">Éphémère</span>
                    )}
                    {item.embedTitle && (
                      <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[10px] text-sky-300">Embed</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400">{item.description}</p>
                  <p className="text-xs text-slate-200 bg-[#181a20]/80 rounded-lg p-2.5 whitespace-pre-wrap">
                    {item.response}
                  </p>
                </div>
                <div className="flex gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(item)}
                    className="rounded-lg border border-white/[0.10] p-2 text-slate-300 hover:text-white cursor-pointer"
                    aria-label="Modifier"
                  >
                    <Edit3 size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteCommand(item.id)}
                    className="rounded-lg border border-white/[0.10] p-2 text-slate-400 hover:text-rose-400 cursor-pointer"
                    aria-label="Supprimer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
            {customCommands.length === 0 && (
              <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-10 text-center text-sm text-slate-500">
                Aucune commande personnalisée définie sur ce serveur.
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'snippets' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <form
            onSubmit={(e) => void handleCreateSnippet(e)}
            className="lg:col-span-2 rounded-2xl border border-white/[0.07] bg-[#282c36] p-5 space-y-4 h-fit"
          >
            <h3 className="font-semibold text-white">Nouveau Snippet</h3>
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">Identifiant</label>
              <input
                required
                value={snipName}
                onChange={(e) => setSnipName(e.target.value)}
                placeholder="ex: support-logs"
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="text-xs font-medium text-slate-300 block mb-1">Titre (optionnel)</label>
                <input
                  value={snipTitle}
                  onChange={(e) => setSnipTitle(e.target.value)}
                  placeholder="Comment envoyer vos logs"
                  className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-300 block mb-1">Couleur</label>
                <input
                  type="color"
                  value={snipColor}
                  onChange={(e) => setSnipColor(e.target.value)}
                  className="h-9 w-full rounded bg-[#181a20] border border-white/[0.10] cursor-pointer"
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">Contenu</label>
              <textarea
                required
                rows={4}
                value={snipContent}
                onChange={(e) => setSnipContent(e.target.value)}
                placeholder="Merci de fournir une capture d’écran..."
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus size={15} />
              Ajouter le snippet
            </button>
          </form>

          <div className="lg:col-span-3 space-y-3">
            {snippets.map((snip) => (
              <div
                key={snip.id}
                className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-4 flex items-start justify-between gap-4"
              >
                <div className="space-y-1 flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-cyan-300">/snippet envoyer {snip.name}</span>
                    {snip.title && <span className="text-xs text-slate-300 font-medium">• {snip.title}</span>}
                  </div>
                  <p className="text-xs text-slate-200 bg-[#181a20]/80 rounded-lg p-2.5 whitespace-pre-wrap">
                    {snip.content}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteSnippet(snip.id)}
                  className="rounded-lg border border-white/[0.10] p-2 text-slate-400 hover:text-rose-400 cursor-pointer"
                  aria-label="Supprimer snippet"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            {snippets.length === 0 && (
              <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-10 text-center text-sm text-slate-500">
                Aucun snippet enregistré.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
