import { readFile } from "fs/promises";
import path from "path";
import { UserFacingError } from "../errors";
import { store } from "../store";

const REDIS_KEY = "warehouse:rfid:stencil-seed";

type SeedFile = { byAssetId?: Record<string, string> };

function cleanMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const map: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(key)) continue;
    if (typeof item !== "string") continue;
    const text = item.trim();
    if (!text) continue;
    map[key] = text.slice(0, 200);
  }
  return map;
}

export async function fileStencilSeed(): Promise<Record<string, string>> {
  try {
    const raw = await readFile(path.join(process.cwd(), "data", "rfid-stencil-seed.json"), "utf8");
    const parsed = JSON.parse(raw) as SeedFile;
    return cleanMap(parsed.byAssetId);
  } catch {
    return {};
  }
}

export async function loadStencilSeed(): Promise<Record<string, string>> {
  const file = await fileStencilSeed();
  const raw = await store.get(REDIS_KEY);
  if (!raw) return file;
  try {
    return { ...file, ...cleanMap(JSON.parse(raw)) };
  } catch {
    return file;
  }
}

export async function saveStencilOverlay(incoming: unknown, replace: boolean): Promise<Record<string, string>> {
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) {
    throw new UserFacingError("Send byAssetId as an object of asset id to stencil text.");
  }
  const next = cleanMap(incoming);
  if (Object.keys(next).length > 500) throw new UserFacingError("That stencil list is too long.");
  let stored: Record<string, string> = {};
  if (!replace) {
    const raw = await store.get(REDIS_KEY);
    if (raw) {
      try {
        stored = cleanMap(JSON.parse(raw));
      } catch {
        stored = {};
      }
    }
  }
  const rawIncoming = incoming as Record<string, unknown>;
  for (const [key, item] of Object.entries(rawIncoming)) {
    if (typeof item === "string" && !item.trim() && /^[A-Za-z0-9_-]{1,80}$/.test(key)) delete stored[key];
  }
  const merged = { ...stored, ...next };
  await store.set(REDIS_KEY, JSON.stringify(merged));
  return loadStencilSeed();
}
