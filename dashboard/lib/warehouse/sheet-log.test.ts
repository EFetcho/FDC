import assert from "node:assert/strict";
import test from "node:test";
import type { RfidChange } from "./changelog.ts";
import { formatSheetTimestamp, postRfidSheetLog, scheduleRfidSheetLog, sheetLogFromChange } from "./sheet-log.ts";

function change(partial: Partial<RfidChange> = {}): RfidChange {
  return {
    id: "c1",
    at: "2026-12-08T00:45:00.000Z",
    actorEmail: "nate.ochoa@fdcav.com",
    actorName: "Nate Ochoa",
    assetId: "sample-epson",
    productName: "Epson Mini PJ",
    action: "convert",
    dryRun: true,
    lassoWrite: false,
    serialConfirmed: null,
    stencilKnown: true,
    stencilSource: "api",
    before: { assetSerialCode: "FD-EPSON-2002", stencil: "Epson Mini PJs" },
    after: { assetSerialCode: "E280116060000209A1B2C3D5", stencil: "FD-EPSON-2002 Epson Mini PJs" },
    payload: { method: "PATCH", url: "https://example.test/item", body: {} },
    ...partial,
  };
}

function restore(name: string, value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

test("sheet timestamp is Eastern Time with seconds", () => {
  assert.equal(formatSheetTimestamp(new Date("2026-12-08T00:45:00.000Z")), "12/7/2026, 7:45:00 PM");
});

test("a dry run and an undo keep the barcode and the RFID in the same columns", () => {
  const previous = process.env.LASSO_WRITES_ENABLED;
  delete process.env.LASSO_WRITES_ENABLED;
  const row = sheetLogFromChange(change(), "Dry run.", new Date("2026-12-08T00:45:00.000Z"));
  assert.equal(row.action, "dry run");
  assert.equal(row.lasso_write, "dry run");
  assert.equal(row.user, "Nate Ochoa <nate.ochoa@fdcav.com>");
  assert.equal(row.old_barcode, "FD-EPSON-2002");
  assert.equal(row.new_rfid, "E280116060000209A1B2C3D5");
  assert.equal(row.old_stencil, "Epson Mini PJs");
  assert.equal(row.new_stencil, "FD-EPSON-2002 Epson Mini PJs");
  assert.equal(row.item_name, "Epson Mini PJ");
  assert.equal(row.notes, "Dry run.");
  const undo = sheetLogFromChange(
    change({
      action: "undo",
      before: { assetSerialCode: "E280116060000209A1B2C3D5", stencil: "FD-EPSON-2002 Epson Mini PJs" },
      after: { assetSerialCode: "FD-EPSON-2002", stencil: "Epson Mini PJs" },
    }),
    "Undo of c1.",
    new Date("2026-12-08T00:45:00.000Z"),
  );
  assert.equal(undo.action, "undo");
  assert.equal(undo.old_barcode, "FD-EPSON-2002");
  assert.equal(undo.new_rfid, "E280116060000209A1B2C3D5");
  process.env.LASSO_WRITES_ENABLED = "true";
  const live = { dryRun: false, lassoWrite: true } as const;
  assert.equal(sheetLogFromChange(change({ ...live, actorEmail: "fetcho@firstduecom.com", actorName: "Eric Fetcho" })).lasso_write, "live");
  assert.equal(sheetLogFromChange(change({ ...live, actorEmail: "nix@firstduecom.com", actorName: "John Nix" })).lasso_write, "live");
  assert.equal(sheetLogFromChange(change({ ...live, actorEmail: "ochoa@firstduecom.com", actorName: "Nate Ochoa" })).lasso_write, "live");
  assert.equal(sheetLogFromChange(change({ ...live, actorEmail: "ochoa@fdcav.com", actorName: "Nate Ochoa" })).lasso_write, "dry run");
  assert.equal(sheetLogFromChange(change({ ...live, actorEmail: "fetcho@fdcav.com" })).action, "convert");
  delete process.env.LASSO_WRITES_ENABLED;
  assert.equal(sheetLogFromChange(change({ ...live, actorEmail: "fetcho@firstduecom.com", actorName: "Eric Fetcho" })).lasso_write, "dry run");
  restore("LASSO_WRITES_ENABLED", previous);
});

test("the sheet post is skipped when the webhook is not configured", async () => {
  const previousUrl = process.env.RFID_LOG_WEBHOOK_URL;
  const previousSecret = process.env.RFID_LOG_SECRET;
  delete process.env.RFID_LOG_WEBHOOK_URL;
  delete process.env.RFID_LOG_SECRET;
  let called = false;
  await postRfidSheetLog(sheetLogFromChange(change()), {
    fetchImpl: async () => {
      called = true;
      throw new Error("network");
    },
  });
  assert.equal(called, false);
  restore("RFID_LOG_WEBHOOK_URL", previousUrl);
  restore("RFID_LOG_SECRET", previousSecret);
});

test("the sheet post sends JSON and does not throw when Zapier fails", async () => {
  const previousUrl = process.env.RFID_LOG_WEBHOOK_URL;
  const previousSecret = process.env.RFID_LOG_SECRET;
  process.env.RFID_LOG_WEBHOOK_URL = "https://hooks.zapier.com/hooks/catch/example";
  process.env.RFID_LOG_SECRET = "sheet-secret";
  const errors: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  };
  let body = "";
  let contentType = "";
  await postRfidSheetLog(sheetLogFromChange(change(), "", new Date("2026-12-08T00:45:00.000Z")), {
    timeoutMs: 50,
    fetchImpl: async (_url, init) => {
      contentType = String((init?.headers as Record<string, string>)["content-type"]);
      body = String(init?.body);
      return new Response("no", { status: 500 });
    },
  });
  await postRfidSheetLog(sheetLogFromChange(change()), {
    timeoutMs: 20,
    fetchImpl: async () => {
      throw new Error("down");
    },
  });
  console.error = original;
  const parsed = JSON.parse(body) as { secret: string; action: string; timestamp: string };
  assert.equal(contentType, "application/json");
  assert.equal(parsed.secret, "sheet-secret");
  assert.equal(parsed.action, "dry run");
  assert.equal(parsed.timestamp, "12/7/2026, 7:45:00 PM");
  assert.equal(errors.length, 2);
  assert.match(errors[1], /down/);
  assert.equal(body.includes("RFID_LOG_SECRET"), false);
  restore("RFID_LOG_WEBHOOK_URL", previousUrl);
  restore("RFID_LOG_SECRET", previousSecret);
});

test("scheduling the sheet log does not wait for the post", () => {
  let started = false;
  scheduleRfidSheetLog(sheetLogFromChange(change()), () => {
    started = true;
  });
  assert.equal(started, true);
});
