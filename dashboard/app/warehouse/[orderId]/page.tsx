import Link from "next/link";
import { notFound } from "next/navigation";
import RfPower from "../../../components/warehouse/RfPower";
import StartJob from "../../../components/warehouse/StartJob";
import WarehouseChrome from "../../../components/warehouse/WarehouseChrome";
import { RF_POWER } from "../../../lib/warehouse/rf-power";
import type { JobStart } from "../../../lib/warehouse/starts";
import { dateKey, formatWhen } from "../../../lib/time";
import { warehouseMenu } from "../../../lib/warehouse/access";
import { requireWarehousePage } from "../../../lib/warehouse/guard";
import { loadJob } from "../../../lib/warehouse/jobs";
import { lassoConfigured } from "../../../lib/warehouse/lasso";
import { includeStatus, statusLabel, whenLabel } from "../../../lib/warehouse/orders";

export const dynamic = "force-dynamic";

function started(start: JobStart | undefined, kind: string): string | null {
  if (!start) return null;
  return `${kind} started by ${start.name} · ${formatWhen(new Date(start.at))}`;
}

export default async function WarehouseJobPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ kind?: string }>;
}) {
  const viewer = await requireWarehousePage();
  const menu = warehouseMenu(viewer);
  const { orderId } = await params;
  const query = await searchParams;
  const job = await loadJob(orderId);
  if (!job) notFound();
  if (!menu.quotes && !includeStatus(job.order.statusId, false)) notFound();
  const today = dateKey(new Date());
  const from = query.kind === "return" ? "Returns" : "Pulls";

  return (
    <WarehouseChrome
      name={viewer.name}
      role={viewer.role}
      demo={viewer.demo}
      sample={!lassoConfigured()}
      showOps={menu.showOps}
      showFinance={menu.showFinance}
      showTasks={menu.showTasks}
      accountTitle={menu.accountTitle}
      signOutOps={menu.signOutOps}
      title={job.order.eventName || job.order.name}
    >
      <p className="wh-lead">
        <Link href="/warehouse">Jobs</Link>
        {" · "}
        {from}
      </p>
      <RfPower compact profile={process.env.DATAWEDGE_PROFILE?.trim() || RF_POWER.profile} />
      <section className="wh-asset">
        <span className="wh-status">{statusLabel(job.order.statusId)}</span>
        <h2>{job.order.eventName || job.order.name}</h2>
        {job.order.eventName && job.order.eventName !== job.order.name ? <p>{job.order.name}</p> : null}
        <p>{job.order.client}</p>
        <p>Prep {job.order.prepStart ? whenLabel(job.order.prepStart, today) : "not set"}</p>
        <p>Leaves {job.order.leavesAt ? whenLabel(job.order.leavesAt, today) : "not set"}</p>
        <p>Return {job.order.returnAt ? whenLabel(job.order.returnAt, today) : "not set"}</p>
      </section>
      <StartJob
        orderId={job.order.id}
        pullLabel={started(job.starts.pull, "Pull")}
        returnLabel={started(job.starts.return, "Return")}
      />
      <div className="wh-lines">
        {job.groups.length === 0 ? <p className="empty">No line items on this order.</p> : null}
        {job.groups.map((group) => (
          <section key={group.id}>
            <h2>{group.name}</h2>
            {group.lines.map((line, index) => (
              <div className="wh-line" key={`${group.id}-${index}`}>
                <span>{line.product}</span>
                <b>{line.quantity}</b>
              </div>
            ))}
          </section>
        ))}
      </div>
      <section className="wh-placeholder" aria-label="Scan screen placeholder">
        <p className="wh-kicker">Placeholder</p>
        <h2>Scan screen</h2>
        <p>Scanning gear onto this pull or return comes in a later update. This block is reserved for that screen. RFID tag conversion is on the job list, not here.</p>
      </section>
    </WarehouseChrome>
  );
}
