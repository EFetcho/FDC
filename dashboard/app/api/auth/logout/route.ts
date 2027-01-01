import { redirectTo } from "../../../../lib/auth-flow";
import { clearDashboardSessions } from "../../../../lib/sign-out";

export const dynamic = "force-dynamic";

async function logout(request: Request) {
  return clearDashboardSessions(redirectTo(request, "/login"));
}

export async function GET(request: Request) {
  return logout(request);
}

export async function POST(request: Request) {
  return logout(request);
}
