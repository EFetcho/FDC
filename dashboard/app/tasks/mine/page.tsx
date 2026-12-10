import CrmFrame from "../../../components/crm/CrmFrame";
import NativeTasks from "../../../components/tasks/NativeTasks";
import { currentSession } from "../../../lib/cookies";
import { loadNativeBoard } from "../../../lib/tasks/native";
import { requireNativeTasksPage } from "../../../lib/tasks/native-guard";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "My tasks · FDC Event Technology",
  description: "Tasks for FDC Event Technology",
  robots: { index: false, follow: false },
};

const HEADING = {
  eyebrow: "Operations",
  title: "My tasks",
  sub: "Overdue, today, and upcoming. Saved in the dashboard.",
};

export default async function MyTasksPage() {
  const viewer = await requireNativeTasksPage();
  const ops = await currentSession();
  const board = await loadNativeBoard(viewer, viewer.today);
  const signOutOps = Boolean(ops?.stage === "full" && ops.email.toLowerCase() === viewer.email);
  return (
    <CrmFrame
      session={{ email: viewer.email, name: viewer.name, role: viewer.role, demo: viewer.demo, exp: 0 }}
      current="mine"
      heading={HEADING}
      signOutNext="/tasks"
      signOutOps={signOutOps}
    >
      <NativeTasks initial={board} />
    </CrmFrame>
  );
}
