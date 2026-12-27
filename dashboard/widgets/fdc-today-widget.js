// FDC Today — Scriptable 1.8 widget for iOS and macOS.
// Reads GET https://dash.firstduecom.com/api/widget/today
// Token lives in Keychain as "fdc_widget_token". Nothing secret is stored in this file.
// Run once in the Scriptable app to save the token, then add a Medium or Large widget.

const API_URL = "https://dash.firstduecom.com/api/widget/today";
const DASHBOARD_URL = "https://dash.firstduecom.com";
const KEYCHAIN_KEY = "fdc_widget_token";
const CACHE_NAME = "fdc-today-widget.json";
const TIME_ZONE = "America/Indianapolis";

const palette = {
  bg: Color.dynamic(new Color("#e7edf3"), new Color("#1a1a1a")),
  card: Color.dynamic(new Color("#ffffff"), new Color("#2b2b2b")),
  ink: Color.dynamic(new Color("#142033"), new Color("#f0f0f0")),
  muted: Color.dynamic(new Color("#4e5d70"), new Color("#c8c8c8")),
  navy: Color.dynamic(new Color("#0e2a5e"), new Color("#e2b15a")),
  gold: Color.dynamic(new Color("#8a5a10"), new Color("#e2b15a")),
  line: Color.dynamic(new Color("#d5dee8"), new Color("#444444")),
  box: Color.dynamic(new Color("#f4f7fa"), new Color("#333333")),
};

function cachePath() {
  const fm = FileManager.local();
  return fm.joinPath(fm.documentsDirectory(), CACHE_NAME);
}

function readCache() {
  const fm = FileManager.local();
  const path = cachePath();
  if (!fm.fileExists(path)) return null;
  try {
    return JSON.parse(fm.readString(path));
  } catch (error) {
    return null;
  }
}

function writeCache(payload) {
  const fm = FileManager.local();
  fm.writeString(cachePath(), JSON.stringify(payload));
}

function storedToken() {
  if (!Keychain.contains(KEYCHAIN_KEY)) return "";
  try {
    return (Keychain.get(KEYCHAIN_KEY) || "").trim();
  } catch (error) {
    return "";
  }
}

async function promptForToken(existing) {
  const alert = new Alert();
  alert.title = existing ? "Update widget token" : "FDC Today token";
  alert.message = "Paste the WIDGET_API_TOKEN from Vercel. It is saved in the Keychain on this device.";
  alert.addSecureTextField("WIDGET_API_TOKEN", existing || "");
  alert.addAction("Save");
  alert.addCancelAction("Cancel");
  const choice = await alert.presentAlert();
  if (choice === -1) return existing || "";
  const value = (alert.textFieldValue(0) || "").trim();
  if (value) Keychain.set(KEYCHAIN_KEY, value);
  return value || existing || "";
}

async function ensureToken() {
  const current = storedToken();
  if (current) return current;
  if (!config.runsInApp) return "";
  return promptForToken("");
}

function formatUpdated(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (isNaN(date.getTime())) return "";
  const formatter = new DateFormatter();
  formatter.timeZone = TIME_ZONE;
  formatter.dateFormat = "h:mm a";
  return formatter.string(date);
}

async function fetchToday(token) {
  const request = new Request(API_URL);
  request.method = "GET";
  request.headers = { Authorization: "Bearer " + token };
  request.timeoutInterval = 20;
  const payload = await request.loadJSON();
  const status = request.response ? request.response.statusCode : 0;
  if (status && status !== 200) {
    const message = payload && payload.error ? payload.error : "Widget request failed (" + status + ").";
    throw new Error(message);
  }
  if (!payload || !payload.counts) throw new Error("Widget returned no data.");
  return payload;
}

async function loadPayload() {
  const token = await ensureToken();
  if (!token) {
    return { payload: readCache(), cached: true, error: "Open Scriptable and save the widget token." };
  }
  try {
    const payload = await fetchToday(token);
    writeCache(payload);
    return { payload: payload, cached: false, error: "" };
  } catch (error) {
    const cached = readCache();
    const message = error && error.message ? error.message : "Could not refresh.";
    if (cached) return { payload: cached, cached: true, error: message };
    return { payload: emptyPayload(), cached: false, error: message };
  }
}

