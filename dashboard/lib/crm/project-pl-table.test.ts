import { Window } from "happy-dom";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { ReactElement } from "react";
import type { Root } from "react-dom/client";
import type { ProjectPlRecord } from "./pl.ts";
import type { RollupTotals } from "./pl.ts";

const dom = new Window({ url: "http://localhost/crm/pl" });

function installGlobal(key: string, value: unknown) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    enumerable: true,
    value,
  });
}

installGlobal("window", dom);
installGlobal("self", globalThis);
installGlobal("document", dom.document);
installGlobal("requestIdleCallback", (callback: IdleRequestCallback) => setTimeout(() => callback({ didTimeout: false, timeRemaining: () => 0 }), 0));
installGlobal("cancelIdleCallback", (id: number) => clearTimeout(id));
installGlobal("navigator", dom.navigator);
installGlobal("HTMLElement", dom.HTMLElement);
installGlobal("HTMLAnchorElement", dom.HTMLAnchorElement);
installGlobal("HTMLButtonElement", dom.HTMLButtonElement);
installGlobal("Element", dom.Element);
installGlobal("Node", dom.Node);
installGlobal("DocumentFragment", dom.DocumentFragment);
installGlobal("MutationObserver", dom.MutationObserver);
installGlobal("Event", dom.Event);
installGlobal("MouseEvent", dom.MouseEvent);
installGlobal("getComputedStyle", dom.getComputedStyle.bind(dom));
installGlobal("requestAnimationFrame", dom.requestAnimationFrame.bind(dom));
installGlobal("cancelAnimationFrame", dom.cancelAnimationFrame.bind(dom));
installGlobal("IS_REACT_ACT_ENVIRONMENT", true);

type TableRow = {
  lassoEventId: string;
  eventName: string;
  lassoCode: string;
  client: string;
  startDate: string;
  dateLabel: string;
  revenue: number;
  directCosts: number;
  inHousePayroll: number | null;
  netAfterPayroll: number | null;
  houseOverhead: number;
  netAfterHouse: number;
  netAfterHousePct: number;
  netAfterHouseBeforePayroll: boolean;
  status: "Estimate" | "In progress" | "Final";
  deals: { id: string; eventName: string }[];
};

let act: <T>(callback: () => T | Promise<T>) => Promise<T>;
let createElement: (type: unknown, props: unknown) => ReactElement;
let createRoot: (container: Element) => Root;
let ProjectPlTable: (props: {
  rows: TableRow[];
  totals: RollupTotals;
  canManage?: boolean;
  onMarkFinal?: (lassoEventId: string) => void;
}) => ReactElement;

const RECORD: ProjectPlRecord = {
  lassoEventId: "1021467",
  lassoCode: "FDCAV-E669982",
  eventName: "Parkview Leadership Summit",
  client: "Parkview Health",
  startDate: "2026-04-16",
  endDate: "2026-04-17",
  quoteNumbers: ["Q-1044"],
  qboInvoiceNumbers: ["10421"],
  revenue: { contracted: 41200, invoiced: 20600, collected: 10000 },
  expenses: [
    {
      date: "2026-04-10",
      vendor: "Hilton Fort Wayne",
      person: "",
      amount: 2400,
      category: "lodging",
      source: "bill",
      confidence: "high",
      ref: "BILL-100",
      notes: "Two nights",
      estimated: false,
    },
  ],
  inHousePayroll: { amount: 1800, status: "FINAL" },
  costCoverage: "full",
  totals: { directCosts: 2400, grossProfit: 38800, marginPct: 94.2, netAfterPayroll: 37000 },
  notes: [],
  status: "In progress",
  updatedAt: "2026-04-18T12:00:00.000Z",
  sourceNote: "",
};

const ROW: TableRow = {
  lassoEventId: "1021467",
  eventName: "Parkview Leadership Summit",
  lassoCode: "FDCAV-E669982",
  client: "Parkview Health",
  startDate: "2026-04-16",
  dateLabel: "Apr 16–17",
  revenue: 41200,
  directCosts: 2400,
  inHousePayroll: 1800,
  netAfterPayroll: 37000,
  houseOverhead: 4120,
  netAfterHouse: 32880,
  netAfterHousePct: 79.8,
  netAfterHouseBeforePayroll: false,
  status: "In progress",
  deals: [{ id: "deal-parkview", eventName: "Parkview Leadership Summit" }],
};

