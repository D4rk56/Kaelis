import React, { useEffect, useMemo, useState } from 'react';
import type {
  CachedChannelInfo,
  CachedRoleInfo,
  CommandCategory,
  EmbedTemplateConfig,
  GuildCommandConfigView,
} from '@bot/database/catalog';
import {
  Check,
  Clock,
  Filter,
  Hash,
  LayoutTemplate,
  Power,
  RotateCcw,
  Save,
  Search,
  Shield,
  Sliders,
  X,
} from 'lucide-react';
import {
  GuildConfigView,
  bulkUpdateGuildCommands,
  resetGuildCommand,
  updateGuildCommand,
} from '../api.js';
import { EmbedEditor } from './EmbedEditor.js';
import { ChannelMultiSelect, RoleMultiSelect } from './PickerInputs.js';

interface CommandsConfiguratorTabProps {
  guildId: string;
  config: GuildConfigView;
  commands: GuildCommandConfigView[];
  onCommandsUpdated: (commands: GuildCommandConfigView[]) => void;
  onNotify: (msg: { type: 'success' | 'error'; text: string }) => void;
}

export function CommandsConfiguratorTab({
  guildId,
  config,
  commands,
  onCommandsUpdated,
  onNotify,
}: CommandsConfiguratorTabProps) {
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | CommandCategory>('ALL');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ENABLED' | 'DISABLED' | 'CUSTOMIZED'>('ALL');
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [busyBulk, setBusyBulk] = useState(false);

  const categories = useMemo(() => {
    const seen = new Set<CommandCategory>();
    for (const c of commands) seen.add(c.meta.category);
    return Array.from(seen);
  }, [commands]);

  const filteredCommands = useMemo(() => {
    const q = search.trim().toLowerCase();
    return commands.filter((cmd) => {
      if (selectedCategory !== 'ALL' && cmd.meta.category !== selectedCategory) return false;
      if (statusFilter === 'ENABLED' && !cmd.enabled) return false;
      if (statusFilter === 'DISABLED' && cmd.enabled) return false;
      if (statusFilter === 'CUSTOMIZED') {
        const isCustom =
          !cmd.enabled ||
          cmd.cooldownSeconds > 0 ||
          cmd.allowedRoleIds.length > 0 ||
          cmd.blockedRoleIds.length > 0 ||
          cmd.allowedChannelIds.length > 0 ||
          cmd.blockedChannelIds.length > 0 ||
          Boolean(cmd.customEmbed?.enabled) ||
          Object.entries(cmd.customParams).some(([k, v]) => cmd.meta.defaultParams[k] !== v);
        if (!isCustom) return false;
      }
      if (q) {
        const matchName = cmd.commandName.toLowerCase().includes(q);
        const matchDesc = cmd.meta.description.toLowerCase().includes(q);
        const matchSub = cmd.meta.subcommands.some((s) => s.name.toLowerCase().includes(q));
        if (!matchName && !matchDesc && !matchSub) return false;
      }
      return true;
    });
  }, [commands, selectedCategory, search, statusFilter]);

  const selectedCommand = useMemo(
    () => commands.find((c) => c.commandName === selectedName) ?? null,
    [commands, selectedName],
  );

  async function handleQuickToggle(cmd: GuildCommandConfigView) {
    try {
      const res = await updateGuildCommand(guildId, cmd.commandName, { enabled: !cmd.enabled });
      onCommandsUpdated(commands.map((c) => (c.commandName === cmd.commandName ? res.command : c)));
      onNotify({
        type: 'success',
        text: `/${cmd.commandName} ${res.command.enabled ? 'activée' : 'désactivée'}.`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Impossible de modifier la commande.',
      });
    }
  }

  async function handleBulk(action: 'enable' | 'disable' | 'reset') {
    if (filteredCommands.length === 0) return;
    setBusyBulk(true);
    try {
      const payload =
        selectedCategory !== 'ALL' && search.trim() === '' && statusFilter === 'ALL'
          ? { action, category: selectedCategory }
          : { action, commandNames: filteredCommands.map((c) => c.commandName) };
      const res = await bulkUpdateGuildCommands(guildId, payload);
      onCommandsUpdated(res.commands);
      const label =
        action === 'enable'
          ? 'activées'
          : action === 'disable'
            ? 'désactivées'
            : 'réinitialisées';
      onNotify({
        type: 'success',
        text: `Commandes ${label} avec succès.`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Échec de l’opération groupée.',
      });
    } finally {
      setBusyBulk(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white">Configurateur de Commandes</h2>
          <p className="text-sm text-slate-400 mt-1">
            Activez/désactivez chaque commande slash, définissez les rôles/salons autorisés ou bloqués, les cooldowns et paramètres avancés.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busyBulk || filteredCommands.length === 0}
            onClick={() => void handleBulk('enable')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-2 text-xs font-semibold text-emerald-300 transition cursor-pointer disabled:opacity-40"
          >
            <Check size={14} />
            Tout activer ({filteredCommands.length})
          </button>
          <button
            type="button"
            disabled={busyBulk || filteredCommands.length === 0}
            onClick={() => void handleBulk('disable')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-2 text-xs font-semibold text-rose-300 transition cursor-pointer disabled:opacity-40"
          >
            <Power size={14} />
            Tout désactiver
          </button>
          <button
            type="button"
            disabled={busyBulk || filteredCommands.length === 0}
            onClick={() => void handleBulk('reset')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.10] bg-slate-800/70 hover:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 transition cursor-pointer disabled:opacity-40"
          >
            <RotateCcw size={14} />
            Réinitialiser
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-4 space-y-3">
        <div className="flex flex-wrap gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search size={16} className="absolute left-3 top-2.5 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher une commande (/ban, /niveau, sous-commande...)"
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#181a20] border border-white/[0.10]/80 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </div>
          <div className="flex items-center gap-2">
            <Filter size={15} className="text-slate-400" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="rounded-xl bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-sky-500"
            >
              <option value="ALL">Tous les statuts ({commands.length})</option>
              <option value="ENABLED">Activées uniquement</option>
              <option value="DISABLED">Désactivées uniquement</option>
              <option value="CUSTOMIZED">Personnalisées</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCategory('ALL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
              selectedCategory === 'ALL'
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                : 'bg-[#181a20]/80 text-slate-400 border-white/[0.07] hover:text-slate-200'
            }`}
          >
            Toutes ({commands.length})
          </button>
          {categories.map((cat) => {
            const count = commands.filter((c) => c.meta.category === cat).length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                    : 'bg-[#181a20]/80 text-slate-400 border-white/[0.07] hover:text-slate-200'
                }`}
              >
                {cat} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {/* Command grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filteredCommands.map((cmd) => {
          const moduleEnabled = Boolean(config[cmd.meta.moduleKey]);
          const roleCount = cmd.allowedRoleIds.length + cmd.blockedRoleIds.length;
          const channelCount = cmd.allowedChannelIds.length + cmd.blockedChannelIds.length;
          const hasCustomParams = cmd.meta.params.length > 0;
          const modifiedParams = Object.entries(cmd.customParams).filter(
            ([k, v]) => cmd.meta.defaultParams[k] !== v,
          ).length;

          return (
            <div
              key={cmd.commandName}
              className={`rounded-2xl border p-4 flex flex-col justify-between gap-4 transition ${
                selectedName === cmd.commandName
                  ? 'border-sky-500 bg-sky-500/10'
                  : 'border-white/[0.07] bg-[#282c36] hover:border-white/[0.10]'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-base text-white">/{cmd.commandName}</span>
                      <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-300">
                        {cmd.meta.category}
                      </span>
                      {cmd.meta.adminOnly && (
                        <span className="rounded-md bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                          Staff
                        </span>
                      )}
                    </div>
                    {!moduleEnabled && (
                      <p className="text-[11px] text-amber-400 mt-1">
                        Module parent ({cmd.meta.moduleKey}) actuellement désactivé
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleQuickToggle(cmd)}
                    aria-label={`Basculer /${cmd.commandName}`}
                    className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                      cmd.enabled
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-800 text-slate-400 border-white/[0.10]'
                    }`}
                  >
                    {cmd.enabled ? 'Activée' : 'Désactivée'}
                  </button>
                </div>

                <p className="text-xs text-slate-400 mt-2 line-clamp-2">{cmd.meta.description}</p>

                {cmd.meta.subcommands.length > 0 && (
                  <p className="text-[11px] text-slate-500 mt-2">
                    {cmd.meta.subcommands.length} sous-commande{cmd.meta.subcommands.length > 1 ? 's' : ''} :{' '}
                    <span className="text-slate-400">
                      {cmd.meta.subcommands
                        .slice(0, 3)
                        .map((s) => s.name)
                        .join(', ')}
                      {cmd.meta.subcommands.length > 3 ? '…' : ''}
                    </span>
                  </p>
                )}
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  {cmd.cooldownSeconds > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-cyan-500/10 border border-cyan-500/30 px-2 py-0.5 text-cyan-300">
                      <Clock size={11} />
                      {cmd.cooldownSeconds}s
                    </span>
                  )}
                  {roleCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/10 border border-violet-500/30 px-2 py-0.5 text-violet-300">
                      <Shield size={11} />
                      {roleCount} rôle{roleCount > 1 ? 's' : ''}
                    </span>
                  )}
                  {channelCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-blue-500/10 border border-blue-500/30 px-2 py-0.5 text-blue-300">
                      <Hash size={11} />
                      {channelCount} salon{channelCount > 1 ? 's' : ''}
                    </span>
                  )}
                  {cmd.customEmbed?.enabled && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/15 border border-violet-500/30 px-2 py-0.5 text-violet-300">
                      <LayoutTemplate size={11} />
                      Embed
                    </span>
                  )}
                  {hasCustomParams && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 border ${
                        modifiedParams > 0
                          ? 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                          : 'bg-slate-800/80 border-white/[0.10] text-slate-400'
                      }`}
                    >
                      <Sliders size={11} />
                      {cmd.meta.params.length} param.{modifiedParams > 0 ? ` (${modifiedParams} modif.)` : ''}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedName(cmd.commandName)}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.10] bg-[#181a20]/90 hover:bg-sky-600 hover:border-sky-500 hover:text-white px-3 py-2 text-xs font-semibold text-slate-200 transition cursor-pointer"
                >
                  <Sliders size={13} />
                  Configurer /{cmd.commandName}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {filteredCommands.length === 0 && (
        <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-10 text-center text-sm text-slate-400">
          Aucune commande ne correspond à votre recherche.
        </div>
      )}

      {/* Drawer Editor */}
      {selectedCommand && (
        <CommandEditorDrawer
          guildId={guildId}
          guildName={config.name ?? 'Serveur Discord'}
          command={selectedCommand}
          roles={config.cachedRolesParsed}
          channels={config.cachedChannelsParsed}
          onClose={() => setSelectedName(null)}
          onSaved={(updated) => {
            onCommandsUpdated(commands.map((c) => (c.commandName === updated.commandName ? updated : c)));
            setSelectedName(null);
          }}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}

interface CommandEditorDrawerProps {
  guildId: string;
  guildName: string;
  command: GuildCommandConfigView;
  roles: CachedRoleInfo[];
  channels: CachedChannelInfo[];
  onClose: () => void;
  onSaved: (updated: GuildCommandConfigView) => void;
  onNotify: (msg: { type: 'success' | 'error'; text: string }) => void;
}

const EMPTY_EMBED: EmbedTemplateConfig = {
  enabled: false,
  content: '',
  color: '#5865f2',
  authorName: '',
  authorIconUrl: '',
  title: '',
  description: '',
  thumbnailUrl: '{avatar}',
  imageUrl: '',
  footerText: '',
  footerIconUrl: '',
  timestamp: true,
  fields: [],
};

function CommandEditorDrawer({
  guildId,
  guildName,
  command,
  roles,
  channels,
  onClose,
  onSaved,
  onNotify,
}: CommandEditorDrawerProps) {
  const [drawerTab, setDrawerTab] = useState<'settings' | 'embed'>('settings');
  const [enabled, setEnabled] = useState(command.enabled);
  const [cooldownSeconds, setCooldownSeconds] = useState(command.cooldownSeconds);
  const [allowedRoleIds, setAllowedRoleIds] = useState<string[]>(command.allowedRoleIds);
  const [blockedRoleIds, setBlockedRoleIds] = useState<string[]>(command.blockedRoleIds);
  const [allowedChannelIds, setAllowedChannelIds] = useState<string[]>(command.allowedChannelIds);
  const [blockedChannelIds, setBlockedChannelIds] = useState<string[]>(command.blockedChannelIds);
  const [customParams, setCustomParams] = useState<Record<string, number | boolean | string>>({
    ...command.meta.defaultParams,
    ...command.customParams,
  });
  const [customEmbed, setCustomEmbed] = useState<EmbedTemplateConfig>(command.customEmbed ?? { ...EMPTY_EMBED });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEnabled(command.enabled);
    setCooldownSeconds(command.cooldownSeconds);
    setAllowedRoleIds(command.allowedRoleIds);
    setBlockedRoleIds(command.blockedRoleIds);
    setAllowedChannelIds(command.allowedChannelIds);
    setBlockedChannelIds(command.blockedChannelIds);
    setCustomParams({ ...command.meta.defaultParams, ...command.customParams });
    setCustomEmbed(command.customEmbed ?? { ...EMPTY_EMBED });
  }, [command]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const clampedCooldown = Math.max(0, Math.min(86400, Math.trunc(Number(cooldownSeconds) || 0)));
    setSaving(true);
    try {
      const res = await updateGuildCommand(guildId, command.commandName, {
        enabled,
        cooldownSeconds: clampedCooldown,
        allowedRoleIds,
        blockedRoleIds,
        allowedChannelIds,
        blockedChannelIds,
        customParams,
        customEmbed,
      });
      onNotify({ type: 'success', text: `Configuration de /${command.commandName} sauvegardée.` });
      onSaved(res.command);
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    setSaving(true);
    try {
      const res = await resetGuildCommand(guildId, command.commandName);
      onNotify({ type: 'success', text: `/${command.commandName} réinitialisée aux valeurs par défaut.` });
      onSaved(res.command);
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de la réinitialisation.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs">
      <div className="w-full max-w-4xl bg-[#0f131d] border-l border-white/[0.07] h-full flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.07]">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-mono text-lg font-bold text-white">/{command.commandName}</h3>
              <span className="rounded-md bg-sky-500/15 border border-sky-500/30 px-2 py-0.5 text-xs text-sky-300">
                {command.meta.category}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">{command.meta.description}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            aria-label="Fermer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Drawer Tabs */}
        <div className="flex gap-2 px-6 pt-3 pb-2 border-b border-white/[0.07] bg-[#0f131d]">
          <button
            type="button"
            onClick={() => setDrawerTab('settings')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border transition cursor-pointer ${
              drawerTab === 'settings'
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                : 'bg-[#181a20] text-slate-400 border-white/[0.07] hover:text-slate-200'
            }`}
          >
            <Sliders size={13} />
            Paramètres & Permissions
          </button>
          <button
            type="button"
            onClick={() => setDrawerTab('embed')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border transition cursor-pointer ${
              drawerTab === 'embed'
                ? 'bg-violet-500/20 text-violet-300 border-violet-500/40'
                : 'bg-[#181a20] text-slate-400 border-white/[0.07] hover:text-slate-200'
            }`}
          >
            <LayoutTemplate size={13} />
            Édition de l’Embed
            {customEmbed.enabled && (
              <span className="ml-1 h-2 w-2 rounded-full bg-emerald-400" />
            )}
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="flex-1 overflow-y-auto p-6 space-y-6">
          {drawerTab === 'embed' && (
            <EmbedEditor
              value={customEmbed}
              onChange={setCustomEmbed}
              guildName={guildName}
              commandName={command.commandName}
              presetMode={command.commandName === 'bienvenue' ? 'welcome' : 'command'}
              enableLabel={`Personnaliser l’embed de /${command.commandName}`}
              enableDescription="Surcharge le titre, la description, les couleurs, les images ({avatar}, {serveur_icone}) et le pied de page."
            />
          )}

          {drawerTab === 'settings' && (
          <>
          {/* Activation + Cooldown */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-white/[0.07] bg-[#282c36] p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-white">Commande activée</p>
                <p className="text-xs text-slate-400">Autoriser son exécution sur le serveur</p>
              </div>
              <button
                type="button"
                onClick={() => setEnabled(!enabled)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                  enabled
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-800 text-slate-400 border-white/[0.10]'
                }`}
              >
                {enabled ? 'Activée' : 'Désactivée'}
              </button>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">
                Cooldown par utilisateur (secondes, 0–86400)
              </label>
              <input
                type="number"
                min={0}
                max={86400}
                value={cooldownSeconds}
                onChange={(e) => setCooldownSeconds(Number(e.target.value))}
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          {/* Subcommands overview */}
          {command.meta.subcommands.length > 0 && (
            <div className="rounded-xl border border-white/[0.07] bg-[#282c36] p-4 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Sous-commandes incluses ({command.meta.subcommands.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {command.meta.subcommands.map((sub) => (
                  <div key={sub.name} className="rounded-lg bg-[#181a20]/80 px-3 py-2 text-xs">
                    <span className="font-mono font-semibold text-sky-300">{sub.name}</span>
                    <p className="text-slate-400 text-[11px] mt-0.5">{sub.description}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Role restrictions */}
          <div className="rounded-xl border border-white/[0.07] bg-[#282c36] p-4 space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-white">Restrictions par rôles</h4>
              <p className="text-xs text-slate-400">
                Si « Rôles autorisés » est non vide, seuls ces rôles peuvent utiliser la commande. Les « Rôles bloqués » sont toujours refusés. Les administrateurs Discord conservent toujours l’accès par défaut.
              </p>
            </div>
            <RoleMultiSelect
              label="Rôles autorisés"
              selectedIds={allowedRoleIds}
              roles={roles}
              onChange={setAllowedRoleIds}
              emptyHint="Tous les rôles sont autorisés (sauf rôles bloqués)"
            />
            <RoleMultiSelect
              label="Rôles bloqués"
              selectedIds={blockedRoleIds}
              roles={roles}
              onChange={setBlockedRoleIds}
              emptyHint="Aucun rôle bloqué"
            />
          </div>

          {/* Channel restrictions */}
          <div className="rounded-xl border border-white/[0.07] bg-[#282c36] p-4 space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-white">Restrictions par salons</h4>
              <p className="text-xs text-slate-400">
                Contrôlez précisément dans quels salons ou catégories cette commande peut être exécutée.
              </p>
            </div>
            <ChannelMultiSelect
              label="Salons autorisés"
              selectedIds={allowedChannelIds}
              channels={channels}
              onChange={setAllowedChannelIds}
              emptyHint="Tous les salons sont autorisés (sauf salons bloqués)"
            />
            <ChannelMultiSelect
              label="Salons bloqués"
              selectedIds={blockedChannelIds}
              channels={channels}
              onChange={setBlockedChannelIds}
              emptyHint="Aucun salon bloqué"
            />
          </div>

          {/* Dynamic customParams */}
          <div className="rounded-xl border border-white/[0.07] bg-[#282c36] p-4 space-y-4">
            <div>
              <h4 className="text-sm font-semibold text-white">Paramètres propres à la commande</h4>
              <p className="text-xs text-slate-400">
                Ces valeurs sont injectées dynamiquement dans l’exécution de <code>/{command.commandName}</code>.
              </p>
            </div>

            {command.meta.params.length === 0 ? (
              <p className="text-xs text-slate-500 italic">
                Cette commande ne possède pas de paramètre supplémentaire configurable.
              </p>
            ) : (
              <div className="space-y-4">
                {command.meta.params.map((param) => {
                  const val = customParams[param.key] ?? param.default;
                  return (
                    <div key={param.key} className="rounded-lg bg-[#1c1e25] border border-white/[0.06] p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-slate-200">{param.label}</label>
                        <span className="text-[10px] text-slate-500">Défaut : {String(param.default)}</span>
                      </div>
                      <p className="text-[11px] text-slate-400">{param.description}</p>

                      {param.type === 'boolean' && (
                        <button
                          type="button"
                          onClick={() => setCustomParams({ ...customParams, [param.key]: !Boolean(val) })}
                          className={`mt-1 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                            Boolean(val)
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                              : 'bg-slate-800 text-slate-400 border-white/[0.10]'
                          }`}
                        >
                          {Boolean(val) ? 'Oui (activé)' : 'Non (désactivé)'}
                        </button>
                      )}

                      {param.type === 'number' && (
                        <input
                          type="number"
                          min={param.min}
                          max={param.max}
                          value={Number(val)}
                          onChange={(e) =>
                            setCustomParams({
                              ...customParams,
                              [param.key]: Number(e.target.value),
                            })
                          }
                          className="w-full rounded-lg bg-slate-950 border border-white/[0.10] px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
                        />
                      )}

                      {param.type === 'string' && (
                        <input
                          type="text"
                          maxLength={param.maxLength}
                          value={String(val)}
                          onChange={(e) =>
                            setCustomParams({
                              ...customParams,
                              [param.key]: e.target.value,
                            })
                          }
                          className="w-full rounded-lg bg-slate-950 border border-white/[0.10] px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
                        />
                      )}

                      {param.type === 'select' && (
                        <select
                          value={String(val)}
                          onChange={(e) =>
                            setCustomParams({
                              ...customParams,
                              [param.key]: e.target.value,
                            })
                          }
                          className="w-full rounded-lg bg-slate-950 border border-white/[0.10] px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
                        >
                          {(param.options ?? []).map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          </>
          )}

          <div className="sticky bottom-0 bg-[#0f131d] pt-3 pb-1 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleReset()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.10] bg-slate-800/70 hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-200 transition cursor-pointer disabled:opacity-50"
            >
              <RotateCcw size={14} />
              Réinitialiser
            </button>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-white/[0.10] px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 px-5 py-2 text-xs font-semibold text-white transition cursor-pointer disabled:opacity-50"
              >
                <Save size={14} />
                {saving ? 'Sauvegarde...' : 'Sauvegarder'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
