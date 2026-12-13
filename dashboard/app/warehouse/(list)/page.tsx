import Link from "next/link";
import WarehouseChrome from "../../../components/warehouse/WarehouseChrome";
import PullToRefresh, { RefreshButton } from "../../../components/warehouse/PullToRefresh";
import { warehouseMenu } from "../../../lib/warehouse/access";
import { formatWhen } from "../../../lib/time";
import { requireWarehousePage } from "../../../lib/warehouse/guard";
import { loadJobList } from "../../../lib/warehouse/jobs";
import { lassoConfigured } from "../../../lib/warehouse/lasso";
import type { JobKind } from "../../../lib/warehouse/orders";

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
  const quoting = menu.quotes && params.quoting === "1";
  const list = await loadJobList(kind, quoting);
  const tabHref = (next: "pulls" | "returns") => {
    const query = new URLSearchParams();
    if (next === "returns") query.set("tab", "returns");
    if (quoting) query.set("quoting", "1");
    const text = query.toString();
    return text ? `/warehouse?${text}` : "/warehouse";
  };
  const quotingHref = (() => {
    const query = new URLSearchParams();
    if (kind === "return") query.set("tab", "returns");
    if (!quoting) query.set("quoting", "1");
    const text = query.toString();
    return text ? `/warehouse?${text}` : "/warehouse";
  })();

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
      title="Warehouse"
    >
      <div className="wh-tabs" role="tablist" aria-label="Pulls or returns">
        <Link href={tabHref("pulls")} aria-current={kind === "pull" ? "page" : undefined}>Pulls</Link>
        <Link href={tabHref("returns")} aria-current={kind === "return" ? "page" : undefined}>Returns</Link>
      </div>
      <div className="wh-tools">
        {menu.quotes ? (
          <Link className="wh-chip" href={quotingHref} aria-pressed={quoting}>
            {quoting ? "Showing quotes" : "Confirmed only"}
          </Link>
        ) : null}
        <RefreshButton />
      </div>
      <p className="wh-updated">Updated {formatWhen(new Date(list.fetchedAt))}</p>
      {list.warning ? <p className="wh-banner warn" role="status">{list.warning}</p> : null}
      <PullToRefresh>
        {list.groups.length === 0 ? (
          <p className="empty">No upcoming {kind === "pull" ? "pulls" : "returns"}.</p>
        ) : null}
        {list.groups.map((group) => (
          <section className="wh-group" key={group.id}>
            <h2>{group.label}</h2>
            {group.jobs.map((job) => (
              <Link
                className="wh-card"
                key={`${job.orderId}-${job.kind}`}
                href={
                  job.progress === "paused" || job.progress === "active"
                    ? `/warehouse/${job.orderId}/sheet?kind=${job.kind}`
                    : `/warehouse/${job.orderId}?kind=${job.kind}`
                }
              >
                <span className="wh-status">{job.statusLabel}</span>
                {job.progress === "paused" ? <span className="wh-paused">Paused</span> : null}
                {job.progress === "active" ? <span className="wh-started">{job.kind === "pull" ? "Pull in progress" : "Return in progress"}</span> : null}
                {job.progress === "complete" ? <span className="wh-started">{job.kind === "pull" ? "Pull complete" : "Return complete"}</span> : null}
                {!job.progress && job.started ? <span className="wh-started">{job.kind === "pull" ? "Pull started" : "Return started"}</span> : null}
                <strong>{job.name}</strong>
                {job.subtitle ? <span className="subtitle">{job.subtitle}</span> : null}
                <span className="client">{job.client}</span>
                <time dateTime={job.whenIso}>{job.whenLabel}</time>
              </Link>
            ))}
          </section>
        ))}
      </PullToRefresh>
      <Link className="wh-quiet" href="/warehouse/rfid">RFID transition</Link>
      <p className="wh-lead">Barcode to RFID conversion, one asset at a time. Used once in a while.</p>
    </WarehouseChrome>
  );
}
