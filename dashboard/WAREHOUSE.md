# Warehouse

Phone pages for the warehouse crew on a Zebra TC22R. Open `/warehouse` after Google sign-in. The same Google client as the sales CRM is used (`openid`, `email`, `profile`). Sign-in is Google only. The site does not add its own authenticator.

## Role

On CRM **Settings**, set the person to **Warehouse**. Until that is saved, a new sign-in is Sales and lands in the CRM.

Warehouse crew can open `/warehouse` only. `/crm`, the operations dashboard (tasks), and `/financials` send them back to the job list. Admins, and the owner emails, still see the rest of the dashboard. A Warehouse link is on the CRM nav for admins and on the operations header.

`DEMO_MODE=true` adds **Preview as Warehouse** on `/warehouse/login`.

## Jobs

`/warehouse` lists Confirmed orders in Today, Tomorrow, and This week. **Later** is the next 5 after this week, with no day cap. Fewer than 5 show when that is all there is. Pulls and returns use the same rule. Pulls use prep start, then prep end. If both are empty, the leave time is used, then load-in. Returns use return, then pick-up, then load-out. Those fields are read from `schedule_dates` first. **Confirmed only** adds Quoting (`2406`). Completed (`3136`) and Cancelled (`2408`) stay hidden. The status filter on Lasso's orders endpoint is ignored, so the server pages the list and filters it.

The card title is the event name from `GET https://fdcav.lasso.io/api/v1/events/{id}` (same `LASSO-APIKEY` header). The order name is a subtitle when it differs. The event's `client` id is resolved with `GET /api/v1/clients/{id}` when that call returns a name. A failed lookup leaves the order name and "Client not set". Event and client responses are cached in Redis for 10 minutes.

The order list is cached in Upstash Redis for 3 minutes (`warehouse:lasso:orders:v2`). The older `warehouse:lasso:orders` and `warehouse:lasso:orders:stale` keys are deleted on load so a cache from before schedule dates is not reused. Refresh, or a pull down at the top of the list, drops the current cache. A `429` waits and retries. If Lasso is still limiting, the last saved list is shown.

**Assets** is an outline button under the list. `/warehouse/rfid` redirects to `/warehouse/assets`. RF power (Low, Medium, High) is on the job page and on `/warehouse/assets`, not on the job list.

`/warehouse/[orderId]` groups line items by order group. **Start pull** and **Start return** open a scan sheet for that order. Pulls and returns are stored separately in Redis (`warehouse:pull-sheets`). The older start toggle (`warehouse:job-starts`) is still read for a **Pull started** or **Return started** badge when no sheet exists.

Each line shows needed, scanned, and left. The scan box takes a barcode or an RFID tag. DataWedge can send Enter after each tag. A glued burst is split and de-duplicated the same way as bulk RFID, then each read is looked up one at a time. A serialized item counts once, including a tag that is already a 24-character RFID serial. The left count drops as matches come in. RFID conversion still refuses those serials. The pull sheet does not.

A scan that matches no line stays under **Not on pull sheet**. **Add to order** requires a tap on that item. The scan does not add it. The approved add is saved on the sheet as **Not sent to Lasso yet** unless both write flags below are on.

The scan box, the last result, and one full-width count line stay pinned at the top. The counts read Need, Pulled, and Left, plus Extra or Err only when they are not zero. Each line repeats those three counts as the same equal-width pills. **Count**, **Pause** or **Resume**, **Errors**, and **Done** are the button row under that. Lines still to pull stay above lines that are already filled. A line with quantity 0 leaves that list and sits under **Nothing needed**, collapsed until tapped. The lines, **Not on pull sheet**, **See errors**, and **Complete** scroll underneath. **Pause** saves the scans and stays on this screen. **Resume** turns scanning back on. Leaving for the job list shows **Paused**, and opening the job again keeps the scans until Resume. **See errors** lists lookup failures, unmatched scans, and adds Lasso refused. **Complete** lists what is still short, those errors, and adds that were not sent. Each one can be overridden with who, when, and an optional note. **Save** goes back to the sheet. Complete is allowed only when every issue is resolved or overridden, and it stores who finished it and when.