const SLICE = {
  count: 1,
  revenue: 41200,
  directCosts: 2400,
  grossProfit: 38800,
  marginPct: 94.2,
  netAfterPayroll: 37000,
  houseOverhead: 4120,
  netAfterHouse: 32880,
  netAfterHouseBeforePayroll: null,
  pendingPayrollCount: 0,
  payrollKnown: {
    count: 1,
    revenue: 41200,
    directCosts: 2400,
    grossProfit: 38800,
    netAfterPayroll: 37000,
    houseOverhead: 4120,
    netAfterHouse: 32880,
  },
};

const TOTALS: RollupTotals = {
  ...SLICE,
  untrackedCount: 0,
  fullyTracked: SLICE,
};

before(async () => {
  const react = await import("react");
  act = react.act;
  createElement = react.createElement as typeof createElement;
  ({ createRoot } = await import("react-dom/client"));
  ProjectPlTable = (await import("../../components/crm/ProjectPlTable.tsx")).default;
});

after(async () => {
  await dom.happyDOM.close();
});

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

function mount() {
  document.body.innerHTML = "";
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  return { host, root };
}

test("clicking a linked project name expands itemized charges and keeps the CRM deal as a secondary link", async () => {
  const fetches: string[] = [];
  installGlobal("fetch", async (input: RequestInfo | URL) => {
    fetches.push(String(input));
    return new Response(JSON.stringify({ record: RECORD }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });

  const { root } = mount();
  await act(async () => {
    root.render(createElement(ProjectPlTable, { rows: [ROW], totals: TOTALS }));
  });

  const name = [...document.querySelectorAll("strong")].find((item) => item.textContent === ROW.eventName);
  assert.ok(name, "project name");
  assert.equal(document.querySelector(`a[href="/crm/deals/${ROW.deals[0].id}"]`), null);
  assert.equal(document.querySelector(".pl-detail-row"), null);

  await act(async () => {
    name.dispatchEvent(new dom.MouseEvent("click", { bubbles: true }));
  });
  await settle();

  assert.deepEqual(fetches, [`/api/crm/pl/${ROW.lassoEventId}`]);
  assert.ok(document.querySelector(".pl-detail-row"), "charges drawer");
  assert.match(document.body.textContent ?? "", /Hilton Fort Wayne/);
  const dealLink = document.querySelector(`a[href="/crm/deals/${ROW.deals[0].id}"]`);
  assert.ok(dealLink, "secondary CRM deal link");
  assert.equal(dealLink?.textContent, "Open CRM deal");
  assert.equal(dealLink?.closest(".pl-detail-row") != null, true);

  await act(async () => {
    name.dispatchEvent(new dom.MouseEvent("click", { bubbles: true }));
  });
  await settle();
  assert.equal(document.querySelector(".pl-detail-row"), null);

  await act(async () => {
    root.unmount();
  });
});

test("an unlinked project name still expands charges, and Mark Final does not toggle the row", async () => {
  installGlobal("fetch", async () => {
    return new Response(JSON.stringify({ record: RECORD }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });

  const unlinked = { ...ROW, deals: [] };
  const { root } = mount();
  let marked = "";
  await act(async () => {
    root.render(
      createElement(ProjectPlTable, {
        rows: [unlinked],
        totals: TOTALS,
        canManage: true,
        onMarkFinal: (id: string) => {
          marked = id;
        },
      }),
    );
  });

  const mark = [...document.querySelectorAll("button")].find((item) => item.textContent === "Mark Final");
  assert.ok(mark, "Mark Final");
  await act(async () => {
    mark.dispatchEvent(new dom.MouseEvent("click", { bubbles: true }));
  });
  await settle();
  assert.equal(marked, unlinked.lassoEventId);
  assert.equal(document.querySelector(".pl-detail-row"), null);

  const name = [...document.querySelectorAll("strong")].find((item) => item.textContent === unlinked.eventName);
  assert.ok(name, "unlinked project name");
  await act(async () => {
    name.dispatchEvent(new dom.MouseEvent("click", { bubbles: true }));
  });
  await settle();
  assert.ok(document.querySelector(".pl-detail-row"), "charges drawer");
  assert.equal(document.querySelector(".pl-deal-links"), null);

  await act(async () => {
    root.unmount();
  });
});
