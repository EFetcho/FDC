import assert from "node:assert/strict";
import test from "node:test";
import { canOpenCables } from "./access.ts";
import { applyEdits, assertCatalogLines, calculatePackage, pushableLines, suggestAnswers } from "./calculate.ts";
import { catalogItem, requireSku, skuByName } from "./catalog.ts";
import { ledCableMath } from "./led.ts";
import {
  buildDryRun,
  cablePackageWritesEnabled,
  linePatchBody,
  linePostBody,
  pushCablePackage,
  type LassoCall,
} from "./lasso-write.ts";
import { groupRooms, parseCopies, parseDimensions } from "./rooms.ts";
import type { CablePushStore } from "./push-record.ts";
import { spareCount } from "./spares.ts";
import { buildRoomWiring, CABLE_COLORS } from "./wiring.ts";
import { layoutSheet } from "./wiring-layout.ts";
import type { GearLine, ParsedRoom, RawGroup } from "./types.ts";

function gear(name: string, quantity: number, quoteOnly = false): GearLine {
  return { productId: "1", name, quantity, quoteOnly, internalOnly: false, groupId: "g", groupName: "Room" };
}

function memoryRecords(): CablePushStore {
  const kv = new Map<string, string>();
  return {
    async get(key) {
      return kv.get(key) ?? null;
    },
    async set(key, value) {
      kv.set(key, value);
    },
    async setNx(key, value) {
      if (kv.has(key)) return false;
      kv.set(key, value);
      return true;
    },
    async del(key) {
      kv.delete(key);
    },
  };
}

function room(partial: Partial<ParsedRoom> & { gear: GearLine[] }): ParsedRoom {
  return {
    id: partial.id ?? "room",
    name: partial.name ?? "Room",
    copies: partial.copies ?? 1,
    dimensions: partial.dimensions ?? { lengthFt: 40, widthFt: 30, heightFt: 12, raw: "40' x 30' x 12'" },
    groups: partial.groups ?? [],
    gear: partial.gear,
    flowed: partial.flowed ?? [],
  };
}

test("catalog names resolve to the real Lasso ids from the cable snapshot", () => {
  assert.equal(requireSku("Cable Ramp - 5 Channel - Low Profile").id, 209072);
  assert.equal(requireSku("PC Audio Wired DI Direct Box").id, 144999);
  assert.equal(requireSku("Absen Data Main Cables (20m)").id, 276796);
  assert.equal(requireSku("Absen Power Main Cables (10m)").id, 276795);
  assert.equal(requireSku("Absen Data Jump (Short)").id, 278146);
  assert.equal(requireSku("Absen Power Jumper Cable").id, 276794);
  assert.equal(requireSku("12G SDI 5 Wire Snake - 175ft").id, 454882);
  assert.equal(requireSku("Pro Gaff Gaffers Tape").id, 191028);
  assert.equal(skuByName("Cable Ramp")?.id, 201354);
  assert.equal(catalogItem(209072)?.name, "Cable Ramp - 5 Channel - Low Profile");
});

test("spare rule: small rooms get 1, large workhorse gets 20 percent with a minimum of 2", () => {
  assert.equal(spareCount(4, "small", "workhorse"), 1);
  assert.equal(spareCount(1, "large", "workhorse"), 2);
  assert.equal(spareCount(6, "large", "workhorse"), 2);
  assert.equal(spareCount(11, "large", "workhorse"), 3);
  assert.equal(spareCount(2, "large", "specialty"), 1);
  assert.equal(spareCount(22, "large", "included"), 0);
});

test("LED wall math adds 2 extra short data and power jumpers per run", () => {
  const wall = ledCableMath(24);
  assert.ok(wall);
  assert.equal(wall?.runs, 2);
  assert.equal(wall?.mainData, 2);
  assert.equal(wall?.mainPower, 2);
  assert.equal(wall?.shortDataBase, 22);
  assert.equal(wall?.shortData, 26);
  assert.equal(wall?.shortPower, 26);
  const partial = ledCableMath(13);
  assert.equal(partial?.runs, 2);
  assert.equal(partial?.shortDataBase, 11);
  assert.equal(partial?.shortData, 15);
});

