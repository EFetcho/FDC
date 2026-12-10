import assert from "node:assert/strict";
import test from "node:test";
import { buildDigests, runTaskDigest, tasksDigestEnabled, type DigestMessage } from "./digest.ts";
import type { NativeTask } from "./model.ts";

function task(partial: Partial<NativeTask> & Pick<NativeTask, "id" | "title" | "dueDate" | "assignee">): NativeTask {
  return {
    notes: "",
    createdBy: "fetcho@fdcav.com",
    priority: "normal",
    status: "todo",
    list: "Inbox",
    links: { lassoEventId: null, crmDealId: null },
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    completedAt: null,
    slackRecordId: null,
    version: 1,
    ...partial,
  };
}

test("the digest stays off unless TASKS_DIGEST_ENABLED is set", async () => {
  assert.equal(tasksDigestEnabled({} as NodeJS.ProcessEnv), false);
  assert.equal(tasksDigestEnabled({ TASKS_DIGEST_ENABLED: "false" } as NodeJS.ProcessEnv), false);
  assert.equal(tasksDigestEnabled({ TASKS_DIGEST_ENABLED: "1" } as NodeJS.ProcessEnv), true);
  let loaded = false;
  let sent = 0;
  const off = await runTaskDigest({
    env: {} as NodeJS.ProcessEnv,
    loadTasks: async () => {
      loaded = true;
      return [];
    },
    send: async () => {
      sent += 1;
    },
  });
  assert.deepEqual(off, { enabled: false, sent: 0, failed: 0, skipped: 0 });
  assert.equal(loaded, false);
  assert.equal(sent, 0);
});

test("each person gets overdue, today, and upcoming tasks", () => {
  const today = "2026-12-10";
  const messages = buildDigests(
    [
      task({ id: "nt_overdue1", title: "Confirm load-in", dueDate: "2026-12-08", assignee: "fetcho@fdcav.com" }),
      task({ id: "nt_today001", title: "Send the quote", dueDate: today, assignee: "fetcho@fdcav.com" }),
      task({ id: "nt_soon0001", title: "Order packs", dueDate: "2026-12-12", assignee: "nix@firstduecom.com", list: "Shop" }),
      task({ id: "nt_later001", title: "Next month", dueDate: "2027-02-01", assignee: "fetcho@fdcav.com" }),
      task({ id: "nt_done0001", title: "Paid", dueDate: "2026-12-08", assignee: "fetcho@fdcav.com", status: "done" }),
      task({ id: "nt_nodate01", title: "Someday", dueDate: null, assignee: "nix@firstduecom.com" }),
    ],
    today,
  );
  const eric = messages.find((message) => message.to === "fetcho@fdcav.com");
  const nix = messages.find((message) => message.to === "nix@firstduecom.com");
  assert.ok(eric);
  assert.equal(eric?.overdue, 1);
  assert.equal(eric?.today, 1);
  assert.equal(eric?.upcoming, 0);
  assert.equal(eric?.text.includes("Confirm load-in"), true);
  assert.equal(eric?.text.includes("Paid"), false);
  assert.equal(eric?.text.includes("Next month"), false);
  assert.equal(nix?.upcoming, 1);
  assert.equal(nix?.text.includes("Shop"), true);
  assert.equal(nix?.text.includes("no due date"), true);
  assert.equal(messages.every((message) => message.subject === "Tasks for Dec 10"), true);
});

test("a failed send is counted and does not stop the next person", async () => {
  const tasks = [
    task({ id: "nt_ericmail", title: "Eric's task", dueDate: "2026-12-10", assignee: "fetcho@fdcav.com" }),
    task({ id: "nt_nixmail", title: "Nix's task", dueDate: "2026-12-10", assignee: "nix@firstduecom.com" }),
  ];
  const delivered: DigestMessage[] = [];
  const result = await runTaskDigest({
    env: { TASKS_DIGEST_ENABLED: "yes" } as NodeJS.ProcessEnv,
    today: "2026-12-10",
    loadTasks: async () => tasks,
    send: async (_from, message) => {
      if (message.to === "fetcho@fdcav.com") throw new Error("mailbox full");
      delivered.push(message);
    },
  });
  assert.equal(result.enabled, true);
  assert.equal(result.sent, 1);
  assert.equal(result.failed, 1);
  assert.equal(delivered[0]?.to, "nix@firstduecom.com");
});
