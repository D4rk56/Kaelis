/**
 * Browser-safe Discord permission bitfield helpers.
 * ZERO Node.js or Prisma imports so this module can be bundled in Vite/React.
 */

export const DISCORD_ADMINISTRATOR_BIT = 0x8n;

export interface GuildAdminCheckInput {
  permissions?: string | bigint | number | null;
  isOwner?: boolean;
  botInstalled?: boolean;
}

/**
 * Checks whether a Discord user has Administrator permission (bit 0x8) or is guild owner.
 * Supports 64-bit Discord permission bitfields represented as decimal strings, bigints, or safe numbers.
 */
export function hasDiscordAdminPermission(
  permissions: string | bigint | number | null | undefined,
  isOwner = false,
): boolean {
  if (isOwner === true) {
    return true;
  }
  if (permissions === undefined || permissions === null) {
    return false;
  }

  let bits: bigint;
  try {
    if (typeof permissions === 'bigint') {
      if (permissions < 0n) return false;
      bits = permissions;
    } else if (typeof permissions === 'number') {
      if (!Number.isFinite(permissions) || permissions < 0) return false;
      bits = BigInt(Math.trunc(permissions));
    } else if (typeof permissions === 'string') {
      const trimmed = permissions.trim();
      if (!trimmed || !/^\d+$/.test(trimmed)) return false;
      bits = BigInt(trimmed);
    } else {
      return false;
    }
  } catch {
    return false;
  }

  return (bits & DISCORD_ADMINISTRATOR_BIT) === DISCORD_ADMINISTRATOR_BIT;
}

/**
 * Checks whether a user is allowed to manage a Discord guild on the Kaelis dashboard:
 * the bot must be installed in the guild AND the user must be guild owner or have Administrator (0x8).
 */
export function canManageGuild(input: GuildAdminCheckInput): boolean {
  if (input.botInstalled !== true) {
    return false;
  }
  return hasDiscordAdminPermission(input.permissions, Boolean(input.isOwner));
}
