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

function sessionNumbers(): string[] {
  return [...document.querySelectorAll(".wh-session b")].map((node) => node.textContent ?? "");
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

test("rapid-fire adds on scan, counts the session, and holds a second scan until the first finishes", async () => {
  const calls: Call[] = [];
  const buzzes: number[] = [];
  const control = {
    hold: false,
    error: "",
    waiters: [] as Array<(response: Response) => void>,
    added: 70,
  };
  dom.navigator.vibrate = ((pattern: number[]) => {
    buzzes.push(pattern.length);
    return true;
  }) as Navigator["vibrate"];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null;
    calls.push({ url, method, body });
    if (url.endsWith("/products")) {
      return json({
        products: [
          { id: "201", name: "HDMI 25ft" },
          { id: "202", name: "XLR 10ft" },
        ],
      });
    }
    if (url.includes("/products/201")) return json({ manufacturerSerials: [], unserializedUnits: 36 });
    if (url.includes("/products/202")) return json({ manufacturerSerials: [], unserializedUnits: 0 });
    if (control.hold) return new Promise<Response>((resolve) => control.waiters.push(resolve));
    if (control.error) {
      const message = control.error;
      control.error = "";
      return json({ error: message }, 409);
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
  assert.match(document.body.textContent ?? "", /Also has 36 untracked units/);
  await act(async () => {
    buttonNamed("Rapid-fire (scan & add)").click();
  });

  assert.equal(buttonNamed("Rapid-fire is on").getAttribute("aria-pressed"), "true");
  assert.equal(document.querySelector('input[name="assetTag"]'), null);
  assert.deepEqual(sessionNumbers(), ["0", "36"]);
  await typeInput("purchasePrice", "12.50");

  await scan("not-a-tag");
  assert.equal(posts(calls).length, 0);
  assert.match(document.body.textContent ?? "", /24 hex/);
  assert.equal(document.activeElement, scanField());
  assert.ok(buzzes.includes(5));

  control.hold = true;
  await scan(EPC.toLowerCase());
  assert.equal(posts(calls).length, 1);
  assert.match(document.body.textContent ?? "", /Adding that sticker/);
  await scan(OTHER);
  assert.equal(posts(calls).length, 1, "a scan during the add does not send a second request");

  control.hold = false;
  await act(async () => {
    const resolve = control.waiters.shift();
    assert.ok(resolve);
    resolve(json({ ok: true, id: "71", message: "Asset 71 added.", demo: false }));
    await new Promise((done) => setTimeout(done, 20));
  });
  await settle();

  const first = posts(calls)[0]?.body;
  assert.equal(first?.productId, "201");
  assert.equal(first?.epc, EPC);
  assert.equal(first?.assetTag, "");
  assert.equal(first?.noAssetTag, true);
  assert.equal(first?.purchaseDate, "2026-12-17");
  assert.equal(first?.purchasePrice, "12.50");
  assert.deepEqual(sessionNumbers(), ["1", "36"]);
  assert.match(document.body.textContent ?? "", /Asset 71 added/);
  assert.equal(document.activeElement, scanField());
  assert.ok(buzzes.includes(3));

  const beforeRepeat = posts(calls).length;
  await scan(EPC);
  assert.equal(posts(calls).length, beforeRepeat);
  assert.match(document.body.textContent ?? "", /already tagged this session/);
  assert.deepEqual(sessionNumbers(), ["1", "36"]);
  assert.equal(document.activeElement, scanField());

  await scan(OTHER);
  await settle();
  assert.equal(posts(calls).at(-1)?.body?.epc, OTHER);
  assert.equal(posts(calls).at(-1)?.body?.assetTag, "");
  assert.deepEqual(sessionNumbers(), ["2", "36"]);

  control.error = "That RFID tag is already on an asset.";
  await scan(THIRD);
  await settle();
  assert.equal(document.querySelector(".wh-banner.bad")?.textContent, "That RFID tag is already on an asset.");
  assert.deepEqual(sessionNumbers(), ["2", "36"]);
  assert.equal(document.activeElement, scanField());

  await act(async () => {
    buttonNamed("Change item").click();
  });
  await pickItem("xlr", "XLR 10ft");
  assert.deepEqual(sessionNumbers(), ["0", "0"]);
  assert.doesNotMatch(document.body.textContent ?? "", /Asset 71 added/);

  await act(async () => {
    root.unmount();
  });
  container.remove();
});
