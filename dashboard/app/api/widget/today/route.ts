import { NextResponse } from "next/server";
import { WIDGET_CACHE_HEADERS, loadCachedWidgetToday, widgetAuthStatus } from "../../../../lib/widget";

export const dynamic = "force-dynamic";

function widgetJson(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: WIDGET_CACHE_HEADERS });
}

export async function GET(request: Request) {
  const status = widgetAuthStatus(request.headers.get("authorization"), process.env.WIDGET_API_TOKEN);
  if (status === "unconfigured") {
    return widgetJson({ error: "Widget API is not configured." }, 503);
  }
  if (status === "unauthorized") {
    return widgetJson({ error: "Unauthorized." }, 401);
  }
  try {
    return widgetJson(await loadCachedWidgetToday());
  } catch (error) {
    console.error("Widget today failed", error instanceof Error ? error.message : error);
    return widgetJson({ error: "Something went wrong. Try again." }, 500);
  }
}
