# Warehouse

Phone pages for the warehouse crew on a Zebra TC22R. Open `/warehouse` after Google sign-in. The same Google client as the sales CRM is used (`openid`, `email`, `profile`). Sign-in is Google only. The site does not add its own authenticator.

## Role

On CRM **Settings**, set the person to **Warehouse**. Until that is saved, a new sign-in is Sales and lands in the CRM.

Warehouse crew can open `/warehouse` only. `/crm`, the operations dashboard (tasks), and `/financials` send them back to the job list. Admins, and the owner emails, still see the rest of the dashboard. A Warehouse link is on the CRM nav for admins and on the operations header.

`DEMO_MODE=true` adds **Preview as Warehouse** on `/warehouse/login`.

## Shared warehouse MacBook

The shop MacBook can stay on `/warehouse` without a Google Workspace seat. Set both `WAREHOUSE_KIOSK_TOKEN` and `WAREHOUSE_KIOSK_ALLOWED_IPS` in Vercel, then redeploy. If either value is missing, kiosk login is off.

From the shop network, open `https://dash.firstduecom.com/api/warehouse/kiosk?token=<WAREHOUSE_KIOSK_TOKEN>` once. A successful visit sets a 30-day HttpOnly cookie and redirects to `/warehouse`, which drops the token from the address bar. The cookie only works for `/warehouse` and `/api/warehouse/*`, and only from the allowed public IPs. Rotate `WAREHOUSE_KIOSK_TOKEN` to invalidate the current kiosk session.

## Jobs

`/warehouse` lists Confirmed orders in Today, Tomorrow, and This week. **Later** is the next 5 after this week, with no day cap. Fewer than 5 show when that is all there is. Pulls and returns use the same rule. Pulls use prep start, then prep end. If both are empty, the leave time is used, then load-in. Returns use return, then pick-up, then load-out. Those fields are read from `schedule_dates` first. **Confirmed** is the default. **All** adds unconfirmed quotes (Lasso status Quoting, `2406`) and marks those cards Unconfirmed. Completed (`3136`) and Cancelled (`2408`) stay hidden. The control is on the job list for every warehouse sign-in. It only changes which orders that page reads. The status filter on Lasso's orders endpoint is ignored, so the server pages the list and filters it.

The card title is the event name from `GET https://fdcav.lasso.io/api/v1/events/{id}` (same `LASSO-APIKEY` header). The order name is a subtitle when it differs. The event's `client` id is resolved with `GET /api/v1/clients/{id}` when that call returns a name. A failed lookup leaves the order name and "Client not set". Event and client responses are cached in Redis for 10 minutes.

The order list is cached in Upstash Redis for 3 minutes (`warehouse:lasso:orders:v2`). The older `warehouse:lasso:orders` and `warehouse:lasso:orders:stale` keys are deleted on load so a cache from before schedule dates is not reused. Refresh, or a pull down at the top of the list, asks Lasso for a new list. The last good copy stays until that refresh succeeds. A `429` waits and retries. If Lasso does not answer, the page keeps the last saved list and shows **Couldn't refresh, showing copy from** the time of that copy.

**Assets** is an outline button under the list. `/warehouse/rfid` redirects to `/warehouse/assets`. RF power (Low, Medium, High) is on the job page and on `/warehouse/assets`, not on the job list. On Assets it sits with the task picker, and Identification scan shows it large at the top of that task.

`/warehouse/[orderId]` groups line items by order group. **Start pull** and **Start return** open a scan sheet for that order. Each pull or return sheet is stored under its own Redis key (`warehouse:pull-sheet:v1:{orderId}:{kind}`). The older `warehouse:pull-sheets` blob is still read when a sheet has not been saved again yet. Two people scanning at the same time no longer overwrite each other's sheets. The older start toggle (`warehouse:job-starts`) is still read for a **Pull started** or **Return started** badge when no sheet exists. Each start is also stored under `warehouse:job-start:v1:{orderId}:{kind}`.