test("breakout rooms skip Lenovo PCDIs, ignore quote-only gear, and pull one spare per room", () => {
  const parsed = room({
    name: "Breakout Rooms x5",
    copies: 5,
    dimensions: { lengthFt: 32, widthFt: 24, heightFt: 10, raw: "32' x 24' x 10'" },
    gear: [
      gear("QSC K8.2 8\" Powered Active Speaker", 2),
      gear("Yamaha DM3 Digital Mixer (non-Dante)", 1),
      gear("Optoma 4,200 DLP Laser Projector - Short Throw", 1),
      gear("Lenovo Business Laptop with Pro Graphics Card", 1),
    ],
    flowed: [gear("QSC K12.2 12\" Powered Active Speaker", 4, true)],
  });
  const answers = suggestAnswers(parsed);
  assert.equal(answers.tier, "small");
  assert.equal(answers.includeFiber, false);
  const pkg = calculatePackage(parsed, { ...answers, tier: "small", powerSetup: "wall" });
  assertCatalogLines(pkg);
  assert.equal(pkg.lines.some((line) => line.name.includes("PCDI") || line.productId === 144999), false);
  assert.ok(pkg.flags.some((flag) => /quote-only|flowed/i.test(flag)));
  const xlr = pkg.lines.find((line) => /XLR Cable/.test(line.name) && line.base === 2);
  assert.ok(xlr);
  assert.equal(xlr?.spare, 1);
  assert.equal(xlr?.perRoom, 3);
  assert.equal(xlr?.quantity, 15);
  assert.equal(pkg.lines.some((line) => line.productId === 190918 || /NL4/.test(line.name)), false);
  assert.ok(pkg.lines.some((line) => /HDMI/.test(line.name)));
  assert.equal(pkg.lines.some((line) => /SDI/.test(line.name) && /Optoma|projector/i.test(line.why)), false);
  assert.ok(pkg.lines.every((line) => line.pullNote || (line.productId != null && catalogItem(line.productId))));
});

test("general session with backstage video flags stagebox and Clear-Com and uses ATEM microconverters", () => {
  const parsed = room({
    name: "General Session - Grand Saguaro Ballroom",
    dimensions: { lengthFt: 222, widthFt: 110, heightFt: 21.4, raw: "222' x 110' x 21.4'" },
    gear: [
      gear("Yamaha DM7 Digital Mixer - Full Size", 1),
      gear("Yamaha Rio 1608-D2 Dante Stagebox", 1),
      gear("JBL SRX906LA Line Array System", 12),
      gear("Blackmagic ATEM 2ME Constellation Rack SDI/HDMI Video Switcher", 1),
      gear("Epson 20k Lumen Laser Projector - EB-PU2220B", 2),
      gear("JVC 4K PTZ Robo Cam", 3),
      gear("Apple MacBook Pro 14\" 2023 M4 (Single Video Output)", 2),
      gear("Video Playback Machines (Primary & Backup)", 1),
      gear("Lenovo Business Laptop with Pro Graphics Card", 4),
      gear("Speaker Timer Kit - Large Face", 1),
      gear("ETC Colorsource CS20 Lighting Console", 1),
      gear("Chauvet EVE E-100Z Zoom LED Leko", 4),
      gear("JBL SRX906 Fly Bracket", 4),
      gear("65\" Smart TV", 2),
    ],
  });
  const answers = { ...suggestAnswers(parsed), videoControl: "boh" as const, tier: "large" as const, powerSetup: "distro" as const, flownTruss: true };
  const pkg = calculatePackage(parsed, answers);
  assertCatalogLines(pkg);
  assert.equal(pkg.lines.some((line) => /fiber/i.test(line.name)), false);
  assert.ok(pkg.flags.some((flag) => /Fiber is off/.test(flag)));
  assert.ok(pkg.flags.some((flag) => /208V/.test(flag)));
  const ethernet = pkg.lines.filter((line) => /Ethernet|CAT6|Ethercon/i.test(line.name));
  assert.ok(ethernet.some((line) => line.base >= 2 && /stagebox/i.test(line.why)));
  assert.ok(pkg.lines.some((line) => line.productId === 269484));
  assert.ok(pkg.lines.some((line) => line.productId === 145027));
  assert.ok(pkg.lines.some((line) => /SDI/.test(line.name) && /camera/i.test(line.why)));
  assert.ok(pkg.lines.some((line) => /Ethernet|CAT6|Ethercon/i.test(line.name) && /camera/i.test(line.why)));
  assert.ok(pkg.lines.some((line) => line.productId === 240070));
  assert.ok(pkg.lines.some((line) => /L21-30/.test(line.name) && line.spare === 1));
  const workhorse = pkg.lines.find((line) => line.spare >= 2 && /XLR|HDMI|SDI|Ethernet|DMX|AC /.test(line.name));
  assert.ok(workhorse);
  assert.match(workhorse?.why ?? "", /20%/);
  const arrayHome = pkg.lines.find((line) => /one XLR home run per cluster/i.test(line.why));
  assert.match(arrayHome?.why ?? "", /12 line-array cabinets in 2 clusters/);
  assert.ok(pkg.lines.some((line) => /short XLR jumper/i.test(line.why) && line.base === 10));
  assert.ok(pkg.lines.some((line) => line.productId === 144999 && line.quantity === 4));
});

