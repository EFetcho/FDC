import { UserFacingError } from "../errors";
import {
  PROJECT_PL_STATUSES,
  type ProjectPlIndex,
  type ProjectPlRecord,
  type ProjectPlStatus,
  type ProjectPlSummary,
} from "./pl";

export type ProjectPlStatusOverride = {
  status: ProjectPlStatus;
  updatedAt: string;
  updatedBy: string;
};

export type ProjectPlStatusOverrides = Record<string, ProjectPlStatusOverride>;

export const PL_STATUS_FILTERS = ["all", "open", "final"] as const;
export type ProjectPlStatusFilter = (typeof PL_STATUS_FILTERS)[number];

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function isProjectPlStatus(value: unknown): value is ProjectPlStatus {
  return value === "Estimate" || value === "In progress" || value === "Final";
}

export function isOpenProjectPlStatus(status: ProjectPlStatus): boolean {
  return status === "Estimate" || status === "In progress";
}

export function parseProjectPlStatus(value: unknown): ProjectPlStatus {
  if (!isProjectPlStatus(value)) {
    throw new UserFacingError(`status must be ${PROJECT_PL_STATUSES.join(", ")}.`);
  }
  return value;
}

export function parseStatusOverrides(input: unknown): ProjectPlStatusOverrides {
  if (input == null) return {};
  if (!isRecord(input)) throw new UserFacingError("P&L status overrides must be a JSON object.");
  const overrides: ProjectPlStatusOverrides = {};
  for (const [id, value] of Object.entries(input)) {
    if (!/^\d{1,12}$/.test(id) || !isRecord(value)) continue;
    if (!isProjectPlStatus(value.status)) continue;
    if (typeof value.updatedAt !== "string" || !value.updatedAt.trim() || Number.isNaN(Date.parse(value.updatedAt))) continue;
    if (typeof value.updatedBy !== "string" || !value.updatedBy.trim()) continue;
    overrides[id] = {
      status: value.status,
      updatedAt: value.updatedAt.trim(),
      updatedBy: value.updatedBy.trim().slice(0, 120),
    };
  }
  return overrides;
}

export function applyStatusOverride<T extends { lassoEventId: string; status: ProjectPlStatus }>(
  row: T,
  overrides: ProjectPlStatusOverrides,
): T {
  const override = overrides[row.lassoEventId];
  if (!override) return row;
  if (row.status === override.status) return row;
  return { ...row, status: override.status };
}

export function applyIndexStatusOverrides(index: ProjectPlIndex, overrides: ProjectPlStatusOverrides): ProjectPlIndex {
  return {
    ...index,
    events: index.events.map((event) => applyStatusOverride(event, overrides)),
  };
}

export function applyRecordStatusOverride(record: ProjectPlRecord, overrides: ProjectPlStatusOverrides): ProjectPlRecord {
  return applyStatusOverride(record, overrides);
}

export function withStatusOverride(
  overrides: ProjectPlStatusOverrides,
  lassoEventId: string,
  status: ProjectPlStatus,
  updatedBy: string,
  updatedAt = new Date().toISOString(),
): ProjectPlStatusOverrides {
  if (!/^\d{1,12}$/.test(lassoEventId)) throw new UserFacingError("Event id must be the numeric Lasso id.");
  return {
    ...overrides,
    [lassoEventId]: {
      status,
      updatedAt,
      updatedBy: updatedBy.trim().slice(0, 120) || "owner",
    },
  };
}

export function filterProjectPlEvents(events: ProjectPlSummary[], filter: ProjectPlStatusFilter): ProjectPlSummary[] {
  if (filter === "open") return events.filter((event) => isOpenProjectPlStatus(event.status));
  if (filter === "final") return events.filter((event) => event.status === "Final");
  return events;
}

export function nextCloseOutStatus(current: ProjectPlStatus, requested: ProjectPlStatus): ProjectPlStatus {
  if (requested === "Final") {
    if (!isOpenProjectPlStatus(current) && current !== "Final") {
      throw new UserFacingError("Only an Estimate or In progress project can be marked Final.");
    }
    return "Final";
  }
  if (requested === "In progress") return "In progress";
  throw new UserFacingError("Close-out can mark a project Final or reopen it to In progress.");
}
