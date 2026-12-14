"use client";

import { useMemo, useState, type FormEvent } from "react";
import { formatDayLabel } from "../../lib/time";
import {
  TASK_GROUPS,
  applyPatch,
  filterTasks,
  formatMentions,
  optionLabel,
  restoreMentions,
  sortTasks,
  taskGroup,
  type CompletionFilter,
  type Member,
  type Task,
  type TaskGroupId,
  type TaskPatch,
  type TasksBoard,
} from "../../lib/tasks/schema";

async function send(url: string, method: "GET" | "POST" | "PATCH", body?: unknown): Promise<TasksBoard> {
  const response = await fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await response.json().catch(() => ({}))) as TasksBoard & { error?: string };
  if (!response.ok) throw new Error(data.error || "That did not save.");
  return data;
}

function nameOf(members: Member[], id: string | null): string {
  if (!id) return "Unassigned";
  return members.find((member) => member.id === id)?.name ?? "Unknown person";
}

function mentionName(members: Member[], id: string): string | null {
  return members.find((member) => member.id === id)?.name?.trim() || null;
}

function hasDoneColumn(board: TasksBoard): boolean {
  return Boolean(board.schema.completedColumnId || board.schema.doneCheckboxColumnId || board.demo);
}

function dueHint(board: TasksBoard): string {
  if (board.schema.dueColumnId && board.schema.dueFallbackColumnId) {
    return "Showing the other Due date column. Saving a date writes both due date columns.";
  }
  return "Showing the other Due date column. Saving a date writes the to-do due date.";
}

function firstGroup(tasks: Task[], today: string): TaskGroupId {
  const open = tasks.filter((task) => !task.completed);
  for (const group of TASK_GROUPS) {
    if (open.some((task) => taskGroup(task.dueDate, today) === group.id)) return group.id;
  }
  return "overdue";
}

function assigneeChoices(task: Task, members: Member[]): Member[] {
  const active = members.filter((member) => member.active);
  if (!task.assigneeId || active.some((member) => member.id === task.assigneeId)) return active;
  const known = members.find((member) => member.id === task.assigneeId);
  return [{ id: task.assigneeId, name: known ? `${known.name} (inactive)` : "Current assignee", active: false }, ...active];
}