The sheet's required lines are the order lines that can be scanned. A line is left off when its Lasso product is not Normal (`product_type` 1), when that product has no serialized items, or when `product_tags` contains `no-scan` (any case, surrounding spaces ignored). Kits, consumables, packages, and free-pack, locked, and unlocked containers stay on the job page and off the pull and return sheets. Need, Pulled, and Left count only the lines that remain. A line with no product id, or a product the catalog does not list, stays on the sheet. If the catalog lookup fails, every line stays so the order still opens. Product type, the no-scan tag, and the set of products that have a serialized item are cached for 10 minutes (`warehouse:lasso:scan-catalog:v1`). With no `LASSO_API_KEY`, the sample sheet is unchanged.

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

## Assets

`/warehouse/assets` opens on a task picker. The page title is Assets. `/warehouse/rfid` redirects there. The buttons are full width for one hand on the TC22R.

The open task is the `mode` query: `convert`, `add`, `identify`, `lookup`, or `find`. A shared link opens that task. The browser Back button returns to the picker. **Change task** on each task goes back to the picker. The page does not remember the last task.

**Add asset** is on the picker only when `LASSO_ASSET_ADDS_ENABLED` and `LASSO_WRITES_ENABLED` are both on and the signed-in person has `warehouse.lasso.write`. Otherwise that button is not rendered. There is no placeholder.

### RFID conversion

`?mode=convert`. One asset at a time. The steps are unchanged.

1. Scan or type the barcode. A keyboard-wedge scan submits by itself after the burst. Typing still needs Enter or the button. The same rule is on the new-tag field. `GET serialized_items?asset_serial_code=` must return one asset. The item name is shown large, with the barcode, before the new tag is scanned. If that payload only has a product id, the name comes from `GET products/{id}` (cached in Redis). Category and model are shown when the product has them. The current Mfr Serial Number is shown under the name when it is set. If the name cannot be resolved, the screen says Unknown item and the product id, and the conversion still continues. The same name is on the confirm screen and in recent changes.
2. Filled, Out, Returning, or an asset on an active order stops here. A serial that is already 24 hex characters is treated as already converted.
3. The new Mfr Serial Number is the old barcode when the current value is null or empty. Otherwise it is `<old barcode> <existing text>`. If the existing value already equals the barcode, or already starts with that barcode and a space, it is left as is. The confirm screen shows the result.
4. The new tag must be 24 hex characters and must not already belong to another asset.
5. Confirm sends one `PATCH serialized_items/{id}` with `manufacturer_serial_number` and `asset_serial_code` together. `stencil` is not sent. The serial is never cleared as its own step. After a real write, the asset is read again and both fields must match what was sent. The screen says Converted only when they did. If one did not stick, the error names that field.

### Identification scan

`?mode=identify`. Read only. Pull the wand trigger at a road case and see what is inside. This mode does not write to Lasso.

DataWedge can send Enter after each tag. A trigger pull of many tags is split on Enter, Tab, or a new line, and a run of hex with no terminator is split every 24 characters. Each tag is looked up with `GET serialized_items?asset_serial_code=`, one tag at a time, with a short pause between them. When that row has no product name, the name comes from `GET products/{id}`, the same read the conversion screen uses. A busy Lasso response is tried again twice and then kept as an error. The same tag in that visit is a duplicate and is not looked up again. Clear empties the list. Retry failed queues the errors again. Tags that are not in Lasso are not errors. They stay in **Not in Lasso**. The scan box, the last result, and the counts stay pinned at the top. The summary scrolls underneath. The scan box stays focused while the list runs. A burst still submits when the browser reports the key as Unidentified or delivers the whole code in one input event. Lasso has no bulk tag call. A `429` is already retried inside the Lasso client (three waits, then “Lasso is limiting requests”).

The summary is grouped by product name, for example `HDMI 25ft x8`. Groups sort by count, highest first. Equal counts sort by name. The pinned counts are the total of known items, unknown tags, and errors. A group opens to the assets inside it: asset tag (Mfr Serial Number) when it is set, otherwise the RFID code, and status when the item has one. **Find** on an asset opens Find it for that tag. Already-converted RFID serials are shown. They are not treated as a conversion error.

RF power (Low, Medium, High) is at the top of this task. Low only reads what is close, so a neighboring case is less likely to be counted.

