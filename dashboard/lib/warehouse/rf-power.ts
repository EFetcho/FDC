/**
 * TC22R RFID power, tuned on the device.
 * DataWedge SET_CONFIG takes rfid_antenna_transmit_power as a string integer.
 * The DataWedge sample uses dBm ("30" for the old 5–30 range; DataWedge 15.0.68 documents −10 to 25 dBm).
 * Zebra's separate RFID SDK uses tenths of a dBm. This app sends the dBm integer, matching the DataWedge sample.
 * If a handheld treats 24 as 2.4 dBm, multiply these three numbers by 10.
 */
export const RF_POWER = {
  profile: "FDC Warehouse",
  levels: [
    { id: "low", label: "Low", dbm: 10 },
    { id: "medium", label: "Medium", dbm: 18 },
    { id: "high", label: "High", dbm: 24 },
  ],
} as const;

export type RfLevelId = (typeof RF_POWER.levels)[number]["id"];

export const RF_STORAGE_KEY = "fdc.warehouse.rfPower";

export function rfLevel(id: string): (typeof RF_POWER.levels)[number] | undefined {
  return RF_POWER.levels.find((level) => level.id === id);
}

export function powerIntent(levelId: RfLevelId, profile: string = RF_POWER.profile) {
  const level = rfLevel(levelId);
  if (!level) throw new Error("Unknown RF level.");
  return {
    action: "com.symbol.datawedge.api.ACTION",
    intentType: "broadcast",
    data: {
      "com.symbol.datawedge.api.SET_CONFIG": {
        PROFILE_NAME: profile,
        CONFIG_MODE: "UPDATE",
        PLUGIN_CONFIG: [
          {
            PLUGIN_NAME: "RFID",
            RESET_CONFIG: "false",
            PARAM_LIST: {
              rfid_antenna_transmit_power: String(level.dbm),
            },
          },
        ],
      },
      SEND_RESULT: "LAST_RESULT",
      COMMAND_IDENTIFIER: `fdc-rf-power-${level.id}`,
    },
  };
}

function walk(value: unknown, found: Record<string, string>, depth: number): void {
  if (!value || typeof value !== "object" || depth > 4) return;
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === "string" && item.trim()) found[key] = item.trim();
    else if (item && typeof item === "object") walk(item, found, depth + 1);
  }
}

/** DataWedge RESULT_ACTION payload, wherever EB nests the extras. */
export function parseDwResult(payload: unknown): { ok: boolean; command: string } | null {
  const found: Record<string, string> = {};
  walk(payload, found, 0);
  const command = found.COMMAND_IDENTIFIER || "";
  if (!command.startsWith("fdc-rf-power")) return null;
  const result = (found.RESULT || "").toUpperCase();
  if (!result) return null;
  return { ok: result === "SUCCESS", command };
}
