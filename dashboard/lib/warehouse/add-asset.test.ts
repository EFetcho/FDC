import { Window } from "happy-dom";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { ReactElement } from "react";
import type { Root } from "react-dom/client";

const dom = new Window({ url: "http://localhost/" });

function installGlobal(key: string, value: unknown) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    writable: true,
    enumerable: true,
    value,
  });
}

installGlobal("window", dom);
installGlobal("document", dom.document);
installGlobal("navigator", dom.navigator);
installGlobal("HTMLElement", dom.HTMLElement);
installGlobal("HTMLInputElement", dom.HTMLInputElement);
installGlobal("HTMLButtonElement", dom.HTMLButtonElement);
installGlobal("HTMLFormElement", dom.HTMLFormElement);
installGlobal("HTMLLabelElement", dom.HTMLLabelElement);
installGlobal("Element", dom.Element);
installGlobal("Node", dom.Node);
installGlobal("DocumentFragment", dom.DocumentFragment);
installGlobal("MutationObserver", dom.MutationObserver);
installGlobal("Event", dom.Event);
installGlobal("KeyboardEvent", dom.KeyboardEvent);
installGlobal("MouseEvent", dom.MouseEvent);
installGlobal("InputEvent", dom.InputEvent);
installGlobal("getComputedStyle", dom.getComputedStyle.bind(dom));
installGlobal("requestAnimationFrame", dom.requestAnimationFrame.bind(dom));
installGlobal("cancelAnimationFrame", dom.cancelAnimationFrame.bind(dom));
installGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const EPC = "E2801160600002043E8832AB";
const OTHER = "E2801160600002043E8832AC";
const THIRD = "E2801160600002043E8832AD";

type Call = { url: string; method: string; body: Record<string, unknown> | null };

let act: <T>(callback: () => T | Promise<T>) => Promise<T>;
let createElement: (type: unknown, props: unknown) => ReactElement;
let createRoot: (container: Element) => Root;
let AddAsset: (props: { today: string }) => ReactElement;

before(async () => {
  const react = await import("react");
  act = react.act;
  createElement = react.createElement as typeof createElement;
  ({ createRoot } = await import("react-dom/client"));
  AddAsset = (await import("../../components/warehouse/AddAsset.tsx")).default;
});

