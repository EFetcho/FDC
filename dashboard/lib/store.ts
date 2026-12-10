import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { Redis } from "@upstash/redis";
import { redisEnv } from "./config";
import { UserFacingError } from "./errors";

type Memory = {
  kv: Record<string, { value: string; exp?: number }>;
  sets: Record<string, string[]>;
  lists: Record<string, string[]>;
};

/** One compare-and-swap plus the index, audit, and alias writes that belong with it. */
export type SwapInput = {
  key: string;
  /** 0 means the key must be absent. Any other number must match the stored JSON `version`. */
  expectedVersion: number;
  value: string;
  indexKey?: string;
  indexMember?: string;
  auditKey?: string;
  auditEntry?: string;
  /** Set only when the key is empty or already equal to this value. A different value rejects the whole swap. */
  aliasKey?: string;
  aliasValue?: string;
};

export type SwapResult = { ok: true } | { ok: false; reason: "conflict" | "occupied" };

const AUDIT_KEEP = 200;

const SWAP_SCRIPT = `
local expected = tonumber(ARGV[1])
local raw = redis.call('GET', KEYS[1])
local missing = (raw == false or raw == nil or raw == '')
if ARGV[7] == '1' then
  local mapped = redis.call('GET', KEYS[4])
  if mapped ~= false and mapped ~= nil and mapped ~= '' and mapped ~= ARGV[8] then
    return 'occupied'
  end
end
if expected == 0 then
  if not missing then
    return 'conflict'
  end
else
  if missing then
    return 'conflict'
  end
  local ok, decoded = pcall(cjson.decode, raw)
  if not ok or type(decoded) ~= 'table' or tonumber(decoded.version) ~= expected then
    return 'conflict'
  end
end
redis.call('SET', KEYS[1], ARGV[2])
if ARGV[3] == '1' then
  redis.call('SADD', KEYS[2], ARGV[4])
end
if ARGV[5] == '1' then
  redis.call('RPUSH', KEYS[3], ARGV[6])
  redis.call('LTRIM', KEYS[3], -${AUDIT_KEEP}, -1)
end
if ARGV[7] == '1' then
  redis.call('SET', KEYS[4], ARGV[8])
end
return 'ok'
`;

const memoryGlobal = globalThis as unknown as { __fdcMem?: Memory; __fdcRedis?: Redis };

function diskPath(): string {
  return path.join(process.cwd(), ".data", "store.json");
}

async function loadDisk(): Promise<Memory> {
  try {
    const raw = await readFile(diskPath(), "utf8");
    const parsed = JSON.parse(raw) as Memory;
    return { kv: parsed.kv ?? {}, sets: parsed.sets ?? {}, lists: parsed.lists ?? {} };
  } catch {
    return { kv: {}, sets: {}, lists: {} };
  }
}

let writeTail: Promise<void> = Promise.resolve();

function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const run = writeTail.then(work, work);
  writeTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function listBucket(mem: Memory): Record<string, string[]> {
  if (!mem.lists) mem.lists = {};
  return mem.lists;
}

function storedVersion(raw: string | null): number | null {
  if (raw == null) return null;
  try {
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === "number" && Number.isFinite(parsed.version) ? parsed.version : null;
  } catch {
    return null;
  }
}

function applyMemorySwap(mem: Memory, input: SwapInput): SwapResult {
  if (input.aliasKey && input.aliasValue) {
    const mapped = alive(mem.kv[input.aliasKey]);
    if (mapped && mapped !== input.aliasValue) return { ok: false, reason: "occupied" };
  }
  const current = alive(mem.kv[input.key]);
  if (input.expectedVersion === 0) {
    if (current != null) return { ok: false, reason: "conflict" };
  } else if (storedVersion(current) !== input.expectedVersion) {
    return { ok: false, reason: "conflict" };
  }
  mem.kv[input.key] = { value: input.value };
  if (input.indexKey && input.indexMember) {
    const set = new Set(mem.sets[input.indexKey] ?? []);
    set.add(input.indexMember);
    mem.sets[input.indexKey] = [...set];
  }
  if (input.auditKey && input.auditEntry) {
    const lists = listBucket(mem);
    const next = [...(lists[input.auditKey] ?? []), input.auditEntry];
    lists[input.auditKey] = next.length > AUDIT_KEEP ? next.slice(-AUDIT_KEEP) : next;
  }
  if (input.aliasKey && input.aliasValue) {
    mem.kv[input.aliasKey] = { value: input.aliasValue };
  }
  return { ok: true };
}

function swapKeys(input: SwapInput): string[] {
  return [input.key, input.indexKey || input.key, input.auditKey || input.key, input.aliasKey || input.key];
}

function swapArgs(input: SwapInput): string[] {
  return [
    String(input.expectedVersion),
    input.value,
    input.indexKey && input.indexMember ? "1" : "0",
    input.indexMember ?? "",
    input.auditKey && input.auditEntry ? "1" : "0",
    input.auditEntry ?? "",
    input.aliasKey && input.aliasValue ? "1" : "0",
    input.aliasValue ?? "",
  ];
}