### Warehouse Adds

A live test write on a throwaway order confirmed these calls. Both flags still default off, so the dashboard does not send them until those flags are turned on.

- Reuse an order group named exactly `Warehouse Adds`, or `POST /order_groups` with `{order, name: "Warehouse Adds"}`. That POST returns `{id, name, order, ...}`.
- `POST /order_line_items` requires `charge_quantity`. The body that worked is `{order, order_group, product, quantity: 1, charge_quantity: 1, warehouse, discount_percent: 100, internal_only: true}`. `charge_quantity` is the same number as `quantity`. The response is an array. `rate` fills from the product's day rate. Discount fields in that POST response are unreliable, and order totals right after the write are not trusted. The app then `GET /order_line_items/{id}` and marks the add sent only when that read-back matches.
- `internal_only: true` hides the line from the client quote. `hide_price` only hides the price. There is no group-level hide or discount.
- Detail URLs allow GET, HEAD, PUT, PATCH, and DELETE. `DELETE /order_line_items/{id}` and `DELETE /order_groups/{id}` return 204. This app does not delete them.

`warehouse` is copied from another line on the order. If none of the lines have it, the body uses `947`, which is the id seen on current orders. Pricing is the one constant `WAREHOUSE_ADD_PRICING` in `dashboard/lib/warehouse/warehouse-adds.ts`. It is `discount-100` now. Set it to `rate-0` to send `rate: 0` instead of `discount_percent: 100`.

```
LASSO_WRITES_ENABLED=true
LASSO_WAREHOUSE_ADDS_ENABLED=true
```

## Lasso reads

Base: `https://fdcav.api.lasso.io/api/nx/v1`

Header: `LASSO-APIKEY: <LASSO_API_KEY>`. `Authorization: Bearer` is rejected with 401. A leading `Bearer ` or `Token ` on the env value is stripped before the header is sent.

This environment got HTTP 403 from the AWS load balancer for unauthenticated GETs of `/orders`, `/serialized_items`, `/products`, `/order_groups`, `/order_line_items`, `/schema`, and `/openapi.json`. No key is configured here, so a live response body was not available. The RFID conversion reads `manufacturer_serial_number` from the serialized item. Lasso nx/v1 drops `stencil`.

Set in Vercel, then redeploy:

```
LASSO_API_KEY=
```

Do not put the key in the browser. If it is missing, the pages use sample jobs and sample assets so the phone layout can be reviewed.

## RFID transition

`/warehouse/assets` converts one asset at a time. `/warehouse/rfid` redirects there. The page title is Assets.

1. Scan or type the barcode. A keyboard-wedge scan submits by itself after the burst. Typing still needs Enter or the button. The same rule is on the new-tag field. `GET serialized_items?asset_serial_code=` must return one asset. The item name is shown large, with the barcode, before the new tag is scanned. If that payload only has a product id, the name comes from `GET products/{id}` (cached in Redis). Category and model are shown when the product has them. The current Mfr Serial Number is shown under the name when it is set. If the name cannot be resolved, the screen says Unknown item and the product id, and the conversion still continues. The same name is on the confirm screen and in recent changes.
2. Filled, Out, Returning, or an asset on an active order stops here. A serial that is already 24 hex characters is treated as already converted.
3. The new Mfr Serial Number is the old barcode when the current value is null or empty. Otherwise it is `<old barcode> <existing text>`. If the existing value already equals the barcode, or already starts with that barcode and a space, it is left as is. The confirm screen shows the result.
4. The new tag must be 24 hex characters and must not already belong to another asset.
5. Confirm sends one `PATCH serialized_items/{id}` with `manufacturer_serial_number` and `asset_serial_code` together. `stencil` is not sent. The serial is never cleared as its own step. After a real write, the asset is read again and both fields must match what was sent. The screen says Converted only when they did. If one did not stick, the error names that field.

