# FDC Event Technology sales CRM

The CRM is the `/crm` section of the same Next.js app as the operations dashboard. It does not replace that dashboard. Sales reps sign in here with Google only. They are not asked for Gmail, Calendar, or Sheets. The site does not add its own authenticator. Google's 2-step verification is the second factor.

Open it at `https://dash.firstduecom.com/crm` after deploy, or `http://localhost:3000/crm` on your computer.

## Who can sign in

Google accounts on `firstduecom.com` can sign in. That is the only domain. An older `fdcav.com` address cannot.

```
ALLOWED_DOMAINS=firstduecom.com
```

`ALLOWED_EMAILS` is optional and **extra**, and only a `firstduecom.com` address in that list counts. It does not turn the domain off, and it does not admit another domain. The operations dashboard uses the same company domain, and it also requires the existing allowlist or a named Warehouse and Tasks grant. Putting one owner address there does not lock the CRM to that one person, and it does not open the operations home page to the whole company.

The admin default is Eric (`fetcho@firstduecom.com`). If `CRM_ADMIN_EMAILS` still names `fetcho@fdcav.com`, that entry is read as `fetcho@firstduecom.com`. Unless you set a different list:

```
CRM_ADMIN_EMAILS=fetcho@firstduecom.com
```

The first time someone on an allowed domain signs in, they are added as Sales. An admin can change that on **Settings**. A role saved on the team wins over the env list.

Roles:

- **Admin** — pipeline, deals, companies, team roles, Slack member IDs, the activity log, the test reminder, and the warehouse.
- **Sales** — pipeline, reports, deals, companies, and contacts.
- **Warehouse** — `/warehouse` only. Pulls, returns, and assets (the RFID transition). No CRM, no operations tasks, and no financials. Set this on Settings after the person signs in once. See [WAREHOUSE.md](WAREHOUSE.md).

**Financials** (`/financials`) is the company books, not the sales pipeline. Only the owner emails can open it (Eric, unless `CRM_ADMIN_EMAILS` is set). A salesperson does not see the link, including someone marked Admin on Settings. See [FINANCE.md](FINANCE.md).

