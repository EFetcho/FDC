import type { FollowUpStatus } from "../../lib/crm/types";

const CLASS_NAME: Record<FollowUpStatus, string> = {
  Overdue: "badge badge-overdue",
  "Due Today": "badge badge-due",
  "On Track": "badge badge-track",
  "Snoozed / Future": "badge badge-snooze",
  Inactive: "badge badge-idle",
};

export default function Badge({ status }: { status: FollowUpStatus }) {
  return <span className={CLASS_NAME[status]}>{status}</span>;
}
