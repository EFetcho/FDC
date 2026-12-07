# Warehouse

Phone pages for the warehouse crew on a Zebra TC22R. Open `/warehouse` after Google sign-in. The same Google client as the sales CRM is used (`openid`, `email`, `profile`). There is no authenticator step.

## Role

On CRM **Settings**, set the person to **Warehouse**. Until that is saved, a new sign-in is Sales and lands in the CRM.

Warehouse crew can open `/warehouse` only. `/crm`, the operations dashboard (tasks), and `/financials` send them back to the job list. Admins, and the owner emails, still see the rest of the dashboard. A Warehouse link is on the CRM nav for admins and on the operations header.

`DEMO_MODE=true` adds **Preview as Warehouse** on `/warehouse/login`.

## Jobs

`/warehouse` lists Confirmed orders in Today, Tomorrow, This week, and Later (through 21 days). Pulls use the prep start, or the leave time when prep is blank. Returns use the return time. **Confirmed only** adds Quoting (`2406`). Completed (`3136`) and Cancelled (`2408`) stay hidden. The status filter on Lasso's orders endpoint is ignored, so the server pages the list and filters it.

The order list is cached in Upstash Redis for 3 minutes (`warehouse:lasso:orders`). Refresh, or a pull down at the top of the list, drops that cache. A `429` waits and retries. If Lasso is still limiting, the last saved list is shown.

`/warehouse/[orderId]` groups line items by order group. **Start pull** and **Start return** store the first tap in Redis (`warehouse:job-starts`): who and when. The scan screen on that page is a placeholder.

## Lasso reads

Base: `https://fdcav.api.lasso.io/api/nx/v1`

Header: `LASSO-APIKEY: <LASSO_API_KEY>`. `Authorization: Bearer` is rejected with 401. A leading `Bearer ` or `Token ` on the env value is stripped before the header is sent.

This environment got HTTP 403 from the AWS load balancer for unauthenticated GETs of `/orders`, `/serialized_items`, `/products`, `/order_groups`, `/order_line_items`, `/schema`, and `/openapi.json`. No key is configured here, so a live response body was not available. The client still reads a stencil-like field when a GET body contains one (`stencil`, or any key whose name includes stencil or nickname, including one level nested, and on `GET serialized_items/{id}` as well as the filtered list).

Set in Vercel, then redeploy:

```
LASSO_API_KEY=
```

Do not put the key in the browser. If it is missing, the pages use sample jobs and sample assets so the phone layout can be reviewed.

## RFID transition

`/warehouse/rfid` converts one asset at a time.

1. Scan or type the barcode. `GET serialized_items?asset_serial_code=` must return one asset. The screen shows the product, serial, and status.
2. Filled, Out, Returning, or an asset on an active order stops here. A serial that is already 24 hex characters is treated as already converted.
3. The new Stencil is the barcode when the current text is empty. Otherwise it is `<barcode> <existing text>`, unless the existing text already starts with that barcode. The confirm screen shows the result.
4. The new tag must be 24 hex characters and must not already belong to another asset.
5. Confirm sends one `PATCH serialized_items/{id}` with Stencil and asset serial code together. The serial is never cleared as its own step. After a real write, the asset is read again and the serial must match. Stencil is not verified here. Spot-check it in Lasso.

### Stencil text the API does not return

No documented nx/v1 GET field is known to return Stencil, and the host could not be read from this environment. If a future response includes a stencil field, that value wins. Otherwise the app uses a nickname list keyed by serialized item id:

- File: `dashboard/data/rfid-stencil-seed.json` (`byAssetId`)
- Redis overlay: `warehouse:rfid:stencil-seed`, merged on top of the file
- `GET` and `PUT /api/warehouse/rfid/stencils` with `{ "byAssetId": { "<id>": "<text>" } }`

About 13 assets have real nicknames (for example Epson Mini PJs and AirTags F1–G2). Put those ids in the file or PUT them. An empty string removes a Redis entry. Warehouse crew can read the list. Updates require an admin session or the Lucy token below. If an asset is not in the list and the GET body has no stencil field, the confirm screen warns that existing Stencil text can't be checked. The proposed Stencil is then the barcode only.

### Writes stay off

`LASSO_WRITES_ENABLED` defaults off. The confirm button is a dry run: it shows the PATCH url and JSON body and does not call Lasso. Field names default to `stencil` and `asset_serial_code`. Override with `LASSO_STENCIL_FIELD` and `LASSO_SERIAL_FIELD` if a test write shows different names.

Turn writes on only after Eric approves one PATCH on a spare asset and the field names are confirmed. Development and tests do not set this flag.

```
LASSO_WRITES_ENABLED=true
```

### Changelog for Lasso Lucy

Every convert and undo is appended to Redis key `warehouse:rfid:changelog` (who, when, asset id, before, after, and the PATCH body).

```
GET /api/warehouse/rfid/changelog
Authorization: Bearer <LASSO_LUCY_LOG_TOKEN>
```

A signed-in warehouse or admin session can read it without the token. The body is `{ "version": 1, "source": "fdc-dashboard", "changes": [ ... ] }`. `dryRun: true` means Lasso was not changed. Undo of a dry run only updates this log. Undo of a real write sends one PATCH that puts the old serial back and, when the previous Stencil was known, the previous Stencil in the same body.

```
LASSO_LUCY_LOG_TOKEN=
```

## Sample barcodes

Used when `LASSO_API_KEY` is unset:

| Code | What it shows |
| --- | --- |
| `FD-QSC-1001` | No stencil on file. Warning, then barcode only. |
| `FD-EPSON-2002` | Stencil `Epson Mini PJs` on the record. Result `FD-EPSON-2002 Epson Mini PJs`. |
| `FD-TAG-F1` | Nickname list `AirTags F1`. Result `FD-TAG-F1 AirTags F1`. |
| `E280116060000209A1B2C3D4` | Already a 24-hex RFID code. |
| `FD-OUT-9` / `FD-FILL-1` / `FD-RET-1` | Out, Filled, Returning. |
| `FD-ORDER-1` | On an order. |
| `FD-DUP` | Two assets. |