**Project P&L** (`/crm/pl`) is profit on each Lasso event. The owner and every Sales role can open it, including the next Sales hire. Warehouse, Tasks-only accounts, and any other role cannot. Needs Routing and Mark Final on that page are owner-only. See [Project P&L](#project-pl).

**Reports** (`/crm/reports`) shows win rate, weighted coverage, average deal size, sales cycle, and repeat-client share, plus charts for the funnel, event month, lead source, rep, and lost reason. Filter by the last 30 days, last 90 days, this year, or all time, and by sales rep.

The header theme control is Light, Dark, or System. System is the default and follows the phone or computer. The choice is saved in this browser. On a phone, Menu opens the same pages, and the pipeline shows one stage at a time.

**Activity** (admins) lists each person’s last sign-in, last active time, and a change log: stage moves, follow-up dates, values, notes, calls, emails, roles, and Slack IDs, with the old value and the new value. A Won stage move that has `wonVia` set includes that approval source in the new value.

## Google OAuth

Use the same Google client as the operations dashboard. Add a second redirect URI. Do not remove the dashboard one.

1. Open the OAuth client from [SETUP.md](SETUP.md).
2. Under **Authorized redirect URIs**, add:

   `https://dash.firstduecom.com/api/crm/auth/callback`

   For a computer trial, also add `http://localhost:3000/api/crm/auth/callback`.

3. The CRM asks only for `openid`, `email`, and `profile`. It does not ask for Gmail.

`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APP_URL`, and `SESSION_SECRET` are the same values the dashboard already uses.

## Database

Deals, companies, contacts, and the team are one JSON record in the existing Upstash Redis (`crm:database`). No new database. If Redis is missing and `DEMO_MODE` is off, production will not save. A save reads that record, applies the change, and writes it back only if nobody else saved in between. If two people save at the same time, the second save retries on the latest record so neither change is dropped. Older records without a revision still load.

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

The message includes overdue follow-ups, anything due today, and stale quotes, each with a link back to the deal. It also adds birthdays when a contact has one today or in the next 7 days. If nothing is due and there is no birthday in that window, it does not post. The morning cron does not announce new leads or Won deals.

Monday still covers the weekend. A follow-up dated Saturday or Sunday is not dropped: it is past due by Monday and is listed under **Due this weekend**, labeled this weekend, instead of being mixed into the older overdue list. Follow-ups that were already overdue before Saturday stay under **Overdue**. Birthdays on Saturday or Sunday are listed under **Birthdays this weekend**. Tuesday does not repeat that weekend catch-up. Stale quotes use a running count of quiet days, so a quote that went quiet over the weekend is still included on Monday.

New leads and Won deals post their own short note as soon as they are saved, when Slack is configured and `DEMO_MODE` is off. That happens in the deal API, not in the cron:

- `POST /api/crm/deals` posts a new-lead note. If the new deal is already Won, it also posts a Won note.
- `PATCH /api/crm/deals/:id` posts a Won note when the stage changes to Won.

A Won note is the event name, the owner, the value, the venue, and a link to the deal. The Settings button **Send test Slack reminder** posts the follow-up list with a test label. It does not post a Won note.

### Won approval source

The Won note reads one field on the deal object: `wonVia`. It does not read `source` (that is the lead source: Referral, Website, and the rest) and it does not read `wonSource` or any other property.

`wonVia` lives on the deal inside the `crm:database` JSON (`deals[]`). A direct Redis write can set it. The values that tag the post are `lasso` and `email`. Matching ignores surrounding spaces and letter case, so `"  LASSO "` is still Lasso. Any other value, or a missing field, leaves the Won note exactly as it is today.

When the deal goes Won and `wonVia` is `lasso`, the Slack note ends with `(via Lasso approval)`. When it is `email`, the note ends with `(via email approval)`. Both the notification text and the message body end with that phrase.

Moving a deal off Won clears `wonVia`, the same way it clears `wonAt`. The next time it is marked Won, the tag comes only from `wonVia` on the deal at that moment.

The stage change is in the activity log. A tagged win stores the new value `Won (via Lasso approval)` or `Won (via email approval)`, and a separate `wonVia` row stores `lasso` or `email`. A win with no source stays `Won`.

Writing Redis does not post to Slack. The deal API posts only when a request goes through it. If a bot sets `stage` and `wonVia` by editing `crm:database` directly, call the endpoint below to save the same fields and send the note. The endpoint reads `wonVia` from the deal after it applies the body, so a source already stored on the deal still tags the post.

### Mark a deal Won from outside the CRM

`POST /api/cron/mark-won`

Use the same `CRON_SECRET` as the morning reminder. There is no Google session. The route is not on the cron schedule. Each successful call posts one Won note, including when the deal was already Won, so call it once per win.

```
Authorization: Bearer <CRON_SECRET>
Content-Type: application/json

{ "dealId": "deal-sweetwater", "wonVia": "lasso" }
```

`dealId` is the deal's `id` in `crm:database`. `wonVia` is optional:

- `"lasso"` or `"email"` sets `wonVia` on that deal, marks the stage Won, and posts the tagged note.
- Omit `wonVia` (or send `null`) to mark the deal Won and post from the `wonVia` already stored on the deal. If that field is missing, the note is untagged.

The audit actor for this route is `approvals@fdcav.com` (Won approval). A deal that was already Won in Redis still gets an audit row whose summary ends with `(via Lasso approval)` or `(via email approval)` when that source is set.

Example, after the bot has already written the deal:

```
{ "dealId": "deal-sweetwater" }
```

If that deal's `wonVia` is `email`, the #av-sales note ends with `(via email approval)`.

A successful response looks like:

```
{ "ok": true, "dealId": "deal-sweetwater", "stage": "Won", "wonVia": "lasso", "posted": true, "tag": "(via Lasso approval)" }
```

`posted` is false when Slack is not configured or `DEMO_MODE` is on. A Slack error comes back as HTTP 503 after the deal is saved. Sending the same call again posts another note.

## Project P&L

Project P&L is per-event profit for the sales team. It is not the company books on `/financials`.

The permission is `crm.pl.view` in `dashboard/lib/permissions.ts`. It is granted to the owner emails and to the Sales role. It is not a list of people. John Dajnowski has it because his role is Sales. A future Sales hire has it the day their role is Sales. An Admin who is not an owner does not. Warehouse and Tasks-only accounts (John Nix, Nate Ochoa) do not, even if someone passes a Sales role into the check.

The deal page shows a **Project P&L** card only when that permission is allowed. The API enforces the same check. No session is 401. A signed-in user without the permission is 403.

```
GET /api/crm/pl
GET /api/crm/pl/<lassoEventId>
```

Those two reads stay available to the owner and Sales. The dashboard does not write `crm:database`.

Needs Routing and Mark Final are owner-only (`crm.pl.manage`). Sales can open `/crm/pl` and cannot see those controls or call these routes.

```
GET  /api/crm/pl/needs-routing
POST /api/crm/pl/needs-routing
POST /api/crm/pl/<lassoEventId>/status
```

Needs Routing reads the `Needs Routing` tab (`A1:I500`) on the Event P&L workbook. `PL_SHEET_ID` overrides the workbook id. A blank decision in column H is unreviewed. Approve writes `ok`. Re-route writes a show name, `inventory`, or `overhead`. Dismiss writes `vinyl`, `emergency services`, `personal`, or `deny`. The write finds the row by column I and reads that row again before it updates column H. When the Why text (or other stored charge text) includes an Amex card ending, the row shows the cardholder from the last 4 digits.

`DEMO_MODE=true` uses sample P&L rows and sample Needs Routing charges, so the page works without Google.

A deal matches a record at read time. The numeric id is the `/events/<digits>` segment of the deal's `lassoUrl`. `https://fdcav.lasso.io/events/1021467` matches `1021467`. A quote URL such as `https://app.lasso.io/quotes/parkview-summit` does not match. Nothing is copied onto the deal.

### Keys

Same Upstash database as the rest of the dashboard. The box-side sync is the only writer.

```
crm:pl:event:<lassoEventId>
crm:pl:index
crm:pl:status-overrides
```

`<lassoEventId>` is the digit string from Lasso, 1 to 12 digits. Example: `crm:pl:event:1021467`.

`crm:pl:index` is the rollup. Its `revenue` is contracted revenue, pre-tax. `inHousePayroll` and `netAfterPayroll` are a number or `null`.

The box sync writes the event and the index. When the owner marks a project Final, or reopens it to In progress, the dashboard updates that event's `status` in both keys and stores `crm:pl:status-overrides` as a map of `lassoEventId` to `{ status, updatedAt, updatedBy }`. Reads apply those overrides, so a later box sync cannot put a closed project back to In progress.

### Record

Amounts are US dollars, pre-tax, with up to two decimal places. `41200` is $41,200.00, not 41200 cents. `totals` must match the math below. A checked-in example is `dashboard/fixtures/crm-pl-event.json`. The index example is `dashboard/fixtures/crm-pl-index.json`.

```
directCosts = sum of expenses[].amount
grossProfit = revenue.contracted - directCosts
marginPct = contracted == 0 ? 0 : round(grossProfit / contracted * 100, 2)
netAfterPayroll = inHousePayroll.amount == null ? null : grossProfit - inHousePayroll.amount
```

`marginPct` uses JavaScript `Math.round` to two decimal places. In-house payroll is not a direct cost.

`inHousePayroll.amount` is `null` while payroll is pending. Null is not zero. Do not send `0` for wages that are not in yet. `0` means the wages are known and are zero, and that zero is subtracted. When `amount` is `null`, `totals.netAfterPayroll` must be `null`. The page shows **Payroll pending** and the note "Payroll is pending and is left out of net."

Send one wage total. Do not send per-person wage lines. If `inHousePayroll.lines`, `people`, `employees`, `names`, `crew`, or `staff` are present, or a top-level `payrollPeople` / `payrollLines` / `employees` / `people` array is present, those keys are discarded. They are not stored in the response and they are not shown. The page never lists who earned the wages.

Expense lines are different. A per diem or mileage reimbursement can name the person. Every line needs a `vendor`, a `person`, or both. The card shows that name and the `source`.

`source` is a short label. Common values are `AMEX`, `bill`, `contract labor`, `per diem`, `payroll`, `freelancer`, `subrental`, `fuel`, `airfare`, `mileage`, and `other`. Other short labels are kept. An expense whose source is `payroll` is still a direct cost. It is not the in-house wage total.

`category` is one of these keys. The card shows the label.

| Key | Label |
| --- | --- |
| `AMEX` | AMEX |
| `per diem` | Per diem |
| `contract labor` | Contract labor |
| `fuel` | Fuel |
| `trucking/truck rental` | Trucking / truck rental |
| `food` | Food |
| `flights` | Flights |
| `rideshare` | Rideshare |
| `lodging` | Lodging |
| `mileage` | Mileage |
| `parking/tolls` | Parking / tolls |
| `ground transport` | Ground transport |
| `equipment subrental` | Equipment subrental |
| `supplies` | Supplies |
| `shipping` | Shipping |
| `venue fees` | Venue fees |
| `client entertainment` | Client entertainment |
| `other` | Other |

`airfare` as a category is stored as `flights`. `parking` and `tolls` are stored as `parking/tolls`. `freight` is stored as `shipping`. `entertainment` is stored as `client entertainment`. Use the key in the table when you can, so the charge is not left in `other`.

`estimated: true` marks a line whose amount is not final. The card shows `est.` on that line. Omit it, or send `false`, when the amount is final. Estimated lines still count in the totals.

`costCoverage` is `none`, `partial`, or `full`. `none` and `partial` mean some costs were not tracked. A zero direct cost with coverage `none` is not a free event. The card and the rollup show "Costs not fully tracked, so margin is overstated" and do not present that margin as final profit. The rollup also totals margin for `full` projects on their own. `costsTracked: true` is accepted as `full`, and `costsTracked: false` as `none`, when `costCoverage` is omitted. Prefer `costCoverage`.

`notes` is an optional list of strings, for example a sheet versus QuickBooks discrepancy. The card shows them. They are not expense-line notes. Each note can be 2000 characters. A longer note is shortened to 2000. A note that is not text is skipped. A single bad field is shortened or left out. It does not drop the rest of the event. Expense-line notes use the same 2000-character limit.

`status` is `Estimate`, `In progress`, or `Final`. `inHousePayroll.status` is `PENDING`, `ESTIMATED`, or `FINAL`.

There is no house-overhead field. An unknown field is rejected, except the payroll-person keys above, which are dropped. Do not write house overhead into either Redis key. The dashboard computes it when it draws the deal card and `/crm/pl`.

The rate is `HOUSE_OVERHEAD_RATE` in `dashboard/lib/crm/pl.ts` (`0.205`). It is a benchmark placeholder covering rent, utilities, and other general overhead. The basis is contracted revenue, the same figure gross profit uses. When that revenue is 0, house overhead is 0. Each project is rounded to the nearest cent, and the rollup adds those amounts. It does not take 20.5% of the combined revenue.

```
houseOverhead = contracted == 0 ? 0 : round(contracted * 0.205, 2)
netAfterHouse = grossProfit - houseOverhead - (inHousePayroll.amount == null ? 0 : inHousePayroll.amount)
```

The card shows **House overhead (20.5% of revenue)**, then **Net after house** with that amount as a percent of contracted revenue. When payroll is pending, wages are not subtracted and the line is labeled "before in-house payroll (pending)". The list adds house overhead and net after house columns. House overhead totals every project in the slice. Net after house totals only projects whose payroll is known, labeled the same way as net after payroll. When every project in the slice is still pending, the total is shown and labeled before in-house payroll. A mix of known and pending payroll is not added into one net-after-house total.

`GET /api/crm/pl` includes `houseOverhead`, `netAfterHouse`, and `netAfterHouseBeforePayroll` on `totals`. Those fields are computed for the response. They are not part of `crm:pl:index`.

The record below has one expense line, so its totals are only for that line. The index after it matches the full fixture, which is what the tests check.

```json
{
  "lassoEventId": "1021467",
  "lassoCode": "FDCAV-E669982",
  "eventName": "Parkview Leadership Summit",
  "client": "Parkview Health",
  "startDate": "2026-04-16",
  "endDate": "2026-04-17",
  "quoteNumbers": ["Q-1044"],
  "qboInvoiceNumbers": ["10421"],
  "revenue": { "contracted": 41200, "invoiced": 20600, "collected": 10000 },
  "expenses": [
    {
      "date": "2026-04-16",
      "person": "Riley Chen",
      "vendor": "Crew per diem",
      "amount": 1800,
      "category": "per diem",
      "source": "per diem",
      "confidence": "high",
      "ref": "PD-16",
      "notes": "Four techs",
      "estimated": true
    }
  ],
  "inHousePayroll": { "amount": 6400, "status": "ESTIMATED" },
  "costCoverage": "full",
  "totals": { "directCosts": 1800, "grossProfit": 39400, "marginPct": 95.63, "netAfterPayroll": 33000 },
  "notes": ["Sheet labor is $500 higher than QuickBooks invoice 10421."],
  "status": "In progress",
  "updatedAt": "2026-12-09T15:04:00.000Z",
  "sourceNote": "Box sync from the billing export."
}
```

The index is the same identifying fields plus the summary numbers. `revenue` there is `revenue.contracted`. Include `costCoverage`, and use `null` for pending payroll:

```json
{
  "updatedAt": "2026-12-09T15:04:00.000Z",
  "events": [
    {
      "lassoEventId": "1021467",
      "lassoCode": "FDCAV-E669982",
      "eventName": "Parkview Leadership Summit",
      "client": "Parkview Health",
      "startDate": "2026-04-16",
      "endDate": "2026-04-17",
      "revenue": 41200,
      "directCosts": 11434,
      "grossProfit": 29766,
      "marginPct": 72.25,
      "inHousePayroll": 6400,
      "netAfterPayroll": 23366,
      "costCoverage": "full",
      "status": "In progress",
      "updatedAt": "2026-12-09T15:04:00.000Z"
    }
  ]
}
```

Pending payroll on an untracked event:

```json
{
  "lassoEventId": "1022001",
  "inHousePayroll": null,
  "netAfterPayroll": null,
  "directCosts": 0,
  "costCoverage": "none"
}
```

Write both keys in the same sync so the rollup and the deal card agree. The full example in the fixtures is the one the tests check.

## Deploy

The Vercel project root stays `dashboard`. A push that changes this folder redeploys the dashboard and the CRM together. After you add the new env vars, redeploy once so the cron and Slack token are picked up.

Add the CRM redirect URI in Google before the first real sign-in.
