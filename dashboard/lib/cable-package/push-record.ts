import { store } from "../store";

export const CABLE_PUSH_LOCK_TTL_SECONDS = 180;

export type CablePushLineRecord = {
  key: string;
  lineId: string;
  productId: number;
  quantity: number;
  name: string;
};

export type CablePushRecord = {
  orderId: string;
  roomId: string;
  idempotencyKey: string;
  groupId: string;
  lines: Record<string, CablePushLineRecord>;
  addedThisRun: string[];
  status: "idle" | "in_progress" | "complete" | "partial" | "rolled_back";
  updatedAt: string;
};

export type CablePushStore = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  setNx(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  del(key: string): Promise<void>;
};

export function cablePushIdempotencyKey(orderId: string, roomId: string): string {
  return `${orderId}:${roomId}`;
}

export function cableLineKey(orderId: string, roomId: string, lineId: string): string {
  return `fdc-cable:${orderId}:${roomId}:${lineId}`;
}

export function cablePushRecordKey(orderId: string, roomId: string): string {
  return `cables:push:v1:${orderId}:${roomId}`;
}

export function cablePushLockKey(orderId: string, roomId: string): string {
  return `cables:push:lock:v1:${orderId}:${roomId}`;
}

export function emptyPushRecord(orderId: string, roomId: string): CablePushRecord {
  return {
    orderId,
    roomId,
    idempotencyKey: cablePushIdempotencyKey(orderId, roomId),
    groupId: "",
    lines: {},
    addedThisRun: [],
    status: "idle",
    updatedAt: new Date().toISOString(),
  };
}

function parseRecord(raw: string | null, orderId: string, roomId: string): CablePushRecord {
  if (!raw) return emptyPushRecord(orderId, roomId);
  try {
    const parsed = JSON.parse(raw) as CablePushRecord;
    if (!parsed || parsed.orderId !== orderId || parsed.roomId !== roomId || typeof parsed.lines !== "object" || !parsed.lines) {
      return emptyPushRecord(orderId, roomId);
    }
    return {
      ...emptyPushRecord(orderId, roomId),
      ...parsed,
      lines: parsed.lines,
      addedThisRun: Array.isArray(parsed.addedThisRun) ? parsed.addedThisRun : [],
    };
  } catch {
    return emptyPushRecord(orderId, roomId);
  }
}

export async function readPushRecord(
  orderId: string,
  roomId: string,
  records: CablePushStore = store,
): Promise<CablePushRecord> {
  return parseRecord(await records.get(cablePushRecordKey(orderId, roomId)), orderId, roomId);
}

export async function writePushRecord(record: CablePushRecord, records: CablePushStore = store): Promise<void> {
  record.updatedAt = new Date().toISOString();
  await records.set(cablePushRecordKey(record.orderId, record.roomId), JSON.stringify(record));
}

export async function acquirePushLock(
  orderId: string,
  roomId: string,
  token: string,
  records: CablePushStore = store,
): Promise<boolean> {
  return records.setNx(cablePushLockKey(orderId, roomId), token, CABLE_PUSH_LOCK_TTL_SECONDS);
}

export async function releasePushLock(
  orderId: string,
  roomId: string,
  token: string,
  records: CablePushStore = store,
): Promise<void> {
  const key = cablePushLockKey(orderId, roomId);
  const current = await records.get(key);
  if (current === token) await records.del(key);
}
