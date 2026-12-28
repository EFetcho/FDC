# Set up the FDC operations dashboard

This is the private dashboard at **dash.firstduecom.com**. It shows today and the next two days of your own Google Calendar (America/Indiana/Indianapolis), open Todoist tasks, Gmail drafts, and inbox threads that need a reply.

You do not need to write any code. Work through the steps in order. Each step says what to click and what to copy.

The dashboard never sends email. Checking a draft only hides it on the dashboard. Delete is a separate button and asks you to confirm.

Times are Eastern Time, America/Indianapolis.

---

## What you need before you start

- A computer and the Google account you want to sign in with (`fetcho@firstduecom.com`).
- Access to this GitHub repository: `EFetcho/FDC`.
- Access to the Todoist account whose tasks should appear.
- Access to the DNS settings for `firstduecom.com` (wherever the other website records live: GoDaddy, Cloudflare, Google Domains, Network Solutions, or similar).
- Permission to edit the Project Tracker Google Sheet. The Google account you sign in with must be an editor on that sheet.

Have a notes app open so you can paste the client secret, the Todoist token, and the long sign-in password as you create them.

---

## 1. Create the Google connection

Google has to be told that this dashboard is allowed to read the calendar, read and label Gmail, and edit the sheet. You do that once in Google Cloud.

### 1a. Create a project

