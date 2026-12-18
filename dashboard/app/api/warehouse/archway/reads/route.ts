import { errorResponse } from "../../../../../lib/guard";
import { handleArchwayReads } from "../../../../../lib/warehouse/archway";

export const dynamic = "force-dynamic";

/** Impinj R700 IoT Device Interface. HTTP Basic auth is checked in the handler. No browser session. */
export async function POST(request: Request) {
  try {
    return await handleArchwayReads(request);
  } catch (error) {
    return errorResponse(error);
  }
}