**Bulk read** is the other tab on the same page. DataWedge can send Enter after each tag. A trigger pull of many tags is split on Enter, Tab, or a new line, and a run of hex with no terminator is split every 24 characters. Each tag is looked up with the same `GET serialized_items?asset_serial_code=` call, one tag at a time, with a short pause between them. A busy Lasso response is tried again twice and then kept on the list as an error. The same tag in that visit is counted as a duplicate and not looked up again. Clear empties the list. Retry failed queues the errors again. The scan box, the last result, and the count stay pinned at the top of the screen. The tag list scrolls underneath. The scan box stays focused while the list runs. A burst still submits when the browser reports the key as Unidentified or delivers the whole code in one input event. Lasso has no bulk tag call. A `429` is already retried inside the Lasso client (three waits, then “Lasso is limiting requests”).

### Mfr Serial Number

Lasso nx/v1 accepts and returns `manufacturer_serial_number` (a nullable string). It silently drops `stencil`, so the conversion does not write that field. The previous Mfr Serial Number is stored on each row in `warehouse:rfid:changelog`. Undo sends the old asset serial and that previous value, including `null` when it was empty.

### Writes

`LASSO_WRITES_ENABLED` defaults off. A live confirm needs that flag and `warehouse.lasso.write` for the signed-in person. Otherwise confirm is a dry run: it shows the PATCH url and JSON body and does not call Lasso. The low-level PATCH still refuses when the flag is off. The write fields are `manufacturer_serial_number` and `asset_serial_code`. Override the serial name with `LASSO_SERIAL_FIELD` if a test write shows a different name.

`warehouse.lasso.write` is granted to owner emails and to nix@firstduecom.com and ochoa@firstduecom.com. The warehouse role does not get it, so other warehouse accounts stay on dry run while the flag is on. The banner on `/warehouse/assets` follows the signed-in person. The sheet log's `lasso_write` column is `live` only for a change that was actually sent by someone who may write. Development and tests do not set this flag.

```
LASSO_WRITES_ENABLED=true
```

### Add an asset

**Add asset** is a second tab on `/warehouse/assets`. It stays off the page unless both flags below are on. With either flag off, the tab is not rendered. There is no placeholder.

The form adds a serialized unit to an existing product. Only `product_type` 1 is offered. Kits, packages, and containers are left out. `/products` ignores search filters, so the server requests `?limit=500`, follows `next`, caches the type 1 names, and the phone filters those names locally.

The RFID field takes a keyboard-wedge scan and stores it as `asset_serial_code` after uppercasing. It must be 24 hex characters. Asset tag # is required and is stored as `manufacturer_serial_number`. Purchase date defaults to today in America/Indianapolis and is sent as that local midnight in UTC (`2026-12-14` is `2026-12-14T05:00:00.000Z`). Purchase price is optional. When it is set, `replacement_price` is the same number. When it is blank, both prices are null.

Before the write, `GET /serialized_items/?asset_serial_code=` must have count 0. Lasso does not enforce a unique manufacturer serial. The form loads that product's serialized items and warns when the asset tag is already on one. The add is still allowed.

Lasso allows serialized and unserialized units on the same product. `GET /unserialized_items` for the product is only a count. When that stock exists, the form shows a neutral line such as "Also has 58 untracked units". It is not a warning and it does not ask for confirmation.

The create is `POST /api/nx/v1/serialized_items` with header `LASSO-APIKEY`. The JSON body sets `warehouse` to 947, `status` to 1, `notes` to an empty string, and `disposal_date`, `disposal_price`, and `po_number` to null. The disposal fields have to be present. The app then `GET /serialized_items/{id}` and shows the asset id when that read-back matches. The v1 API is not used.

Opening the page uses the same warehouse sign-in as the RFID transition. The live POST also needs `warehouse.lasso.write`. That grant is owners plus nix@firstduecom.com and ochoa@firstduecom.com. Development and tests mock Lasso and do not set these flags.

