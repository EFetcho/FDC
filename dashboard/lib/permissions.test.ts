import assert from "node:assert/strict";
import test from "node:test";
import { googleAuthUrl } from "./auth-flow.ts";
import { GOOGLE_SCOPES, IDENTITY_SCOPES, isAllowedEmail } from "./config.ts";
import { crmEmailAllowed, resolveRole } from "./crm/access.ts";
import { canViewFinancials } from "./finance/access.ts";
import { CRM_PL_VIEW, WAREHOUSE_LASSO_WRITE, accountGrant, canViewWebsiteStats, grantAllows, hasPermission, homePath, limitedMiddlewareDecision } from "./permissions.ts";
import { canOpenWarehouse, isWarehouseOnly, landingPath, warehouseMenu } from "./warehouse/access.ts";

const NIX = "nix@firstduecom.com";
const OCHOA = "ochoa@firstduecom.com";
const DAJNOWSKI = "dajnowski@firstduecom.com";
const ERIC = "fetcho@firstduecom.com";

test("John Nix is warehouse and tasks only, and Eric is not limited", () => {
  const nix = accountGrant(NIX);
  assert.ok(nix);
  assert.equal(nix?.name, "John Nix");
  assert.equal(nix?.title, "Senior Event Technician");
  assert.deepEqual(nix?.sections, ["warehouse", "tasks"]);
  assert.equal(accountGrant("Nix@FirstDueCom.com")?.email, NIX);
  assert.equal(accountGrant(ERIC), null);
  assert.equal(accountGrant("fetcho@firstduecom.com"), null);
  assert.equal(grantAllows(NIX, "warehouse"), true);
  assert.equal(grantAllows(NIX, "tasks"), true);
  assert.equal(grantAllows(NIX, "crm"), false);
  assert.equal(grantAllows(NIX, "finance"), false);
  assert.equal(grantAllows(NIX, "operations"), false);
  assert.equal(grantAllows(NIX, "admin"), false);
  assert.equal(grantAllows(NIX, "security"), false);
  assert.equal(homePath(NIX), "/warehouse");
  assert.equal(homePath(ERIC), "/");
  assert.equal(canViewWebsiteStats(ERIC), true);
  assert.equal(canViewWebsiteStats("fetcho@fdcav.com"), true);
  assert.equal(canViewWebsiteStats(NIX), false);
  assert.equal(canViewWebsiteStats(DAJNOWSKI), false);
});

test("a saved CRM role cannot widen Nix, and Eric's stored role still wins", () => {
  const admin = [{ email: NIX, name: "John Nix", role: "ADMIN" as const, slackUserId: "" }];
  assert.equal(resolveRole(NIX, admin), "WAREHOUSE");
  assert.equal(resolveRole(NIX, []), "WAREHOUSE");
  assert.equal(
    resolveRole(ERIC, [{ email: ERIC, name: "Eric", role: "SALES", slackUserId: "" }]),
    "SALES",
  );
  assert.equal(isWarehouseOnly({ email: NIX, role: "SALES" }), true);
  assert.equal(isWarehouseOnly({ email: ERIC, role: "WAREHOUSE" }), false);
  assert.equal(canOpenWarehouse({ email: NIX, role: "SALES" }), true);
  assert.equal(landingPath({ email: NIX, role: "SALES" }, "/tasks"), "/tasks");
  assert.equal(landingPath({ email: NIX, role: "SALES" }, "/crm"), "/warehouse");
  assert.equal(landingPath({ email: ERIC, role: "ADMIN" }, "/tasks"), "/tasks");
  assert.equal(landingPath({ email: ERIC, role: "ADMIN" }, null), "/crm");
});

test("sign-in keeps the old allowlist and grants, on firstduecom.com only", () => {
  const previous = process.env.ALLOWED_EMAILS;
  const previousDomains = process.env.ALLOWED_DOMAINS;
  process.env.ALLOWED_EMAILS = "fetcho@fdcav.com";
  process.env.ALLOWED_DOMAINS = "fdcav.com,firstduecom.com";
  assert.equal(isAllowedEmail(ERIC), true);
  assert.equal(isAllowedEmail("fetcho@fdcav.com"), false);
  assert.equal(isAllowedEmail(NIX), true);
  assert.equal(isAllowedEmail(OCHOA), true);
  assert.equal(isAllowedEmail("ochoa@fdcav.com"), false);
  assert.equal(isAllowedEmail(DAJNOWSKI), false);
  assert.equal(isAllowedEmail("other@firstduecom.com"), false);
  assert.equal(isAllowedEmail("other@gmail.com"), false);
  assert.equal(crmEmailAllowed(DAJNOWSKI), true);
  assert.equal(crmEmailAllowed(ERIC), true);
  assert.equal(crmEmailAllowed("fetcho@fdcav.com"), false);
  assert.equal(crmEmailAllowed("ochoa@fdcav.com"), false);
  if (previous === undefined) delete process.env.ALLOWED_EMAILS;
  else process.env.ALLOWED_EMAILS = previous;
  if (previousDomains === undefined) delete process.env.ALLOWED_DOMAINS;
  else process.env.ALLOWED_DOMAINS = previousDomains;
});

