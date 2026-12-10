import assert from "node:assert/strict";
import test from "node:test";
import { store } from "../store.ts";
import { canSeeTask, dueBucket } from "./model.ts";
import {
  createNativeTask,
  loadNativeBoard,
  readNativeTask,
  readTaskAudit,
  shareTaskList,
  taskAuditKey,
  taskRecordKey,
  taskSlackKey,
  updateNativeTask,
} from "./native.ts";

const ERIC = "fetcho@fdcav.com";
const NIX = "nix@firstduecom.com";
const NOW = new Date("2026-12-10T15:00:00.000Z");

test("task keys stay in tasks:v2 and away from crm and warehouse", () => {
  const id = "nt_abc12345";
  for (const key of [taskRecordKey(id), taskAuditKey(id), taskSlackKey("RecABC123")]) {
    assert.equal(key.startsWith("tasks:v2:"), true);
    assert.equal(key.includes("crm:"), false);
    assert.equal(key.includes("warehouse:"), false);
  }
});

test("a task keeps an audit trail of create, edit, and complete", async () => {
  const created = await createNativeTask({
    actor: ERIC,
    title: "Confirm the dock",
    notes: "",
    assignee: ERIC,
    dueDate: "2026-12-09",
    list: "Inbox",
    now: NOW,
  });
  assert.equal(created.version, 1);
  assert.equal(created.createdBy, ERIC);
  const renamed = await updateNativeTask(created.id, ERIC, { title: "Confirm the dock time", notes: "Call Lena." }, NOW);
  assert.equal(renamed.version, 2);
  const done = await updateNativeTask(created.id, ERIC, { status: "done" }, NOW);
  assert.equal(done.status, "done");
  assert.equal(done.completedAt, NOW.toISOString());
  const audit = await readTaskAudit(created.id);
  assert.deepEqual(
    audit.map((entry) => entry.action),
    ["create", "update", "complete"],
  );
  assert.equal(audit[1]?.actor, ERIC);
  assert.equal(audit[1]?.changes.some((change) => change.field === "title" && change.to === "Confirm the dock time"), true);
  assert.equal(audit[2]?.changes.some((change) => change.field === "status" && change.to === "done"), true);
});

test("concurrent edits keep both field changes", async () => {
  const created = await createNativeTask({ actor: ERIC, title: "Load in", assignee: ERIC, now: NOW });
  await Promise.all([
    updateNativeTask(created.id, ERIC, { title: "Load in confirmed" }, new Date("2026-12-10T15:01:00.000Z")),
    updateNativeTask(created.id, ERIC, { notes: "Call the dock." }, new Date("2026-12-10T15:01:00.000Z")),
  ]);
  const saved = await readNativeTask(created.id);
  assert.equal(saved?.title, "Load in confirmed");
  assert.equal(saved?.notes, "Call the dock.");
  assert.ok((saved?.version ?? 0) >= 3);
  const fields = (await readTaskAudit(created.id)).flatMap((entry) => entry.changes.map((change) => change.field));
  assert.equal(fields.includes("title"), true);
  assert.equal(fields.includes("notes"), true);
});

test("a losing write does not append an audit entry", async () => {
  const created = await createNativeTask({ actor: ERIC, title: "One write", assignee: ERIC, now: NOW });
  const raw = await store.get(taskRecordKey(created.id));
  assert.ok(raw);
  const current = JSON.parse(raw) as { version: number };
  const changed = { ...JSON.parse(raw), title: "Saved", version: current.version + 1 };
  const won = await store.swap({
    key: taskRecordKey(created.id),
    expectedVersion: current.version,
    value: JSON.stringify(changed),
    auditKey: taskAuditKey(created.id),
    auditEntry: JSON.stringify({ at: NOW.toISOString(), actor: ERIC, action: "update", changes: [{ field: "title", from: "One write", to: "Saved" }] }),
  });
  const lost = await store.swap({
    key: taskRecordKey(created.id),
    expectedVersion: current.version,
    value: JSON.stringify({ ...changed, title: "Lost" }),
    auditKey: taskAuditKey(created.id),
    auditEntry: JSON.stringify({ at: NOW.toISOString(), actor: ERIC, action: "update", changes: [{ field: "title", from: "One write", to: "Lost" }] }),
  });
  assert.equal(won.ok, true);
  assert.deepEqual(lost, { ok: false, reason: "conflict" });
  const audit = await readTaskAudit(created.id);
  assert.equal(audit.some((entry) => entry.changes.some((change) => change.to === "Lost")), false);
  assert.equal((await readNativeTask(created.id))?.title, "Saved");
});

test("people see assigned tasks and shared lists, and the owner sees all", async () => {
  const stamp = `crew-${Date.now().toString(36)}`;
  const list = `Crew ${stamp}`;
  const assigned = await createNativeTask({ actor: ERIC, title: `Assigned ${stamp}`, assignee: NIX, list, now: NOW });
  const shared = await createNativeTask({ actor: ERIC, title: `Shared ${stamp}`, assignee: ERIC, list, now: NOW });
  const secret = await createNativeTask({ actor: ERIC, title: `Secret ${stamp}`, assignee: ERIC, list: `Private ${stamp}`, now: NOW });
  const nix = { email: NIX, name: "John Nix", owner: false };
  const before = await loadNativeBoard(nix, "2026-12-10");
  assert.equal(before.tasks.some((task) => task.id === assigned.id), true);
  assert.equal(before.tasks.some((task) => task.id === shared.id), false);
  await shareTaskList(list, [NIX], ERIC, NOW);
  const after = await loadNativeBoard(nix, "2026-12-10");
  assert.equal(after.tasks.some((task) => task.id === shared.id), true);
  assert.equal(after.tasks.some((task) => task.id === secret.id), false);
  const owner = await loadNativeBoard({ email: ERIC, name: "Eric Fetcho", owner: true }, "2026-12-10");
  assert.equal(owner.tasks.some((task) => task.id === secret.id), true);
  assert.equal(owner.tasks.some((task) => task.id === shared.id), true);
  assert.equal(canSeeTask(secret, nix, []), false);
  assert.equal(canSeeTask(secret, { email: ERIC, owner: true }, []), true);
});

test("open tasks group into overdue, today, and upcoming", () => {
  const today = "2026-12-10";
  assert.equal(dueBucket({ dueDate: "2026-12-09", status: "todo" }, today), "overdue");
  assert.equal(dueBucket({ dueDate: today, status: "in_progress" }, today), "today");
  assert.equal(dueBucket({ dueDate: "2026-12-12", status: "waiting" }, today), "upcoming");
  assert.equal(dueBucket({ dueDate: null, status: "todo" }, today), "none");
  assert.equal(dueBucket({ dueDate: "2026-12-01", status: "done" }, today), "done");
});
