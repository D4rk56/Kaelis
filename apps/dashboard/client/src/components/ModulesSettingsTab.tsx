import React, { useEffect, useState } from 'react';
import type {
  AutomodConfig,
  EmbedTemplateConfig,
  LogEventKey,
  ModuleDefinition,
  ModuleKey,
  ModuleSettings,
} from '@bot/database/catalog';
import {
  Award,
  Coins,
  Lock,
  MessageSquare,
  Plus,
  Save,
  ScrollText,
  Shield,
  ShoppingBag,
  Sparkles,
  Ticket,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  GuildConfigPatch,
  GuildConfigView,
  LevelRewardItem,
  ShopItemRow,
  createLevelReward,
  createShopItem,
  deleteLevelReward,
  deleteShopItem,
  fetchLevelRewards,
  fetchShopItems,
} from '../api.js';
import { EmbedEditor } from './EmbedEditor.js';
import {
  ChannelMultiSelect,
  ChannelSelect,
  RoleMultiSelect,
  RoleSelect,
  StringTagInput,
} from './PickerInputs.js';

type SettingsSection =
  | 'toggles'
  | 'automod'
  | 'welcome'
  | 'levels'
  | 'economy'
  | 'security'
  | 'tickets_voice'
  | 'community'
  | 'autothread'
  | 'logs';

interface ModulesSettingsTabProps {
  guildId: string;
  config: GuildConfigView;
  modules: ModuleDefinition[];
  onSaveConfig: (patch: GuildConfigPatch) => Promise<void>;
  onNotify: (msg: { type: 'success' | 'error'; text: string }) => void;
}

const LOG_EVENT_LABELS: Record<LogEventKey, string> = {
  messageDelete: 'Messages supprimés',
  messageUpdate: 'Messages modifiés',
  memberJoin: 'Arrivées de membres',
  memberLeave: 'Départs de membres',
  voiceUpdate: 'Activité vocale',
  roleUpdate: 'Rôles créés/supprimés',
  channelUpdate: 'Salons modifiés',
  moderation: 'Actions de modération',
};