### Item lookup

`?mode=lookup`. Read only. One box takes a barcode, an RFID tag, or an asset tag / old barcode. A keyboard-wedge scan submits by itself. Typing still needs Enter or **Look up**. This does not change Lasso.

The current barcode or RFID tag is `GET serialized_items?asset_serial_code=`. A row counts when `asset_serial_code` matches, ignoring case and surrounding spaces. A 24-character hex serial is labeled "Matched RFID tag". Any other current serial is "Matched barcode".

Lasso nx/v1 is not used as a partial search on `manufacturer_serial_number`. The exact query is already untrusted: a full page that is not all exact matches means the filter was ignored (`matchingAssetTags`). An unauthenticated GET of `/serialized_items` from this environment is HTTP 403 from the load balancer, so a contains or `search` parameter could not be confirmed on a live body. Item lookup does not send `manufacturer_serial_number`, `__icontains`, or `search`.

The manufacturer serial is matched from a slim index. The server pages `GET serialized_items?page_size=100`, follows `next` or `page`, and stores that index in Upstash for 2 minutes (`warehouse:lasso:serialized-lookup:v1`). A later lookup in that window reads the cache instead of scanning again. Paging stops after 250 pages. Past that, the screen says the list is too long, unless the current barcode or RFID tag already matched. Each hit is read again with `GET serialized_items/{id}` and kept only when that record still matches. Find it and identification scan do not use this index.

A manufacturer serial matches when the search is trimmed and compared without regard to case:

- The whole value equals the search. That is the asset tag #, or an old barcode saved by itself. The card says "Matched Mfr Serial Number".
- The first space-separated word equals the search. RFID conversion writes the old barcode that way (`012345 Old tag 77`). The card says "Matched old barcode in Mfr Serial Number".
- A later whole word equals the search. The card says "Matched a word in Mfr Serial Number".

A piece of a word does not count. On one item, a current serial match wins over a manufacturer-serial match.

One match shows the item name, asset tag, RFID code, status, and warehouse, plus which field matched. Several matches are listed. Tap one to open that card. **Other matches** returns to the list. Nothing matched says "Nothing matches that code."

**Scan another** clears the card. **Find it** opens Find it for that item's RFID code, or for its asset serial when it has no RFID.

Order lines are shown only when the serialized item record itself includes them (`order`, `order_id`, `current_order`, `current_order_id`, `active_order`, `active_order_id`, a true `on_order` / `is_on_order` / `on_active_order` flag, or `next_order`, `next_order_id`, `upcoming_order`, `upcoming_order_id`). A nested order object can contribute its name. This screen does not call the orders API. If none of those fields are present, the card says the order is not on this record and still shows status. Sample items only have `order_id` on a few rows, so the card shows `Order 4401` and does not invent an order name or a next order.

### Find it

`?mode=find`. Read only. Pick a target by scanning or typing its asset tag or RFID code, or by tapping **Find** / **Find it** on Identification scan or Item lookup. The target is the `target` query, so the link can be shared. **Pick another** clears it.

Each time the wand's text contains that tag, the screen flashes and plays a short beep. Other tags in the burst are ignored. There is no Lasso call on those hits. The first lookup is still `GET serialized_items?asset_serial_code=`, then one exact `manufacturer_serial_number` check. A full page that is not all exact matches is treated as not found. Find it does not use Item lookup's old-barcode word match.

#### How close the tag is

The scan box is a text field. DataWedge keystroke output types the tag and Enter. The page reads that text and the key events only. There is no RSSI, no extra field, and no signal number in that input, so signal strength is not available.

Proximity is the read rate of the target tag:

- One scan event can hold several tags. Each time the target appears in that text counts as one hit. Other tags add nothing.
- The meter is how many of those hits have a timestamp in the last 2000 milliseconds. A hit exactly 2000 ms old still counts. An older one does not.
- One beep plays per scan event that contained the target. Pitch starts at 620 Hz and rises 90 Hz for each extra hit in that window, capped at 8 hits (1250 Hz). Each beep is 70 ms.
- The beep uses Web Audio. The context stays silent until the first tap on this screen (**Tap for sound**).
- Set RF power to Low for a tighter range. DataWedge on this profile filters duplicate tags, so the page only counts a repeat when that tag's text arrives again. If the filter swallows repeats, the meter stays low until another read gets through.

