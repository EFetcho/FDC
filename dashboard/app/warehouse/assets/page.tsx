import Link from "next/link";
import AddAsset from "../../../components/warehouse/AddAsset";
import AssetsHome from "../../../components/warehouse/AssetsHome";
import RfPower from "../../../components/warehouse/RfPower";
import RfidFlow from "../../../components/warehouse/RfidFlow";
import WarehouseChrome from "../../../components/warehouse/WarehouseChrome";
import { dateKey } from "../../../lib/time";
import { RF_POWER } from "../../../lib/warehouse/rf-power";
import { warehouseMenu } from "../../../lib/warehouse/access";
import { ASSET_TIME_ZONE } from "../../../lib/warehouse/asset-fields";
import { assetAddsVisible } from "../../../lib/warehouse/asset-adds";
import { loadChanges } from "../../../lib/warehouse/changelog";
import { requireWarehousePage } from "../../../lib/warehouse/guard";
import { lassoBase, lassoConfigured, lassoWritesEnabledFor, manufacturerSerialField, serialField } from "../../../lib/warehouse/lasso";

export const dynamic = "force-dynamic";

export default async function AssetsPage() {
  const viewer = await requireWarehousePage();
  const menu = warehouseMenu(viewer);
  const changes = (await loadChanges()).slice(0, 8);
  const liveWrites = lassoWritesEnabledFor(viewer);
  const flow = (
    <RfidFlow
      writesEnabled={lassoConfigured() && liveWrites}
      apiBase={lassoBase()}
      manufacturerSerialField={manufacturerSerialField()}
      serialField={serialField()}
      initialChanges={changes}
    />
  );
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
      title="Assets"
    >
      <p className="wh-lead"><Link href="/warehouse">Jobs</Link></p>
      <RfPower compact profile={process.env.DATAWEDGE_PROFILE?.trim() || RF_POWER.profile} />
      {!liveWrites ? (
        <p className="wh-banner warn">Writes to Lasso are off. Confirm shows the exact payload and does not send it.</p>
      ) : null}
      {assetAddsVisible(viewer) ? (
        <AssetsHome flow={flow} add={<AddAsset today={dateKey(new Date(), ASSET_TIME_ZONE)} />} />
      ) : flow}
    </WarehouseChrome>
  );
}