function emptyPayload() {
  return {
    updatedAt: "",
    dashboardUrl: DASHBOARD_URL,
    counts: { events: 0, tasks: 0, drafts: 0, followUps: 0 },
    nextEvents: [],
    topFollowUps: [],
    topTasks: [],
  };
}

function addText(stack, text, font, color, options) {
  const line = stack.addText(String(text || ""));
  line.font = font;
  line.textColor = color;
  line.lineLimit = options && options.lineLimit ? options.lineLimit : 1;
  if (options && options.minScale) line.minimumScaleFactor = options.minScale;
  return line;
}

function addHeader(widget, payload, cached, error) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  addText(row, "FDC Today", Font.boldSystemFont(15), palette.navy);
  row.addSpacer();
  const stamp = formatUpdated(payload.updatedAt);
  const label = cached ? (stamp ? "Cached " + stamp : "Cached") : stamp || "Now";
  addText(row, label, Font.mediumSystemFont(11), cached ? palette.gold : palette.muted);
  if (error && cached) {
    widget.addSpacer(2);
    addText(widget, "Showing last update", Font.regularSystemFont(10), palette.muted);
  } else if (error) {
    widget.addSpacer(2);
    addText(widget, error, Font.regularSystemFont(10), palette.gold, { lineLimit: 2 });
  }
}

function addCountBox(row, label, value) {
  const box = row.addStack();
  box.layoutVertically();
  box.backgroundColor = palette.box;
  box.cornerRadius = 10;
  box.setPadding(6, 6, 6, 6);
  box.centerAlignContent();
  addText(box, String(value == null ? 0 : value), Font.boldSystemFont(16), palette.ink);
  addText(box, label, Font.mediumSystemFont(9), palette.muted);
}

function addCounts(widget, counts) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.spacing = 6;
  addCountBox(row, "Events", counts.events);
  addCountBox(row, "Tasks", counts.tasks);
  addCountBox(row, "Drafts", counts.drafts);
  addCountBox(row, "Follow-ups", counts.followUps);
}

function addSectionTitle(widget, title) {
  widget.addSpacer(8);
  addText(widget, title, Font.semiboldSystemFont(11), palette.navy);
  widget.addSpacer(3);
}

function addEventRow(widget, event) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  const when = row.addStack();
  when.size = new Size(78, 0);
  addText(when, event.timeLabel || (event.isAllDay ? "All day" : ""), Font.mediumSystemFont(11), palette.gold, {
    minScale: 0.7,
  });
  row.addSpacer(6);
  const main = row.addStack();
  main.layoutVertically();
  addText(main, event.title || "(no title)", Font.mediumSystemFont(12), palette.ink, { minScale: 0.8 });
  if (event.location) addText(main, event.location, Font.regularSystemFont(10), palette.muted);
}

function addFollowUpRow(widget, item) {
  const row = widget.addStack();
  row.layoutVertically();
  addText(row, item.subject || "(no subject)", Font.mediumSystemFont(12), palette.ink, { minScale: 0.8 });
  const meta = [item.fromName, item.dateLabel].filter(Boolean).join(" · ");
  if (meta) addText(row, meta, Font.regularSystemFont(10), palette.muted);
}

function addTaskRow(widget, item) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  addText(row, item.title || "(untitled)", Font.mediumSystemFont(12), palette.ink, { minScale: 0.8 });
  if (item.dueLabel) {
    row.addSpacer();
    addText(row, item.dueLabel, Font.regularSystemFont(10), palette.muted);
  }
}

function addEmpty(widget, text) {
  addText(widget, text, Font.regularSystemFont(11), palette.muted);
}

function buildSmall(payload, cached, error) {
  const widget = new ListWidget();
  widget.backgroundColor = palette.bg;
  widget.setPadding(12, 12, 12, 12);
  widget.url = payload.dashboardUrl || DASHBOARD_URL;
  addHeader(widget, payload, cached, error);
  widget.addSpacer(8);
  addCounts(widget, payload.counts || emptyPayload().counts);
  widget.addSpacer(8);
  const next = (payload.nextEvents || [])[0];
  if (next) addEventRow(widget, next);
  else addEmpty(widget, "Nothing coming up");
  return widget;
}

