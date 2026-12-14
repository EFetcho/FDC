"use client";

import Link from "next/link";
import { useState } from "react";
import { crmSend } from "./api";
import type { SlackBlock } from "../../lib/crm/slack";
import type { Role, TeamMember } from "../../lib/crm/types";

type SlackState = { bot: boolean; channel: boolean; webhook: boolean; ready: boolean };

export default function SettingsPanel({
  team,
  domains,
  extraEmails,
  admins,
  slack,
  preview,
  demo,
}: {
  team: TeamMember[];
  domains: string[];
  extraEmails: string[];
  admins: string[];
  slack: SlackState;
  preview: { text: string; blocks: SlackBlock[] };
  demo: boolean;
}) {
  const [people, setPeople] = useState(team);
  const [blocks, setBlocks] = useState(preview.blocks);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function update(email: string, patch: Partial<TeamMember>) {
    setPeople((current) => current.map((person) => (person.email === email ? { ...person, ...patch } : person)));
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="split">
      <div className="stack">
        <p><Link href="/crm/admin/activity">Open the activity and change log</Link></p>
        <section className="card">
          <header>
            <h2>Who can sign in</h2>
            <p>Google sign-in only. Workspace domains are the main door. Extra emails are optional and do not replace the domains.</p>
          </header>
          <p><strong>ALLOWED_DOMAINS</strong></p>
          <p>{domains.map((domain) => `@${domain}`).join(", ")}</p>
          <p><strong>ALLOWED_EMAILS</strong></p>
          <p>{extraEmails.length ? extraEmails.join(", ") : "None. Anyone on an allowed domain can sign in."}</p>
          <p><strong>CRM_ADMIN_EMAILS</strong></p>
          <p>{admins.join(", ")}. A person already saved on the team keeps the role shown below.</p>
          <p className="quiet">Change these in Vercel, then redeploy. The operations dashboard still uses ALLOWED_EMAILS as its own sign-in list.</p>
          <p className="quiet">John Nix (nix@firstduecom.com) and Nate Ochoa (ochoa@firstduecom.com) are limited in the app code to Warehouse and Tasks. A role saved here does not open the CRM, financials, or the operations home page for those accounts. John Dajnowski keeps the sales CRM sign-in and Tasks.</p>
        </section>
        <section className="card">
          <header>
            <h2>Team and Slack</h2>
            <p>Paste each person’s Slack member ID so reminders mention them. In Slack: profile, more, Copy member ID.</p>
          </header>
          {error ? <p className="error" role="alert">{error}</p> : null}
          {message ? <p className="warn">{message}</p> : null}
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await crmSend("/api/crm/settings", "POST", { team: people });
                setMessage("Team settings saved.");
              });
            }}
          >
            {people.map((person) => (
              <div key={person.email} className="stack" style={{ borderTop: "1px solid var(--row-line)", paddingTop: 10 }}>
                <strong>{person.name}</strong>
                <p className="quiet">{person.email}</p>
                <label className="field">
                  <span>Role</span>
                  <select value={person.role} onChange={(event) => update(person.email, { role: event.target.value as Role })}>
                    <option value="ADMIN">Admin</option>
                    <option value="SALES">Sales</option>
                    <option value="WAREHOUSE">Warehouse</option>
                  </select>
                </label>
                <label className="field">
                  <span>Slack member ID</span>
                  <input value={person.slackUserId} onChange={(event) => update(person.email, { slackUserId: event.target.value.trim() })} placeholder="U01ABCDEF" />
                </label>
              </div>
            ))}
            <button className="primary solid" type="submit" disabled={busy}>{busy ? "Saving…" : "Save team"}</button>
          </form>
        </section>
      </div>
      <section className="card">
        <header>
          <h2>Slack reminders</h2>
          <p>The job runs Monday through Friday at 7:00 AM Central Standard Time (1:00 PM UTC) and posts overdue follow-ups, anything due today, and stale quotes. Monday also includes Saturday and Sunday.</p>
        </header>
        <p>Bot token: {slack.bot ? "connected" : "missing"}</p>
        <p>Channel: {slack.channel ? "connected" : "missing"}</p>
        <p>Webhook fallback: {slack.webhook ? "connected" : "not set"}</p>
        <p className="quiet">{slack.ready ? "A bot token and channel are used first. The webhook is only the fallback." : "Add SLACK_BOT_TOKEN and SLACK_CHANNEL_ID, or SLACK_WEBHOOK_URL."}</p>
        <div className="slack-preview" aria-label="Slack reminder preview">
          {blocks.map((block, index) => {
            if (block.type === "header") return <h3 key={index}>{block.text.text}</h3>;
            if (block.type === "divider") return <hr key={index} />;
            if (block.type === "context") return <p key={index} className="quiet">{block.elements.map((item) => item.text).join(" ")}</p>;
            return <p key={index}>{block.text.text}</p>;
          })}
        </div>
        <div className="inline-actions">
          <button
            className="primary solid"
            type="button"
            disabled={busy}
            onClick={() => void run(async () => {
              const data = await crmSend("/api/crm/slack/test", "POST", {});
              const next = data.preview as { blocks?: SlackBlock[] } | undefined;
              if (next?.blocks) setBlocks(next.blocks);
              if (data.ok) setMessage(`Test reminder sent via ${String(data.via)}.`);
              else setMessage(String(data.error || "Slack did not accept the test."));
            })}
          >
            Send test Slack reminder
          </button>
          {demo ? (
            <button
              className="text-action"
              type="button"
              disabled={busy}
              onClick={() => void run(async () => {
                await crmSend("/api/crm/reset", "POST", {});
                window.location.assign("/crm");
              })}
            >
              Reset sample data
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );
}