test("Nix cannot open financials even if his email is added to CRM_ADMIN_EMAILS", () => {
  const previous = process.env.CRM_ADMIN_EMAILS;
  process.env.CRM_ADMIN_EMAILS = `${ERIC},${NIX}`;
  assert.equal(canViewFinancials({ email: NIX, role: "ADMIN" }), false);
  assert.equal(canViewFinancials({ email: NIX, role: "owner" }), false);
  assert.equal(canViewFinancials({ email: ERIC, role: "SALES" }), true);
  if (previous === undefined) delete process.env.CRM_ADMIN_EMAILS;
  else process.env.CRM_ADMIN_EMAILS = previous;
});

test("Nix's menu is warehouse and tasks, without the rest of the dashboard", () => {
  const menu = warehouseMenu({ email: NIX, role: "SALES", demo: false });
  assert.equal(menu.showOps, false);
  assert.equal(menu.showFinance, false);
  assert.equal(menu.showTasks, true);
  // This flag no longer hides the job list. Confirmed / All is a read on that page for every warehouse sign-in.
  assert.equal(menu.quotes, false);
  assert.equal(menu.signOutOps, true);
  assert.equal(menu.accountTitle, "Senior Event Technician");
  const eric = warehouseMenu({ email: ERIC, role: "ADMIN", demo: false });
  assert.equal(eric.showOps, true);
  assert.equal(eric.showTasks, false);
  assert.equal(eric.quotes, true);
  assert.equal(eric.signOutOps, false);
  assert.equal(eric.kiosk, false);
});

test("a warehouse kiosk menu hides every non-warehouse section", () => {
  const menu = warehouseMenu({ email: "warehouse-kiosk@local", role: "WAREHOUSE", demo: false, source: "kiosk" });
  assert.equal(menu.kiosk, true);
  assert.equal(menu.showOps, false);
  assert.equal(menu.showFinance, false);
  assert.equal(menu.showTasks, false);
  assert.equal(menu.quotes, false);
  assert.equal(menu.accountTitle, "Warehouse Kiosk");
});

test("a finished Nix session is blocked from every other page and API", () => {
  const allow = ["/warehouse", "/warehouse/rfid", "/warehouse/assets", "/warehouse/159330", "/api/warehouse/refresh", "/cables", "/cables/183001", "/api/cables/shows", "/tasks", "/api/tasks", "/api/tasks/abc", "/api/auth/logout"];
  for (const path of allow) {
    assert.equal(limitedMiddlewareDecision(path, "full", NIX).type, "next", path);
  }
  assert.deepEqual(limitedMiddlewareDecision("/warehouse/login", "full", NIX), { type: "redirect", path: "/warehouse" });
  assert.deepEqual(limitedMiddlewareDecision("/tasks/login", "full", NIX), { type: "redirect", path: "/tasks" });
  const pages = ["/", "/websites", "/website-stats", "/security", "/financials", "/crm", "/crm/pl", "/crm/settings", "/crm/deals/1", "/crm/admin/activity", "/enroll", "/verify"];
  for (const path of pages) {
    assert.deepEqual(limitedMiddlewareDecision(path, "full", NIX), { type: "redirect", path: "/warehouse" }, path);
  }
  const apis = [
    "/api/dashboard",
    "/api/action",
    "/api/website-traffic",
    "/api/crm/deals",
    "/api/crm/pl",
    "/api/crm/pl/1021467",
    "/api/crm/finance",
    "/api/crm/settings",
    "/api/finance/ingest",
    "/api/auth/demo",
    "/api/crm/auth/demo",
  ];
  for (const path of apis) {
    const decision = limitedMiddlewareDecision(path, "full", NIX);
    assert.equal(decision.type, "json", path);
    if (decision.type === "json") assert.equal(decision.status, 403);
  }
});

