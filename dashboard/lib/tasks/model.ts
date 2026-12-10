export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const STATUSES = ["todo", "in_progress", "waiting", "done"] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<Status, string> = {
  todo: "To do",
  in_progress: "In progress",
  waiting: "Waiting",
  done: "Done",
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};

export type TaskLinks = {
  lassoEventId: string | null;
  crmDealId: string | null;
};

export type NativeTask = {
  id: string;
  title: string;
  notes: string;
  assignee: string | null;
  createdBy: string;
  dueDate: string | null;
  priority: Priority;
  status: Status;
  list: string;
  links: TaskLinks;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  slackRecordId: string | null;
  version: number;
};

export type TaskListRecord = {
  name: string;
  members: string[];
  updatedAt: string;
  version: number;
};

export type TaskChange = {
  field: string;
  from: string | null;
  to: string | null;
};

export type TaskAuditAction = "create" | "update" | "complete" | "reopen" | "import";

export type TaskAuditEntry = {
  at: string;
  actor: string;
  action: TaskAuditAction;
  changes: TaskChange[];
};

export type DueBucket = "overdue" | "today" | "upcoming" | "none";

export const DUE_BUCKETS: readonly { id: DueBucket; label: string }[] = [
  { id: "overdue", label: "Overdue" },
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "none", label: "No date" },
];

export type TaskViewer = {
  email: string;
  owner: boolean;
};

export function normalizeListName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export function dueBucket(task: Pick<NativeTask, "dueDate" | "status">, today: string): DueBucket | "done" {
  if (task.status === "done") return "done";
  if (!task.dueDate) return "none";
  if (task.dueDate < today) return "overdue";
  if (task.dueDate === today) return "today";
  return "upcoming";
}

export function compareByDue(a: NativeTask, b: NativeTask): number {
  const due = (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99");
  if (due !== 0) return due;
  return a.title.localeCompare(b.title, "en") || a.id.localeCompare(b.id);
}

export function assignedTo(task: Pick<NativeTask, "assignee">, emails: readonly string[]): boolean {
  if (!task.assignee) return false;
  const mine = new Set(emails.map((email) => email.trim().toLowerCase()));
  return mine.has(task.assignee);
}

export function canSeeTask(
  task: Pick<NativeTask, "assignee" | "list">,
  viewer: TaskViewer,
  lists: readonly { name: string; members: readonly string[] }[],
): boolean {
  if (viewer.owner) return true;
  const email = viewer.email.trim().toLowerCase();
  if (!email) return false;
  if (task.assignee === email) return true;
  const key = normalizeListName(task.list);
  return lists.some(
    (list) => normalizeListName(list.name) === key && list.members.some((member) => member.trim().toLowerCase() === email),
  );
}