test("backstage video without a stagebox or comm becomes a pull note, not a fake SKU", () => {
  const parsed = room({
    gear: [gear("Roland V-160HD Switcher", 1), gear("Yamaha DM3D Digital Mixer (Dante DM3-D)", 1)],
  });
  const pkg = calculatePackage(parsed, { ...suggestAnswers(parsed), tier: "large", videoControl: "boh", powerSetup: "distro" });
  const notes = pkg.lines.filter((line) => line.pullNote);
  assert.ok(notes.some((line) => /Stagebox/.test(line.name) && line.productId == null));
  assert.ok(notes.some((line) => /Clear-Com/.test(line.name) && line.productId == null));
});

test("5-channel SDI snake replaces long SDI runs and never exceeds the two FDC owns", () => {
  const parsed = room({
    dimensions: { lengthFt: 80, widthFt: 50, heightFt: 16, raw: "80' x 50' x 16'" },
    gear: [
      gear("Roland V-160HD Switcher", 1),
      gear("Christie DWU1075-GS 11k Laser DLP Projector", 4),
      gear("Downstage Confidence Monitor (Pair)", 1),
    ],
  });
  const answers = { ...suggestAnswers(parsed), tier: "large" as const, useSdiSnake: true, videoControl: "foh" as const };
  const pkg = calculatePackage(parsed, answers);
  const snake = pkg.lines.find((line) => line.productId === 454882);
  assert.ok(snake);
  assert.ok((snake?.quantity ?? 0) <= 2);
  assert.ok(pkg.lines.some((line) => line.productId === requireSku("Short SDI Cable    <10'").id));
});

test("fiber stays off until the room toggle is on", () => {
  const parsed = room({ gear: [gear("Roland V-160HD Switcher", 1)] });
  const off = calculatePackage(parsed, suggestAnswers(parsed));
  assert.equal(off.lines.some((line) => /Fiber/i.test(line.name)), false);
  const on = calculatePackage(parsed, { ...suggestAnswers(parsed), includeFiber: true });
  assert.ok(on.lines.some((line) => line.productId === 187582));
  assert.ok(on.lines.some((line) => line.productId === 187442));
});

test("LED package lines use the run formula plus the locked jumper extras", () => {
  const parsed = room({
    gear: [gear("Absen PL2.5 Plus V2 (500mm x 500mm) LED Panels", 24)],
  });
  const pkg = calculatePackage(parsed, { ...suggestAnswers(parsed), tier: "large", powerSetup: "distro" });
  assert.equal(pkg.lines.find((line) => line.productId === 276796)?.base, 2);
  assert.equal(pkg.lines.find((line) => line.productId === 276795)?.base, 2);
  assert.equal(pkg.lines.find((line) => line.productId === 278146)?.quantity, 26);
  assert.equal(pkg.lines.find((line) => line.productId === 276794)?.quantity, 26);
  assert.match(pkg.lines.find((line) => line.productId === 278146)?.why ?? "", /2 per run|extras/);
});

