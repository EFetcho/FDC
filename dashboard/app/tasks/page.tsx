import CrmFrame from "../../components/crm/CrmFrame";
import TasksBoard from "../../components/tasks/TasksBoard";
import { hasPermission, TASKS_NATIVE } from "../../lib/permissions";
import { requireTasksPage } from "../../lib/tasks/guard";
import { loadBoard } from "../../lib/tasks/slack";

export const dynamic = "force-dynamic";

const HEADING = {
  eyebrow: "Operations",
  title: "Tasks",
  sub: "Slack Inbox. Overdue, today, this week, and later.",
};

export default async function TasksPage() {
  const { session, today } = await requireTasksPage();
  const board = await loadBoard(today);
  return (
    <CrmFrame session={session} current="tasks" heading={HEADING} demoNote="Sample tasks. Slack is not connected while DEMO_MODE is on." signOutNext="/tasks">
      {hasPermission({ email: session.email, role: session.role }, TASKS_NATIVE) ? (
        <p className="note">
          Your dashboard task list is on. <a href="/tasks/mine">Open my tasks</a>. This page still uses the Slack Inbox.
        </p>
      ) : null}
      <TasksBoard initial={board} />
    </CrmFrame>
  );
}