export default function TasksBoard({ initial }: { initial: TasksBoard }) {
  const [board, setBoard] = useState(initial);
  const [text, setText] = useState("");
  const [assignee, setAssignee] = useState("all");
  const [priority, setPriority] = useState("all");
  const [status, setStatus] = useState("all");
  const [completion, setCompletion] = useState<CompletionFilter>("open");
  const [selected, setSelected] = useState<TaskGroupId>(() => firstGroup(initial.tasks, initial.today));
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [who, setWho] = useState("");
  const [notes, setNotes] = useState("");
  const [listId, setListId] = useState(initial.schema.listId);

  const visible = useMemo(
    () =>
      filterTasks(
        board.tasks,
        { text, assignee, priority, status, completion },
        (id) => nameOf(board.members, id),
        (id) => mentionName(board.members, id),
      ),
    [board.tasks, board.members, text, assignee, priority, status, completion],
  );
  const openCount = board.tasks.filter((task) => !task.completed).length;
  const overdueCount = board.tasks.filter((task) => !task.completed && taskGroup(task.dueDate, board.today) === "overdue").length;
  const activeMembers = board.members.filter((member) => member.active);

  async function run(key: string, work: () => Promise<void>): Promise<boolean> {
    if (busy) return false;
    setBusy(key);
    setNotice(null);
    try {
      await work();
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "That did not save.");
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function refresh() {
    await run("refresh", async () => {
      setBoard(await send(`/api/tasks?fresh=1&list=${encodeURIComponent(listId)}`, "GET"));
    });
  }

  async function changeList(nextId: string) {
    if (nextId === listId) return;
    const previous = listId;
    setListId(nextId);
    const ok = await run("list", async () => {
      const next = await send(`/api/tasks?list=${encodeURIComponent(nextId)}`, "GET");
      setBoard(next);
      setListId(next.schema.listId);
    });
    if (!ok) setListId(previous);
  }

  async function save(id: string, patch: TaskPatch) {
    const previous = board;
    setBoard((current) => ({
      ...current,
      tasks: current.tasks.map((item) => (item.id === id ? applyPatch(item, patch) : item)),
    }));
    try {
      setBoard(await send(`/api/tasks/${id}`, "PATCH", { ...patch, listId }));
    } catch (error) {
      setBoard(previous);
      throw error;
    }
  }

  async function addTask(event: FormEvent) {
    event.preventDefault();
    await run("add", async () => {
      const next = await send("/api/tasks", "POST", {
        title,
        dueDate: due,
        assigneeId: who,
        notes,
        listId,
      });
      setBoard(next);
      setListId(next.schema.listId);
      setTitle("");
      setDue("");
      setWho("");
      setNotes("");
    });
  }

  return (
    <div className={`task-board${board.schema.priority ? " has-priority" : ""}`}>
      {notice ? <p className="error">{notice}</p> : null}
      {board.error ? (
        <section className="card task-setup">
          <header>
            <h2>Slack is not ready</h2>
            <p>{board.error}</p>
          </header>
          <ol className="steps">
            {board.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </section>
      ) : null}
      {board.warning ? (
        <section className="note task-setup">
          <strong>People list unavailable.</strong>
          <p>{board.warning}</p>
        </section>
      ) : null}
      {board.schema.assigneeNotifies ? (
        <p className="note">Choosing a person can notify them in Slack, because that assignee column is set to notify. This page does not post a message.</p>
      ) : null}

      <form className="card task-add" onSubmit={(event) => void addTask(event)}>
        <header>
          <h2>Add a task</h2>
          <p>{board.demo ? "This sample list stays on this computer. Nothing is sent to Slack." : `New tasks are written to ${board.schema.listName}.`}</p>
        </header>
        <div className="task-add-grid">
          <label className="span">
            <span>Title</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={300} placeholder="What needs doing?" />
          </label>
          <label>
            <span>List</span>
            <select value={listId} onChange={(event) => void changeList(event.target.value)} disabled={busy === "list" || busy === "add"}>
              {(board.lists.some((list) => list.id === listId) ? board.lists : [{ id: listId, name: board.schema.listName }, ...board.lists]).map((list) => (
                <option key={list.id} value={list.id}>
                  {list.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Due date</span>
            <input type="date" value={due} onChange={(event) => setDue(event.target.value)} />
          </label>
          <label>
            <span>Assignee</span>
            <select value={who} onChange={(event) => setWho(event.target.value)} disabled={!board.canAssign}>
              <option value="">Unassigned</option>
              {activeMembers.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>
          <label className="task-add-notes-line">
            <span>Notes</span>
            <input value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={4000} placeholder="Notes, optional" disabled={!board.schema.notesColumnId && !board.demo} />
          </label>
          <label className="span task-add-notes-box">
            <span>Notes</span>
            <textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={4000} rows={3} placeholder="Optional" disabled={!board.schema.notesColumnId && !board.demo} />
          </label>
          <button className="primary solid" type="submit" disabled={Boolean(board.error) || busy === "add"}>
            {busy === "add" ? "Adding…" : "Add task"}
          </button>
        </div>
        {!board.schema.notesColumnId && !board.error ? <p className="quiet">Add a rich text column named Notes on this list to save notes.</p> : null}
      </form>

      <div className="crm-tools task-toolbar">
        <div className="filters">
          <label className="sr" htmlFor="task-search">
            Search tasks
          </label>
          <input id="task-search" className="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Search title or notes" />
          <label className="filter-group">
            <span className="label">Assignee</span>
            <select className="filter-select" value={assignee} onChange={(event) => setAssignee(event.target.value)}>
              <option value="all">All</option>
              <option value="unassigned">Unassigned</option>
              {activeMembers.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>
          {board.schema.priority ? (
            <label className="filter-group">
              <span className="label">{board.schema.priority.name}</span>
              <select className="filter-select" value={priority} onChange={(event) => setPriority(event.target.value)}>
                <option value="all">All</option>
                {board.schema.priority.options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {board.schema.status ? (
            <label className="filter-group">
              <span className="label">{board.schema.status.name}</span>
              <select className="filter-select" value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="all">All</option>
                {board.schema.status.options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="filter-group" role="group" aria-label="Status">
              <span className="label">Status</span>
              {(
                [
                  ["open", "Open"],
                  ["any", "All"],
                  ["done", "Done"],
                ] as const
              ).map(([id, label]) => (
                <button key={id} className="pill" type="button" aria-pressed={completion === id} onClick={() => setCompletion(id)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          {board.schema.status ? (
            <div className="filter-group" role="group" aria-label="Completed tasks">
              <span className="label">Show</span>
              {(
                [
                  ["open", "Open"],
                  ["any", "All"],
                  ["done", "Done"],
                ] as const
              ).map(([id, label]) => (
                <button key={id} className="pill" type="button" aria-pressed={completion === id} onClick={() => setCompletion(id)}>
                  {label}
                </button>
              ))}
            </div>
          ) : null}
          <button className="pill" type="button" onClick={() => void refresh()} disabled={busy === "refresh"}>
            {busy === "refresh" ? "Refreshing…" : "Refresh"}
          </button>
          <p className="quiet task-count">
            {visible.length} shown · {openCount} open · {overdueCount} overdue
            {completion === "open" ? " · completed hidden" : ""}
          </p>
        </div>
      </div>

      <div className="stage-tabs" role="tablist" aria-label="Task groups">
        {TASK_GROUPS.map((group) => {
          const count = visible.filter((task) => taskGroup(task.dueDate, board.today) === group.id).length;
          return (
            <button key={group.id} type="button" role="tab" aria-selected={selected === group.id} onClick={() => setSelected(group.id)}>
              {group.label} <em>{count}</em>
            </button>
          );
        })}
      </div>

      <div className="task-groups">
        {TASK_GROUPS.map((group) => {
          const rows = sortTasks(
            visible.filter((task) => taskGroup(task.dueDate, board.today) === group.id),
            group.id,
          );
          return (
            <section key={group.id} className={`column task-group${selected === group.id ? " is-selected" : ""}`} aria-labelledby={`group-${group.id}`}>
              <header>
                <h2 id={`group-${group.id}`}>{group.label}</h2>
                <em>
                  <span className="task-group-count">{rows.length}</span>
                  <span className="task-group-hint"> · {group.hint}</span>
                </em>
              </header>
              {rows.length === 0 ? <p className="empty task-empty">Nothing in {group.label.toLowerCase()}.</p> : null}
              {rows.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  board={board}
                  busy={busy === task.id}
                  today={board.today}
                  onSave={(patch) => run(task.id, () => save(task.id, patch))}
                />
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function TaskCard({
  task,
  board,
  busy,
  today,
  onSave,
}: {
  task: Task;
  board: TasksBoard;
  busy: boolean;
  today: string;
  onSave: (patch: TaskPatch) => Promise<boolean>;
}) {
  const [title, setTitle] = useState(task.title);
  const [draft, setDraft] = useState(task.notes);
  const [notesOpen, setNotesOpen] = useState(false);
  const choices = assigneeChoices(task, board.members);
  const priority = task.priorityIds.map((id) => optionLabel(board.schema.priority, id));
  const status = task.statusIds.map((id) => optionLabel(board.schema.status, id));
  const people = (id: string) => mentionName(board.members, id);

  const dueDisabled = !board.canWrite || busy || (!board.schema.dueColumnId && !board.schema.dueFallbackColumnId);

  return (
    <article className={`deal-card task-card${task.completed ? " is-done" : ""}${notesOpen ? " is-open" : ""}`}>
      <div className="task-line">
        {hasDoneColumn(board) ? (
          <button
            className="task-check"
            type="button"
            aria-pressed={task.completed}
            aria-label={task.completed ? "Mark not done" : "Mark done"}
            disabled={!board.canWrite || busy}
            onClick={() => void onSave({ completed: !task.completed })}
          >
            {task.completed ? "✓" : ""}
          </button>
        ) : (
          <span className="task-check task-check-spacer" aria-hidden="true" />
        )}
        {board.schema.priority ? (
          <span className="task-pri">
            {priority.map((label) => (
              <span className={`badge ${priorityClass(label)}`} key={label}>
                {label}
              </span>
            ))}
          </span>
        ) : null}
        <div className="task-name">
          <div className="task-kicker">
            {task.parentId ? <span className="badge badge-idle">Subtask</span> : null}
            {priority.map((label) => (
              <span className={`badge ${priorityClass(label)}`} key={label}>
                {label}
              </span>
            ))}
            {status.map((label) => (
              <span className="badge badge-snooze" key={label}>
                {label}
              </span>
            ))}
            {task.completed ? <span className="badge badge-track">Done</span> : null}
          </div>
          {task.parentId ? <span className="badge badge-idle task-sub">Sub</span> : null}
          <input
            className="task-title"
            aria-label="Task title"
            value={formatMentions(title, people)}
            maxLength={300}
            disabled={!board.canWrite || busy}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={() => {
              const next = restoreMentions(title.trim().replace(/\s+/g, " "), task.title, people);
              if (!next || next === task.title) {
                setTitle(task.title);
                return;
              }
              void onSave({ title: next }).then((saved) => {
                if (!saved) setTitle(task.title);
                else setTitle(next);
              });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                setTitle(task.title);
                event.currentTarget.blur();
              }
            }}
          />
        </div>
        <label className="task-due-field">
          <span className="task-field-name">Due</span>
          <input
            type="date"
            value={task.dueDate ?? ""}
            disabled={dueDisabled}
            onChange={(event) => void onSave({ dueDate: event.target.value || null })}
          />
        </label>
        <label className="task-who-field">
          <span className="task-field-name">Assignee</span>
          <select
            value={task.assigneeId ?? ""}
            disabled={!board.canAssign || busy}
            onChange={(event) => void onSave({ assigneeId: event.target.value || null })}
          >
            <option value="">Unassigned</option>
            {choices.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </label>
        <button className="task-expand" type="button" aria-expanded={notesOpen} onClick={() => setNotesOpen((open) => !open)}>
          <span className="sr">{notesOpen ? "Hide details" : "Show notes and details"}</span>
          <span aria-hidden="true">{notesOpen ? "▾" : "▸"}</span>
          {task.notes ? <span className="task-note-dot" aria-hidden="true" /> : null}
        </button>
      </div>
      {task.dueDate ? <p className="quiet task-when">{formatDayLabel(task.dueDate, today)}</p> : null}
      {task.dueSource === "fallback" ? <p className="quiet task-hint">{dueHint(board)}</p> : null}
      {task.assigneeSource === "fallback" ? <p className="quiet task-hint">Showing the other assignee column. Saving a person writes the to-do assignee.</p> : null}
      <div className="card-actions task-actions">
        {hasDoneColumn(board) ? (
          <button className="pill" type="button" disabled={!board.canWrite || busy} onClick={() => void onSave({ completed: !task.completed })}>
            {task.completed ? "Undo" : "Mark done"}
          </button>
        ) : null}
        {task.dueDate ? (
          <button className="text-action" type="button" disabled={!board.canWrite || busy} onClick={() => void onSave({ dueDate: null })}>
            Clear date
          </button>
        ) : null}
        <button className="text-action" type="button" aria-expanded={notesOpen} onClick={() => setNotesOpen((open) => !open)}>
          {task.notes ? "Notes" : "Add notes"}
        </button>
        {board.demo ? null : (
          <a href={task.slackUrl} target="_blank" rel="noreferrer">
            Open in Slack
          </a>
        )}
      </div>
      {notesOpen ? (
        <div className="task-notes">
          {task.notes ? <p>{formatMentions(task.notes, people)}</p> : <p className="quiet">No notes yet.</p>}
          {status.length > 0 ? <p className="task-extra quiet">{status.join(" · ")}</p> : null}
          {task.dueDate ? <p className="task-extra quiet">{formatDayLabel(task.dueDate, today)}</p> : null}
          {task.dueSource === "fallback" ? <p className="task-extra quiet">{dueHint(board)}</p> : null}
          {task.assigneeSource === "fallback" ? <p className="task-extra quiet">Showing the other assignee column. Saving a person writes the to-do assignee.</p> : null}
          {board.schema.notesColumnId || board.demo ? (
            <>
              <label className="sr" htmlFor={`notes-${task.id}`}>
                Notes for {formatMentions(task.title, people)}
              </label>
              <textarea
                id={`notes-${task.id}`}
                value={formatMentions(draft, people)}
                maxLength={4000}
                rows={3}
                onChange={(event) => setDraft(event.target.value)}
              />
              <div className="task-note-actions">
                <button
                  className="primary solid"
                  type="button"
                  disabled={!board.canWrite || busy}
                  onClick={() => {
                    const next = restoreMentions(draft.trim(), task.notes, people);
                    void onSave({ notes: next }).then((saved) => {
                      if (saved) setDraft(next);
                    });
                  }}
                >
                  Save notes
                </button>
                {task.dueDate ? (
                  <button className="text-action task-extra" type="button" disabled={!board.canWrite || busy} onClick={() => void onSave({ dueDate: null })}>
                    Clear date
                  </button>
                ) : null}
                {board.demo ? null : (
                  <a className="task-extra" href={task.slackUrl} target="_blank" rel="noreferrer">
                    Open in Slack
                  </a>
                )}
              </div>
            </>
          ) : (
            <p className="quiet">Add a rich text column named Notes on this list to edit notes here.</p>
          )}
        </div>
      ) : null}
    </article>
  );
}

function priorityClass(label: string): string {
  if (/high|urgent|p0|p1/i.test(label)) return "badge-overdue";
  if (/low|p3/i.test(label)) return "badge-idle";
  return "badge-due";
}