function buildMedium(payload, cached, error) {
  const widget = new ListWidget();
  widget.backgroundColor = palette.bg;
  widget.setPadding(12, 14, 12, 14);
  widget.url = payload.dashboardUrl || DASHBOARD_URL;
  addHeader(widget, payload, cached, error);
  widget.addSpacer(8);
  addCounts(widget, payload.counts || emptyPayload().counts);

  const events = (payload.nextEvents || []).slice(0, 2);
  addSectionTitle(widget, "Up Next");
  if (events.length === 0) addEmpty(widget, "No upcoming events");
  events.forEach(function (event, index) {
    if (index) widget.addSpacer(4);
    addEventRow(widget, event);
  });

  const followUps = (payload.topFollowUps || []).slice(0, 2);
  const tasks = (payload.topTasks || []).slice(0, 2);
  if (followUps.length > 0) {
    addSectionTitle(widget, "Follow-ups");
    followUps.forEach(function (item, index) {
      if (index) widget.addSpacer(4);
      addFollowUpRow(widget, item);
    });
  } else if (tasks.length > 0) {
    addSectionTitle(widget, "Tasks");
    tasks.forEach(function (item, index) {
      if (index) widget.addSpacer(4);
      addTaskRow(widget, item);
    });
  }
  widget.addSpacer();
  return widget;
}

function buildLarge(payload, cached, error) {
  const widget = new ListWidget();
  widget.backgroundColor = palette.bg;
  widget.setPadding(14, 16, 14, 16);
  widget.url = payload.dashboardUrl || DASHBOARD_URL;
  addHeader(widget, payload, cached, error);
  widget.addSpacer(10);
  addCounts(widget, payload.counts || emptyPayload().counts);

  const events = (payload.nextEvents || []).slice(0, 2);
  addSectionTitle(widget, "Up Next");
  if (events.length === 0) addEmpty(widget, "No upcoming events");
  events.forEach(function (event, index) {
    if (index) widget.addSpacer(5);
    addEventRow(widget, event);
  });

  const followUps = (payload.topFollowUps || []).slice(0, 2);
  addSectionTitle(widget, "Follow-ups");
  if (followUps.length === 0) addEmpty(widget, "No follow-ups");
  followUps.forEach(function (item, index) {
    if (index) widget.addSpacer(5);
    addFollowUpRow(widget, item);
  });

  const tasks = (payload.topTasks || []).slice(0, 2);
  addSectionTitle(widget, "Tasks");
  if (tasks.length === 0) addEmpty(widget, "No open tasks");
  tasks.forEach(function (item, index) {
    if (index) widget.addSpacer(5);
    addTaskRow(widget, item);
  });
  widget.addSpacer();
  return widget;
}

function buildWidget(family, payload, cached, error) {
  if (family === "large" || family === "extraLarge") return buildLarge(payload, cached, error);
  if (family === "small") return buildSmall(payload, cached, error);
  return buildMedium(payload, cached, error);
}

async function previewInApp(payload, cached, error) {
  const menu = new Alert();
  menu.title = "FDC Today";
  menu.message = storedToken() ? "Preview a widget size, or update the saved token." : "Save the widget token first.";
  menu.addAction("Preview Medium");
  menu.addAction("Preview Large");
  menu.addAction("Preview Small");
  menu.addAction(storedToken() ? "Update token" : "Save token");
  menu.addCancelAction("Done");
  const choice = await menu.presentAlert();
  if (choice === 3) {
    await promptForToken(storedToken());
    const refreshed = await loadPayload();
    await previewInApp(refreshed.payload || emptyPayload(), refreshed.cached, refreshed.error);
    return;
  }
  const family = choice === 1 ? "large" : choice === 2 ? "small" : "medium";
  if (choice === -1) return;
  const widget = buildWidget(family, payload, cached, error);
  if (family === "large") await widget.presentLarge();
  else if (family === "small") await widget.presentSmall();
  else await widget.presentMedium();
}

async function main() {
  const loaded = await loadPayload();
  const payload = loaded.payload || emptyPayload();
  const family = config.widgetFamily || "medium";
  const widget = buildWidget(family, payload, loaded.cached, loaded.error);
  Script.setWidget(widget);
  if (config.runsInApp) {
    await previewInApp(payload, loaded.cached, loaded.error);
  }
  Script.complete();
}

await main();
