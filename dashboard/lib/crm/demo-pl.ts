import clyde from "../../fixtures/crm-pl-demo-clyde.json";
import embassy from "../../fixtures/crm-pl-demo-embassy.json";
import parkview from "../../fixtures/crm-pl-event.json";

const DEMO_EVENTS: Record<string, unknown> = {
  "1021467": parkview,
  "1022001": embassy,
  "1021880": clyde,
};

export function demoProjectPlEvent(eventId: string): unknown | null {
  return DEMO_EVENTS[eventId] ?? null;
}

export function demoProjectPlEventIds(): string[] {
  return Object.keys(DEMO_EVENTS);
}