If the item's serial is not a 24-character RFID code, the screen says the wand will not call it out. It still listens for that exact code. A code that is not in Lasso is still listened for, and the screen says so.

### Mfr Serial Number

Lasso nx/v1 accepts and returns `manufacturer_serial_number` (a nullable string). It silently drops `stencil`, so the conversion does not write that field. The previous Mfr Serial Number is stored on each row in `warehouse:rfid:changelog`. Undo sends the old asset serial and that previous value, including `null` when it was empty.

### Writes

`LASSO_WRITES_ENABLED` defaults off. A live confirm needs that flag and `warehouse.lasso.write` for the signed-in person. Otherwise confirm is a dry run: it shows the PATCH url and JSON body and does not call Lasso. The low-level PATCH still refuses when the flag is off. The write fields are `manufacturer_serial_number` and `asset_serial_code`. Override the serial name with `LASSO_SERIAL_FIELD` if a test write shows a different name.

`warehouse.lasso.write` is granted to owner emails and to nix@firstduecom.com and ochoa@firstduecom.com. The warehouse role does not get it, so other warehouse accounts stay on dry run while the flag is on. The banner on `/warehouse/assets` follows the signed-in person. The sheet log's `lasso_write` column is `live` only for a change that was actually sent by someone who may write. Development and tests do not set this flag.

```
LASSO_WRITES_ENABLED=true
```

### Add an asset

**Add asset** is `?mode=add` on the picker. It stays off the picker unless both flags below are on and the signed-in person has `warehouse.lasso.write`. With either flag off, or without that permission, the button is not rendered. There is no placeholder. The form adds one serialized unit, or rapid-fire adds a run of stickers with no asset tag #.

The form adds a serialized unit to an existing product. Only `product_type` 1 is offered. Kits, packages, and containers are left out. `/products` ignores search filters, so the server requests `?limit=500`, follows `next`, caches the type 1 names, and the phone filters those names locally.

The RFID field takes a keyboard-wedge scan and stores it as `asset_serial_code` after uppercasing. It must be 24 hex characters. In the usual one-at-a-time mode, Asset tag # is required and is stored as `manufacturer_serial_number`. Purchase date defaults to today in America/Indianapolis and is sent as that local midnight in UTC (`2026-12-14` is `2026-12-14T05:00:00.000Z`). Purchase price is optional. When it is set, `replacement_price` is the same number. When it is blank, both prices are null.

**Rapid-fire (scan & add)** is the toggle on the selected item, for cables and other gear that only get an RFID sticker. When that item has untracked units, the card highlights the toggle. In this mode the asset tag is left blank on purpose (`manufacturer_serial_number: ""`). The screen sends `noAssetTag: true` so a blank tag is accepted. A non-empty tag is still checked the same way. A valid RFID scan is queued on the wand only. It does not call Lasso. The same sticker is not queued twice, and a sticker already added earlier in this visit is rejected. The card reads like `12 queued · 0 added this session · 36 untracked in Lasso`. The queued list is newest first. Each row has **Remove**, and **Clear batch** drops the whole queue. **Review & add 12 to Lasso** opens an on-screen confirmation: **Yes, add to Lasso** or **Go back**. There is no browser confirm dialog. Only **Yes, add to Lasso** posts the queued stickers, one at a time, using the purchase date (today unless changed) and the purchase price if one was entered for the batch. The screen shows `Adding 4 of 12…` and locks edits while that runs. A sticker that Lasso accepts leaves the queue and counts as added this session. A sticker Lasso refuses stays in the queue with that error, so the rest can be retried without scanning them again. A rate limit stops the rest of the batch. **Change item** or turning rapid-fire off asks before dropping a non-empty queue. That untracked count is not reduced here. Lasso's unserialized API cannot decrement a quantity. Switching items starts the session count over. One-at-a-time mode is unchanged and still requires an asset tag #. Rapid-fire uses the same write flags. It does not turn them on.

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
