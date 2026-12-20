import type { CommandCategory } from '@bot/database';
import {
  Client,
  Collection,
  GatewayIntentBits,
  Partials,
  type AnySelectMenuInteraction,
  type AutocompleteInteraction,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type ContextMenuCommandBuilder,
  type MessageContextMenuCommandInteraction,
  type ModalSubmitInteraction,
  type SlashCommandBuilder,
  type SlashCommandOptionsOnlyBuilder,
  type SlashCommandSubcommandsOnlyBuilder,
  type UserContextMenuCommandInteraction,
} from 'discord.js';
import { CooldownStore, type CommandExecutionContext } from './commandGuard.js';

export type { CommandExecutionContext } from './commandGuard.js';

export type AnySlashCommandData =
  | SlashCommandBuilder
  | SlashCommandOptionsOnlyBuilder
  | SlashCommandSubcommandsOnlyBuilder
  | Omit<SlashCommandBuilder, 'addSubcommand' | 'addSubcommandGroup'>;

export interface SlashCommand {
  data: AnySlashCommandData;
  category: CommandCategory;
  execute: (
    interaction: ChatInputCommandInteraction,
    client: BotClient,
    ctx?: CommandExecutionContext,
  ) => Promise<void>;
  autocomplete?: (
    interaction: AutocompleteInteraction,
    client: BotClient,
    ctx?: CommandExecutionContext,
  ) => Promise<void>;
}

export interface ContextMenuCommand {
  data: ContextMenuCommandBuilder;
  execute: (
    interaction: UserContextMenuCommandInteraction | MessageContextMenuCommandInteraction,
    client: BotClient,
    ctx?: CommandExecutionContext,
  ) => Promise<void>;
}

export interface BotEvent {
  name: string;
  once?: boolean;
  execute: (client: BotClient, ...args: any[]) => Promise<void> | void;
}

export interface ButtonHandler {
  customIdPrefix: string;
  execute: (
    interaction: ButtonInteraction,
    client: BotClient,
    ctx?: CommandExecutionContext,
  ) => Promise<void>;
}

export interface SelectMenuHandler {
  customIdPrefix: string;
  execute: (
    interaction: AnySelectMenuInteraction,
    client: BotClient,
    ctx?: CommandExecutionContext,
  ) => Promise<void>;
}

export interface ModalHandler {
  customIdPrefix: string;
  execute: (
    interaction: ModalSubmitInteraction,
    client: BotClient,
    ctx?: CommandExecutionContext,
  ) => Promise<void>;
}

export interface BotModule {
  name: string;
  commands?: SlashCommand[];
  contextMenus?: ContextMenuCommand[];
  events?: BotEvent[];
  buttons?: ButtonHandler[];
  selectMenus?: SelectMenuHandler[];
  modals?: ModalHandler[];
  onReady?: (client: BotClient) => Promise<void> | void;
}

export class BotClient extends Client {
  public commands = new Collection<string, SlashCommand>();
  public contextMenus = new Collection<string, ContextMenuCommand>();
  public buttons: ButtonHandler[] = [];
  public selectMenus: SelectMenuHandler[] = [];
  public modals: ModalHandler[] = [];
  public modules: BotModule[] = [];
  public cooldowns = new CooldownStore();

  constructor() {
    super({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.GuildModeration,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.AutoModerationConfiguration,
        GatewayIntentBits.AutoModerationExecution,
      ],
      partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User],
      allowedMentions: {
        parse: ['users', 'roles'],
        repliedUser: false,
      },
    });
  }

  public registerModule(mod: BotModule): void {
    this.modules.push(mod);

    for (const cmd of mod.commands ?? []) {
      this.commands.set(cmd.data.name, cmd);
    }
    for (const ctx of mod.contextMenus ?? []) {
      this.contextMenus.set(ctx.data.name, ctx);
    }
    for (const btn of mod.buttons ?? []) {
      this.buttons.push(btn);
    }
    for (const sel of mod.selectMenus ?? []) {
      this.selectMenus.push(sel);
    }
    for (const modal of mod.modals ?? []) {
      this.modals.push(modal);
    }
    for (const evt of mod.events ?? []) {
      if (evt.once) {
        this.once(evt.name, (...args) => void evt.execute(this, ...args));
      } else {
        this.on(evt.name, (...args) => void evt.execute(this, ...args));
      }
    }
  }
}
