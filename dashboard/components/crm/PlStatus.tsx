import type { ProjectPlStatus } from "../../lib/crm/pl";

const CLASS_NAME: Record<ProjectPlStatus, string> = {
  Estimate: "badge badge-snooze",
  "In progress": "badge badge-due",
  Final: "badge badge-track",
};

export default function PlStatus({ status }: { status: ProjectPlStatus }) {
  return <span className={CLASS_NAME[status]}>{status}</span>;
}
