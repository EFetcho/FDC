import catalogFile from "../../data/cable-skus.json";

export type CatalogItem = {
  id: number;
  name: string;
  hideFromSearch: boolean;
};

type SkuRow = {
  id?: number;
  product_name?: string;
  hide_from_search?: boolean;
  kit_components?: RelationRow[];
  associated_items?: RelationRow[];
};

type RelationRow = {
  product_id?: number;
  product_name?: string;
  hide_from_search?: boolean;
};

const rows = (catalogFile as { skus?: SkuRow[] }).skus ?? [];

function buildCatalog(): Map<number, CatalogItem> {
  const map = new Map<number, CatalogItem>();
  const remember = (id: number | undefined, name: string | undefined, hidden: boolean | undefined) => {
    if (!id || !name || map.has(id)) return;
    map.set(id, { id, name, hideFromSearch: Boolean(hidden) });
  };
  for (const sku of rows) {
    remember(sku.id, sku.product_name, sku.hide_from_search);
    for (const rel of [...(sku.kit_components ?? []), ...(sku.associated_items ?? [])]) {
      remember(rel.product_id, rel.product_name, rel.hide_from_search);
    }
  }
  return map;
}

const CATALOG = buildCatalog();
const BY_NAME = new Map<string, CatalogItem>();
for (const item of CATALOG.values()) {
  const key = item.name.trim().toLowerCase();
  if (!BY_NAME.has(key)) BY_NAME.set(key, item);
}

export function catalogSize(): number {
  return CATALOG.size;
}

export function catalogItem(id: number): CatalogItem | null {
  return CATALOG.get(id) ?? null;
}

/** Exact Lasso product name. Returns null when the snapshot has no such product. */
export function skuByName(name: string): CatalogItem | null {
  return BY_NAME.get(name.trim().toLowerCase()) ?? null;
}