test("general session discipline groups combine into one room, and breakout copies parse", () => {
  assert.equal(parseCopies("Breakout Rooms x5"), 5);
  assert.deepEqual(parseDimensions("General Session Audio - Grand Saguaro Ballroom (222' x 110' x 21.4') (Thurs-Fri)").lengthFt, 222);
  const groups: RawGroup[] = [
    { id: "1", name: "General Session Audio - Grand Saguaro Ballroom (222' x 110' x 21.4') (Thurs-Fri)", lines: [gear("QSC K8.2 8\" Powered Active Speaker", 4)] },
    { id: "2", name: "General Session Video - Grand Saguaro Ballroom (222' x 110' x 21.4')", lines: [gear("Epson 20k Lumen Laser Projector - EB-PU2220B", 2)] },
    { id: "3", name: "General Session Scenic - Grand Saguaro Ballroom (222' x 110' x 21.4')", lines: [gear("ETC Colorsource CS20 Lighting Console", 1)] },
    { id: "4", name: "Breakout Rooms x5", lines: [gear("Optoma 4,200 DLP Laser Projector - Short Throw", 1)] },
    { id: "5", name: "Audio", lines: [gear("Yamaha DM3D Digital Mixer (Dante DM3-D)", 1, true)] },
  ];
  const rooms = groupRooms(groups);
  const ballroom = rooms.find((item) => /saguaro/i.test(item.name));
  assert.ok(ballroom);
  assert.equal(ballroom?.groups.length, 3);
  assert.equal(ballroom?.gear.length, 3);
  assert.equal(ballroom?.dimensions.lengthFt, 222);
  const breakout = rooms.find((item) => item.copies === 5);
  assert.ok(breakout);
  const discipline = rooms.find((item) => item.flowed.length === 1);
  assert.ok(discipline);
  assert.equal(discipline?.name, "General Session");
  assert.equal(discipline?.gear.length, 0);
});

test("hand edits can change quantity, swap a real SKU, and remove a line", () => {
  const parsed = room({ gear: [gear("QSC K12.2 12\" Powered Active Speaker", 2)] });
  const pkg = calculatePackage(parsed, { ...suggestAnswers(parsed), tier: "small" });
  const target = pkg.lines.find((line) => /XLR/.test(line.name));
  assert.ok(target);
  const edited = applyEdits(
    pkg,
    [{ id: target!.id, quantity: 9, notes: "Add two more for the delay hang" }],
    [{ id: "custom-1", productId: 209072, name: "Cable Ramp - 5 Channel - Low Profile", quantity: 2, notes: "Loading dock" }],
  );
  const changed = edited.lines.find((line) => line.id === target!.id);
  assert.equal(changed?.quantity, 9);
  assert.match(changed?.notes ?? "", /delay/);
  assert.ok(edited.lines.some((line) => line.productId === 209072 && line.quantity === 2));
  const removed = applyEdits(pkg, [{ id: target!.id, removed: true }], []);
  assert.equal(removed.lines.some((line) => line.id === target!.id), false);
});

test("cable writes stay off unless ENABLE_CABLE_PACKAGE_LASSO_WRITE is exactly true", () => {
  const previous = process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE;
  delete process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE;
  assert.equal(cablePackageWritesEnabled(), false);
  process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE = "TRUE";
  assert.equal(cablePackageWritesEnabled(), false);
  process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE = "true";
  assert.equal(cablePackageWritesEnabled(), true);
  if (previous === undefined) delete process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE;
  else process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE = previous;
});

test("dry-run payload is warehouse 947, internal, quote_only false, and $0", () => {
  const parsed = room({ gear: [gear("QSC K8.2 8\" Powered Active Speaker", 2)] });
  const pkg = calculatePackage(parsed, { ...suggestAnswers(parsed), tier: "small" });
  const preview = buildDryRun({ orderId: "183001", roomName: parsed.name, pkg, locked: false, orderTotal: 1200 });
  assert.ok(preview.lines.length > 0);
  for (const line of preview.lines) {
    assert.equal(line.post.warehouse, 947);
    assert.equal(line.post.internal_only, true);
    assert.equal(line.post.quote_only, false);
    assert.equal(line.post.charge_quantity, 0);
    assert.equal(line.post.rate, 0);
    assert.equal(line.post.discount_percent, 0);
    assert.equal(line.patch.rate, 0);
    assert.equal(line.patch.charge_quantity, 0);
    assert.equal(line.patch.internal_only, true);
    assert.equal(line.patch.quote_only, false);
    assert.ok(catalogItem(line.productId));
  }
  assert.deepEqual(linePatchBody(), { rate: 0, charge_quantity: 0, internal_only: true, quote_only: false });
  assert.equal(linePostBody({ orderId: "1", groupId: "2", productId: 190916, quantity: 3 }).warehouse, 947);
  assert.equal(linePostBody({ orderId: "183001", groupId: "77", productId: 190916, quantity: 3 }).order, 183001);
});

