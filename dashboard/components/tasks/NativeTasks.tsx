"use client";

import { useMemo, useState, type FormEvent } from "react";
import { formatDayLabel } from "../../lib/time";
import {
  DUE_BUCKETS,
  PRIORITIES,
  PRIORITY_LABEL,
  STATUSES,
  STATUS_LABEL,
  assignedTo,
  compareByDue,
  dueBucket,
  type NativeTask,
  type Priority,
  type Status,
} from "../../lib/tasks/model";

export type NativeBoard = {
  today: string;
  viewer: { email: string; name: string; owner: boolean };
  mine: string[];
  tasks: NativeTask[];
  lists: { name: string; members: string[] }[];
  people: { email: string; name: string }[];
};

type StatusFilter = "open" | "all" | Status;

async function send<T>(url: string, method: "GET" | "POST" | "PATCH", body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "That did not save.");
  return data;
}

function personLabel(people: NativeBoard["people"], email: string): string {
  const matches = people.filter((person) => person.name === people.find((item) => item.email === email)?.name);
  const person = people.find((item) => item.email === email);
  if (!person) return email;
  return matches.length > 1 ? `${person.name} (${person.email})` : person.name;
}

function dealHref(id: string | null): string | null {
  if (!id || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/.test(id)) return null;
  return `/crm/deals/${id}`;
}

function lassoHref(id: string | null): string | null {
  if (!id || !/^\d{1,12}$/.test(id)) return null;
  return `https://fdcav.lasso.io/events/${id}`;
}

function listNames(tasks: NativeTask[], lists: NativeBoard["lists"]): string[] {
  const names = new Map<string, string>();
  for (const list of lists) names.set(list.name.toLowerCase(), list.name);
  for (const task of tasks) names.set(task.list.toLowerCase(), task.list);
  return [...names.values()].sort((a, b) => a.localeCompare(b, "en"));
}