export function ModulesSettingsTab({
  guildId,
  config,
  modules,
  onSaveConfig,
  onNotify,
}: ModulesSettingsTabProps) {
  const [section, setSection] = useState<SettingsSection>('toggles');
  const [saving, setSaving] = useState(false);

  // Local editable drafts initialized from config
  const [automod, setAutomod] = useState<AutomodConfig>(config.automodConfigParsed);
  const [ms, setMs] = useState<ModuleSettings>(config.moduleSettingsParsed);

  const [welcomeChannelId, setWelcomeChannelId] = useState<string | null>(config.welcomeChannelId);
  const [goodbyeChannelId, setGoodbyeChannelId] = useState<string | null>(config.goodbyeChannelId);
  const [welcomeMessage, setWelcomeMessage] = useState(config.welcomeMessage);
  const [goodbyeMessage, setGoodbyeMessage] = useState(config.goodbyeMessage);
  const [autoRoleIds, setAutoRoleIds] = useState<string[]>(config.autoRoleIdsParsed);
  const [staffRoleIds, setStaffRoleIds] = useState<string[]>(config.staffRoleIdsParsed);

  const [levelUpChannelId, setLevelUpChannelId] = useState<string | null>(config.levelUpChannelId);
  const [xpPerMessageMin, setXpPerMessageMin] = useState(config.xpPerMessageMin);
  const [xpPerMessageMax, setXpPerMessageMax] = useState(config.xpPerMessageMax);
  const [xpPerVoiceMinute, setXpPerVoiceMinute] = useState(config.xpPerVoiceMinute);
  const [levelMultiplier, setLevelMultiplier] = useState(config.levelMultiplier);
  const [xpCooldownSeconds, setXpCooldownSeconds] = useState(config.xpCooldownSeconds);

  const [currencySymbol, setCurrencySymbol] = useState(config.currencySymbol);
  const [currencyName, setCurrencyName] = useState(config.currencyName);
  const [dailyBaseReward, setDailyBaseReward] = useState(config.dailyBaseReward);
  const [dailyStreakBonus, setDailyStreakBonus] = useState(config.dailyStreakBonus);
  const [workMinReward, setWorkMinReward] = useState(config.workMinReward);
  const [workMaxReward, setWorkMaxReward] = useState(config.workMaxReward);
  const [workCooldownSeconds, setWorkCooldownSeconds] = useState(config.workCooldownSeconds);

  const [captchaChannelId, setCaptchaChannelId] = useState<string | null>(config.captchaChannelId);
  const [captchaRoleId, setCaptchaRoleId] = useState<string | null>(config.captchaRoleId);
  const [captchaUnverifiedRoleId, setCaptchaUnverifiedRoleId] = useState<string | null>(
    config.captchaUnverifiedRoleId,
  );
  const [rulesChannelId, setRulesChannelId] = useState<string | null>(config.rulesChannelId);
  const [rulesRoleId, setRulesRoleId] = useState<string | null>(config.rulesRoleId);

  const [ticketCategoryId, setTicketCategoryId] = useState<string | null>(config.ticketCategoryId);
  const [ticketLogChannelId, setTicketLogChannelId] = useState<string | null>(config.ticketLogChannelId);
  const [tempVoiceCreatorId, setTempVoiceCreatorId] = useState<string | null>(config.tempVoiceCreatorId);
  const [tempVoiceCategoryId, setTempVoiceCategoryId] = useState<string | null>(config.tempVoiceCategoryId);

  const [reportChannelId, setReportChannelId] = useState<string | null>(config.reportChannelId);
  const [suggestionChannelId, setSuggestionChannelId] = useState<string | null>(config.suggestionChannelId);
  const [birthdayChannelId, setBirthdayChannelId] = useState<string | null>(config.birthdayChannelId);
  const [starboardChannelId, setStarboardChannelId] = useState<string | null>(config.starboardChannelId);
  const [starboardThreshold, setStarboardThreshold] = useState(config.starboardThreshold);
  const [starboardEmoji, setStarboardEmoji] = useState(config.starboardEmoji);

  const [logChannelId, setLogChannelId] = useState<string | null>(config.logChannelId);
  const [logColor, setLogColor] = useState(config.logColor);
  const [logIgnoredChannels, setLogIgnoredChannels] = useState<string[]>(config.logIgnoredChannelsParsed);
  const [logEnabledEvents, setLogEnabledEvents] = useState<Record<LogEventKey, boolean>>(
    config.logEnabledEventsParsed,
  );

  // Sub-CRUD: Level rewards & Shop items
  const [levelRewards, setLevelRewards] = useState<LevelRewardItem[]>([]);
  const [newRewardLevel, setNewRewardLevel] = useState(5);
  const [newRewardRoleId, setNewRewardRoleId] = useState<string | null>(null);

  const [shopItems, setShopItems] = useState<ShopItemRow[]>([]);
  const [newItemName, setNewItemName] = useState('');
  const [newItemDesc, setNewItemDesc] = useState('');
  const [newItemPrice, setNewItemPrice] = useState(250);
  const [newItemStock, setNewItemStock] = useState(-1);
  const [newItemRoleId, setNewItemRoleId] = useState<string | null>(null);

  useEffect(() => {
    setAutomod(config.automodConfigParsed);
    setMs(config.moduleSettingsParsed);
    setWelcomeChannelId(config.welcomeChannelId);
    setGoodbyeChannelId(config.goodbyeChannelId);
    setWelcomeMessage(config.welcomeMessage);
    setGoodbyeMessage(config.goodbyeMessage);
    setAutoRoleIds(config.autoRoleIdsParsed);
    setStaffRoleIds(config.staffRoleIdsParsed);
    setLevelUpChannelId(config.levelUpChannelId);
    setXpPerMessageMin(config.xpPerMessageMin);
    setXpPerMessageMax(config.xpPerMessageMax);
    setXpPerVoiceMinute(config.xpPerVoiceMinute);
    setLevelMultiplier(config.levelMultiplier);
    setXpCooldownSeconds(config.xpCooldownSeconds);
    setCurrencySymbol(config.currencySymbol);
    setCurrencyName(config.currencyName);
    setDailyBaseReward(config.dailyBaseReward);
    setDailyStreakBonus(config.dailyStreakBonus);
    setWorkMinReward(config.workMinReward);
    setWorkMaxReward(config.workMaxReward);
    setWorkCooldownSeconds(config.workCooldownSeconds);
    setCaptchaChannelId(config.captchaChannelId);
    setCaptchaRoleId(config.captchaRoleId);
    setCaptchaUnverifiedRoleId(config.captchaUnverifiedRoleId);
    setRulesChannelId(config.rulesChannelId);
    setRulesRoleId(config.rulesRoleId);
    setTicketCategoryId(config.ticketCategoryId);
    setTicketLogChannelId(config.ticketLogChannelId);
    setTempVoiceCreatorId(config.tempVoiceCreatorId);
    setTempVoiceCategoryId(config.tempVoiceCategoryId);
    setReportChannelId(config.reportChannelId);
    setSuggestionChannelId(config.suggestionChannelId);
    setBirthdayChannelId(config.birthdayChannelId);
    setStarboardChannelId(config.starboardChannelId);
    setStarboardThreshold(config.starboardThreshold);
    setStarboardEmoji(config.starboardEmoji);
    setLogChannelId(config.logChannelId);
    setLogColor(config.logColor);
    setLogIgnoredChannels(config.logIgnoredChannelsParsed);
    setLogEnabledEvents(config.logEnabledEventsParsed);
  }, [config]);

  useEffect(() => {
    fetchLevelRewards(guildId)
      .then((d) => setLevelRewards(d.levelRewards ?? []))
      .catch(() => null);
    fetchShopItems(guildId)
      .then((d) => setShopItems(d.shopItems ?? []))
      .catch(() => null);
  }, [guildId]);

  async function savePatch(patch: GuildConfigPatch, successMsg: string) {
    setSaving(true);
    try {
      await onSaveConfig(patch);
      onNotify({ type: 'success', text: successMsg });
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function toggleModule(key: ModuleKey) {
    const nextVal = !Boolean(config[key]);
    await savePatch(
      { [key]: nextVal },
      `Module ${nextVal ? 'activé' : 'désactivé'}.`,
    );
  }

  async function handleAddReward(e: React.FormEvent) {
    e.preventDefault();
    if (!newRewardRoleId) {
      onNotify({ type: 'error', text: 'Veuillez sélectionner un rôle pour la récompense de niveau.' });
      return;
    }
    try {
      const res = await createLevelReward(guildId, { level: newRewardLevel, roleId: newRewardRoleId });
      setLevelRewards((prev) =>
        [...prev.filter((r) => r.level !== res.levelReward.level), res.levelReward].sort((a, b) => a.level - b.level),
      );
      setNewRewardRoleId(null);
      onNotify({ type: 'success', text: `Récompense niveau ${res.levelReward.level} ajoutée.` });
    } catch (err) {
      onNotify({ type: 'error', text: err instanceof Error ? err.message : 'Impossible d’ajouter la récompense.' });
    }
  }

  async function handleDeleteReward(id: string) {
    try {
      await deleteLevelReward(guildId, id);
      setLevelRewards((prev) => prev.filter((r) => r.id !== id));
      onNotify({ type: 'success', text: 'Récompense supprimée.' });
    } catch (err) {
      onNotify({ type: 'error', text: err instanceof Error ? err.message : 'Erreur suppression.' });
    }
  }

  async function handleAddShopItem(e: React.FormEvent) {
    e.preventDefault();
    if (!newItemName.trim()) return;
    try {
      const res = await createShopItem(guildId, {
        name: newItemName.trim(),
        description: newItemDesc.trim(),
        price: Math.max(1, Math.trunc(newItemPrice)),
        stock: Math.trunc(newItemStock),
        roleId: newItemRoleId,
      });
      setShopItems((prev) => [res.shopItem, ...prev]);
      setNewItemName('');
      setNewItemDesc('');
      setNewItemPrice(250);
      setNewItemStock(-1);
      setNewItemRoleId(null);
      onNotify({ type: 'success', text: `Article "${res.shopItem.name}" ajouté à la boutique.` });
    } catch (err) {
      onNotify({ type: 'error', text: err instanceof Error ? err.message : 'Impossible d’ajouter l’article.' });
    }
  }

  async function handleDeleteShopItem(id: string) {
    try {
      await deleteShopItem(guildId, id);
      setShopItems((prev) => prev.filter((i) => i.id !== id));
      onNotify({ type: 'success', text: 'Article retiré de la boutique.' });
    } catch (err) {
      onNotify({ type: 'error', text: err instanceof Error ? err.message : 'Erreur suppression.' });
    }
  }

  const sections: Array<{ id: SettingsSection; label: string; icon: React.ReactNode }> = [
    { id: 'toggles', label: 'Activation (18 modules)', icon: <Sparkles size={15} /> },
    { id: 'automod', label: 'Auto-Modération', icon: <Shield size={15} /> },
    { id: 'welcome', label: 'Bienvenue & Rôles', icon: <UserPlus size={15} /> },
    { id: 'levels', label: 'Niveaux & XP', icon: <Award size={15} /> },
    { id: 'economy', label: 'Économie & Boutique', icon: <Coins size={15} /> },
    { id: 'security', label: 'Sécurité & Captcha', icon: <Lock size={15} /> },
    { id: 'tickets_voice', label: 'Tickets & Vocaux Temp.', icon: <Ticket size={15} /> },
    { id: 'community', label: 'Communauté & Starboard', icon: <ShoppingBag size={15} /> },
    { id: 'autothread', label: 'Auto-Fils (Thread It)', icon: <MessageSquare size={15} /> },
    { id: 'logs', label: 'Journaux (Logs)', icon: <ScrollText size={15} /> },
  ];

  const roles = config.cachedRolesParsed;
  const channels = config.cachedChannelsParsed;
  const roleMap = new Map(roles.map((r) => [r.id, r]));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-white">Modules & Paramètres du Serveur</h2>
        <p className="text-sm text-slate-400 mt-1">
          Activez ou configurez en détail chaque module Kaelis (salons, rôles, seuils, messages et boutique).
        </p>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 border-b border-white/[0.07] pb-3">
        {sections.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSection(s.id)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold border transition cursor-pointer ${
              section === s.id
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                : 'bg-[#282c36] text-slate-400 border-white/[0.07] hover:text-slate-200'
            }`}
          >
            {s.icon}
            {s.label}
          </button>
        ))}
      </div>

      {/* 1. Toggles for all 18 modules */}
      {section === 'toggles' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {modules.map((m) => {
            const enabled = Boolean(config[m.key]);
            return (
              <div
                key={m.key}
                className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-base text-white">
                      <span className="mr-2">{m.emoji}</span>
                      {m.name}
                    </h3>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
                      {m.category}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-2 leading-relaxed">{m.description}</p>
                </div>

                <div className="flex items-center justify-between">
                  <code className="text-[11px] text-slate-500">{m.key}</code>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void toggleModule(m.key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                      enabled
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-800 text-slate-400 border-white/[0.10]'
                    }`}
                  >
                    {enabled ? '🟢 Activé' : '🔴 Désactivé'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 2. Automod */}
      {section === 'automod' && (
        <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {(
              [
                ['antiSpam', 'Anti-Spam'],
                ['antiInvites', 'Anti-Invitations Discord'],
                ['antiLinks', 'Anti-Liens externes'],
                ['antiCaps', 'Anti-Majuscules excessives'],
                ['antiMentions', 'Anti-Mentions de masse'],
                ['antiRaid', 'Protection Anti-Raid'],
              ] as Array<[keyof AutomodConfig, string]>
            ).map(([field, label]) => {
              const active = Boolean(automod[field]);
              return (
                <button
                  key={field}
                  type="button"
                  onClick={() => setAutomod({ ...automod, [field]: !active })}
                  className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition cursor-pointer ${
                    active
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-white/[0.07] bg-[#1c1e25] text-slate-400'
                  }`}
                >
                  <span className="text-sm font-medium">{label}</span>
                  <span className="text-xs font-semibold">{active ? 'Actif' : 'Inactif'}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <NumberField
              label="Mentions max / message"
              value={automod.maxMentions}
              min={1}
              max={50}
              onChange={(v) => setAutomod({ ...automod, maxMentions: v })}
            />
            <NumberField
              label="Seuil spam (messages)"
              value={automod.spamThreshold}
              min={2}
              max={30}
              onChange={(v) => setAutomod({ ...automod, spamThreshold: v })}
            />
            <NumberField
              label="Fenêtre spam (ms)"
              value={automod.spamIntervalMs}
              min={1000}
              max={60000}
              onChange={(v) => setAutomod({ ...automod, spamIntervalMs: v })}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1.5">Action Auto-Mod</label>
              <select
                value={ms.automod.action}
                onChange={(e) =>
                  setMs({
                    ...ms,
                    automod: { ...ms.automod, action: e.target.value as 'DELETE' | 'WARN' | 'TIMEOUT' },
                  })
                }
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              >
                <option value="DELETE">Supprimer uniquement</option>
                <option value="WARN">Supprimer + Avertir</option>
                <option value="TIMEOUT">Supprimer + Exclusion temporaire</option>
              </select>
            </div>
            <NumberField
              label="Seuil d’escalade (avertissements)"
              value={ms.automod.warnEscalationThreshold}
              min={1}
              max={20}
              onChange={(v) => setMs({ ...ms, automod: { ...ms.automod, warnEscalationThreshold: v } })}
            />
            <div className="flex items-end">
              <button
                type="button"
                onClick={() =>
                  setMs({ ...ms, automod: { ...ms.automod, silentMode: !ms.automod.silentMode } })
                }
                className={`w-full rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                  ms.automod.silentMode
                    ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                    : 'bg-[#181a20] border-white/[0.10] text-slate-400'
                }`}
              >
                Mode silencieux : {ms.automod.silentMode ? 'Activé' : 'Désactivé'}
              </button>
            </div>
          </div>

          <StringTagInput
            label="Mots interdits (filtrage automatique)"
            values={ms.automod.forbiddenWords}
            onChange={(forbiddenWords) => setMs({ ...ms, automod: { ...ms.automod, forbiddenWords } })}
            placeholder="Ajouter un mot ou expression..."
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <RoleMultiSelect
              label="Rôles ignorés par l’Auto-Mod"
              selectedIds={ms.automod.ignoredRoleIds}
              roles={roles}
              onChange={(ignoredRoleIds) => setMs({ ...ms, automod: { ...ms.automod, ignoredRoleIds } })}
            />
            <ChannelMultiSelect
              label="Salons ignorés par l’Auto-Mod"
              selectedIds={ms.automod.ignoredChannelIds}
              channels={channels}
              onChange={(ignoredChannelIds) =>
                setMs({ ...ms, automod: { ...ms.automod, ignoredChannelIds } })
              }
            />
          </div>

          <SaveBar
            saving={saving}
            onSave={() =>
              void savePatch(
                { automodConfig: automod, moduleSettings: ms },
                'Configuration Auto-Modération enregistrée.',
              )
            }
          />
        </div>
      )}

      {/* 3. Welcome & Roles */}
      {section === 'welcome' && (
        <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ChannelSelect
              label="Salon de bienvenue"
              value={welcomeChannelId}
              channels={channels}
              filterTypes={[0, 5]}
              onChange={setWelcomeChannelId}
            />
            <ChannelSelect
              label="Salon d’au revoir"
              value={goodbyeChannelId}
              channels={channels}
              filterTypes={[0, 5]}
              onChange={setGoodbyeChannelId}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1.5">
                Message de bienvenue
              </label>
              <textarea
                rows={3}
                value={welcomeMessage}
                onChange={(e) => setWelcomeMessage(e.target.value)}
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Variables : <code>{'{mention}'}</code>, <code>{'{membre}'}</code>, <code>{'{serveur}'}</code>,{' '}
                <code>{'{compteur}'}</code>
              </p>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1.5">
                Message d’au revoir
              </label>
              <textarea
                rows={3}
                value={goodbyeMessage}
                onChange={(e) => setGoodbyeMessage(e.target.value)}
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <ToggleButton
              label="Embed pour bienvenue"
              active={ms.welcome.embedEnabled}
              onClick={() =>
                setMs({ ...ms, welcome: { ...ms.welcome, embedEnabled: !ms.welcome.embedEnabled } })
              }
            />
            <ToggleButton
              label="Embed pour départ"
              active={ms.welcome.goodbyeEmbedEnabled}
              onClick={() =>
                setMs({
                  ...ms,
                  welcome: { ...ms.welcome, goodbyeEmbedEnabled: !ms.welcome.goodbyeEmbedEnabled },
                })
              }
            />
            <ToggleButton
              label="Envoyer un MP d’accueil"
              active={ms.welcome.dmEnabled}
              onClick={() =>
                setMs({ ...ms, welcome: { ...ms.welcome, dmEnabled: !ms.welcome.dmEnabled } })
              }
            />
          </div>

          {ms.welcome.dmEnabled && (
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1.5">
                Message privé de bienvenue
              </label>
              <input
                value={ms.welcome.dmMessage}
                onChange={(e) => setMs({ ...ms, welcome: { ...ms.welcome, dmMessage: e.target.value } })}
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              />
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <RoleMultiSelect
              label="Auto-rôles attribués à l’arrivée (module Rôles)"
              selectedIds={autoRoleIds}
              roles={roles}
              onChange={setAutoRoleIds}
            />
            <RoleMultiSelect
              label="Rôles Staff du serveur"
              selectedIds={staffRoleIds}
              roles={roles}
              onChange={setStaffRoleIds}
            />
          </div>

          <div className="pt-4 border-t border-white/[0.07] space-y-6">
            <EmbedEditor
              value={
                ms.welcome.welcomeEmbed ?? {
                  enabled: false,
                  content: 'Bienvenue {mention} !',
                  color: '#22c55e',
                  authorName: '{membre} a rejoint {serveur}',
                  authorIconUrl: '{avatar}',
                  title: 'Bienvenue sur {serveur} !',
                  description: welcomeMessage,
                  thumbnailUrl: '{avatar}',
                  imageUrl: '',
                  footerText: 'ID : {id} • {date}',
                  footerIconUrl: '{serveur_icone}',
                  timestamp: true,
                  fields: [],
                }
              }
              onChange={(next: EmbedTemplateConfig) =>
                setMs({ ...ms, welcome: { ...ms.welcome, welcomeEmbed: next } })
              }
              guildName={config.name ?? 'Serveur Discord'}
              presetMode="welcome"
              enableLabel="Embed personnalisé de bienvenue (avec avatar & mention)"
              enableDescription="Remplace l’embed par défaut lorsqu’un membre rejoint le serveur. Utilisez {avatar} pour afficher automatiquement le logo/avatar du membre."
            />

            <EmbedEditor
              value={
                ms.welcome.goodbyeEmbed ?? {
                  enabled: false,
                  content: '',
                  color: '#1e1f22',
                  authorName: 'Départ de {membre}',
                  authorIconUrl: '{avatar}',
                  title: 'Au revoir {membre}...',
                  description: goodbyeMessage,
                  thumbnailUrl: '{avatar}',
                  imageUrl: '',
                  footerText: 'ID : {id} • {date}',
                  footerIconUrl: '{serveur_icone}',
                  timestamp: true,
                  fields: [],
                }
              }
              onChange={(next: EmbedTemplateConfig) =>
                setMs({ ...ms, welcome: { ...ms.welcome, goodbyeEmbed: next } })
              }
              guildName={config.name ?? 'Serveur Discord'}
              presetMode="goodbye"
              enableLabel="Embed personnalisé de départ"
              enableDescription="Remplace l’embed par défaut lorsqu’un membre quitte le serveur."
            />
          </div>

          <SaveBar
            saving={saving}
            onSave={() =>
              void savePatch(
                {
                  welcomeChannelId,
                  goodbyeChannelId,
                  welcomeMessage,
                  goodbyeMessage,
                  autoRoleIds,
                  staffRoleIds,
                  moduleSettings: ms,
                },
                'Paramètres Bienvenue & Rôles enregistrés.',
              )
            }
          />
        </div>
      )}

      {/* 4. Levels & XP + Rewards */}
      {section === 'levels' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-6 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <ChannelSelect
                label="Salon d’annonce de passage de niveau"
                value={levelUpChannelId}
                channels={channels}
                filterTypes={[0, 5]}
                placeholder="Salon du message (par défaut)"
                onChange={setLevelUpChannelId}
              />
              <div className="flex items-end">
                <ToggleButton
                  label="Annoncer dans le salon actuel si non défini"
                  active={ms.levels.announceInCurrentChannel}
                  onClick={() =>
                    setMs({
                      ...ms,
                      levels: {
                        ...ms.levels,
                        announceInCurrentChannel: !ms.levels.announceInCurrentChannel,
                      },
                    })
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
              <NumberField label="XP min / message" value={xpPerMessageMin} min={0} max={500} onChange={setXpPerMessageMin} />
              <NumberField label="XP max / message" value={xpPerMessageMax} min={0} max={500} onChange={setXpPerMessageMax} />
              <NumberField label="XP / min vocale" value={xpPerVoiceMinute} min={0} max={200} onChange={setXpPerVoiceMinute} />
              <NumberField
                label="Multiplicateur XP"
                value={levelMultiplier}
                min={0.1}
                max={10}
                step={0.1}
                onChange={setLevelMultiplier}
              />
              <NumberField label="Cooldown XP (sec)" value={xpCooldownSeconds} min={5} max={3600} onChange={setXpCooldownSeconds} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <RoleMultiSelect
                label="Rôles sans gain d’XP"
                selectedIds={ms.levels.ignoredRoleIds}
                roles={roles}
                onChange={(ignoredRoleIds) => setMs({ ...ms, levels: { ...ms.levels, ignoredRoleIds } })}
              />
              <ChannelMultiSelect
                label="Salons sans gain d’XP"
                selectedIds={ms.levels.ignoredChannelIds}
                channels={channels}
                onChange={(ignoredChannelIds) =>
                  setMs({ ...ms, levels: { ...ms.levels, ignoredChannelIds } })
                }
              />
            </div>

            <SaveBar
              saving={saving}
              onSave={() => {
                if (xpPerMessageMin > xpPerMessageMax) {
                  onNotify({ type: 'error', text: 'XP min doit être inférieur ou égal à XP max.' });
                  return;
                }
                void savePatch(
                  {
                    levelUpChannelId,
                    xpPerMessageMin,
                    xpPerMessageMax,
                    xpPerVoiceMinute,
                    levelMultiplier,
                    xpCooldownSeconds,
                    moduleSettings: ms,
                  },
                  'Paramètres des Niveaux enregistrés.',
                );
              }}
            />
          </div>

          {/* Level Role Rewards CRUD */}
          <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-6 space-y-4">
            <h3 className="font-semibold text-base text-white">Récompenses de rôles par niveau</h3>
            <form onSubmit={(e) => void handleAddReward(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <NumberField label="Niveau requis" value={newRewardLevel} min={1} max={1000} onChange={setNewRewardLevel} />
              <RoleSelect label="Rôle à attribuer" value={newRewardRoleId} roles={roles} onChange={setNewRewardRoleId} />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus size={14} />
                Ajouter la récompense
              </button>
            </form>

            <div className="divide-y divide-slate-800/80 rounded-xl border border-white/[0.07] overflow-hidden">
              {levelRewards.map((rw) => (
                <div key={rw.id} className="flex items-center justify-between px-4 py-2.5 bg-[#1c1e25]/70 text-sm">
                  <div>
                    <span className="font-semibold text-sky-300">Niveau {rw.level}</span>
                    <span className="mx-2 text-slate-500">→</span>
                    <span className="text-slate-200">
                      {roleMap.get(rw.roleId) ? `@${roleMap.get(rw.roleId)!.name}` : rw.roleId}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteReward(rw.id)}
                    className="text-slate-400 hover:text-rose-400 p-1 cursor-pointer"
                    aria-label="Supprimer récompense"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
              {levelRewards.length === 0 && (
                <p className="px-4 py-4 text-xs text-slate-500 text-center">Aucune récompense configurée.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 5. Economy & Shop */}
      {section === 'economy' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="text-xs font-medium text-slate-300 block mb-1.5">Symbole monnaie</label>
                <input
                  value={currencySymbol}
                  onChange={(e) => setCurrencySymbol(e.target.value)}
                  className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-300 block mb-1.5">Nom de la monnaie</label>
                <input
                  value={currencyName}
                  onChange={(e) => setCurrencyName(e.target.value)}
                  className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <NumberField label="/journalier (base)" value={dailyBaseReward} min={1} max={100000} onChange={setDailyBaseReward} />
              <NumberField label="/journalier (bonus série)" value={dailyStreakBonus} min={0} max={50000} onChange={setDailyStreakBonus} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <NumberField label="/travailler (min)" value={workMinReward} min={1} max={100000} onChange={setWorkMinReward} />
              <NumberField label="/travailler (max)" value={workMaxReward} min={1} max={100000} onChange={setWorkMaxReward} />
              <NumberField label="Cooldown /travailler (sec)" value={workCooldownSeconds} min={60} max={86400} onChange={setWorkCooldownSeconds} />
              <NumberField
                label="Montant /dropargent défaut"
                value={ms.economy.dropAmount}
                min={1}
                max={100000}
                onChange={(dropAmount) => setMs({ ...ms, economy: { ...ms.economy, dropAmount } })}
              />
            </div>

            <SaveBar
              saving={saving}
              onSave={() => {
                if (workMinReward > workMaxReward) {
                  onNotify({ type: 'error', text: 'Le gain min de /travailler doit être <= gain max.' });
                  return;
                }
                void savePatch(
                  {
                    currencySymbol,
                    currencyName,
                    dailyBaseReward,
                    dailyStreakBonus,
                    workMinReward,
                    workMaxReward,
                    workCooldownSeconds,
                    moduleSettings: {
                      ...ms,
                      economy: { ...ms.economy, workCooldownSeconds },
                    },
                  },
                  'Paramètres Économie enregistrés.',
                );
              }}
            />
          </div>

          {/* Shop Items CRUD */}
          <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-6 space-y-4">
            <h3 className="font-semibold text-base text-white">Articles de la Boutique ({shopItems.length})</h3>
            <form onSubmit={(e) => void handleAddShopItem(e)} className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
              <div>
                <label className="text-xs font-medium text-slate-300 block mb-1.5">Nom de l’article</label>
                <input
                  required
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  placeholder="Rôle VIP"
                  className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-300 block mb-1.5">Description</label>
                <input
                  value={newItemDesc}
                  onChange={(e) => setNewItemDesc(e.target.value)}
                  placeholder="Accès salon VIP"
                  className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
                />
              </div>
              <NumberField label="Prix" value={newItemPrice} min={1} max={10000000} onChange={setNewItemPrice} />
              <NumberField label="Stock (-1 = illimité)" value={newItemStock} min={-1} max={100000} onChange={setNewItemStock} />
              <RoleSelect label="Rôle lié (optionnel)" value={newItemRoleId} roles={roles} onChange={setNewItemRoleId} />
              <div className="md:col-span-5 flex justify-end">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Plus size={14} />
                  Ajouter l’article
                </button>
              </div>
            </form>

            <div className="divide-y divide-slate-800/80 rounded-xl border border-white/[0.07] overflow-hidden">
              {shopItems.map((item) => (
                <div key={item.id} className="flex items-center justify-between px-4 py-3 bg-[#1c1e25]/70 text-sm gap-4">
                  <div>
                    <p className="font-semibold text-white">
                      {item.name} •{' '}
                      <span className="text-amber-300">
                        {item.price} {currencySymbol}
                      </span>
                    </p>
                    <p className="text-xs text-slate-400">
                      {item.description || 'Sans description'} • Stock : {item.stock === -1 ? 'Illimité' : item.stock}
                      {item.roleId ? ` • Rôle : ${roleMap.get(item.roleId)?.name ?? item.roleId}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteShopItem(item.id)}
                    className="text-slate-400 hover:text-rose-400 p-1.5 cursor-pointer"
                    aria-label="Supprimer article"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              {shopItems.length === 0 && (
                <p className="px-4 py-5 text-xs text-slate-500 text-center">La boutique est actuellement vide.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 6. Security, Captcha & Rules */}
      {section === 'security' && (
        <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-6 space-y-6">
          <h3 className="font-semibold text-base text-white">Captcha & Vérification d’entrée</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <ChannelSelect
              label="Salon du Captcha"
              value={captchaChannelId}
              channels={channels}
              filterTypes={[0, 5]}
              onChange={setCaptchaChannelId}
            />
            <RoleSelect label="Rôle accordé après validation" value={captchaRoleId} roles={roles} onChange={setCaptchaRoleId} />
            <RoleSelect
              label="Rôle non-vérifié (optionnel)"
              value={captchaUnverifiedRoleId}
              roles={roles}
              onChange={setCaptchaUnverifiedRoleId}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <NumberField
              label="Délai max (secondes)"
              value={ms.captcha.timeoutSeconds}
              min={30}
              max={3600}
              onChange={(timeoutSeconds) => setMs({ ...ms, captcha: { ...ms.captcha, timeoutSeconds } })}
            />
            <NumberField
              label="Tentatives max"
              value={ms.captcha.maxAttempts}
              min={1}
              max={10}
              onChange={(maxAttempts) => setMs({ ...ms, captcha: { ...ms.captcha, maxAttempts } })}
            />
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1.5">Difficulté</label>
              <select
                value={ms.captcha.difficulty}
                onChange={(e) =>
                  setMs({
                    ...ms,
                    captcha: { ...ms.captcha, difficulty: e.target.value as 'EASY' | 'MEDIUM' | 'HARD' },
                  })
                }
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              >
                <option value="EASY">Facile</option>
                <option value="MEDIUM">Moyenne</option>
                <option value="HARD">Difficile</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1.5">Action en cas d’échec</label>
              <select
                value={ms.captcha.failAction}
                onChange={(e) =>
                  setMs({
                    ...ms,
                    captcha: { ...ms.captcha, failAction: e.target.value as 'KICK' | 'TIMEOUT' },
                  })
                }
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              >
                <option value="KICK">Expulser</option>
                <option value="TIMEOUT">Exclure temporairement</option>
              </select>
            </div>
          </div>

          <hr className="border-white/[0.07]" />
          <h3 className="font-semibold text-base text-white">Règlement interactif & Anti-Raid</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ChannelSelect
              label="Salon du règlement"
              value={rulesChannelId}
              channels={channels}
              filterTypes={[0, 5]}
              onChange={setRulesChannelId}
            />
            <RoleSelect label="Rôle accordé à l’acceptation" value={rulesRoleId} roles={roles} onChange={setRulesRoleId} />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1.5">Titre du règlement</label>
              <input
                value={ms.rules.title}
                onChange={(e) => setMs({ ...ms, rules: { ...ms.rules, title: e.target.value } })}
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1.5">Libellé du bouton</label>
              <input
                value={ms.rules.buttonLabel}
                onChange={(e) => setMs({ ...ms, rules: { ...ms.rules, buttonLabel: e.target.value } })}
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-300 block mb-1.5">Contenu du règlement</label>
            <textarea
              rows={3}
              value={ms.rules.body}
              onChange={(e) => setMs({ ...ms, rules: { ...ms.rules, body: e.target.value } })}
              className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <NumberField
              label="Seuil anti-raid (arrivées)"
              value={ms.security.antiRaidThreshold}
              min={3}
              max={100}
              onChange={(antiRaidThreshold) =>
                setMs({ ...ms, security: { ...ms.security, antiRaidThreshold } })
              }
            />
            <NumberField
              label="Fenêtre anti-raid (sec)"
              value={ms.security.antiRaidWindowSeconds}
              min={5}
              max={300}
              onChange={(antiRaidWindowSeconds) =>
                setMs({ ...ms, security: { ...ms.security, antiRaidWindowSeconds } })
              }
            />
            <NumberField
              label="Durée Rôle Sécurisé (min)"
              value={ms.security.secureRoleTimeoutMinutes}
              min={1}
              max={1440}
              onChange={(secureRoleTimeoutMinutes) =>
                setMs({ ...ms, security: { ...ms.security, secureRoleTimeoutMinutes } })
              }
            />
          </div>

          <RoleMultiSelect
            label="Rôles d’alerte d’urgence (anti-raid / lockdown)"
            selectedIds={ms.security.emergencyRoleIds}
            roles={roles}
            onChange={(emergencyRoleIds) => setMs({ ...ms, security: { ...ms.security, emergencyRoleIds } })}
          />

          <SaveBar
            saving={saving}
            onSave={() =>
              void savePatch(
                {
                  captchaChannelId,
                  captchaRoleId,
                  captchaUnverifiedRoleId,
                  rulesChannelId,
                  rulesRoleId,
                  moduleSettings: ms,
                },
                'Paramètres Sécurité, Captcha & Règlement enregistrés.',
              )
            }
          />
        </div>
      )}

      {/* 7. Tickets & Temp Voice */}
      {section === 'tickets_voice' && (
        <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-6 space-y-6">
          <h3 className="font-semibold text-base text-white">Tickets de Support</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ChannelSelect
              label="Catégorie des tickets"
              value={ticketCategoryId}
              channels={channels}
              filterTypes={[4]}
              onChange={setTicketCategoryId}
            />
            <ChannelSelect
              label="Salon de logs / transcripts des tickets"
              value={ticketLogChannelId}
              channels={channels}
              filterTypes={[0, 5]}
              onChange={setTicketLogChannelId}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <NumberField
              label="Tickets ouverts max par utilisateur"
              value={ms.tickets.maxOpenPerUser}
              min={1}
              max={20}
              onChange={(maxOpenPerUser) => setMs({ ...ms, tickets: { ...ms.tickets, maxOpenPerUser } })}
            />
            <div className="flex items-end">
              <ToggleButton
                label="Supprimer le salon à la fermeture"
                active={ms.tickets.autoDeleteOnClose}
                onClick={() =>
                  setMs({
                    ...ms,
                    tickets: { ...ms.tickets, autoDeleteOnClose: !ms.tickets.autoDeleteOnClose },
                  })
                }
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-300 block mb-1.5">Message d’accueil du ticket</label>
            <input
              value={ms.tickets.welcomeMessage}
              onChange={(e) => setMs({ ...ms, tickets: { ...ms.tickets, welcomeMessage: e.target.value } })}
              className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
            />
          </div>

          <hr className="border-white/[0.07]" />
          <h3 className="font-semibold text-base text-white">Salons Vocaux Temporaires</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ChannelSelect
              label="Salon vocal créateur (« + Créer un salon »)"
              value={tempVoiceCreatorId}
              channels={channels}
              filterTypes={[2]}
              onChange={setTempVoiceCreatorId}
            />
            <ChannelSelect
              label="Catégorie des vocaux temporaires"
              value={tempVoiceCategoryId}
              channels={channels}
              filterTypes={[4]}
              onChange={setTempVoiceCategoryId}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1.5">
                Nom par défaut (variable <code>{'{membre}'}</code>)
              </label>
              <input
                value={ms.tempVoice.defaultName}
                onChange={(e) => setMs({ ...ms, tempVoice: { ...ms.tempVoice, defaultName: e.target.value } })}
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <NumberField
              label="Limite de places par défaut (0 = illimité)"
              value={ms.tempVoice.defaultLimit}
              min={0}
              max={99}
              onChange={(defaultLimit) => setMs({ ...ms, tempVoice: { ...ms.tempVoice, defaultLimit } })}
            />
          </div>

          <SaveBar
            saving={saving}
            onSave={() =>
              void savePatch(
                {
                  ticketCategoryId,
                  ticketLogChannelId,
                  tempVoiceCreatorId,
                  tempVoiceCategoryId,
                  moduleSettings: ms,
                },
                'Paramètres Tickets & Vocaux Temp. enregistrés.',
              )
            }
          />
        </div>
      )}

      {/* 8. Community, Reports, Suggestions, Birthdays, Starboard */}
      {section === 'community' && (
        <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ChannelSelect
              label="Salon des Signalements (/signaler)"
              value={reportChannelId}
              channels={channels}
              filterTypes={[0, 5]}
              onChange={setReportChannelId}
            />
            <ChannelSelect
              label="Salon des Suggestions"
              value={suggestionChannelId}
              channels={channels}
              filterTypes={[0, 5]}
              onChange={setSuggestionChannelId}
            />
            <ChannelSelect
              label="Salon des Anniversaires"
              value={birthdayChannelId}
              channels={channels}
              filterTypes={[0, 5]}
              onChange={setBirthdayChannelId}
            />
            <ChannelSelect
              label="Salon Starboard"
              value={starboardChannelId}
              channels={channels}
              filterTypes={[0, 5]}
              onChange={setStarboardChannelId}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <NumberField
              label="Seuil de réactions Starboard"
              value={starboardThreshold}
              min={1}
              max={50}
              onChange={setStarboardThreshold}
            />
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1.5">Emoji Starboard</label>
              <input
                value={starboardEmoji}
                onChange={(e) => setStarboardEmoji(e.target.value)}
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <div className="flex items-end">
              <ToggleButton
                label="Auto-réaction étoile"
                active={ms.starboard.autoStar}
                onClick={() =>
                  setMs({ ...ms, starboard: { ...ms.starboard, autoStar: !ms.starboard.autoStar } })
                }
              />
            </div>
            <div className="flex items-end">
              <ToggleButton
                label="Autoriser l’auto-vote"
                active={ms.starboard.selfStar}
                onClick={() =>
                  setMs({ ...ms, starboard: { ...ms.starboard, selfStar: !ms.starboard.selfStar } })
                }
              />
            </div>
          </div>

          <SaveBar
            saving={saving}
            onSave={() =>
              void savePatch(
                {
                  reportChannelId,
                  suggestionChannelId,
                  birthdayChannelId,
                  starboardChannelId,
                  starboardThreshold,
                  starboardEmoji,
                  moduleSettings: ms,
                },
                'Paramètres Communauté & Starboard enregistrés.',
              )
            }
          />
        </div>
      )}

      {/* 8b. Auto-Fils (Thread It) */}
      {section === 'autothread' && (
        <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-6 space-y-6">
          <div>
            <h3 className="text-base font-semibold text-white">Auto-Fils (comportement Thread It)</h3>
            <p className="text-xs text-slate-400 mt-1">
              Crée automatiquement un fil public lorsqu’un membre répond à un message dans un salon textuel,
              republie la réponse dans le fil et nettoie le salon principal. Les bots, webhooks et fils existants sont ignorés.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <ToggleButton
              label="Activer Auto-Fils"
              active={ms.autoThread.enabled}
              onClick={() =>
                setMs((prev) => ({
                  ...prev,
                  autoThread: { ...prev.autoThread, enabled: !prev.autoThread.enabled },
                }))
              }
            />
            <ToggleButton
              label="Supprimer la réponse originale"
              active={ms.autoThread.deleteOriginal}
              onClick={() =>
                setMs((prev) => ({
                  ...prev,
                  autoThread: { ...prev.autoThread, deleteOriginal: !prev.autoThread.deleteOriginal },
                }))
              }
            />
            <ToggleButton
              label="Republier via Webhook"
              active={ms.autoThread.useWebhook}
              onClick={() =>
                setMs((prev) => ({
                  ...prev,
                  autoThread: { ...prev.autoThread, useWebhook: !prev.autoThread.useWebhook },
                }))
              }
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1.5">
                Durée avant archivage automatique
              </label>
              <select
                value={ms.autoThread.autoArchiveDuration}
                onChange={(e) =>
                  setMs((prev) => ({
                    ...prev,
                    autoThread: {
                      ...prev.autoThread,
                      autoArchiveDuration: Number(e.target.value) as 60 | 1440 | 4320 | 10080,
                    },
                  }))
                }
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              >
                <option value={60}>1 heure</option>
                <option value={1440}>24 heures</option>
                <option value={4320}>3 jours</option>
                <option value={10080}>7 jours</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1.5">
                Préfixe du nom de fil (optionnel, max 20 car.)
              </label>
              <input
                type="text"
                maxLength={20}
                value={ms.autoThread.threadNamePrefix}
                placeholder="Ex: 💬"
                onChange={(e) =>
                  setMs((prev) => ({
                    ...prev,
                    autoThread: { ...prev.autoThread, threadNamePrefix: e.target.value },
                  }))
                }
                className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <ChannelMultiSelect
            label="Salons autorisés (vide = tous les salons textuels)"
            values={ms.autoThread.allowedChannelIds}
            channels={channels}
            filterTypes={[0]}
            onChange={(allowedChannelIds) =>
              setMs((prev) => ({ ...prev, autoThread: { ...prev.autoThread, allowedChannelIds } }))
            }
          />

          <ChannelMultiSelect
            label="Salons ignorés"
            values={ms.autoThread.ignoredChannelIds}
            channels={channels}
            filterTypes={[0]}
            onChange={(ignoredChannelIds) =>
              setMs((prev) => ({ ...prev, autoThread: { ...prev.autoThread, ignoredChannelIds } }))
            }
          />

          <RoleMultiSelect
            label="Rôles ignorés (les réponses de ces rôles restent dans le salon)"
            values={ms.autoThread.ignoredRoleIds}
            roles={roles}
            onChange={(ignoredRoleIds) =>
              setMs((prev) => ({ ...prev, autoThread: { ...prev.autoThread, ignoredRoleIds } }))
            }
          />

          <SaveBar
            saving={saving}
            onSave={() =>
              void savePatch(
                {
                  moduleSettings: { autoThread: ms.autoThread },
                },
                'Paramètres Auto-Fils (Thread It) enregistrés.',
              )
            }
          />
        </div>
      )}

      {/* 9. Logs */}
      {section === 'logs' && (
        <div className="rounded-2xl border border-white/[0.07] bg-[#282c36] p-6 space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <ChannelSelect
              label="Salon principal des Logs Discord"
              value={logChannelId}
              channels={channels}
              filterTypes={[0, 5]}
              onChange={setLogChannelId}
            />
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1.5">Couleur des embeds de logs</label>
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={logColor}
                  onChange={(e) => setLogColor(e.target.value)}
                  className="h-10 w-16 rounded bg-[#181a20] border border-white/[0.10] cursor-pointer"
                />
                <input
                  value={logColor}
                  onChange={(e) => setLogColor(e.target.value)}
                  className="flex-1 rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100 font-mono"
                />
              </div>
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-300 mb-2">Événements journalisés</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {(Object.keys(LOG_EVENT_LABELS) as LogEventKey[]).map((key) => {
                const enabled = Boolean(logEnabledEvents[key]);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setLogEnabledEvents({ ...logEnabledEvents, [key]: !enabled })}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-medium cursor-pointer ${
                      enabled
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                        : 'border-white/[0.07] bg-[#1c1e25] text-slate-400'
                    }`}
                  >
                    <span>{LOG_EVENT_LABELS[key]}</span>
                    <span>{enabled ? 'Oui' : 'Non'}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <ChannelMultiSelect
            label="Salons ignorés par les logs de messages"
            selectedIds={logIgnoredChannels}
            channels={channels}
            onChange={setLogIgnoredChannels}
          />

          <SaveBar
            saving={saving}
            onSave={() =>
              void savePatch(
                {
                  logChannelId,
                  logColor,
                  logIgnoredChannels,
                  logEnabledEvents,
                },
                'Paramètres des Journaux enregistrés.',
              )
            }
          />
        </div>
      )}
    </div>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <label className="text-xs font-medium text-slate-300 block mb-1.5">{label}</label>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full rounded-lg bg-[#181a20] border border-white/[0.10]/80 px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-sky-500"
      />
    </div>
  );
}

function ToggleButton({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-medium transition cursor-pointer ${
        active
          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
          : 'border-white/[0.07] bg-[#1c1e25] text-slate-400'
      }`}
    >
      <span>{label}</span>
      <span className="font-semibold">{active ? 'Activé' : 'Désactivé'}</span>
    </button>
  );
}

function SaveBar({ saving, onSave }: { saving: boolean; onSave: () => void }) {
  return (
    <div className="pt-2 border-t border-white/[0.07] flex justify-end">
      <button
        type="button"
        disabled={saving}
        onClick={onSave}
        className="inline-flex items-center gap-2 rounded-xl bg-sky-500 hover:bg-sky-400 px-5 py-2.5 text-xs font-semibold text-white transition cursor-pointer disabled:opacity-50"
      >
        <Save size={15} />
        {saving ? 'Sauvegarde...' : 'Enregistrer les paramètres'}
      </button>
    </div>
  );
}
