import Link from "next/link";
import RfPower from "../../../components/warehouse/RfPower";
import RfidFlow from "../../../components/warehouse/RfidFlow";
import WarehouseChrome from "../../../components/warehouse/WarehouseChrome";
import { RF_POWER } from "../../../lib/warehouse/rf-power";
import { canViewFinancials } from "../../../lib/finance/access";
import { isWarehouseOnly } from "../../../lib/warehouse/access";
import { loadChanges } from "../../../lib/warehouse/changelog";
import { requireWarehousePage } from "../../../lib/warehouse/guard";
import { lassoBase, lassoConfigured, lassoWritesEnabled, serialField, stencilField } from "../../../lib/warehouse/lasso";

export const dynamic = "force-dynamic";

export default async function RfidPage() {
  const viewer = await requireWarehousePage();
  const warehouseOnly = isWarehouseOnly(viewer);
  const changes = (await loadChanges()).slice(0, 8);
  return (
    <WarehouseChrome
      name={viewer.name}
      role={viewer.role}
      demo={viewer.demo}
      sample={!lassoConfigured()}
      showOps={!warehouseOnly}
      showFinance={!warehouseOnly && canViewFinancials({ email: viewer.email, role: viewer.role, demo: viewer.demo })}
      title="RFID transition"
    >
      <p className="wh-lead"><Link href="/warehouse">Jobs</Link></p>
      <RfPower compact profile={process.env.DATAWEDGE_PROFILE?.trim() || RF_POWER.profile} />
      {!lassoWritesEnabled() ? (
        <p className="wh-banner warn">Writes to Lasso are off. Confirm shows the exact payload and does not send it.</p>
      ) : null}
      <RfidFlow
        writesEnabled={lassoConfigured() && lassoWritesEnabled()}
        apiBase={lassoBase()}
        stencilField={stencilField()}
        serialField={serialField()}
        initialChanges={changes}
      />
    </WarehouseChrome>
  );
}