```
LASSO_WRITES_ENABLED=true
LASSO_ASSET_ADDS_ENABLED=true
```

### Changelog for Lasso Lucy

Every convert and undo is appended to Redis key `warehouse:rfid:changelog` (who, when, asset id, before, after, and the PATCH body).

```
GET /api/warehouse/rfid/changelog
Authorization: Bearer <LASSO_LUCY_LOG_TOKEN>
```

A signed-in warehouse or admin session can read it without the token. The body is `{ "version": 1, "source": "fdc-dashboard", "changes": [ ... ] }`. `dryRun: true` means Lasso was not changed. Undo of a dry run only updates this log. Undo of a real write sends one PATCH that puts the old serial back and restores the previous Mfr Serial Number, including null.

```
LASSO_LUCY_LOG_TOKEN=
```

Each convert, undo, and dry run also posts a row for a Google Sheet. The server sends JSON to `RFID_LOG_WEBHOOK_URL` with `RFID_LOG_SECRET` in the body. Both stay on the server. The post runs after the scan response, times out quickly, and a failure is only logged. If either value is missing, the scan continues and nothing is posted.

## RFID power on the TC22R

Low, Medium, and High set the antenna power only inside Zebra Enterprise Browser. In Chrome the buttons stay disabled and the page says to open it in Enterprise Browser. The choice is saved in this browser.

The page broadcasts a DataWedge intent:

- Action `com.symbol.datawedge.api.ACTION`
- Extra `com.symbol.datawedge.api.SET_CONFIG`
- `CONFIG_MODE` `UPDATE`, `RESET_CONFIG` `false` (only the power value changes)
- Plugin `RFID`, parameter `rfid_antenna_transmit_power`

The profile name defaults to `FDC Warehouse`. Set `DATAWEDGE_PROFILE` to use another name. The levels default to 10, 18, and 24 dBm in `dashboard/lib/warehouse/rf-power.ts` and are meant to be tuned on the device.

DataWedge documents that parameter as an integer in dBm. The sample value is `"30"` (the old 5–30 range). DataWedge 15.0.68 lists −10 to 25 dBm. Zebra's separate RFID SDK uses tenths of a dBm, so if 24 behaves like 2.4 dBm on the TC22R, multiply the three numbers by 10. `SEND_RESULT` is `LAST_RESULT`. Enterprise Browser's `Intent.send` callback is for `startActivity`, not a broadcast, so the toast uses `Intent.startListening` when DataWedge sends `com.symbol.datawedge.api.RESULT_ACTION` back.

Enterprise Browser `Config.xml`:

- Turn on DataWedge intents (`usedwforscanning` value `1`).
- `IntentReceiver` / `EnableReceiver` value `1`.
- `IntentAction` value `com.symbol.datawedge.api.RESULT_ACTION` so the power toast can show success or failure.
- `IntentCategory` value `android.intent.category.DEFAULT`.
- Start page `https://dash.firstduecom.com/warehouse`.

DataWedge profile `FDC Warehouse`, associated with Enterprise Browser:

- RFID input on.
- Filter duplicate tags on.
- Memory bank None.
- Keystroke output on, with ENTER after the tag.

## Sample barcodes

Used when `LASSO_API_KEY` is unset:

| Code | What it shows |
| --- | --- |
| `FD-QSC-1001` | No Mfr Serial Number. The new value is the barcode only. |
| `FD-EPSON-2002` | Mfr Serial Number `Epson Mini PJs`. Result `FD-EPSON-2002 Epson Mini PJs`. |
| `FD-TAG-F1` | Mfr Serial Number `AirTags F1`. Result `FD-TAG-F1 AirTags F1`. |
| `E280116060000209A1B2C3D4` | Already a 24-hex RFID code. |
| `FD-OUT-9` / `FD-FILL-1` / `FD-RET-1` | Out, Filled, Returning. |
| `FD-ORDER-1` | On an order. |
| `FD-DUP` | Two assets. |
