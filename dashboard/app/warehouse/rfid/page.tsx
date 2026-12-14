import { redirect } from "next/navigation";
import { ASSETS_PATH } from "../../../lib/warehouse/asset-fields";

export const dynamic = "force-dynamic";

export default function RfidRedirectPage() {
  redirect(ASSETS_PATH);
}