1. Open [https://console.cloud.google.com](https://console.cloud.google.com) and sign in.
2. In the top bar, click the project dropdown, then **New project**.
3. Name it `FDC Dashboard`.
4. If you see an organization for First Due or FDC, select it. If you do not, leave the organization blank.
5. Click **Create**, then make sure `FDC Dashboard` is the selected project in the top bar.

### 1b. Turn on the three Google services

1. Open the menu (three lines) and go to **APIs & Services → Library**.
2. Search for **Google Calendar API**. Open it and click **Enable**.
3. Go back to the library. Search for **Gmail API**. Enable it.
4. Go back to the library. Search for **Google Sheets API**. Enable it.

### 1c. Set up the consent screen

The consent screen is the page Google shows when you click “Sign in with Google” and choose Allow.

1. Open [Google Auth platform](https://console.cloud.google.com/auth/overview). If the menu still says **APIs & Services → OAuth consent screen**, use that. It is the same setup.
2. If it says the platform is not configured, click **Get started**.
3. App name: `FDC Dashboard`.
4. User support email: your own email.
5. Audience: choose one of these.

**Best choice, if this Google account is a company Google Workspace account you manage:** choose **Internal**. People outside the company cannot sign in, Google will not show an “unverified app” warning, and the connection does not expire every 7 days.

The live site already uses this choice. Google Cloud project `fdc-dashboard-514717` is **Internal**. Company Workspace accounts sign in without being added as test users. Do not switch that project to External.

**If Internal is not available** on a new project you are creating: choose **External**. Leave the app in **Testing**. Do not click Publish. A private tool does not need Google’s public review, and publishing would start a long verification process because Gmail access is restricted.

6. Contact email: your own email.
7. Agree to the user data policy and finish creating the app.

If you chose External:

1. Open **Audience**.
2. Under **Test users**, click **Add users**.
3. Add `fetcho@firstduecom.com`. Save.

Still on External, open **Data Access** (it may be called Scopes) and add these three, using **Add or remove scopes** and the manual entry box if you do not see them in the list:

- `https://www.googleapis.com/auth/calendar.readonly`
- `https://www.googleapis.com/auth/gmail.modify`
- `https://www.googleapis.com/auth/spreadsheets`

Save. You do not need to add a scope for sending mail. The dashboard does not send mail. `gmail.modify` is what lets it read drafts, delete a draft you confirmed, and apply the label `Dashboard/Done`.

### 1d. Create the OAuth client

1. Open **Google Auth platform → Clients** (older menus call this **APIs & Services → Credentials**).
2. Click **Create client**.
3. Application type: **Web application**.
4. Name: `FDC Dashboard web`.
5. Under **Authorized JavaScript origins**, add `https://dash.firstduecom.com`.
6. Under **Authorized redirect URIs**, add exactly:

   `https://dash.firstduecom.com/api/auth/callback`

   If you will try the site on your own computer later, also add `http://localhost:3000/api/auth/callback`. The live site does not need the localhost line.

7. Click **Create**.
8. Copy the **Client ID** and the **Client secret** into your notes immediately. Google may show the secret only once. If you lose it, open the client later and use **Add secret** or **Reset secret**.

The client ID looks like `something.apps.googleusercontent.com`. The secret is a shorter password-like string.

---

## 2. Copy the Todoist token

1. Open Todoist on the web and sign in: [https://app.todoist.com/app/settings/integrations/developer](https://app.todoist.com/app/settings/integrations/developer).
2. If that page does not open, click your picture at the top left, then **Settings → Integrations → Developer**.
3. Click **Copy API token**.
4. Paste it into your notes. Label it Todoist.

Do not click **Issue a new API token** unless you mean to. That signs you out of Todoist everywhere and breaks anything already using the old token.

Anyone with this token can read and change your Todoist. It stays in Vercel’s settings, not in the browser and not in GitHub.

---

## 3. Create the data store (Upstash Redis)

The dashboard has to remember which Gmail drafts you hid. It also stores the Google refresh token there, encrypted. It uses **Upstash Redis**, which is the service Vercel uses for this kind of small database (it replaced the old “Vercel KV” product). You do not need Vercel Postgres.

1. Go to [https://vercel.com](https://vercel.com) and sign in with GitHub. Approve access to the `EFetcho/FDC` repository if it asks.
2. You can create the Redis database now, or in the next section after the project exists. Easiest path:
   - Open [https://console.upstash.com](https://console.upstash.com) and create a free account.
   - Click **Create database**. Name it `fdc-dashboard`. Pick a US region close to you (for example `us-east-1`). Leave TLS on.
   - Open the database. Find **REST API**, not the `rediss://` URL.
   - Copy **UPSTASH_REDIS_REST_URL** and **UPSTASH_REDIS_REST_TOKEN** into your notes.

If you would rather connect it inside Vercel: after the project exists (next section), open the project → **Storage** or **Integrations** → **Upstash Redis** → connect it to this project. Vercel will fill in the two variables for you. If the names it creates start with `KV_REST_API_` instead of `UPSTASH_REDIS_REST_`, that is fine. The dashboard accepts either pair. Do not invent your own values.

---

## 4. Make a long sign-in secret

The site uses this to lock the sign-in cookie and to encrypt the Google refresh token. It must be at least 32 characters, and it should be random.

In 1Password, Bitwarden, or another password manager, generate a random password of about 40 characters. You will not type it daily. Paste it into your notes and label it `SESSION_SECRET`.

Do not change it later unless you want everyone signed out. Changing it signs you out and makes the saved Google connection unreadable on purpose.

---

## 5. Deploy on Vercel from this GitHub repo

1. In Vercel, click **Add New… → Project**.
2. Import **EFetcho/FDC**. If you do not see it, click **Adjust GitHub App Permissions** and grant this repository.
3. Before you click Deploy, open **Root Directory** and click **Edit**. Select the `dashboard` folder. The site lives in that folder. The rest of the repository is left alone.
4. Framework should say **Next.js**. Leave the build command and output as they are.
5. Open **Environment Variables** and add every row below. Paste the real values. Leave the optional ones blank.

| Name | What to paste | Required? |
| --- | --- | --- |
| `APP_URL` | `https://dash.firstduecom.com` | Yes |
| `GOOGLE_CLIENT_ID` | The client ID from step 1 | Yes |
| `GOOGLE_CLIENT_SECRET` | The client secret from step 1 | Yes |
| `ALLOWED_EMAILS` | `fetcho@firstduecom.com` | Optional. This is already the default if you leave it out. Sign-in accepts only `@firstduecom.com` addresses that are on this list, or a named Warehouse and Tasks account. An old `fetcho@fdcav.com` entry is read as `fetcho@firstduecom.com`. It does not let every company account in. |
| `TODOIST_API_TOKEN` | The token from step 2 | Yes, or the Tasks section shows an error |
| `SESSION_SECRET` | The long random password from step 4 | Yes |
| `UPSTASH_REDIS_REST_URL` | From Upstash | Yes, unless Vercel already added the `KV_REST_API_URL` pair |
| `UPSTASH_REDIS_REST_TOKEN` | From Upstash | Yes, unless Vercel already added the `KV_REST_API_TOKEN` pair |
| `DEMO_MODE` | `false` | Yes. Do not set this to `true` on the real site. `true` shows fake data and a button that skips sign-in. |
| `PROJECTS_SHEET_ID` | Leave blank | Optional. Blank uses the Project Tracker sheet already wired in. |
| `PROJECTS_SHEET_TAB` | Leave blank | Optional. Blank uses the tab named `Project Tracker`. |
| `PL_SHEET_ID` | Leave blank | Optional. Blank uses the Event P&L workbook for Needs Routing. |
| `WIDGET_API_TOKEN` | A long random password | Required for the Scriptable Today widget. Leave blank if you are not using the widget. |
| `WEBSITE_TRAFFIC_INGEST_TOKEN` | A long random password | Optional. Lets an outside job post the fdcav.com and fdcemergency.com traffic snapshots. If blank, the ingest route accepts `WIDGET_API_TOKEN`. |

6. Click **Deploy**. Wait until it says Ready. The first address will be a `vercel.app` link. You can ignore that link for daily use. Sign-in is registered for `dash.firstduecom.com` only.

If a later deploy is needed, Vercel does it when the `dashboard` folder changes on the main branch. You can also open the project and click **Redeploy**.

After you change any environment variable, open **Deployments** and redeploy. New variables do not apply to the copy that is already running until you do.

---

## 6. Add dash.firstduecom.com

### In Vercel

1. Open the Vercel project → **Settings → Domains**.
2. Type `dash.firstduecom.com` and add it.
3. Vercel will say the domain is not verified yet and will show a DNS record. You want a **CNAME** record. The target is `cname.vercel-dns.com`.

### At the firstduecom.com DNS host

This is the same place the other `firstduecom.com` records are edited. It is not inside Vercel.

1. Sign in to the company that hosts the DNS for `firstduecom.com`.
2. Open DNS records for `firstduecom.com`.
3. Add a record:

   | Type | Name / Host | Value / Points to | TTL |
   | --- | --- | --- | --- |
   | CNAME | `dash` | `cname.vercel-dns.com` | Automatic, or 1 hour |

   The host is only `dash`, not `dash.firstduecom.com`, in most control panels. If the panel wants the full name, use `dash.firstduecom.com`.

4. Save. Do not delete the other records for the main website or email.

5. Wait. Often this takes a few minutes. Sometimes it takes a few hours. In Vercel, the domain changes from a warning to a check mark when it is ready. Then open [https://dash.firstduecom.com](https://dash.firstduecom.com).

---

## 7. First sign-in

Sign-in is Google only. The live app is Internal (Google Cloud project `fdc-dashboard-514717`). Use the `firstduecom.com` Workspace account that is on the sign-in list. An `fdcav.com` address cannot sign in. The site does not add its own authenticator or backup codes. If Google asks for a code, that is Google's 2-step verification on that account.

1. Open [https://dash.firstduecom.com](https://dash.firstduecom.com).
2. Click **Sign in with Google**.
3. Choose `fetcho@firstduecom.com`. That account can edit the Project Tracker sheet and owns the Gmail the dashboard should show. The calendar section reads that same primary calendar, which is where the Lasso events are.
4. Google asks you to allow Calendar, Gmail, and Sheets. Click **Allow**. After that, the dashboard keeps the connection and only asks again if Google drops it.

You land on the dashboard. Summary counts are at the top. Click a count to jump to that section. The FDC logo sits faintly in the bottom corner.

Checking an item:

- **Tasks:** completes the task in Todoist. Undo puts it back. A repeating task jumps to the next date instead of ending forever.
- **Drafts:** hides the draft on the dashboard only. It stays in Gmail. Undo shows it again. **Delete** asks you to confirm, then permanently deletes that draft. It does not send it.
- **Follow-ups:** adds the Gmail label `Dashboard/Done` (the dashboard creates the label the first time) and removes the thread from the list. Undo removes the label. The thread stays in the inbox.
- **Calendar:** view only. Nothing is changed in Google Calendar.

The dashboard keeps you signed in for 30 days. Opening the site extends that, so using it day to day does not send you through Google again. After 30 days away, Google is required again. The sign-in cookie stays on this site, it is kept after the browser closes, and page scripts cannot read it. Google may still ask for its own 2-step verification when its session expires. That is Google, not a code stored by this site.

If Google still asks for your password and 2-Step Verification every day, that is not this cookie. It is Google Workspace session control. A Workspace admin sets it in the Admin console under **Security → Access and data control → Google Cloud session control**. The longest interval there is 24 hours unless the admin turns on **Exempt trusted apps** and marks the FDC Dashboard OAuth client as **Trusted**. This site cannot override that. When it happens, use **Reconnect Google** on the dashboard. That repeats the Google step and leaves the dashboard sign-in in place.

Follow-ups keep direct human mail to you, event and lead threads, event-client QuickBooks invoices, and conversations you already joined. They leave out newsletters, marketing mail, Gmail Updates such as bank snapshots and statements, automated order and shipping notices, receipts, ticket acknowledgements, security codes, generic holiday greetings, calendar invitations and Accepted/Declined/Tentative RSVP notices, and cold sales pitches. A later reply from a person in that same thread still shows up. They also leave out QuickBooks estimates and invoices for fire departments, police departments, and sheriff’s offices (the emergency-services division). A QuickBooks invoice for an event client still shows up. Drafts and follow-ups **Open** links go straight to that Gmail thread or draft.

---

## 8. If Google will not let you in

The site has no authenticator and no backup codes of its own. A phone prompt during sign-in is Google's 2-step verification. Recover that through the Google account, not through this dashboard.

If the dashboard says Google access expired, sign out and sign in again, then click Allow. Your mail, calendar, and sheet are not deleted by that. Only the dashboard's saved Google connection is replaced.

---

## 9. Share the project sheet

If Projects says Google blocked the request, the Google account you used is not an editor on the sheet.

1. Open the Project Tracker sheet.
2. Click **Share**.
3. Add the same email you use to sign in to the dashboard, as **Editor**.

The sheet id is `1fHUpty80AJtD74MCewGC5yipWzvL3sWcYYgIELQmyOc`, tab `Project Tracker`. Row 1 is the header. The dashboard uses columns A through D: project name, date started, status (`open` or `closed`), and chat link. It lists rows whose status is `open` or blank.

---

## 10. The 7-day Google limit

This only applies when the Google app is **External** and still in **Testing**. The live project `fdc-dashboard-514717` is **Internal**, so dash.firstduecom.com does not have this 7-day limit and does not use test users.

Google expires that permission about 7 days after you click Allow. The dashboard will then say Google access expired. Sign out and sign in again, then click Allow. You only repeat the Google Allow screen.

Moving the Google Cloud project to **Internal** (step 1c, Workspace) removes this 7-day limit. Do not click Publish on an External app to try to avoid it. Publishing a private Gmail app starts Google’s verification review.

A daily password prompt is a different setting. **Google Cloud session control** (see the sign-in section above) can require Google reauthentication as often as every hour and at most every 24 hours, unless the OAuth client is a trusted app. The 30-day dashboard cookie does not change that.

---

## If something else goes wrong

| What you see | What to do |
| --- | --- |
| “That Google account cannot open this dashboard” | Sign in with `fetcho@firstduecom.com`, or another `@firstduecom.com` address that is on the allowlist or named for Warehouse and Tasks. |
| Google says access is blocked, and the account is not a test user | The live app is Internal, so this is not a missing test user. The Google account has to be in the company Workspace. Test users apply only to a new External app. |
| Tasks says the token was not accepted | Copy the Todoist token again. Update `TODOIST_API_TOKEN` in Vercel. Redeploy. |
| The data store is not connected | Check the Upstash URL and token in Vercel, then redeploy. |
| The site opens the `vercel.app` address and Google sign-in fails | Use `https://dash.firstduecom.com` only. |
| A section is empty and shows a red message | Click Refresh. If it stays, the message says which connection failed. |
| Sample data and a yellow bar are showing | `DEMO_MODE` is on. Set it to `false` in Vercel and redeploy. |
| `dash.firstduecom.com` does not open | Check the CNAME from `dash` to `cname.vercel-dns.com`, and the domain status in Vercel. |

Environment variable names, for reference when you are looking at the Vercel list:

`APP_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_EMAILS`, `TODOIST_API_TOKEN`, `SESSION_SECRET`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `DEMO_MODE`, `PROJECTS_SHEET_ID`, `PROJECTS_SHEET_TAB`, `PL_SHEET_ID`, `FINANCE_INGEST_TOKEN`, `CRM_ADMIN_EMAILS`, `WIDGET_API_TOKEN`, `WEBSITE_TRAFFIC_INGEST_TOKEN`.

Website stats live on `/websites` (also `/website-stats`). Only Eric (`fetcho@firstduecom.com`) can see the nav item, open the page, or read `GET /api/website-traffic`. The page stacks **FDC Event Technology (`fdcav.com`)** above **FDC Emergency Vinyl Co (`fdcemergency.com`)**. An outside job posts the latest snapshot to `POST /api/website-traffic/snapshot` with `Authorization: Bearer <WEBSITE_TRAFFIC_INGEST_TOKEN>` (or `WIDGET_API_TOKEN` if the dedicated token is blank). The payload can keep the original fdcav.com fields and add an optional `fdcemergency` object so both sites refresh together. A fdcav.com-only post leaves the stored Emergency Vinyl Co snapshot in place. Until a fdcav.com snapshot is stored, that section says “No website snapshot synced yet”. Until a newer Emergency Vinyl Co snapshot is posted, the page shows the verified 28-day seed from Dec 28, 2026 (GA4 property `286307641` / `G-JF53J4ZKDZ`). The warehouse kiosk cannot open the page or either route. Other signed-in accounts are redirected away from `/websites` and receive 403 from the read API.

The Scriptable Today widget reads `GET /api/widget/today` with `Authorization: Bearer <WIDGET_API_TOKEN>`. Copy `dashboard/widgets/fdc-today-widget.js` into Scriptable, run it once in the app, and paste the same token when asked. The widget uses the Google refresh token already saved when you sign in to the dashboard, plus `TODOIST_API_TOKEN`. It does not send mail or change Todoist, Gmail, Calendar, or Lasso. The assembled payload is cached in Redis for about two minutes so several devices refreshing together do not burn the Gmail per-minute quota. If Gmail is briefly rate-limited, the widget keeps showing the last good payload.

The sales CRM lives at `/crm` on this same site. It has its own Google sign-in (no Gmail access) for the AV sales team. Setup for domains, Slack reminders, and the morning cron is in [CRM.md](CRM.md).

Company financials live at `/financials`. They read a snapshot from the same Upstash Redis. The outside job that posts the snapshot needs `FINANCE_INGEST_TOKEN`. See [FINANCE.md](FINANCE.md).
