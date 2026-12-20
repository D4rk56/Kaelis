export function xpForLevel(level: number): number {
  return Math.floor(100 * Math.pow(level, 1.5) + 50 * level);
}

export function levelFromTotalXp(totalXp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
} {
  let level = 0;
  let remaining = Math.max(0, totalXp);

  while (remaining >= xpForLevel(level + 1)) {
    remaining -= xpForLevel(level + 1);
    level++;
  }

  return {
    level,
    currentLevelXp: remaining,
    nextLevelXp: xpForLevel(level + 1),
  };
}
