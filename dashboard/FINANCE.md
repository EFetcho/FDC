# Company financials

Financials is the `/financials` page on the same site as the operations dashboard (`https://dash.firstduecom.com/financials`, or `http://localhost:3000/financials` on your computer). It is a quick view of First Due Communications for the whole company and each division, by month, quarter, and year to date.

The app does not connect to QuickBooks. An outside job posts a JSON snapshot. The page reads that snapshot from the existing Upstash Redis.

## Who can open it

Only the owner emails. The default is Eric:

```
fetcho@firstduecom.com
```

An older `fetcho@fdcav.com` entry in `CRM_ADMIN_EMAILS` is read as `fetcho@firstduecom.com`. To use a different list, set:

```
CRM_ADMIN_EMAILS=fetcho@firstduecom.com
```

That is the same list the CRM uses before a team role is saved. A role saved on the CRM team does not change this page. Marking a salesperson as Admin on Settings does not show them the books. Taking Admin away from an owner email does not hide the books.

Everyone else is turned away the same way as the other private pages. A salesperson who is signed into the CRM is sent back to the pipeline. The Financials link is not in their menu. The API responds with sign-in required, or with admin access required. Someone signed into the operations dashboard who is not an owner is sent back to the operations home, and the header link is hidden.

The operations preview (`DEMO_MODE`) can open the sample snapshot. The CRM preview as Sales cannot.

## What the page shows

- Month, quarter, or year / year-to-date, plus a year selector.
- Revenue, gross profit, gross margin, and net income, compared with the prior period and the same period last year when those months exist.
- Revenue by division, stacked over time.
- Company income, operating expenses, and net income.
- A table for the periods in view.
- Data as of the snapshot time, and any notes in the snapshot.

Quarters and year-to-date are added up from the months. A year that does not include December is labeled YTD. The prior-year comparison uses the same months (January through November this year is compared with January through November last year, not the full prior year).

Divisions, in this order:

- FDC Emergency Services (emergency upfitting)
- FDC Emergency Vinyl Co (graphics and vinyl — the name on the page is always FDC Emergency Vinyl Co, never FDC Graphics)
- FDC Event Technology (AV)
- Unassigned, when the snapshot includes it
- Company total

Division cost fields are optional. QuickBooks does not tag costs by division yet, so most months will only have revenue. The page shows revenue and a short note. A dash means the cost was not tagged. It does not mean zero. When a cost is present, that row is shown.

Company total is the company figure from the snapshot. It is not rebuilt by adding the divisions. If those two differ, the page says so.

## Redis

One key:

```
finance:snapshot:v1
```

The value is the JSON snapshot below. The same Upstash database as the rest of the dashboard is used (`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, or the `KV_REST_API_` pair). No new database.

If the key is missing and `DEMO_MODE` is on, or you are running the app locally (`next dev`), the page uses the checked-in example at `dashboard/fixtures/finance-snapshot.json`. The same example is used when `DEMO_MODE` is on and Redis cannot be reached. On the real site, with `DEMO_MODE` off, a missing key shows an empty state. It does not show the sample numbers. If Redis itself is not connected, the page shows that error instead.

## Snapshot shape

`currency` is `USD`. `periods` lists every month as `YYYY-MM`. `company` has those same months. Each division that is included has those same months too. Send `0` for a quiet month. Omitting a division is allowed; the page then shows that division as zero revenue. Unknown division names are rejected.

```json
{
  "generatedAt": "2026-12-05T14:30:00.000Z",
  "source": "quickbooks",
  "currency": "USD",
  "periods": ["2026-01", "2026-02"],
  "company": {
    "2026-01": { "income": 180000, "cogs": 74000, "grossProfit": 106000, "expenses": 80000, "netIncome": 26000 },
    "2026-02": { "income": 190000, "cogs": 79000, "grossProfit": 111000, "expenses": 82000, "netIncome": 29000 }
  },
  "divisions": {
    "FDC Emergency Services": {
      "2026-01": { "revenue": 84000 },
      "2026-02": { "revenue": 90000 }
    },
    "FDC Emergency Vinyl Co": {
      "2026-01": { "revenue": 31000 },
      "2026-02": { "revenue": 33000 }
    },
    "FDC Event Technology": {
      "2026-01": { "revenue": 52000, "cogs": 18000, "expenses": 12000, "netIncome": 22000 },
      "2026-02": { "revenue": 54000 }
    },
    "Unassigned": {
      "2026-01": { "revenue": 13000 },
      "2026-02": { "revenue": 13000 }
    }
  },
  "notes": ["Division costs are filled in only where a class was tagged."]
}
```

Company fields, all required numbers: `income`, `cogs`, `grossProfit`, `expenses`, `netIncome`.

Division fields: `revenue` is required. `cogs`, `expenses`, and `netIncome` are optional. Leave them out when they are unknown. `null` is treated as left out. `0` means the cost is known and is zero.

`generatedAt` is a date the page shows as “data as of”, in Eastern Time. `source` is a short label such as `quickbooks`. `notes` is a list of short strings.

The example file `dashboard/fixtures/finance-snapshot.json` is the full sample used for local dev, tests, and `DEMO_MODE`.

## Posting a snapshot

The job sends the JSON to:

```
POST /api/finance/ingest
Authorization: Bearer <FINANCE_INGEST_TOKEN>
Content-Type: application/json
```

Create a long random secret and add it in Vercel as `FINANCE_INGEST_TOKEN`. Do not commit it. Redeploy after adding it. If the variable is missing, every post is rejected.

```bash
curl -sS -X POST "$APP_URL/api/finance/ingest" \
  -H "Authorization: Bearer $FINANCE_INGEST_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary @snapshot.json
```

A valid post replaces `finance:snapshot:v1` and returns:

```json
{ "ok": true, "key": "finance:snapshot:v1", "generatedAt": "2026-12-05T14:30:00.000Z", "months": 23 }
```

A bad body returns 400 with a short reason (unknown division, missing month, a field that is not a number). A missing or wrong token returns 401. The body must be under 500 KB.

The signed-in owner can also read the stored snapshot at `GET /api/crm/finance`. Anyone else gets 401 or 403. The page does not need that route; it loads the snapshot on the server.