test("Nate Ochoa has the same Warehouse and Tasks limits as John Nix", () => {
  const ochoa = accountGrant(OCHOA);
  assert.equal(ochoa?.name, "Nate Ochoa");
  assert.equal(ochoa?.title, "Lead Audio Tech");
  assert.deepEqual(ochoa?.sections, accountGrant(NIX)?.sections);
  assert.equal(hasPermission({ email: OCHOA, role: "WAREHOUSE" }, WAREHOUSE_LASSO_WRITE), true);
  assert.equal(
    hasPermission({ email: OCHOA, role: "WAREHOUSE" }, WAREHOUSE_LASSO_WRITE),
    hasPermission({ email: NIX, role: "WAREHOUSE" }, WAREHOUSE_LASSO_WRITE),
  );
  assert.equal(hasPermission({ email: OCHOA, role: "SALES" }, CRM_PL_VIEW), false);
  assert.equal(hasPermission({ email: "Ochoa@FirstDueCom.com", role: "WAREHOUSE" }, WAREHOUSE_LASSO_WRITE), true);
  assert.equal(resolveRole(OCHOA, [{ email: OCHOA, name: "Nate Ochoa", role: "ADMIN", slackUserId: "" }]), "WAREHOUSE");
  assert.equal(canOpenWarehouse({ email: OCHOA, role: "SALES" }), true);
  assert.equal(isWarehouseOnly({ email: OCHOA, role: "SALES" }), true);
  assert.equal(homePath(OCHOA), "/warehouse");
  assert.equal(landingPath({ email: OCHOA, role: "SALES" }, "/tasks"), "/tasks");
  assert.equal(landingPath({ email: OCHOA, role: "SALES" }, "/crm"), "/warehouse");
  assert.equal(canViewFinancials({ email: OCHOA, role: "ADMIN" }), false);
  assert.equal(limitedMiddlewareDecision("/warehouse", "full", OCHOA).type, "next");
  assert.equal(limitedMiddlewareDecision("/warehouse/assets", "full", OCHOA).type, "next");
  assert.equal(limitedMiddlewareDecision("/api/tasks", "full", OCHOA).type, "next");
  assert.deepEqual(limitedMiddlewareDecision("/crm", "full", OCHOA), { type: "redirect", path: "/warehouse" });
  assert.equal(limitedMiddlewareDecision("/api/dashboard", "full", OCHOA).type, "json");
  assert.equal(limitedMiddlewareDecision("/api/crm/deals", "full", OCHOA).type, "json");
  assert.equal(limitedMiddlewareDecision("/financials", "full", OCHOA).type, "redirect");
  const menu = warehouseMenu({ email: OCHOA, role: "SALES", demo: false });
  assert.equal(menu.showOps, false);
  assert.equal(menu.showFinance, false);
  assert.equal(menu.showTasks, true);
  assert.equal(menu.quotes, false);
});

