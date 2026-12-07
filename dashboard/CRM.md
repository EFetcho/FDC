# FDC Event Technology sales CRM

The CRM is the `/crm` section of the same Next.js app as the operations dashboard. It does not replace that dashboard. Sales reps sign in here with Google only. They are not asked for Gmail, Calendar, Sheets, or an authenticator code.

Open it at `https://dash.firstduecom.com/crm` after deploy, or `http://localhost:3000/crm` on your computer.

## Who can sign in

Google accounts on these domains can sign in. The default is `fdcav.com` and `firstduecom.com`.

```
ALLOWED_DOMAINS=fdcav.com,firstduecom.com
```

`ALLOWED_EMAILS` is optional and **extra**. A contractor address listed there can also sign in. It does not turn the domain list off. The operations dashboard still uses `ALLOWED_EMAILS` as its own sign-in list. Putting only two addresses there does not lock the CRM to those two people.

Admins are Eric (`fetcho@fdcav.com` and `fetcho@firstduecom.com`) unless you set:

```
CRM_ADMIN_EMAILS=fetcho@fdcav.com,fetcho@firstduecom.com
```

The first time someone on an allowed domain signs in, they are added as Sales. An admin can change that on **Settings**. A role saved on the team wins over the env list.

Roles:

- **Admin** — pipeline, deals, companies, team roles, Slack member IDs, the activity log, the test reminder, and the warehouse.
- **Sales** — pipeline, reports, deals, companies, and contacts.
- **Warehouse** — `/warehouse` only. Pulls, returns, and the RFID transition. No CRM, no operations tasks, and no financials. Set this on Settings after the person signs in once. See [WAREHOUSE.md](WAREHOUSE.md).

**Financials** (`/financials`) is the company books, not the sales pipeline. Only the owner emails can open it (Eric, unless `CRM_ADMIN_EMAILS` is set). A salesperson does not see the link, including someone marked Admin on Settings. See [FINANCE.md](FINANCE.md).

**Reports** (`/crm/reports`) shows win rate, weighted coverage, average deal size, sales cycle, and repeat-client share, plus charts for the funnel, event month, lead source, rep, and lost reason. Filter by the last 30 days, last 90 days, this year, or all time, and by sales rep.

The header theme control is Light, Dark, or System. System is the default and follows the phone or computer. The choice is saved in this browser. On a phone, Menu opens the same pages, and the pipeline shows one stage at a time.

**Activity** (admins) lists each person’s last sign-in, last active time, and a change log: stage moves, follow-up dates, values, notes, calls, emails, roles, and Slack IDs, with the old value and the new value.

## Google OAuth

Use the same Google client as the operations dashboard. Add a second redirect URI. Do not remove the dashboard one.

1. Open the OAuth client from [SETUP.md](SETUP.md).
2. Under **Authorized redirect URIs**, add:

   `https://dash.firstduecom.com/api/crm/auth/callback`

   For a computer trial, also add `http://localhost:3000/api/crm/auth/callback`.

3. The CRM asks only for `openid`, `email`, and `profile`. It does not ask for Gmail.

`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_URL`, and `SESSION_SECRET` are the same values the dashboard already uses.

## Database

Deals, companies, contacts, and the team are one JSON record in the existing Upstash Redis (`crm:database`). No new database. If Redis is missing and `DEMO_MODE` is off, production will not save.

On a laptop with `DEMO_MODE=true`, the app stores that record in `dashboard/.data/`, which is not committed.

## Sample preview

```
DEMO_MODE=true
```

The CRM login then shows **Preview as Admin** and **Preview as Sales**. The pipeline is filled with Fort Wayne AV events that cover every follow-up badge and every stage. Leave `DEMO_MODE` off (or `false`) on the real site. Production sign-in is Google only.

## Follow-up badges

Computed from the reminder date, the stage, and the latest activity:

| Badge | Meaning |
| --- | --- |
| Overdue | Reminder date is in the past. Lost deals are not marked overdue. |
| Due Today | Reminder date is today. |
| On Track | Reminder is within the next 30 days. |
| Snoozed / Future | Reminder is more than 30 days out (3 months, 6 months, a year). |
| Inactive | Open lead with no reminder set. |

Quote Sent and Negotiating deals with no activity for 5 days also show **Stale quote**.

Weighted forecast uses open deals only (not Won or Lost): New Lead 5%, Contacted 10%, Discovery / Site Visit 20%, Quote Sent 50%, Negotiating 80%, Nurture 10%.

Marking a deal Won shows **Rebook in 9 mo** and **Rebook in 10 mo**. That sets the reminder to pitch next year’s event.

## Birthdays

A contact can have a birthday. It is optional. When you set one, the month and day are required and the year is optional, because the year is often unknown. Contacts with no birthday stay valid, so existing records do not need a migration.

February 29 is allowed when the year is blank. If you enter a year, that year has to be a leap year. The birthday shows on February 29.

You can set it on a new lead, with **Add a contact** on the company page or the contacts list, and on the contact page. The company page and the contact page show it. The contacts table has a Birthday column that sorts by month and day. People without a birthday stay at the bottom of that sort.

The pipeline shows **Upcoming birthdays (next 7 days)**. Today is highlighted.

The morning Slack reminder adds **Birthdays today** when someone has a birthday today, and **Birthdays this week** for the other days in that same 7-day window. On Monday it also adds **Birthdays this weekend** for Saturday and Sunday, so a birthday that fell while the job was off still shows up, labeled this weekend. Each line is the contact name and company. Those lines do not mention a rep. If nobody has a birthday in the window, the sections are left out. Follow-up mentions stay the same.

## Slack

Preferred:

```
SLACK_BOT_TOKEN=xoxb-...
SLACK_CHANNEL_ID=C...
```

The bot must be in that channel. Reminders mention the assigned rep when their Slack member ID is saved on Settings (`<@U…>`).

Fallback, if the bot is not set:

```
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...
```

Create a secret of at least 16 random characters:

```
CRON_SECRET=
```

`dashboard/vercel.json` calls `GET /api/cron/slack-reminders` at `0 13 * * 1-5`. That is Monday through Friday only. The hour stays 13:00 UTC, the same hour as before. Vercel cron uses UTC and does not follow Central or Eastern time, so 13:00 UTC is 7:00 AM Central Standard Time and 8:00 AM Central Daylight Time (8:00 AM Eastern Standard Time and 9:00 AM Eastern Daylight Time). The route accepts `Authorization: Bearer <CRON_SECRET>` and does nothing else until that header matches.

If the current day in America/Chicago is Saturday or Sunday, the route returns 200 and posts nothing, even when something calls it directly. The body is `{ "ok": true, "posted": false, "skipped": true }` with a skipped reason. A manual test can override that with `?force=1`. The bearer token is still required.

The message includes overdue follow-ups, anything due today, and stale quotes, each with a link back to the deal. It also adds birthdays when a contact has one today or in the next 7 days. If nothing is due and there is no birthday in that window, it does not post.

Monday still covers the weekend. A follow-up dated Saturday or Sunday is not dropped: it is past due by Monday and is listed under **Due this weekend**, labeled this weekend, instead of being mixed into the older overdue list. Follow-ups that were already overdue before Saturday stay under **Overdue**. Birthdays on Saturday or Sunday are listed under **Birthdays this weekend**. Tuesday does not repeat that weekend catch-up. Stale quotes use a running count of quiet days, so a quote that went quiet over the weekend is still included on Monday.

New leads and Won deals also post a short note when Slack is configured and `DEMO_MODE` is off. The Settings button **Send test Slack reminder** posts the current list with a test label.

## Deploy

The Vercel project root stays `dashboard`. A push that changes this folder redeploys the dashboard and the CRM together. After you add the new env vars, redeploy once so the cron and Slack token are picked up.

Add the CRM redirect URI in Google before the first real sign-in.
