export type LedCableMath = {
  panels: number;
  runs: number;
  mainData: number;
  mainPower: number;
  shortDataBase: number;
  shortPowerBase: number;
  shortDataExtra: number;
  shortPowerExtra: number;
  shortData: number;
  shortPower: number;
};

/**
 * 500×500 mm walls run in groups of 12.
 * Full run: 1 main + 11 short jumpers. Partial run: 1 main + (panels - 1) shorts.
 * Locked spare: 2 extra short data and 2 extra short power jumpers per run.
 */
export function ledCableMath(panels: number): LedCableMath | null {
  if (!Number.isFinite(panels) || panels <= 0) return null;
  const count = Math.floor(panels);
  const runs = Math.ceil(count / 12);
  const shortBase = count - runs;
  const extra = runs * 2;
  return {
    panels: count,
    runs,
    mainData: runs,
    mainPower: runs,
    shortDataBase: shortBase,
    shortPowerBase: shortBase,
    shortDataExtra: extra,
    shortPowerExtra: extra,
    shortData: shortBase + extra,
    shortPower: shortBase + extra,
  };
}