after(async () => {
  await dom.happyDOM.close();
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function setNativeValue(input: HTMLInputElement, value: string) {
  const proto = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, "value");
  proto?.set?.call(input, value);
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

function scanField(): HTMLInputElement {
  const input = document.querySelector('input[name="epc"]');
  assert.ok(input instanceof dom.HTMLInputElement, "scan field");
  return input as HTMLInputElement;
}

function posts(calls: Call[]): Call[] {
  return calls.filter((call) => call.method === "POST");
}

function buttonNamed(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find((item) => item.textContent?.includes(label));
  assert.ok(found instanceof dom.HTMLButtonElement, label);
  return found as HTMLButtonElement;
}

async function typeInput(name: string, value: string) {
  const input = document.querySelector(`input[name="${name}"]`);
  assert.ok(input instanceof dom.HTMLInputElement, name);
  await act(async () => {
    setNativeValue(input, value);
    input.dispatchEvent(new dom.Event("input", { bubbles: true }));
    input.dispatchEvent(new dom.Event("change", { bubbles: true }));
  });
}

async function scan(code: string) {
  const input = scanField();
  await act(async () => {
    input.focus();
    setNativeValue(input, code);
    input.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "E", bubbles: true, cancelable: true }));
    input.dispatchEvent(new dom.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function pickItem(query: string, name: string) {
  await typeInput("item", query);
  await act(async () => {
    buttonNamed(name).click();
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

async function clickLabel(label: string) {
  await act(async () => {
    buttonNamed(label).click();
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
}

function queuedEpcs(): string[] {
  return [...document.querySelectorAll(".wh-batch li")].map((row) => {
    const code = row.querySelector(".wh-batch-epc")?.textContent ?? "";
    return code;
  });
}

test("one-at-a-time mode still requires an asset tag and does not add on the scan", async () => {
  const calls: Call[] = [];
  const buzzes: number[] = [];
  dom.navigator.vibrate = ((pattern: number[]) => {
    buzzes.push(pattern.length);
    return true;
  }) as Navigator["vibrate"];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
    calls.push({ url, method, body });
    if (url.endsWith("/products")) return json({ products: [{ id: "201", name: "HDMI 25ft" }] });
    if (url.includes("/products/")) return json({ manufacturerSerials: ["H-1"], unserializedUnits: 36 });
    return json({ ok: true, id: "4242", message: "Asset 4242 added.", demo: false });
  }) as typeof fetch;

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(AddAsset, { today: "2026-12-17" }));
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  await pickItem("hdmi", "HDMI 25ft");

  assert.match(document.body.textContent ?? "", /No asset tag # on these/);
  assert.equal(buttonNamed("Rapid-fire (scan & add)").getAttribute("aria-pressed"), "false");
  assert.ok(document.querySelector('input[name="assetTag"]'));
  await scan(EPC.toLowerCase());
  assert.equal(posts(calls).length, 0);
  assert.match(document.body.textContent ?? "", new RegExp(`EPC ${EPC}`));

  await typeInput("assetTag", " TAG-9 ");
  await act(async () => {
    buttonNamed("Add asset").click();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  await settle();

  assert.equal(posts(calls).length, 1);
  const body = posts(calls)[0]?.body;
  assert.equal(body?.productId, "201");
  assert.equal(body?.epc, EPC);
  assert.equal(body?.assetTag, " TAG-9 ");
  assert.equal(body?.purchaseDate, "2026-12-17");
  assert.equal(body?.purchasePrice, "");
  assert.equal("noAssetTag" in (body ?? {}), false);
  assert.match(document.body.textContent ?? "", /Asset 4242 added/);
  assert.ok(buzzes.includes(3));
  await act(async () => {
    root.unmount();
  });
  container.remove();
});

const FOURTH = "E2801160600002043E8832AE";

test("rapid-fire stages scans on the wand and does not write until confirmed", async () => {
  const calls: Call[] = [];
  const buzzes: number[] = [];
  dom.navigator.vibrate = ((pattern: number[]) => {
    buzzes.push(pattern.length);
    return true;
  }) as Navigator["vibrate"];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
    calls.push({ url, method, body });
    if (url.endsWith("/products")) return json({ products: [{ id: "201", name: "HDMI 25ft" }, { id: "202", name: "XLR 10ft" }] });
    if (url.includes("/products/")) return json({ manufacturerSerials: [], unserializedUnits: 36 });
    return json({ ok: true, id: "1", message: "Asset 1 added.", demo: false });
  }) as typeof fetch;

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(AddAsset, { today: "2026-12-17" }));
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  await pickItem("hdmi", "HDMI 25ft");
  await clickLabel("Rapid-fire (scan & add)");
  assert.equal(buttonNamed("Review & add 0 to Lasso").disabled, true);

  await scan("not-a-tag");
  assert.equal(posts(calls).length, 0);
  assert.match(document.body.textContent ?? "", /24 hex/);
  assert.equal(document.activeElement, scanField());
  assert.ok(buzzes.includes(5));

  await scan(EPC.toLowerCase());
  assert.equal(posts(calls).length, 0);
  assert.deepEqual(queuedEpcs(), [EPC]);
  assert.match(document.body.textContent ?? "", /1 queued · 0 added this session · 36 untracked in Lasso/);
  assert.equal(document.activeElement, scanField());
  assert.ok(buzzes.includes(3));

  await scan(OTHER);
  assert.deepEqual(queuedEpcs(), [OTHER, EPC]);
  assert.match(document.body.textContent ?? "", /2 queued · 0 added this session · 36 untracked in Lasso/);

  await scan(EPC);
  assert.equal(posts(calls).length, 0);
  assert.deepEqual(queuedEpcs(), [OTHER, EPC]);
  assert.match(document.body.textContent ?? "", /already in this batch/);
  assert.equal(document.activeElement, scanField());

  const otherRow = [...document.querySelectorAll(".wh-batch li")].find((row) => row.textContent?.includes(OTHER));
  const remove = otherRow?.querySelector("button");
  assert.ok(remove instanceof dom.HTMLButtonElement);
  await act(async () => {
    remove.click();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  assert.deepEqual(queuedEpcs(), [EPC]);

  await clickLabel("Clear batch");
  assert.deepEqual(queuedEpcs(), []);
  assert.match(document.body.textContent ?? "", /0 queued · 0 added this session · 36 untracked in Lasso/);

  await scan(EPC);
  await clickLabel("Change item");
  assert.equal(document.querySelector('input[name="item"]'), null);
  assert.match(document.body.textContent ?? "", /1 sticker is queued and has not been added to Lasso/);
  await clickLabel("Keep scanning");
  assert.deepEqual(queuedEpcs(), [EPC]);
  assert.match(document.body.textContent ?? "", /HDMI 25ft/);

  await clickLabel("Change item");
  await clickLabel("Clear and change item");
  assert.ok(document.querySelector('input[name="item"]'));
  assert.equal(posts(calls).length, 0);

  await pickItem("hdmi", "HDMI 25ft");
  await scan(OTHER);
  await clickLabel("Rapid-fire is on");
  assert.match(document.body.textContent ?? "", /1 sticker is queued and has not been added to Lasso/);
  await clickLabel("Keep scanning");
  assert.equal(document.querySelector('input[name="assetTag"]'), null);
  await clickLabel("Rapid-fire is on");
  await clickLabel("Clear batch and turn off");
  assert.ok(document.querySelector('input[name="assetTag"]'));
  assert.equal(document.querySelector(".wh-batch"), null);

  await act(async () => {
    root.unmount();
  });
  container.remove();
});

test("confirming a rapid-fire batch writes one sticker at a time and keeps failures queued", async () => {
  const calls: Call[] = [];
  const control = {
    hold: false,
    waiters: [] as Array<(response: Response) => void>,
    failEpcs: new Set<string>(),
    added: 70,
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
    calls.push({ url, method, body });
    if (url.endsWith("/products")) return json({ products: [{ id: "201", name: "HDMI 25ft" }] });
    if (url.includes("/products/")) return json({ manufacturerSerials: [], unserializedUnits: 36 });
    if (control.hold) return new Promise<Response>((resolve) => control.waiters.push(resolve));
    const epc = String(body?.epc ?? "");
    if (control.failEpcs.has(epc)) {
      control.failEpcs.delete(epc);
      return json({ error: "That RFID tag is already on an asset." }, 409);
    }
    control.added += 1;
    return json({ ok: true, id: String(control.added), message: `Asset ${control.added} added.`, demo: false });
  }) as typeof fetch;

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(AddAsset, { today: "2026-12-17" }));
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  await pickItem("hdmi", "HDMI 25ft");
  await clickLabel("Rapid-fire (scan & add)");
  await typeInput("purchasePrice", "12.50");
  await scan(EPC);
  await scan(OTHER);

  await clickLabel("Review & add 2 to Lasso");
  assert.match(document.body.textContent ?? "", /Add 2 serialized assets to HDMI 25ft in Lasso\?/);
  await clickLabel("Go back");
  assert.equal(posts(calls).length, 0);
  assert.equal(document.body.textContent?.includes("Add 2 serialized assets"), false);
  assert.deepEqual(queuedEpcs(), [OTHER, EPC]);

  control.hold = true;
  await clickLabel("Review & add 2 to Lasso");
  await clickLabel("Yes, add to Lasso");
  assert.equal(posts(calls).length, 1);
  assert.match(document.body.textContent ?? "", /Adding 1 of 2…/);
  assert.equal(posts(calls)[0]?.body?.epc, EPC);
  assert.equal(posts(calls)[0]?.body?.assetTag, "");
  assert.equal(posts(calls)[0]?.body?.noAssetTag, true);
  assert.equal(posts(calls)[0]?.body?.purchaseDate, "2026-12-17");
  assert.equal(posts(calls)[0]?.body?.purchasePrice, "12.50");
  assert.equal(buttonNamed("Clear batch").disabled, true);

  control.hold = false;
  await act(async () => {
    const resolve = control.waiters.shift();
    assert.ok(resolve);
    resolve(json({ ok: true, id: "71", message: "Asset 71 added.", demo: false }));
    await new Promise((done) => setTimeout(done, 40));
  });
  await settle();
  assert.equal(posts(calls).length, 2);
  assert.equal(posts(calls)[1]?.body?.epc, OTHER);
  assert.equal(posts(calls)[1]?.body?.noAssetTag, true);
  assert.match(document.body.textContent ?? "", /Added 2 to Lasso/);
  assert.match(document.body.textContent ?? "", /0 queued · 2 added this session · 36 untracked in Lasso/);
  assert.equal(document.querySelector(".wh-batch"), null);

  await scan(EPC);
  assert.match(document.body.textContent ?? "", /already added this session/);
  assert.equal(posts(calls).length, 2);

  control.failEpcs.add(THIRD);
  await scan(THIRD);
  await scan(FOURTH);
  await clickLabel("Review & add 2 to Lasso");
  await clickLabel("Yes, add to Lasso");
  await settle();
  assert.match(document.body.textContent ?? "", /1 added\. 1 still queued/);
  assert.deepEqual(queuedEpcs(), [THIRD]);
  assert.match(document.body.textContent ?? "", /already on an asset/);
  assert.match(document.body.textContent ?? "", /1 queued · 3 added this session · 36 untracked in Lasso/);

  await clickLabel("Review & add 1 to Lasso");
  assert.match(document.body.textContent ?? "", /Add 1 serialized asset to HDMI 25ft in Lasso\?/);
  await clickLabel("Yes, add to Lasso");
  await settle();
  assert.equal(posts(calls).at(-1)?.body?.epc, THIRD);
  assert.match(document.body.textContent ?? "", /0 queued · 4 added this session · 36 untracked in Lasso/);
  assert.equal(document.querySelector(".wh-batch"), null);

  await act(async () => {
    root.unmount();
  });
  container.remove();
});
