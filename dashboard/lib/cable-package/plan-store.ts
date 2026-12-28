import { store } from "../store";
import type { RoomPlan, ShowPlan } from "./types";

function planKey(orderId: string): string {
  return `cables:plan:v1:${orderId}`;
}

function emptyPlan(orderId: string): ShowPlan {
  return { orderId, rooms: {}, pushedLineIds: {}, updatedAt: new Date().toISOString() };
}

export async function readShowPlan(orderId: string): Promise<ShowPlan> {
  const raw = await store.get(planKey(orderId));
  if (!raw) return emptyPlan(orderId);
  try {
    const parsed = JSON.parse(raw) as ShowPlan;
    if (!parsed || parsed.orderId !== orderId || typeof parsed.rooms !== "object" || !parsed.rooms) return emptyPlan(orderId);
    return {
      orderId,
      rooms: parsed.rooms,
      pushedLineIds: parsed.pushedLineIds ?? {},
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return emptyPlan(orderId);
  }
}

export async function saveRoomPlan(orderId: string, roomId: string, plan: RoomPlan): Promise<ShowPlan> {
  const current = await readShowPlan(orderId);
  current.rooms[roomId] = plan;
  current.updatedAt = new Date().toISOString();
  await store.set(planKey(orderId), JSON.stringify(current));
  return current;
}

export async function rememberPushedLines(orderId: string, roomId: string, lineIds: string[]): Promise<void> {
  const current = await readShowPlan(orderId);
  current.pushedLineIds[roomId] = lineIds;
  current.updatedAt = new Date().toISOString();
  await store.set(planKey(orderId), JSON.stringify(current));
}