function swapStatus(value: unknown): SwapResult {
  if (value === "ok") return { ok: true };
  if (value === "conflict" || value === "occupied") return { ok: false, reason: value };
  throw new UserFacingError("The task list could not be saved.", 500);
}

let diskQueue: Promise<void> = Promise.resolve();

function saveDisk(mem: Memory): void {
  diskQueue = diskQueue
    .then(async () => {
      await mkdir(path.dirname(diskPath()), { recursive: true });
      await writeFile(diskPath(), JSON.stringify(mem), "utf8");
    })
    .catch(() => {
      // Vercel’s filesystem is not a database. Production uses Redis.
    });
}

async function memory(): Promise<Memory> {
  if (!memoryGlobal.__fdcMem) memoryGlobal.__fdcMem = await loadDisk();
  return memoryGlobal.__fdcMem;
}

function redis(): Redis | null {
  const env = redisEnv();
  if (!env) return null;
  if (!memoryGlobal.__fdcRedis) {
    memoryGlobal.__fdcRedis = new Redis({ url: env.url, token: env.token });
  }
  return memoryGlobal.__fdcRedis;
}

function assertStoreAvailable(): void {
  if (redis() || process.env.NODE_ENV !== "production") return;
  throw new UserFacingError(
    "The data store is not connected. In Vercel, add the Upstash Redis integration, then redeploy.",
    500,
  );
}

function alive(entry: { value: string; exp?: number } | undefined): string | null {
  if (!entry) return null;
  if (entry.exp && entry.exp < Date.now()) return null;
  return entry.value;
}

export const store = {
  async get(key: string): Promise<string | null> {
    assertStoreAvailable();
    const client = redis();
    if (client) {
      const value = await client.get<string>(key);
      if (value == null) return null;
      return typeof value === "string" ? value : JSON.stringify(value);
    }
    const mem = await memory();
    return alive(mem.kv[key]);
  },

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    assertStoreAvailable();
    const client = redis();
    if (client) {
      if (ttlSeconds) await client.set(key, value, { ex: ttlSeconds });
      else await client.set(key, value);
      return;
    }
    const mem = await memory();
    mem.kv[key] = { value, exp: ttlSeconds ? Date.now() + ttlSeconds * 1000 : undefined };
    saveDisk(mem);
  },

  async del(key: string): Promise<void> {
    assertStoreAvailable();
    const client = redis();
    if (client) {
      await client.del(key);
      return;
    }
    const mem = await memory();
    delete mem.kv[key];
    saveDisk(mem);
  },

  async sadd(key: string, member: string): Promise<void> {
    assertStoreAvailable();
    const client = redis();
    if (client) {
      await client.sadd(key, member);
      return;
    }
    const mem = await memory();
    const set = new Set(mem.sets[key] ?? []);
    set.add(member);
    mem.sets[key] = [...set];
    saveDisk(mem);
  },

  async srem(key: string, member: string): Promise<void> {
    assertStoreAvailable();
    const client = redis();
    if (client) {
      await client.srem(key, member);
      return;
    }
    const mem = await memory();
    mem.sets[key] = (mem.sets[key] ?? []).filter((item) => item !== member);
    saveDisk(mem);
  },

  async smembers(key: string): Promise<string[]> {
    assertStoreAvailable();
    const client = redis();
    if (client) {
      const members = await client.smembers(key);
      return members.map((member) => String(member));
    }
    const mem = await memory();
    return [...(mem.sets[key] ?? [])];
  },

  /**
   * Replace a JSON record only when its version still matches.
   * The index add, audit append, and alias set happen in the same step, or not at all.
   */
  async swap(input: SwapInput): Promise<SwapResult> {
    assertStoreAvailable();
    const client = redis();
    if (client) {
      const value = await client.eval<string[], string>(SWAP_SCRIPT, swapKeys(input), swapArgs(input));
      return swapStatus(value);
    }
    return exclusive(async () => {
      const mem = await memory();
      const result = applyMemorySwap(mem, input);
      if (result.ok) saveDisk(mem);
      return result;
    });
  },

  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    assertStoreAvailable();
    const client = redis();
    if (client) {
      const values = await client.lrange<unknown>(key, start, stop);
      return values.map((item) => (typeof item === "string" ? item : JSON.stringify(item)));
    }
    const mem = await memory();
    const list = mem.lists?.[key] ?? [];
    const from = start < 0 ? Math.max(list.length + start, 0) : start;
    const to = stop < 0 ? list.length + stop : stop;
    if (to < from) return [];
    return list.slice(from, to + 1);
  },

  async incr(key: string, ttlSeconds: number): Promise<number> {
    assertStoreAvailable();
    const client = redis();
    if (client) {
      const count = await client.incr(key);
      await client.expire(key, ttlSeconds);
      return count;
    }
    const mem = await memory();
    const current = Number(alive(mem.kv[key]) ?? "0");
    const next = current + 1;
    mem.kv[key] = { value: String(next), exp: Date.now() + ttlSeconds * 1000 };
    saveDisk(mem);
    return next;
  },
};
