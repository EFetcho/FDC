import type { RoomTier, SpareKind } from "./types";

/**
 * Locked-in spare rule.
 * Small rooms: 1 spare of each cable type.
 * Medium/large workhorse cables: 20%, minimum 2, rounded up.
 * Specialty runs such as L21-30: 1 spare.
 * LED jumper extras are already inside the base quantity.
 */
export function spareCount(base: number, tier: RoomTier, kind: SpareKind): number {
  if (base <= 0) return 0;
  if (kind === "included" || kind === "none") return 0;
  if (tier === "small" || kind === "specialty") return 1;
  return Math.max(2, Math.ceil(base * 0.2));
}

export function spareWhy(base: number, spare: number, tier: RoomTier, kind: SpareKind): string {
  if (spare <= 0) {
    if (kind === "included") return `Base ${base}. LED jumper extras are already in this count.`;
    return `Base ${base}. No spare added for this item.`;
  }
  if (tier === "small") return `Base ${base} + ${spare} spare (small room: 1 spare of each cable type).`;
  if (kind === "specialty") return `Base ${base} + ${spare} spare (heavy or specialty run).`;
  return `Base ${base} + ${spare} spare (20%, minimum 2, rounded up).`;
}
