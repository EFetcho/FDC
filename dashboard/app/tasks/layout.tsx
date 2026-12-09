import "../crm/crm.css";
import "./tasks.css";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Tasks · FDC Event Technology",
  description: "Slack Inbox tasks for FDC Event Technology",
  robots: { index: false, follow: false },
};

export default function TasksLayout({ children }: { children: React.ReactNode }) {
  return children;
}