test("POST then PATCH runs only when the flag is on, and a locked order is refused", async () => {
  const previous = process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE;
  const parsed = room({ gear: [gear("QSC K8.2 8\" Powered Active Speaker", 2)] });
  const pkg = calculatePackage(parsed, { ...suggestAnswers(parsed), tier: "small", walkwayCrossings: 0 });
  const calls: LassoCall[] = [];
  const total = 5000;
  const transport = async (call: LassoCall) => {
    calls.push(call);
    if (call.method === "GET" && call.path.startsWith("/orders/")) {
      return { status: 200, body: { id: 183001, list_price: total, charge_total_locked: false } };
    }
    if (call.method === "GET" && call.path.startsWith("/order_groups")) {
      return { status: 200, body: { results: [] } };
    }
    if (call.method === "GET" && call.path.startsWith("/order_line_items")) {
      return { status: 200, body: { results: [] } };
    }
    if (call.method === "POST" && call.path === "/order_groups") {
      return { status: 201, body: { id: 77, name: call.body?.name } };
    }
    if (call.method === "POST" && call.path === "/order_line_items") {
      return { status: 201, body: [{ id: 900 + calls.length, rate: 5 }] };
    }
    if (call.method === "PATCH") return { status: 200, body: { id: 1, rate: 0 } };
    if (call.method === "DELETE") return { status: 204, body: null };
    return { status: 404, body: null };
  };

  const records = memoryRecords();
  delete process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE;
  const dry = await pushCablePackage({ orderId: "183001", roomId: "ballroom", roomName: "Ballroom", pkg, live: true }, { transport, records });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.sent, false);
  assert.equal(calls.some((call) => call.method === "POST" || call.method === "PATCH"), false);

  process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE = "true";
  calls.length = 0;
  const live = await pushCablePackage({ orderId: "183001", roomId: "ballroom", roomName: "Ballroom", pkg, live: true }, { transport, records });
  assert.equal(live.sent, true);
  const posts = calls.filter((call) => call.method === "POST" && call.path === "/order_line_items");
  const patches = calls.filter((call) => call.method === "PATCH");
  assert.equal(posts.length, patches.length);
  assert.ok(posts.length > 0);
  assert.equal(posts[0]?.body?.rate, 0);
  assert.equal(patches[0]?.body?.charge_quantity, 0);
  const postIndex = calls.findIndex((call) => call.method === "POST" && call.path === "/order_line_items");
  const patchIndex = calls.findIndex((call) => call.method === "PATCH");
  assert.ok(patchIndex === postIndex + 1);

  const lockedTransport = async (call: LassoCall) => {
    calls.push(call);
    if (call.path.startsWith("/orders/")) return { status: 200, body: { list_price: 10, charge_total_locked: true } };
    return { status: 500, body: null };
  };
  calls.length = 0;
  const locked = await pushCablePackage({ orderId: "159330", roomId: "gs", roomName: "GS", pkg, live: true }, { transport: lockedTransport, records });
  assert.equal(locked.sent, false);
  assert.match(locked.message, /locked/i);
  assert.equal(calls.some((call) => call.method !== "GET"), false);

  if (previous === undefined) delete process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE;
  else process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE = previous;
});

test("a total change after the write is reported", async () => {
  const previous = process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE;
  process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE = "true";
  const parsed = room({ gear: [gear("Tri Cube Tap", 0), gear("QSC K8.2 8\" Powered Active Speaker", 1)] });
  const pkg = calculatePackage(parsed, { ...suggestAnswers(parsed), tier: "small" });
  let reads = 0;
  const transport = async (call: LassoCall) => {
    if (call.method === "GET" && call.path.startsWith("/orders/")) {
      reads += 1;
      return { status: 200, body: { list_price: reads === 1 ? 100 : 140, charge_total_locked: false } };
    }
    if (call.method === "GET" && call.path.startsWith("/order_groups")) {
      return { status: 200, body: { results: [{ id: 5, name: "Cable Package — Room" }] } };
    }
    if (call.method === "GET" && call.path.startsWith("/order_line_items")) {
      return { status: 200, body: { results: [] } };
    }
    if (call.method === "POST") return { status: 201, body: { id: 44 } };
    if (call.method === "DELETE") return { status: 204, body: null };
    return { status: 200, body: { id: 44, rate: 0 } };
  };
  await assert.rejects(
    () => pushCablePackage({ orderId: "1", roomId: "room", roomName: "Room", pkg, live: true }, { transport, records: memoryRecords() }),
    /total changed/,
  );
  if (previous === undefined) delete process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE;
  else process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE = previous;
});