test("John Dajnowski keeps the sales CRM and gains Tasks without warehouse or operations", () => {
  const john = accountGrant(DAJNOWSKI);
  assert.equal(john?.name, "John Dajnowski");
  assert.equal(john?.title, "VP of Strategic Accounts");
  assert.deepEqual(john?.sections, ["crm", "tasks"]);
  assert.equal(grantAllows(DAJNOWSKI, "crm"), true);
  assert.equal(grantAllows(DAJNOWSKI, "tasks"), true);
  assert.equal(grantAllows(DAJNOWSKI, "warehouse"), false);
  assert.equal(grantAllows(DAJNOWSKI, "operations"), false);
  assert.equal(grantAllows(DAJNOWSKI, "finance"), false);
  assert.equal(grantAllows(DAJNOWSKI, "admin"), false);
  const sales = [{ email: DAJNOWSKI, name: "John Dajnowski", role: "SALES" as const, slackUserId: "" }];
  const admin = [{ email: DAJNOWSKI, name: "John Dajnowski", role: "ADMIN" as const, slackUserId: "" }];
  assert.equal(resolveRole(DAJNOWSKI, sales), "SALES");
  assert.equal(resolveRole(DAJNOWSKI, admin), "ADMIN");
  assert.equal(resolveRole(DAJNOWSKI, []), "SALES");
  assert.equal(canOpenWarehouse({ email: DAJNOWSKI, role: "SALES" }), false);
  assert.equal(canOpenWarehouse({ email: DAJNOWSKI, role: "ADMIN" }), false);
  assert.equal(isWarehouseOnly({ email: DAJNOWSKI, role: "SALES" }), false);
  assert.equal(homePath(DAJNOWSKI), "/crm");
  assert.equal(landingPath({ email: DAJNOWSKI, role: "SALES" }, null), "/crm");
  assert.equal(landingPath({ email: DAJNOWSKI, role: "SALES" }, "/tasks"), "/tasks");
  assert.equal(landingPath({ email: DAJNOWSKI, role: "SALES" }, "/warehouse"), "/crm");
  assert.equal(canViewFinancials({ email: DAJNOWSKI, role: "SALES" }), false);
  assert.equal(canViewFinancials({ email: DAJNOWSKI, role: "ADMIN" }), false);
  assert.equal(limitedMiddlewareDecision("/crm", "full", DAJNOWSKI).type, "next");
  assert.equal(limitedMiddlewareDecision("/crm/reports", "full", DAJNOWSKI).type, "next");
  assert.equal(limitedMiddlewareDecision("/api/crm/deals", "full", DAJNOWSKI).type, "next");
  assert.equal(limitedMiddlewareDecision("/tasks", "full", DAJNOWSKI).type, "next");
  assert.equal(limitedMiddlewareDecision("/api/tasks", "full", DAJNOWSKI).type, "next");
  assert.deepEqual(limitedMiddlewareDecision("/warehouse", "full", DAJNOWSKI), { type: "redirect", path: "/crm" });
  assert.deepEqual(limitedMiddlewareDecision("/cables", "full", DAJNOWSKI), { type: "redirect", path: "/crm" });
  assert.equal(limitedMiddlewareDecision("/api/cables/shows", "full", DAJNOWSKI).type, "json");
  assert.deepEqual(limitedMiddlewareDecision("/", "full", DAJNOWSKI), { type: "redirect", path: "/crm" });
  assert.deepEqual(limitedMiddlewareDecision("/websites", "full", DAJNOWSKI), { type: "redirect", path: "/crm" });
  assert.equal(limitedMiddlewareDecision("/api/website-traffic", "full", DAJNOWSKI).type, "json");
  assert.deepEqual(limitedMiddlewareDecision("/financials", "full", DAJNOWSKI), { type: "redirect", path: "/crm" });
  assert.deepEqual(limitedMiddlewareDecision("/security", "full", DAJNOWSKI), { type: "redirect", path: "/crm" });
  assert.equal(limitedMiddlewareDecision("/api/dashboard", "full", DAJNOWSKI).type, "json");
  assert.equal(limitedMiddlewareDecision("/api/action", "full", DAJNOWSKI).type, "json");
  assert.equal(limitedMiddlewareDecision("/api/warehouse/refresh", "full", DAJNOWSKI).type, "json");
  assert.equal(limitedMiddlewareDecision("/api/crm/finance", "full", DAJNOWSKI).type, "json");
  assert.equal(limitedMiddlewareDecision("/crm/pl", "full", DAJNOWSKI).type, "next");
  assert.equal(limitedMiddlewareDecision("/api/crm/pl", "full", DAJNOWSKI).type, "next");
  assert.equal(limitedMiddlewareDecision("/api/crm/pl/1021467", "full", DAJNOWSKI).type, "next");
  assert.equal(limitedMiddlewareDecision("/api/crm/settings", "full", DAJNOWSKI).type, "next");
});

test("a half-finished Nix session is sent back to Google sign-in", () => {
  assert.deepEqual(limitedMiddlewareDecision("/warehouse", "pending", NIX), { type: "redirect", path: "/login" });
  assert.deepEqual(limitedMiddlewareDecision("/tasks", "verify", NIX), { type: "redirect", path: "/login" });
  assert.deepEqual(limitedMiddlewareDecision("/api/tasks", "codes", NIX), {
    type: "json",
    status: 403,
    error: "Sign in with Google first.",
  });
  assert.equal(limitedMiddlewareDecision("/login", "pending", NIX).type, "next");
  assert.equal(limitedMiddlewareDecision("/api/auth/google", "verify", NIX).type, "next");
  assert.deepEqual(limitedMiddlewareDecision("/enroll", "full", NIX), { type: "redirect", path: "/warehouse" });
});

test("limited sign-in does not ask for Gmail, Calendar, or Sheets, and Eric's scopes stay", () => {
  assert.ok(GOOGLE_SCOPES.includes("https://www.googleapis.com/auth/gmail.modify"));
  assert.ok(GOOGLE_SCOPES.includes("https://www.googleapis.com/auth/calendar.readonly"));
  assert.ok(GOOGLE_SCOPES.includes("https://www.googleapis.com/auth/spreadsheets"));
  assert.deepEqual(IDENTITY_SCOPES, ["openid", "email", "profile"]);
  process.env.GOOGLE_CLIENT_ID = "test-client";
  const nix = new URL(googleAuthUrl("https://dash.firstduecom.com", "state", "verifier", { loginHint: NIX, scopes: IDENTITY_SCOPES }));
  const eric = new URL(googleAuthUrl("https://dash.firstduecom.com", "state", "verifier", { loginHint: ERIC }));
  assert.equal(nix.searchParams.get("scope"), "openid email profile");
  assert.equal(nix.searchParams.get("scope")?.includes("gmail"), false);
  assert.equal(eric.searchParams.get("scope"), GOOGLE_SCOPES.join(" "));
});
