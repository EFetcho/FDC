import Link from "next/link";
import WarehouseChrome from "../../../components/warehouse/WarehouseChrome";
import PullToRefresh, { RefreshButton } from "../../../components/warehouse/PullToRefresh";
import { warehouseMenu } from "../../../lib/warehouse/access";
import { formatWhen } from "../../../lib/time";
import { requireWarehousePage } from "../../../lib/warehouse/guard";
import { includeQuoting, jobCardPath, jobListPath, jobScopeFromParam } from "../../../lib/warehouse/job-links";
import { loadJobList } from "../../../lib/warehouse/jobs";
import { lassoConfigured } from "../../../lib/warehouse/lasso";
import { listStatusLabel, ORDER_STATUS, type JobKind } from "../../../lib/warehouse/orders";

export const dynamic = "force-dynamic";

export default async function WarehousePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; quoting?: string }>;
}) {
  const viewer = await requireWarehousePage();
  const menu = warehouseMenu(viewer);
  const params = await searchParams;
  const kind: JobKind = params.tab === "returns" ? "return" : "pull";
  const scope = jobScopeFromParam(params.quoting);
  const list = await loadJobList(kind, includeQuoting(scope));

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
      title="Warehouse"
    >
      <div className="wh-tabs" role="tablist" aria-label="Pulls or returns">
        <Link href={jobListPath("pull", scope)} aria-current={kind === "pull" ? "page" : undefined}>Pulls</Link>
        <Link href={jobListPath("return", scope)} aria-current={kind === "return" ? "page" : undefined}>Returns</Link>
      </div>
      <div className="wh-tools">
        <div className="wh-scope" role="tablist" aria-label="Confirmed or all events">
          <Link href={jobListPath(kind, "confirmed")} aria-current={scope === "confirmed" ? "page" : undefined} aria-label="Confirmed events">Confirmed</Link>
          <Link href={jobListPath(kind, "all")} aria-current={scope === "all" ? "page" : undefined} aria-label="All events, including unconfirmed">All</Link>
        </div>
        <RefreshButton />
      </div>
      {scope === "all" ? <p className="wh-scope-note">Unconfirmed quotes are highlighted. Completed and cancelled stay off this list.</p> : null}
      <p className="wh-updated">Updated {formatWhen(new Date(list.fetchedAt))}</p>
      {list.warning ? <p className="wh-banner warn" role="status">{list.warning}</p> : null}
      <PullToRefresh>
        {list.groups.length === 0 ? (
          <p className="empty">No upcoming {kind === "pull" ? "pulls" : "returns"}.</p>
        ) : null}
        {list.groups.map((group) => (
          <section className="wh-group" key={group.id}>
            <h2>{group.label}</h2>
            {group.jobs.map((job) => {
              const unconfirmed = job.statusId === ORDER_STATUS.quoting;
              return (
                <Link
                  className={unconfirmed ? "wh-card unconfirmed" : "wh-card"}
                  key={`${job.orderId}-${job.kind}`}
                  href={jobCardPath(job.orderId, job.kind, scope, job.progress)}
                >
                  <span className={unconfirmed ? "wh-status unconfirmed" : "wh-status"}>{listStatusLabel(job.statusId)}</span>
                  {job.progress === "paused" ? <span className="wh-paused">Paused</span> : null}
                  {job.progress === "active" ? <span className="wh-started">{job.kind === "pull" ? "Pull in progress" : "Return in progress"}</span> : null}
                  {job.progress === "complete" ? <span className="wh-started">{job.kind === "pull" ? "Pull complete" : "Return complete"}</span> : null}
                  {!job.progress && job.started ? <span className="wh-started">{job.kind === "pull" ? "Pull started" : "Return started"}</span> : null}
                  <strong>{job.name}</strong>
                  {job.subtitle ? <span className="subtitle">{job.subtitle}</span> : null}
                  <span className="client">{job.client}</span>
                  <time dateTime={job.whenIso}>{job.whenLabel}</time>
                </Link>
              );
            })}
          </section>
        ))}
      </PullToRefresh>
      <Link className="wh-quiet" href="/warehouse/assets">Assets</Link>
      <p className="wh-lead">Barcode to RFID conversion, one asset at a time. Used once in a while.</p>
    </WarehouseChrome>
  );
}