test("general session video wiring uses converters, numbered switcher ports, and a patch table", () => {
  const parsed = room({
    name: "General Session",
    gear: [
      gear("Blackmagic ATEM 2ME Constellation Rack SDI/HDMI Video Switcher", 1),
      gear("Apple MacBook Pro 14\" 2023 M4 (Single Video Output)", 2),
      gear("Video Playback Machines (Primary & Backup)", 1),
      gear("JVC 4K PTZ Robo Cam", 2),
      gear("Epson 20k Lumen Laser Projector - EB-PU2220B", 2),
      gear("Downstage Confidence Monitor (Pair)", 1),
      gear("HP Pro LED Computer Monitor", 1),
    ],
  });
  const sheet = buildRoomWiring(parsed, { ...suggestAnswers(parsed), tier: "large", videoControl: "boh" }).video;
  assert.ok(sheet);
  assert.equal(sheet?.patchModel.includes("ATEM"), true);
  assert.ok(sheet?.devices.some((device) => device.title === "PB 1"));
  assert.ok(sheet?.devices.some((device) => device.title === "GFX 1"));
  assert.ok(sheet?.devices.some((device) => /HDMI to SDI/i.test(device.model)));
  assert.ok(sheet?.devices.some((device) => device.title === "HL PJ"));
  assert.ok(sheet?.devices.some((device) => device.title === "DSM 1"));
  assert.ok(sheet?.devices.some((device) => device.title === "DSM 2"));
  assert.ok(sheet?.links.some((item) => item.kind === "sdi"));
  assert.ok(sheet?.links.some((item) => item.kind === "hdmi"));
  assert.ok(sheet?.patch.some((row) => row.band === "input" && row.source === "PB 1"));
  assert.ok(sheet?.patch.some((row) => row.band === "multiview" && row.destination === "Switcher MV"));
  assert.equal(CABLE_COLORS.hdmi, "#dc2626");
  assert.equal(CABLE_COLORS.sdi, "#2563eb");
  const layout = layoutSheet(sheet!);
  assert.ok(layout.links.every((item) => item.points.length === 4 || item.points.length === 6));
  assert.ok(layout.devices.every((device) => device.placedPorts.length > 0));
});

test("a small breakout still draws laptop, projector, and speakers without a full switcher", () => {
  const parsed = room({
    gear: [
      gear("Lenovo Business Laptop with Pro Graphics Card", 1),
      gear("Optoma 4,200 DLP Laser Projector - Short Throw", 1),
      gear("QSC K8.2 8\" Powered Active Speaker", 2),
    ],
  });
  const wiring = buildRoomWiring(parsed, { ...suggestAnswers(parsed), tier: "small" });
  assert.ok(wiring.video);
  assert.ok(wiring.video?.devices.some((device) => device.title === "GFX 1"));
  assert.ok(wiring.video?.devices.some((device) => device.title === "C PJ"));
  assert.ok(wiring.video?.links.some((item) => item.kind === "hdmi"));
  assert.equal(wiring.video?.devices.some((device) => /Micro Converter/i.test(device.model)), false);
  assert.ok(wiring.audio);
  assert.equal(wiring.audio?.devices.filter((device) => device.title.startsWith("PA ")).length, 2);
});

test("an HDMI-only switcher keeps laptop feeds on HDMI and does not invent SDI converters", () => {
  const parsed = room({
    gear: [gear("Roland VR-6HD Switcher", 1), gear("Apple MacBook Pro 14\" 2023 M4 (Single Video Output)", 1), gear("Epson 10k Laser Projector - 10,000 Lumens", 1)],
  });
  const sheet = buildRoomWiring(parsed, suggestAnswers(parsed)).video;
  assert.ok(sheet?.links.some((item) => item.kind === "hdmi"));
  assert.equal(sheet?.devices.some((device) => /HDMI to SDI/i.test(device.model)), false);
});

type MockLine = {
  id: number;
  order: number;
  order_group: number;
  product: number;
  quantity: number;
  rate: number;
  charge_quantity: number;
  internal_only: boolean;
};

