import Link from "next/link";
import { notFound } from "next/navigation";
import RfPower from "../../../components/warehouse/RfPower";
import StartJob from "../../../components/warehouse/StartJob";
import WarehouseChrome from "../../../components/warehouse/WarehouseChrome";
import { RF_POWER } from "../../../lib/warehouse/rf-power";
import { dateKey } from "../../../lib/time";
import { readSheet } from "../../../lib/warehouse/pull-store";
import { warehouseMenu } from "../../../lib/warehouse/access";
import { requireWarehousePage } from "../../../lib/warehouse/guard";
import { loadJob } from "../../../lib/warehouse/jobs";
import { lassoConfigured } from "../../../lib/warehouse/lasso";
import { jobListPath, jobScopeFromParam } from "../../../lib/warehouse/job-links";
import { includeStatus, listStatusLabel, ORDER_STATUS, whenLabel } from "../../../lib/warehouse/orders";

export const dynamic = "force-dynamic";

export default async function WarehouseJobPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ kind?: string; quoting?: string }>;
}) {
  const viewer = await requireWarehousePage();
  const menu = warehouseMenu(viewer);
  const { orderId } = await params;
  const query = await searchParams;
  const scope = jobScopeFromParam(query.quoting);
  const kind = query.kind === "return" ? "return" : "pull";
  const [job, pullSheet, returnSheet] = await Promise.all([
    loadJob(orderId),
    readSheet(orderId, "pull"),
    readSheet(orderId, "return"),
  ]);
  if (!job) notFound();
  if (!menu.quotes && !includeStatus(job.order.statusId, true)) notFound();
  const today = dateKey(new Date());
  const from = kind === "return" ? "Returns" : "Pulls";
  const unconfirmed = job.order.statusId === ORDER_STATUS.quoting;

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
      kiosk={menu.kiosk}
      title={job.order.eventName || job.order.name}
    >
      <p className="wh-lead">
        <Link href={jobListPath(kind, scope)}>Jobs</Link>
        {" · "}
        {from}
      </p>
      <RfPower compact profile={process.env.DATAWEDGE_PROFILE?.trim() || RF_POWER.profile} />
      <section className="wh-asset">
        <span className={unconfirmed ? "wh-status unconfirmed" : "wh-status"}>{listStatusLabel(job.order.statusId)}</span>
        <h2>{job.order.eventName || job.order.name}</h2>
        {job.order.eventName && job.order.eventName !== job.order.name ? <p>{job.order.name}</p> : null}
        <p>{job.order.client}</p>
        <p>Prep {job.order.prepStart ? whenLabel(job.order.prepStart, today) : "not set"}</p>
        <p>Leaves {job.order.leavesAt ? whenLabel(job.order.leavesAt, today) : "not set"}</p>
        <p>Return {job.order.returnAt ? whenLabel(job.order.returnAt, today) : "not set"}</p>
      </section>
      <StartJob
        orderId={job.order.id}
        pullProgress={pullSheet?.status ?? null}
        returnProgress={returnSheet?.status ?? null}
        scope={scope}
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
    </WarehouseChrome>
  );
}
