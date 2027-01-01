import Link from "next/link";
import { notFound } from "next/navigation";
import PullSheet from "../../../../components/warehouse/PullSheet";
import RfPower from "../../../../components/warehouse/RfPower";
import WarehouseChrome from "../../../../components/warehouse/WarehouseChrome";
import { RF_POWER } from "../../../../lib/warehouse/rf-power";
import { warehouseMenu } from "../../../../lib/warehouse/access";
import { requireWarehousePage } from "../../../../lib/warehouse/guard";
import { loadJob } from "../../../../lib/warehouse/jobs";
import { lassoConfigured } from "../../../../lib/warehouse/lasso";
import { jobListPath, jobPagePath, jobScopeFromParam } from "../../../../lib/warehouse/job-links";
import { includeStatus } from "../../../../lib/warehouse/orders";
import { buildPullView, createSheet } from "../../../../lib/warehouse/pull-sheet";
import { sheetLinesForGroups } from "../../../../lib/warehouse/scan-catalog";
import { createSheetIfMissing, readSheet } from "../../../../lib/warehouse/pull-store";

export const dynamic = "force-dynamic";

export default async function WarehouseSheetPage({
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
  const kind = query.kind === "return" ? "return" : "pull";
  const scope = jobScopeFromParam(query.quoting);
  const [job, existing] = await Promise.all([loadJob(orderId), readSheet(orderId, kind)]);
  if (!job) notFound();
  if (!menu.quotes && !includeStatus(job.order.statusId, true)) notFound();

  let sheet = existing;
  if (!sheet) {
    sheet = await createSheetIfMissing(createSheet(orderId, kind));
  }
  const view = buildPullView(sheet, await sheetLinesForGroups(job.groups));
  const title = job.order.eventName || job.order.name;
  const word = kind === "pull" ? "Pull" : "Return";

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
      title={`${word} sheet`}
    >
      <p className="wh-lead">
        <Link href={jobListPath(kind, scope)}>Jobs</Link>
        {" · "}
        <Link href={jobPagePath(orderId, kind, scope, false)}>{title}</Link>
      </p>
      <RfPower compact profile={process.env.DATAWEDGE_PROFILE?.trim() || RF_POWER.profile} />
      <PullSheet orderId={orderId} kind={kind} initial={view} />
    </WarehouseChrome>
  );
}