function mockLasso(options?: {
  failProductId?: number;
  timeoutProductId?: number;
  hideLinesUntilRetry?: boolean;
  holdFirstPost?: Promise<void>;
}) {
  const groups: { id: number; name: string; order: number }[] = [];
  const lines: MockLine[] = [];
  const calls: LassoCall[] = [];
  let nextId = 500;
  let held = false;
  let hideLines = false;
  const transport = async (call: LassoCall) => {
    calls.push(call);
    if (call.method === "GET" && call.path.startsWith("/orders/")) {
      return { status: 200, body: { id: 183001, list_price: 5000, charge_total_locked: false } };
    }
    if (call.method === "GET" && call.path.startsWith("/order_groups")) {
      return { status: 200, body: { results: groups } };
    }
    if (call.method === "GET" && call.path.startsWith("/order_line_items")) {
      if (hideLines) return { status: 502, body: null };
      return { status: 200, body: { results: lines } };
    }
    if (call.method === "POST" && call.path === "/order_groups") {
      const created = { id: nextId++, name: String(call.body?.name ?? ""), order: Number(call.body?.order ?? 0) };
      groups.push(created);
      return { status: 201, body: created };
    }
    if (call.method === "POST" && call.path === "/order_line_items") {
      if (options?.holdFirstPost && !held) {
        held = true;
        await options.holdFirstPost;
      }
      const product = Number(call.body?.product);
      if (options?.failProductId != null && product === options.failProductId) {
        return { status: 502, body: { error: "nope" } };
      }
      const created: MockLine = {
        id: nextId++,
        order: Number(call.body?.order ?? 0),
        order_group: Number(call.body?.order_group ?? 0),
        product,
        quantity: Number(call.body?.quantity ?? 0),
        rate: 5,
        charge_quantity: 0,
        internal_only: true,
      };
      lines.push(created);
      if (options?.timeoutProductId != null && product === options.timeoutProductId) {
        if (options.hideLinesUntilRetry) hideLines = true;
        throw new Error("network timeout");
      }
      return { status: 201, body: [created] };
    }
    if (call.method === "PATCH") {
      const id = Number(call.path.split("/").pop());
      const line = lines.find((row) => row.id === id);
      if (line) {
        line.rate = 0;
        line.charge_quantity = 0;
        if (typeof call.body?.quantity === "number") line.quantity = call.body.quantity;
      }
      return { status: 200, body: { id, rate: 0 } };
    }
    if (call.method === "DELETE") {
      const id = Number(call.path.split("/").pop());
      const index = lines.findIndex((row) => row.id === id);
      if (index >= 0) lines.splice(index, 1);
      return { status: 204, body: null };
    }
    return { status: 404, body: null };
  };
  return {
    transport,
    lines,
    groups,
    calls,
    revealLines() {
      hideLines = false;
    },
  };
}

async function withWriteFlag<T>(run: () => Promise<T>): Promise<T> {
  const previous = process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE;
  process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE = "true";
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE;
    else process.env.ENABLE_CABLE_PACKAGE_LASSO_WRITE = previous;
  }
}

test("pressing Push twice does not add the same cable lines again", async () => {
  await withWriteFlag(async () => {
    const parsed = room({ gear: [gear("QSC K8.2 8\" Powered Active Speaker", 2)] });
    const pkg = calculatePackage(parsed, { ...suggestAnswers(parsed), tier: "small", walkwayCrossings: 0 });
    const desired = pushableLines(pkg);
    assert.ok(desired.length > 1);
    const lasso = mockLasso();
    const records = memoryRecords();
    const first = await pushCablePackage(
      { orderId: "183001", roomId: "ballroom", roomName: "Ballroom", pkg, live: true },
      { transport: lasso.transport, records },
    );
    assert.equal(first.sent, true);
    assert.equal(first.added.length, desired.length);
    assert.equal(first.alreadyThere.length, 0);
    assert.equal(lasso.lines.length, desired.length);

    const second = await pushCablePackage(
      { orderId: "183001", roomId: "ballroom", roomName: "Ballroom", pkg, live: true },
      { transport: lasso.transport, records },
    );
    assert.equal(second.sent, true);
    assert.equal(second.added.length, 0);
    assert.equal(second.alreadyThere.length, desired.length);
    assert.equal(lasso.lines.length, desired.length);
    assert.match(second.message, /Already on the order/);
  });
});