export default function NativeTasks({ initial }: { initial: NativeBoard }) {
  const [tasks, setTasks] = useState(initial.tasks);
  const [lists, setLists] = useState(initial.lists);
  const [people, setPeople] = useState(initial.people);
  const [assignee, setAssignee] = useState("me");
  const [status, setStatus] = useState<StatusFilter>("open");
  const [list, setList] = useState("all");
  const [title, setTitle] = useState("");
  const [due, setDue] = useState(initial.today);
  const [who, setWho] = useState(initial.viewer.email);
  const [addList, setAddList] = useState("Inbox");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<NativeTask | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; bad: boolean } | null>(null);
  const [shareName, setShareName] = useState("Inbox");
  const [shareEmails, setShareEmails] = useState("");

  const names = useMemo(() => listNames(tasks, lists), [tasks, lists]);
  const visible = useMemo(() => {
    return tasks
      .filter((task) => {
        if (assignee === "me" && !assignedTo(task, initial.mine)) return false;
        if (assignee !== "me" && assignee !== "all" && task.assignee !== assignee) return false;
        if (status === "open" && task.status === "done") return false;
        if (status !== "open" && status !== "all" && task.status !== status) return false;
        if (list !== "all" && task.list.toLowerCase() !== list.toLowerCase()) return false;
        return true;
      })
      .sort(compareByDue);
  }, [tasks, assignee, status, list, initial.mine]);

  const groups = useMemo(() => {
    const open = DUE_BUCKETS.map((bucket) => ({
      ...bucket,
      tasks: visible.filter((task) => dueBucket(task, initial.today) === bucket.id),
    })).filter((bucket) => bucket.tasks.length > 0);
    if (status === "open") return open;
    const done = visible.filter((task) => task.status === "done");
    if (done.length === 0) return open;
    return [...open, { id: "done" as const, label: "Done", tasks: done }];
  }, [visible, status, initial.today]);

  function replace(task: NativeTask) {
    setTasks((current) => current.map((item) => (item.id === task.id ? task : item)));
  }

  async function refresh() {
    const board = await send<NativeBoard>("/api/tasks/native", "GET");
    setTasks(board.tasks);
    setLists(board.lists);
    setPeople(board.people);
  }

  async function run(key: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(key);
    setNotice(null);
    try {
      await work();
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "That did not save.", bad: true });
      if (error instanceof Error && /someone else saved/i.test(error.message)) {
        await refresh().catch(() => undefined);
      }
    } finally {
      setBusy(null);
    }
  }

  async function addTask(event: FormEvent) {
    event.preventDefault();
    await run("add", async () => {
      const result = await send<{ task: NativeTask; visible: boolean }>("/api/tasks/native", "POST", {
        title,
        dueDate: due,
        assignee: who,
        list: addList,
      });
      if (result.visible) setTasks((current) => [result.task, ...current.filter((item) => item.id !== result.task.id)]);
      else setNotice({ text: "Saved. It's on their list.", bad: false });
      setTitle("");
      if (!names.some((name) => name.toLowerCase() === addList.toLowerCase())) {
        setLists((current) => [...current, { name: addList, members: [] }]);
      }
    });
  }

  async function complete(task: NativeTask) {
    const next = task.status === "done" ? "todo" : "done";
    await run(task.id, async () => {
      const result = await send<{ task: NativeTask }>(`/api/tasks/native/${task.id}`, "PATCH", { status: next });
      replace(result.task);
    });
  }

  function openEditor(task: NativeTask) {
    setEditing(task.id);
    setDraft({ ...task, links: { ...task.links } });
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    await run(draft.id, async () => {
      const result = await send<{ task: NativeTask }>(`/api/tasks/native/${draft.id}`, "PATCH", {
        title: draft.title,
        notes: draft.notes,
        assignee: draft.assignee ?? "",
        dueDate: draft.dueDate ?? "",
        priority: draft.priority,
        status: draft.status,
        list: draft.list,
        lassoEventId: draft.links.lassoEventId ?? "",
        crmDealId: draft.links.crmDealId ?? "",
      });
      replace(result.task);
      setEditing(null);
      setDraft(null);
    });
  }

  async function share(event: FormEvent) {
    event.preventDefault();
    await run("share", async () => {
      const members = shareEmails
        .split(/[\s,;]+/)
        .map((item) => item.trim())
        .filter(Boolean);
      const result = await send<{ list: { name: string; members: string[] } }>("/api/tasks/native/lists", "PATCH", {
        name: shareName,
        members,
      });
      setLists((current) => {
        const rest = current.filter((item) => item.name.toLowerCase() !== result.list.name.toLowerCase());
        return [...rest, result.list];
      });
      setShareEmails(result.list.members.join(", "));
      setNotice({ text: result.list.members.length ? "That list is shared." : "That list is private again.", bad: false });
      await refresh();
    });
  }

  return (
    <div className="native-tasks">
      {notice ? <p className={notice.bad ? "error" : "note"}>{notice.text}</p> : null}
      <form className="card native-add stack" onSubmit={(event) => void addTask(event)}>
        <label>
          <span className="sr">Task</span>
          <input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={300} placeholder="Add a task" enterKeyHint="done" />
        </label>
        <div className="native-add-row">
          <label>
            <span>Due</span>
            <input type="date" value={due} onChange={(event) => setDue(event.target.value)} />
          </label>
          <label>
            <span>Who</span>
            <select value={who} onChange={(event) => setWho(event.target.value)}>
              <option value="">Unassigned</option>
              {people.map((person) => (
                <option key={person.email} value={person.email}>
                  {personLabel(people, person.email)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>List</span>
            <input value={addList} onChange={(event) => setAddList(event.target.value)} list="native-list-names" maxLength={80} />
          </label>
          <button className="primary solid" type="submit" disabled={busy === "add"}>
            {busy === "add" ? "Adding…" : "Add"}
          </button>
        </div>
        <datalist id="native-list-names">
          {names.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
      </form>

      <div className="native-filters">
        <label>
          <span>Assignee</span>
          <select value={assignee} onChange={(event) => setAssignee(event.target.value)}>
            <option value="me">Me</option>
            <option value="all">All</option>
            {people.map((person) => (
              <option key={person.email} value={person.email}>
                {personLabel(people, person.email)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Status</span>
          <select value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)}>
            <option value="open">Open</option>
            {STATUSES.map((item) => (
              <option key={item} value={item}>
                {STATUS_LABEL[item]}
              </option>
            ))}
            <option value="all">All</option>
          </select>
        </label>
        <label>
          <span>List</span>
          <select value={list} onChange={(event) => setList(event.target.value)}>
            <option value="all">All lists</option>
            {names.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {groups.length === 0 ? <p className="empty">Nothing in this view. Add a task above.</p> : null}
      {groups.map((group) => (
        <section key={group.id} className="native-group" aria-label={group.label}>
          <h2>
            {group.label} <span>{group.tasks.length}</span>
          </h2>
          {group.tasks.map((task) => {
            const open = editing === task.id && draft?.id === task.id;
            const bucket = dueBucket(task, initial.today);
            const lasso = lassoHref(task.links.lassoEventId);
            const deal = dealHref(task.links.crmDealId);
            return (
              <article key={task.id} className={`card native-card${task.status === "done" ? " is-done" : ""}`}>
                <div className="native-row">
                  <button
                    className="native-check"
                    type="button"
                    aria-pressed={task.status === "done"}
                    aria-label={task.status === "done" ? `Reopen ${task.title}` : `Complete ${task.title}`}
                    disabled={busy === task.id}
                    onClick={() => void complete(task)}
                  >
                    {task.status === "done" ? "✓" : ""}
                  </button>
                  <div className="native-main">
                    <h3 className="native-title">{task.title}</h3>
                    <p className="native-meta">
                      <span className={bucket === "overdue" ? "native-overdue" : undefined}>
                        {task.dueDate ? formatDayLabel(task.dueDate, initial.today) : "No date"}
                      </span>
                      <span>{task.assignee ? personLabel(people, task.assignee) : "Unassigned"}</span>
                      <span>{task.list}</span>
                      <span className={`native-pri native-pri-${task.priority}`}>{PRIORITY_LABEL[task.priority]}</span>
                      <span>{STATUS_LABEL[task.status]}</span>
                    </p>
                    {task.notes && !open ? <p className="native-notes">{task.notes}</p> : null}
                    {lasso || deal ? (
                      <p className="native-links">
                        {lasso ? (
                          <a href={lasso} target="_blank" rel="noreferrer">
                            Lasso {task.links.lassoEventId}
                          </a>
                        ) : null}
                        {deal ? <a href={deal}>Deal</a> : null}
                      </p>
                    ) : null}
                  </div>
                  <button className="text-action" type="button" onClick={() => (open ? setEditing(null) : openEditor(task))}>
                    {open ? "Close" : "Edit"}
                  </button>
                </div>
                {open && draft ? (
                  <form className="stack native-edit" onSubmit={(event) => void saveEdit(event)}>
                    <label>
                      <span>Title</span>
                      <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} required maxLength={300} />
                    </label>
                    <label>
                      <span>Notes</span>
                      <textarea value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} maxLength={8000} rows={4} />
                    </label>
                    <label>
                      <span>Due</span>
                      <input type="date" value={draft.dueDate ?? ""} onChange={(event) => setDraft({ ...draft, dueDate: event.target.value || null })} />
                    </label>
                    <label>
                      <span>Assignee</span>
                      <select value={draft.assignee ?? ""} onChange={(event) => setDraft({ ...draft, assignee: event.target.value || null })}>
                        <option value="">Unassigned</option>
                        {people.map((person) => (
                          <option key={person.email} value={person.email}>
                            {personLabel(people, person.email)}
                          </option>
                        ))}
                        {draft.assignee && !people.some((person) => person.email === draft.assignee) ? (
                          <option value={draft.assignee}>{draft.assignee}</option>
                        ) : null}
                      </select>
                    </label>
                    <label>
                      <span>Priority</span>
                      <select value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value as Priority })}>
                        {PRIORITIES.map((item) => (
                          <option key={item} value={item}>
                            {PRIORITY_LABEL[item]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Status</span>
                      <select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as Status })}>
                        {STATUSES.map((item) => (
                          <option key={item} value={item}>
                            {STATUS_LABEL[item]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>List</span>
                      <input value={draft.list} onChange={(event) => setDraft({ ...draft, list: event.target.value })} list="native-list-names" maxLength={80} />
                    </label>
                    <label>
                      <span>Lasso event</span>
                      <input
                        value={draft.links.lassoEventId ?? ""}
                        onChange={(event) => setDraft({ ...draft, links: { ...draft.links, lassoEventId: event.target.value || null } })}
                        inputMode="numeric"
                        placeholder="Event id"
                      />
                    </label>
                    <label>
                      <span>CRM deal</span>
                      <input
                        value={draft.links.crmDealId ?? ""}
                        onChange={(event) => setDraft({ ...draft, links: { ...draft.links, crmDealId: event.target.value || null } })}
                        placeholder="deal-id"
                      />
                    </label>
                    <button className="primary solid" type="submit" disabled={busy === draft.id}>
                      {busy === draft.id ? "Saving…" : "Save"}
                    </button>
                  </form>
                ) : null}
              </article>
            );
          })}
        </section>
      ))}

      {initial.viewer.owner ? (
        <details className="card native-share">
          <summary>Share a list</summary>
          <p>People on a shared list can see every task on it. They also need the dashboard task list turned on for their account.</p>
          <form className="stack" onSubmit={(event) => void share(event)}>
            <label>
              <span>List</span>
              <input value={shareName} onChange={(event) => setShareName(event.target.value)} list="native-list-names" required maxLength={80} />
            </label>
            <label>
              <span>Emails</span>
              <input value={shareEmails} onChange={(event) => setShareEmails(event.target.value)} placeholder="name@firstduecom.com, name@fdcav.com" />
            </label>
            <button className="primary solid" type="submit" disabled={busy === "share"}>
              {busy === "share" ? "Saving…" : "Save sharing"}
            </button>
          </form>
        </details>
      ) : null}
    </div>
  );
}
