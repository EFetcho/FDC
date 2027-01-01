"use client";

import { useEffect, useMemo, useState } from "react";
import OpsPagesMenu, { type OpsPageLink } from "./OpsPagesMenu";
import ThemeToggle from "./ThemeToggle";
import { eventStartLabel, eventTimeLabel } from "../lib/time";
import type { DashboardData, DraftItem, FollowUpItem, TaskItem } from "../lib/types";

function googleNeedsReconnect(data: DashboardData): boolean {
  return [data.calendar.error, data.drafts.error, data.followups.error].some((message) =>
    message?.includes("Google access expired"),
  );
}

type Toast = { id: number; text: string; undo?: () => Promise<void> };

async function post(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch("/api/action", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(data.error || "That did not save.");
  return data;
}

export default function Dashboard({
  initial,
  showFinance = false,
  showWebsiteStats = false,
}: {
  initial: DashboardData;
  showFinance?: boolean;
  showWebsiteStats?: boolean;
}) {
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [taskText, setTaskText] = useState("");
  const [taskDue, setTaskDue] = useState("");
  const [pendingDelete, setPendingDelete] = useState<DraftItem | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    setIsIos(
      /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
    );
  }, []);

  useEffect(() => {
    if (initial.demo) return;
    void refresh();
    // First paint uses the cached dashboard. This refresh fills in Google and Todoist behind it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.demo]);

  const counts = useMemo(
    () => ({
      events: data.calendar.count,
      tasks: data.tasks.items.length,
      drafts: data.drafts.items.length,
      followups: data.followups.items.length,
    }),
    [data],
  );

  function toast(text: string, undo?: () => Promise<void>) {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, text, undo }]);
    window.setTimeout(() => setToasts((current) => current.filter((item) => item.id !== id)), 8000);
  }

  async function refresh() {
    setRefreshing(true);
    try {
      const response = await fetch("/api/dashboard", { cache: "no-store" });
      if (!response.ok) throw new Error("Refresh failed.");
      setData((await response.json()) as DashboardData);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Refresh failed.");
    } finally {
      setRefreshing(false);
    }
  }

  async function run(key: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(key);
    try {
      await work();
    } catch (error) {
      toast(error instanceof Error ? error.message : "That did not save.");
    } finally {
      setBusy(null);
    }
  }

  function scrollTo(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const pageLinks: OpsPageLink[] = [
    { href: "/warehouse", label: "Warehouse" },
    { href: "/cables", label: "Cable packages" },
    { href: "/crm", label: "Sales CRM" },
    { href: "/tasks", label: "Tasks" },
    ...(showWebsiteStats ? [{ href: "/websites", label: "Website Stats" }] : []),
    ...(showFinance
      ? [
          { href: "/financials", label: "Financials" },
          { href: "/crm/pl", label: "Project P&L" },
        ]
      : []),
  ];

  return (
    <>
      {data.demo ? (
        <div className="demo-banner">
          Sample data only. Nothing here is connected to Google or Todoist. Turn DEMO_MODE off before real use.
        </div>
      ) : null}
      <div className="shell ops-shell ops-home">
        <header className="top ops-top">
          <a className="brand" href="https://fdcav.com" aria-label="FDC Event Technology website">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo" alt="FDC Event Technology" />
          </a>
          <div className="ops-title">
            <p className="eyebrow">Operations</p>
            <h1>{data.todayLabel}</h1>
            <p className="sub">Eastern Time · Indianapolis · Updated {data.updatedLabel}</p>
          </div>
          <div className="top-actions ops-desktop-actions ops-home-actions">
            <ThemeToggle />
            <button className="ghost" type="button" onClick={() => void refresh()} disabled={refreshing}>
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
            <OpsPagesMenu links={pageLinks} />
          </div>
        </header>

        {googleNeedsReconnect(data) ? (
          <p className="warn">
            Google ended the saved connection, so the calendar and mail cannot refresh. Your dashboard sign-in can stay
            as it is. <a href="/api/auth/google">Reconnect Google</a>
          </p>
        ) : null}

        <nav className="stats ops-stats" aria-label="Summary">
          <Stat n={counts.events} label="Events" onClick={() => scrollTo("calendar")} />
          <Stat n={counts.tasks} label="Tasks" onClick={() => scrollTo("tasks")} />
          <Stat n={counts.drafts} label="Drafts" onClick={() => scrollTo("drafts")} />
          <Stat n={counts.followups} label="Follow-ups" onClick={() => scrollTo("followups")} />
        </nav>

        <div className="grid">
          <section className="card" id="calendar">
            <header>
              <h2>Calendar</h2>
            </header>
            <div className="card-scroll">
              {data.calendar.error ? (
                <p className={data.calendar.days.length > 0 ? "warn" : "error"}>{data.calendar.error}</p>
              ) : null}
              {!data.calendar.error && data.calendar.days.length === 0 ? (
                <p className="empty">Nothing on your calendar for these 3 days.</p>
              ) : null}
              {data.calendar.days.map((day) => (
                <div className="day" key={day.date}>
                  <h3>{day.label}</h3>
                  {day.events.map((event) => (
                    <article className="event" key={event.id}>
                      <time className="event-when">{eventTimeLabel(event.start, event.end, event.allDay)}</time>
                      <div className="event-main">
                        <strong>
                          <span className="event-start">{eventStartLabel(event.start, event.allDay)}</span>
                          {event.link ? (
                            <a href={event.link} target="_blank" rel="noreferrer">
                              {event.title}
                            </a>
                          ) : (
                            event.title
                          )}
                          {event.calendar ? <span className="tag">{event.calendar}</span> : null}
                        </strong>
                        {event.location ? <p className="loc">{event.location}</p> : null}
                      </div>
                    </article>
                  ))}
                </div>
              ))}
            </div>
          </section>

          <section className="card" id="tasks">
            <header>
              <h2>Tasks</h2>
            </header>
            <form
              className="composer"
              onSubmit={(event) => {
                event.preventDefault();
                const content = taskText;
                const due = taskDue;
                void run("task-add", async () => {
                  const result = await post({ type: "task.add", content, due });
                  const task = result.task as TaskItem;
                  setData((current) => ({ ...current, tasks: { ...current.tasks, items: [task, ...current.tasks.items] } }));
                  setTaskText("");
                  setTaskDue("");
                });
              }}
            >
              <input
                name="content"
                aria-label="New task"
                placeholder="Add a task"
                value={taskText}
                onChange={(event) => setTaskText(event.target.value)}
                maxLength={500}
                required
              />
              <input
                name="due"
                aria-label="Due, optional"
                placeholder="Due"
                title="Due, optional"
                value={taskDue}
                onChange={(event) => setTaskDue(event.target.value)}
                maxLength={80}
              />
              <button className="primary" type="submit" disabled={busy === "task-add"}>
                Add
              </button>
            </form>
            <div className="card-scroll">
              {data.tasks.error ? (
                <p className={data.tasks.items.length > 0 ? "warn" : "error"}>{data.tasks.error}</p>
              ) : null}
              {!data.tasks.error && data.tasks.items.length === 0 ? <p className="empty">No open tasks.</p> : null}
              {data.tasks.items.map((task) => (
                <article className="row task-row" key={task.id}>
                  <Check
                    label={`Complete ${task.content}`}
                    disabled={busy === task.id}
                    onClick={() =>
                      void run(task.id, async () => {
                        const snapshot = data.tasks.items;
                        setData((current) => ({
                          ...current,
                          tasks: { ...current.tasks, items: current.tasks.items.filter((item) => item.id !== task.id) },
                        }));
                        try {
                          await post({ type: "task.close", id: task.id });
                          toast(`Completed “${short(task.content)}”`, async () => {
                            setData((current) => ({
                              ...current,
                              tasks: {
                                ...current.tasks,
                                items: current.tasks.items.some((item) => item.id === task.id)
                                  ? current.tasks.items
                                  : [task, ...current.tasks.items],
                              },
                            }));
                            try {
                              await post({ type: "task.reopen", id: task.id });
                            } catch (error) {
                              setData((current) => ({
                                ...current,
                                tasks: {
                                  ...current.tasks,
                                  items: current.tasks.items.filter((item) => item.id !== task.id),
                                },
                              }));
                              throw error;
                            }
                          });
                        } catch (error) {
                          setData((current) => ({ ...current, tasks: { ...current.tasks, items: snapshot } }));
                          throw error;
                        }
                      })
                    }
                  />
                  <div className="row-main">
                    <strong>
                      {task.url ? (
                        <a href={task.url} target="_blank" rel="noreferrer">
                          {task.content}
                        </a>
                      ) : (
                        task.content
                      )}
                    </strong>
                  </div>
                  <div className="row-side task-side">
                    <span className={`task-due${task.overdue ? " overdue" : ""}`}>
                      {task.dueLabel || "No date"}
                      {task.recurring ? " · Repeats" : ""}
                    </span>
                    {task.priorityLabel ? <span className={`badge ${task.priorityLabel === "P1" ? "p1" : "p2"}`}>{task.priorityLabel}</span> : null}
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="card" id="drafts">
            <header>
              <h2>Drafts</h2>
            </header>
            <div className="card-scroll">
              {data.drafts.error ? (
                <p className={data.drafts.items.length > 0 ? "warn" : "error"}>{data.drafts.error}</p>
              ) : null}
              {!data.drafts.error && data.drafts.items.length === 0 ? <p className="empty">No drafts to show.</p> : null}
              {data.drafts.items.map((draft) => (
                <article className="row mail-row" key={draft.id}>
                  <Check
                    label={`Hide draft ${draft.subject}`}
                    disabled={busy === draft.id}
                    onClick={() =>
                      void run(draft.id, async () => {
                        setData((current) => ({
                          ...current,
                          drafts: { ...current.drafts, items: current.drafts.items.filter((item) => item.id !== draft.id) },
                        }));
                        try {
                          await post({ type: "draft.dismiss", id: draft.id });
                          toast(`Hid “${short(draft.subject)}”`, async () => {
                            setData((current) => ({
                              ...current,
                              drafts: {
                                ...current.drafts,
                                items: current.drafts.items.some((item) => item.id === draft.id)
                                  ? current.drafts.items
                                  : [draft, ...current.drafts.items],
                              },
                            }));
                            try {
                              await post({ type: "draft.restore", id: draft.id });
                            } catch (error) {
                              setData((current) => ({
                                ...current,
                                drafts: {
                                  ...current.drafts,
                                  items: current.drafts.items.filter((item) => item.id !== draft.id),
                                },
                              }));
                              throw error;
                            }
                          });
                        } catch (error) {
                          setData((current) => ({
                            ...current,
                            drafts: {
                              ...current.drafts,
                              items: current.drafts.items.some((item) => item.id === draft.id)
                                ? current.drafts.items
                                : [draft, ...current.drafts.items],
                            },
                          }));
                          throw error;
                        }
                      })
                    }
                  />
                  <div className="row-main">
                    <strong>{draft.subject}</strong>
                    <p className="meta preview">
                      To {draft.to} · {draft.dateLabel}
                    </p>
                  </div>
                  <div className="row-side">
                    {draft.link || draft.iosLink ? (
                      <GmailOpenLink link={draft.link} iosLink={draft.iosLink} isIos={isIos} />
                    ) : null}
                    <button className="text-btn danger" type="button" onClick={() => setPendingDelete(draft)}>
                      Delete
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="card" id="followups">
            <header>
              <h2>Follow-ups</h2>
            </header>
            <div className="card-scroll">
              {data.followups.error ? (
                <p className={data.followups.items.length > 0 ? "warn" : "error"}>{data.followups.error}</p>
              ) : null}
              {!data.followups.error && data.followups.items.length === 0 ? (
                <p className="empty">Nothing is waiting on a reply.</p>
              ) : null}
              {data.followups.items.map((item) => (
                <FollowRow
                  key={item.id}
                  item={item}
                  isIos={isIos}
                  disabled={busy === item.id}
                  onDone={() =>
                    void run(item.id, async () => {
                      setData((current) => ({
                        ...current,
                        followups: {
                          ...current.followups,
                          items: current.followups.items.filter((row) => row.id !== item.id),
                        },
                      }));
                      try {
                        await post({ type: "followup.done", id: item.id });
                        toast(`Labeled “${short(item.subject)}” done`, async () => {
                          setData((current) => ({
                            ...current,
                            followups: {
                              ...current.followups,
                              items: current.followups.items.some((row) => row.id === item.id)
                                ? current.followups.items
                                : [item, ...current.followups.items],
                            },
                          }));
                          try {
                            await post({ type: "followup.undo", id: item.id });
                          } catch (error) {
                            setData((current) => ({
                              ...current,
                              followups: {
                                ...current.followups,
                                items: current.followups.items.filter((row) => row.id !== item.id),
                              },
                            }));
                            throw error;
                          }
                        });
                      } catch (error) {
                        setData((current) => ({
                          ...current,
                          followups: {
                            ...current.followups,
                            items: current.followups.items.some((row) => row.id === item.id)
                              ? current.followups.items
                              : [item, ...current.followups.items],
                          },
                        }));
                        throw error;
                      }
                    })
                  }
                />
              ))}
            </div>
          </section>
        </div>
        <footer className="ops-footer">
          <p className="footnote">This dashboard never sends email. Times are America/Indianapolis.</p>
          <div className="ops-account">
            <span className="ops-account-email">{data.email}</span>
            <form action="/api/auth/logout" method="post">
              <button className="text-btn" type="submit">
                Sign out
              </button>
            </form>
          </div>
        </footer>
      </div>

      {pendingDelete ? (
        <div className="modal-back" role="presentation" onClick={() => setPendingDelete(null)}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="delete-title">Delete this draft?</h3>
            <p>
              This permanently deletes “{pendingDelete.subject}” from Gmail. It cannot be undone from here, and the
              email will not be sent.
            </p>
            <div className="modal-actions">
              <button className="ghost" type="button" onClick={() => setPendingDelete(null)}>
                Cancel
              </button>
              <button
                className="danger-solid"
                type="button"
                onClick={() => {
                  const draft = pendingDelete;
                  setPendingDelete(null);
                  void run(draft.id, async () => {
                    await post({ type: "draft.delete", id: draft.id });
                    setData((current) => ({
                      ...current,
                      drafts: { ...current.drafts, items: current.drafts.items.filter((item) => item.id !== draft.id) },
                    }));
                    toast("Draft deleted from Gmail.");
                  });
                }}
              >
                Delete draft
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="toast-stack" aria-live="polite">
        {toasts.map((item) => (
          <div className="toast" key={item.id}>
            <span>{item.text}</span>
            {item.undo ? (
              <button
                type="button"
                onClick={() => {
                  setToasts((current) => current.filter((toastItem) => toastItem.id !== item.id));
                  void item.undo?.().catch((error: unknown) => {
                    toast(error instanceof Error ? error.message : "Undo failed.");
                  });
                }}
              >
                Undo
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </>
  );
}

function Stat({ n, label, onClick }: { n: number; label: string; onClick: () => void }) {
  return (
    <button className="stat" type="button" onClick={onClick}>
      <b>{n}</b>
      <span>{label}</span>
    </button>
  );
}

function Check({ label, disabled, onClick }: { label: string; disabled?: boolean; onClick: () => void }) {
  return <button type="button" className="check" aria-label={label} title={label} disabled={disabled} onClick={onClick} />;
}

function GmailOpenLink({ link, iosLink, isIos }: { link?: string; iosLink?: string; isIos: boolean }) {
  if (isIos && iosLink) {
    return (
      <a className="open-link" href={iosLink}>
        Open
      </a>
    );
  }
  if (!link) return null;
  return (
    <a className="open-link" href={link} target="_blank" rel="noreferrer">
      Open
    </a>
  );
}

function FollowRow({
  item,
  isIos,
  disabled,
  onDone,
}: {
  item: FollowUpItem;
  isIos: boolean;
  disabled: boolean;
  onDone: () => void;
}) {
  return (
    <article className="row mail-row follow-row">
      <Check label={`Mark ${item.subject} done`} disabled={disabled} onClick={onDone} />
      <div className="row-main">
        <strong>
          <span className="mail-from">{item.from}</span>
          {item.subject}
        </strong>
        <p className="meta">
          {item.email ? <span className="mail-email">{item.email} · </span> : null}
          {item.dateLabel}
        </p>
        {item.snippet ? <p className="snippet preview">{item.snippet}</p> : null}
      </div>
      <div className="row-side">
        <GmailOpenLink link={item.link} iosLink={item.iosLink} isIos={isIos} />
      </div>
    </article>
  );
}

function short(value: string): string {
  return value.length > 60 ? `${value.slice(0, 57)}…` : value;
}