test("a retry after a timeout does not duplicate the line Lasso already created", async () => {
  await withWriteFlag(async () => {
    const parsed = room({ gear: [gear("QSC K8.2 8\" Powered Active Speaker", 2)] });
    const pkg = calculatePackage(parsed, { ...suggestAnswers(parsed), tier: "small", walkwayCrossings: 0 });
    const desired = pushableLines(pkg);
    const timeoutProductId = desired[0]?.productId as number;
    const lasso = mockLasso({ timeoutProductId, hideLinesUntilRetry: true });
    const records = memoryRecords();
    const first = await pushCablePackage(
      { orderId: "183001", roomId: "ballroom", roomName: "Ballroom", pkg, live: true },
      { transport: lasso.transport, records },
    );
    assert.equal(first.sent, false);
    assert.equal(first.failed.length, 1);
    assert.equal(lasso.lines.filter((line) => line.product === timeoutProductId).length, 1);

    lasso.revealLines();
    const retry = await pushCablePackage(
      { orderId: "183001", roomId: "ballroom", roomName: "Ballroom", pkg, live: true },
      { transport: lasso.transport, records },
    );
    assert.equal(retry.sent, true);
    assert.equal(lasso.lines.length, desired.length);
    assert.equal(lasso.lines.filter((line) => line.product === timeoutProductId).length, 1);
    assert.ok(retry.alreadyThere.some((line) => line.productId === timeoutProductId));
  });
});

test("a failure midway rolls back lines from that run, and a retry does not duplicate", async () => {
  await withWriteFlag(async () => {
    const parsed = room({ gear: [gear("QSC K8.2 8\" Powered Active Speaker", 2)] });
    const pkg = calculatePackage(parsed, { ...suggestAnswers(parsed), tier: "small", walkwayCrossings: 0 });
    const desired = pushableLines(pkg);
    assert.ok(desired.length > 2);
    const failProductId = desired[2]?.productId as number;
    const lasso = mockLasso({ failProductId });
    const records = memoryRecords();
    const failed = await pushCablePackage(
      { orderId: "183001", roomId: "ballroom", roomName: "Ballroom", pkg, live: true },
      { transport: lasso.transport, records },
    );
    assert.equal(failed.sent, false);
    assert.equal(failed.failed.length, 1);
    assert.equal(failed.rolledBack, true);
    assert.equal(lasso.lines.length, 0);
    assert.match(failed.message, /Added 0/);
    assert.match(failed.message, /Failed: 1/);

    const retryLasso = mockLasso();
    retryLasso.groups.push(...lasso.groups);
    const retry = await pushCablePackage(
      { orderId: "183001", roomId: "ballroom", roomName: "Ballroom", pkg, live: true },
      { transport: retryLasso.transport, records },
    );
    assert.equal(retry.sent, true);
    assert.equal(retry.added.length, desired.length);
    assert.equal(retryLasso.lines.length, desired.length);
  });
});

test("a concurrent push for the same room is refused while the first is running", async () => {
  await withWriteFlag(async () => {
    const parsed = room({ gear: [gear("QSC K8.2 8\" Powered Active Speaker", 2)] });
    const pkg = calculatePackage(parsed, { ...suggestAnswers(parsed), tier: "small", walkwayCrossings: 0 });
    let release: () => void = () => undefined;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const lasso = mockLasso({ holdFirstPost: hold });
    const records = memoryRecords();
    const first = pushCablePackage(
      { orderId: "183001", roomId: "ballroom", roomName: "Ballroom", pkg, live: true },
      { transport: lasso.transport, records },
    );
    const started = Date.now();
    while (!lasso.calls.some((call) => call.method === "POST" && call.path === "/order_line_items") && Date.now() - started < 1000) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await assert.rejects(
      () =>
        pushCablePackage(
          { orderId: "183001", roomId: "ballroom", roomName: "Ballroom", pkg, live: true },
          { transport: lasso.transport, records },
        ),
      /already running/,
    );
    release();
    const done = await first;
    assert.equal(done.sent, true);
  });
});

test("cable access is Eric and warehouse staff, never the kiosk or sales-only accounts", () => {
  assert.equal(canOpenCables({ email: "fetcho@firstduecom.com", role: "ADMIN" }), true);
  assert.equal(canOpenCables({ email: "nix@firstduecom.com", role: "WAREHOUSE" }), true);
  assert.equal(canOpenCables({ email: "ochoa@firstduecom.com", role: "WAREHOUSE" }), true);
  assert.equal(canOpenCables({ email: "dajnowski@firstduecom.com", role: "SALES" }), false);
  assert.equal(canOpenCables({ email: "warehouse-kiosk@local", role: "WAREHOUSE", source: "kiosk" }), false);
  assert.equal(canOpenCables({ email: "sales@firstduecom.com", role: "SALES" }), false);
  assert.equal(canOpenCables({ email: "demo@fdcav.com", role: "SALES", demo: true }), true);
});
