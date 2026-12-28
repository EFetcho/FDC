import type { GearLine, ParsedRoom, RawGroup, RoomDimensions, SourceGroup } from "./types";

const DISCIPLINE = /\b(audio|video|scenic|lighting|staging|equipment|recorder|misc|cable package)\b/gi;

export function parseDimensions(text: string): RoomDimensions {
  const match = text.match(/(\d+(?:\.\d+)?)\s*'?\s*[x×]\s*(\d+(?:\.\d+)?)\s*'?\s*[x×]\s*(\d+(?:\.\d+)?)/i);
  if (!match) return { lengthFt: null, widthFt: null, heightFt: null, raw: null };
  return {
    lengthFt: Number(match[1]),
    widthFt: Number(match[2]),
    heightFt: Number(match[3]),
    raw: match[0],
  };
}

export function parseCopies(name: string): number {
  const match = name.match(/(?:^|[\s(])(?:x|×)\s*(\d+)\b/i) || name.match(/\b(\d+)\s*(?:rooms|identical)\b/i);
  if (!match) return 1;
  const count = Number(match[1]);
  if (!Number.isFinite(count) || count < 1 || count > 40) return 1;
  return count;
}

function stripNoise(name: string): string {
  return name
    .replace(/\([^)]*\)/g, " ")
    .replace(DISCIPLINE, " ")
    .replace(/(?:^|[\s])(?:x|×)\s*\d+\b/gi, " ")
    .replace(/[^a-z0-9]+/gi, " ")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function isDisciplineOnly(name: string): boolean {
  const key = stripNoise(name);
  return key === "" || key === "general session" || key === "gs";
}

function slug(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return cleaned || "room";
}

function displayName(groups: SourceGroup[], key: string): string {
  if (key === "general-session" || key === "general session") return "General Session";
  const named = groups.find((group) => !isDisciplineOnly(group.name));
  const source = named?.name ?? groups[0]?.name ?? key;
  return source
    .replace(/\([^)]*\d+(?:\.\d+)?\s*'?\s*[x×][^)]*\)/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+-\s*$/g, "")
    .trim() || "Room";
}

function firstDimensions(groups: SourceGroup[]): RoomDimensions {
  for (const group of groups) {
    if (group.dimensions.lengthFt) return group.dimensions;
  }
  return { lengthFt: null, widthFt: null, heightFt: null, raw: null };
}

/**
 * One pull-sheet room per physical space.
 * General Session Audio / Video / Scenic / Lighting groups combine.
 * Identical breakouts titled "Breakout Rooms x5" stay one room with copies = 5.
 */
export function groupRooms(groups: RawGroup[]): ParsedRoom[] {
  const prepared = groups.map((group) => ({
    group,
    key: isDisciplineOnly(group.name) ? "general-session" : stripNoise(group.name),
    dimensions: parseDimensions(group.name),
    copies: parseCopies(group.name),
  }));

  const hasGeneral = prepared.some((row) => row.key === "general-session" || row.key.includes("general session"));
  const buckets = new Map<string, typeof prepared>();
  for (const row of prepared) {
    let key = row.key || "general-session";
    if (hasGeneral && (key === "cable package" || key === "misc" || key === "recorder" || key === "general session")) {
      key = "general-session";
    }
    const list = buckets.get(key) ?? [];
    list.push(row);
    buckets.set(key, list);
  }

  const rooms: ParsedRoom[] = [];
  const used = new Set<string>();
  for (const [key, rows] of buckets) {
    const sourceGroups: SourceGroup[] = rows.map((row) => ({
      id: row.group.id,
      name: row.group.name,
      dimensions: row.dimensions,
    }));
    const gear: GearLine[] = [];
    const flowed: GearLine[] = [];
    for (const row of rows) {
      for (const line of row.group.lines) {
        if (line.quoteOnly) flowed.push(line);
        else gear.push(line);
      }
    }
    let id = slug(key);
    let n = 2;
    while (used.has(id)) {
      id = `${slug(key)}-${n}`;
      n += 1;
    }
    used.add(id);
    const copies = Math.max(1, ...rows.map((row) => row.copies));
    rooms.push({
      id,
      name: displayName(sourceGroups, key),
      copies,
      dimensions: firstDimensions(sourceGroups),
      groups: sourceGroups,
      gear,
      flowed,
    });
  }

  rooms.sort((a, b) => a.name.localeCompare(b.name));
  return rooms;
}

export function gearCount(gear: GearLine[], match: (name: string) => boolean): number {
  let total = 0;
  for (const line of gear) {
    if (match(line.name)) total += line.quantity;
  }
  return total;
}
