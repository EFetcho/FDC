/**
 * Preview or import the Slack Inbox into the dashboard task list.
 *
 * Dry run is the default. This does not change the Slack list.
 * It only reads a JSON file, or, with --fetch, reads the Inbox through the existing Slack connection.
 *
 *   npx tsx scripts/import-slack-tasks.ts --file ./inbox.json
 *   npx tsx scripts/import-slack-tasks.ts --file ./inbox.json --apply --yes
 *   npx tsx scripts/import-slack-tasks.ts --fetch
 *
 * --apply does nothing unless --yes is also present.
 * Do not point this at production Redis until the dry run looks right.
 * Add missing people in lib/tasks/assignee-map.ts, or pass --map extra.json.
 */
import { readFileSync } from "fs";
import { dateKey } from "../lib/time";
import { loadBoard } from "../lib/tasks/slack";
import {
  applyImport,
  lookupImported,
  planImport,
  rowFromSlackTask,
  unmappedAssignees,
  type SlackImportRow,
} from "../lib/tasks/import";

function arg(name: string): string | null {
  const index = process.argv.indexOf(name);
  if (index < 0) return null;
  return process.argv[index + 1] ?? null;
}

function flag(name: string): boolean {
  return process.argv.includes(name);
}

function readRows(file: string): SlackImportRow[] {
  const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
  const rows = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" && Array.isArray((parsed as { rows?: unknown }).rows) ? (parsed as { rows: unknown[] }).rows : null;
  if (!rows) throw new Error("The file needs a JSON array of tasks, or { \"rows\": [] }.");
  return rows.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as SlackImportRow;
    if (typeof row.slackRecordId !== "string") return [];
    return [row];
  });
}

function readMap(file: string | null): Record<string, string> | undefined {
  if (!file) return undefined;
  const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("--map needs a JSON object of Slack id to email.");
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === "string") next[key] = value;
  }
  return next;
}

async function rowsFromSlack(): Promise<SlackImportRow[]> {
  const board = await loadBoard(dateKey(new Date()), { fresh: true });
  if (board.error) throw new Error(board.error);
  return board.tasks.map((task) => rowFromSlackTask(task, board.schema));
}

async function main(): Promise<void> {
  const file = arg("--file");
  const fetchSlack = flag("--fetch");
  const apply = flag("--apply");
  const yes = flag("--yes");
  if (!file && !fetchSlack) {
    console.log("Pass --file inbox.json to preview a saved export, or --fetch to read the Slack Inbox.");
    console.log("Nothing was written.");
    process.exitCode = 1;
    return;
  }
  if (file && fetchSlack) throw new Error("Use --file or --fetch, not both.");
  const rows = file ? readRows(file) : await rowsFromSlack();
  const existing = await lookupImported(rows);
  const items = planImport(rows, { mapping: readMap(arg("--map")), existing });
  const unmapped = unmappedAssignees(items);
  console.log(`Tasks in this file: ${rows.length}`);
  console.log(`Would add: ${items.filter((item) => item.action === "create").length}`);
  console.log(`Would fill an assignee: ${items.filter((item) => item.action === "fill-assignee").length}`);
  console.log(`Already imported: ${items.filter((item) => item.action === "skip").length}`);
  console.log(`Invalid: ${items.filter((item) => item.action === "invalid").length}`);
  if (unmapped.length === 0) console.log("Every assignee mapped to a dashboard email.");
  else {
    console.log("Unmapped Slack users (left unassigned):");
    for (const item of unmapped) console.log(`  ${item.slackId} on ${item.count} ${item.count === 1 ? "task" : "tasks"}`);
  }
  for (const item of items) {
    if (item.warnings.length === 0 || item.action === "skip") continue;
    console.log(`- ${item.title}: ${item.warnings.join(" ")}`);
  }
  if (!apply) {
    console.log("Dry run only. Nothing was saved. Pass --apply --yes to write these tasks.");
    return;
  }
  if (!yes) {
    console.log("Refusing to write. Pass --apply --yes after the dry run looks right.");
    process.exitCode = 2;
    return;
  }
  const actor = arg("--actor") || "fetcho@fdcav.com";
  const result = await applyImport(items, actor);
  console.log(`Added ${result.created}. Filled ${result.filled}. Skipped ${result.skipped}. Invalid ${result.invalid}. Failed ${result.failed.length}.`);
  for (const failure of result.failed) console.log(`  ${failure.slackRecordId}: ${failure.message}`);
  if (result.failed.length > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