export function catalogChoices(): CatalogItem[] {
  return [...CATALOG.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function requireSku(name: string): CatalogItem {
  const item = skuByName(name);
  if (!item) throw new Error(`Cable catalog is missing "${name}".`);
  return item;
}

type LengthOption = { feet: number; name: string };

function pickLength(options: LengthOption[], needed: number): CatalogItem {
  const sorted = [...options].sort((a, b) => a.feet - b.feet);
  const fit = sorted.find((option) => option.feet >= needed) ?? sorted[sorted.length - 1];
  return requireSku(fit.name);
}

export const XLR_LENGTHS: LengthOption[] = [
  { feet: 10, name: "10' XLR Cable" },
  { feet: 25, name: "25' XLR Cable" },
  { feet: 50, name: "50' XLR Cable" },
  { feet: 100, name: "100' XLR Cable" },
];

export const NL4_LENGTHS: LengthOption[] = [
  { feet: 25, name: "25' NL4 Speaker Cable" },
  { feet: 50, name: "50' NL4 Speaker Cable" },
  { feet: 100, name: "100' NL4 Speaker Cable" },
];

export const HDMI_LENGTHS: LengthOption[] = [
  { feet: 15, name: "10'-15' HDMI Cable" },
  { feet: 25, name: "25' Optical HDMI Cable" },
  { feet: 50, name: "50' Optical HDMI Cable" },
  { feet: 75, name: "75' Optical HDMI Cable" },
  { feet: 100, name: "100' Optical HDMI Cable" },
  { feet: 150, name: "150' Optical HDMI Cable" },
  { feet: 200, name: "200' HDMI Optical Cable" },
];

export const SDI_LENGTHS: LengthOption[] = [
  { feet: 10, name: "10' SDI Cable" },
  { feet: 25, name: "25' SDI Cable" },
  { feet: 50, name: "50' SDI Cable" },
  { feet: 75, name: "75' SDI Cable" },
  { feet: 100, name: "100' SDI Cable" },
  { feet: 150, name: "150' SDI Cable" },
  { feet: 200, name: "200' 12G SDI Cable" },
];

export const ETHERNET_LENGTHS: LengthOption[] = [
  { feet: 10, name: "10' Ethernet Cable" },
  { feet: 25, name: "25' Ethernet Cable" },
  { feet: 50, name: "50' Ethernet Cable" },
  { feet: 100, name: "100' Ethernet Cable" },
  { feet: 150, name: "150' Ethercon Cable" },
  { feet: 200, name: "200' CAT6 Ethercon Reel Tourcat" },
];

export const DMX_LENGTHS: LengthOption[] = [
  { feet: 10, name: "10' DMX 5-Pin" },
  { feet: 25, name: "25' DMX 5-Pin" },
  { feet: 50, name: "50' DMX 5-Pin" },
  { feet: 100, name: "100' DMX 5-Pin" },
];

export const AC_LENGTHS: LengthOption[] = [
  { feet: 10, name: "10' AC Extension Cord" },
  { feet: 25, name: "25' AC Extension Cord" },
  { feet: 50, name: "50' AC Extension Cord" },
  { feet: 100, name: "100' AC Extension Cord" },
];

export const L21_LENGTHS: LengthOption[] = [
  { feet: 25, name: "L21-30 25'" },
  { feet: 50, name: "L21-30 50'" },
  { feet: 100, name: "L21-30 100'" },
];

export function xlrFor(feet: number): CatalogItem {
  return pickLength(XLR_LENGTHS, feet);
}

export function nl4For(feet: number): CatalogItem {
  return pickLength(NL4_LENGTHS, feet);
}

export function hdmiFor(feet: number): CatalogItem {
  return pickLength(HDMI_LENGTHS, feet);
}

export function sdiFor(feet: number): CatalogItem {
  return pickLength(SDI_LENGTHS, feet);
}

export function ethernetFor(feet: number): CatalogItem {
  return pickLength(ETHERNET_LENGTHS, feet);
}

export function dmxFor(feet: number): CatalogItem {
  return pickLength(DMX_LENGTHS, feet);
}

export function acFor(feet: number): CatalogItem {
  return pickLength(AC_LENGTHS, feet);
}

export function l21For(feet: number): CatalogItem {
  return pickLength(L21_LENGTHS, feet);
}

export const SHORT_XLR = "Short XLR Cable  <10'";
export const SHORT_HDMI = "Short HMDI Patch Cable";
export const SHORT_SDI = "Short SDI Cable    <10'";
export const SHORT_ETHERNET = "Short Ethernet Cable  <10'";
export const SNAKE_NAME = "12G SDI 5 Wire Snake - 175ft";
export const RAMP_NAME = "Cable Ramp - 5 Channel - Low Profile";
export const GAFF_NAME = "Pro Gaff Gaffers Tape";
export const PCDI_NAME = "PC Audio Wired DI Direct Box";
export const DANTE_SWITCH_NAME = "Network Switch DANTE POE++ 16 Port";
export const DMX_SPLITTER_NAME = "DMX Splitter";
export const MICRO_NAME = "Blackmagic Bidirectional Micro Cross Converter";
export const HDMI_TO_SDI_NAME = "Blackmagic HDMI to SDI micro coverter";
export const DISTRO_NAME = "Power Distro - Whirlwind";
export const STRIP_NAME = "Power Strip with USB Cube";
export const TRI_TAP_NAME = "Tri Cube Tap";
export const LED_DATA_MAIN = "Absen Data Main Cables (20m)";
export const LED_POWER_MAIN = "Absen Power Main Cables (10m)";
export const LED_DATA_SHORT = "Absen Data Jump (Short)";
export const LED_POWER_SHORT = "Absen Power Jumper Cable";
export const FIBER_REEL_NAME = "500' Tactical 4 Channel ST Fiber Reel - Quad";
export const FIBER_SET_NAME = "3g SDI ST Fiber Converter Set";
export const ETHERCON_BARREL = "Ethercon Barrel";
export const XLR_BARREL = "XLR (Female) Barrel";
