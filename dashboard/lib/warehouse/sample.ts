import { addDays, dateKey, zonedDateTime } from "../time";
import type { WarehouseOrder } from "./orders";
import { assessAsset, assetView, manufacturerSerialFrom, type LookupReady, type LookupStop } from "./rfid";

export type SampleAsset = Record<string, unknown>;

export function sampleOrders(todayKey = dateKey(new Date())): WarehouseOrder[] {
  const at = (offset: number, hour: number, minute: number) => zonedDateTime(addDays(todayKey, offset), hour, minute).toISOString();
  return [
    {
      id: "sample-parkview",
      name: "Parkview Summit",
      eventName: "",
      eventId: "",
      client: "Parkview Health",
      statusId: 2407,
      prepStart: at(0, 8, 0),
      leavesAt: at(0, 11, 30),
      returnAt: at(1, 16, 0),
    },
    {
      id: "sample-komets",
      name: "Komets Watch Party",
      eventName: "",
      eventId: "",
      client: "Komets Hockey",
      statusId: 2407,
      prepStart: at(1, 7, 30),
      leavesAt: at(1, 10, 0),
      returnAt: at(2, 21, 0),
    },
    {
      id: "sample-foellinger",
      name: "Foellinger Kickoff",
      eventName: "",
      eventId: "",
      client: "Foellinger Foundation",
      statusId: 2407,
      prepStart: at(2, 9, 0),
      leavesAt: at(2, 13, 0),
      returnAt: at(3, 15, 0),
    },
    {
      id: "sample-embassy",
      name: "Embassy Spring Gala",
      eventName: "",
      eventId: "",
      client: "Embassy Theatre",
      statusId: 2407,
      prepStart: at(-2, 9, 0),
      leavesAt: at(-2, 12, 0),
      returnAt: at(0, 16, 30),
    },
    {
      id: "sample-botanical",
      name: "Botanical Fundraiser",
      eventName: "",
      eventId: "",
      client: "Foellinger-Freimann Botanical",
      statusId: 2406,
      prepStart: at(0, 14, 0),
      leavesAt: at(0, 17, 0),
      returnAt: at(1, 12, 0),
    },
    {
      id: "sample-sweetwater",
      name: "Sweetwater Holiday Party",
      eventName: "",
      eventId: "",
      client: "Sweetwater",
      statusId: 3136,
      prepStart: at(0, 6, 0),
      leavesAt: at(0, 8, 0),
      returnAt: at(0, 18, 0),
    },
    {
      id: "sample-cancelled",
      name: "Cancelled Council Reception",
      eventName: "",
      eventId: "",
      client: "City of Fort Wayne",
      statusId: 2408,
      prepStart: at(1, 9, 0),
      leavesAt: at(1, 11, 0),
      returnAt: at(1, 20, 0),
    },
  ];
}

export function sampleGroups(orderId: string): unknown[] {
  if (orderId !== "sample-parkview" && orderId !== "sample-embassy" && orderId !== "sample-komets" && orderId !== "sample-foellinger" && orderId !== "sample-botanical") {
    return [];
  }
  return [
    { id: `${orderId}-audio`, name: "Audio", order: orderId },
    { id: `${orderId}-video`, name: "Video", order: orderId },
  ];
}

export function sampleLines(orderId: string): unknown[] {
  return [
    { id: `${orderId}-1`, order: orderId, order_group: `${orderId}-audio`, product_name: "QSC K12.2", quantity: 4 },
    { id: `${orderId}-2`, order: orderId, order_group: `${orderId}-audio`, product_name: "Shure SM58", quantity: 6 },
    { id: `${orderId}-3`, order: orderId, order_group: `${orderId}-video`, product_name: "Epson L690U", quantity: 2 },
    { id: `${orderId}-4`, order: orderId, order_group: `${orderId}-video`, product_name: "Fast Fold screen 9x16", quantity: 1 },
    { id: `${orderId}-5`, order: orderId, order_group: `${orderId}-audio`, product_name: "Spare XLR", quantity: 0 },
  ];
}

export function sampleAssets(): SampleAsset[] {
  return [
    { id: "sample-qsc", product_name: "QSC K12.2", asset_serial_code: "FD-QSC-1001", status: "Available" },
    { id: "sample-epson", product_name: "Epson L690U", asset_serial_code: "FD-EPSON-2002", status: "Available", manufacturer_serial_number: "Epson Mini PJs" },
    { id: "sample-airtag", product_name: "AirTag case", asset_serial_code: "FD-TAG-F1", status: "Available", manufacturer_serial_number: "AirTags F1" },
    { id: "sample-workbox", product_name: "Show Workbox", asset_serial_code: "E280116060000209A1B2C3D4", status: "Available" },
    { id: "sample-out", product_name: "Shure ULXD", asset_serial_code: "FD-OUT-9", status: "Out", order_id: 4401 },
    { id: "sample-filled", product_name: "Road case", asset_serial_code: "FD-FILL-1", status: "Filled" },
    { id: "sample-returning", product_name: "LED wall tile", asset_serial_code: "FD-RET-1", status: "Returning" },
    { id: "sample-onorder", product_name: "Mackie DL32R", asset_serial_code: "FD-ORDER-1", status: "Available", order_id: 4502 },
    { id: "sample-dup-a", product_name: "Duplex mic A", asset_serial_code: "FD-DUP", status: "Available" },
    { id: "sample-dup-b", product_name: "Duplex mic B", asset_serial_code: "FD-DUP", status: "Available" },
    {
      id: "sample-converted",
      product_name: "Converted wedge",
      asset_serial_code: "E280116060000209A1B2C3D6",
      status: "Available",
      manufacturer_serial_number: "012345 Old tag 77",
      warehouse_name: "Main shop",
    },
    {
      id: "sample-converted-b",
      product_name: "Second wedge",
      asset_serial_code: "FD-OLD-2",
      status: "Out",
      manufacturer_serial_number: "77 spare tag",
    },
  ];
}

export function findSampleAssets(code: string): SampleAsset[] {
  const needle = code.trim().toLowerCase();
  return sampleAssets().filter((asset) => String(asset.asset_serial_code).toLowerCase() === needle);
}

export function findSampleByAssetTag(code: string): SampleAsset[] {
  const needle = code.trim().toLowerCase();
  if (!needle) return [];
  return sampleAssets().filter((asset) => {
    const tag = asset.manufacturer_serial_number;
    return typeof tag === "string" && tag.trim().toLowerCase() === needle;
  });
}

export function sampleLookup(code: string): LookupStop | LookupReady {
  const matches = findSampleAssets(code);
  if (matches.length === 0) {
    return { ok: false, tone: "error", message: "No asset uses that barcode." };
  }
  if (matches.length > 1) {
    return { ok: false, tone: "duplicate", message: "More than one asset uses that barcode. Stop and check it in Lasso." };
  }
  const record = matches[0];
  const view = assetView(record);
  if (!view) return { ok: false, tone: "error", message: "That asset record is missing an id." };
  return assessAsset(view, manufacturerSerialFrom(record), code.trim());
}

export function sampleTagTaken(epc: string, exceptId: string): boolean {
  const needle = epc.trim().toLowerCase();
  return sampleAssets().some((asset) => String(asset.id) !== exceptId && String(asset.asset_serial_code).toLowerCase() === needle);
}
