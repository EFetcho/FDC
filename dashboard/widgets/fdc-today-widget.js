// FDC Today — Scriptable 1.8 widget for iOS and macOS.
// Reads GET https://dash.firstduecom.com/api/widget/today
// Token lives in Keychain as "fdc_widget_token". Nothing secret is stored in this file.
// Run once in the Scriptable app to save the token, then add a Medium or Large widget.

const API_URL = "https://dash.firstduecom.com/api/widget/today";
const DASHBOARD_URL = "https://dash.firstduecom.com";
const LOGO_URL = "https://dash.firstduecom.com/fdc-logo.png";
const KEYCHAIN_KEY = "fdc_widget_token";
const CACHE_NAME = "fdc-today-widget.json";
const LOGO_CACHE_NAME = "fdc-logo.png";
const TIME_ZONE = "America/Indianapolis";

const palette = {
  bg: Color.dynamic(new Color("#e7edf3"), new Color("#1a1a1a")),
  card: Color.dynamic(new Color("#ffffff"), new Color("#2b2b2b")),
  ink: Color.dynamic(new Color("#142033"), new Color("#f0f0f0")),
  muted: Color.dynamic(new Color("#4e5d70"), new Color("#c8c8c8")),
  navy: Color.dynamic(new Color("#0e2a5e"), new Color("#e2b15a")),
  gold: Color.dynamic(new Color("#8a5a10"), new Color("#e2b15a")),
  coral: Color.dynamic(new Color("#b42318"), new Color("#f97066")),
  line: Color.dynamic(new Color("#d5dee8"), new Color("#444444")),
  box: Color.dynamic(new Color("#f4f7fa"), new Color("#333333")),
};

const DEFAULT_URLS = {
  dashboard: DASHBOARD_URL,
  calendar: DASHBOARD_URL + "/#calendar",
  tasks: DASHBOARD_URL + "/#tasks",
  drafts: DASHBOARD_URL + "/#drafts",
  followUps: DASHBOARD_URL + "/#followups",
};

function cachePath() {
  const fm = FileManager.local();
  return fm.joinPath(fm.documentsDirectory(), CACHE_NAME);
}

function logoCachePath() {
  const fm = FileManager.local();
  return fm.joinPath(fm.documentsDirectory(), LOGO_CACHE_NAME);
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

async function loadLogo() {
  const fm = FileManager.local();
  const path = logoCachePath();
  if (fm.fileExists(path)) {
    try {
      const cached = fm.readImage(path);
      if (cached) return cached;
    } catch (error) {}
  }
  try {
    const req = new Request(LOGO_URL);
    req.timeoutInterval = 10;
    const img = await req.loadImage();
    if (img) {
      fm.writeImage(path, img);
      return img;
    }
  } catch (error) {}
  return null;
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

function headerDateLines() {
  const now = new Date();
  const weekdayFmt = new DateFormatter();
  weekdayFmt.timeZone = TIME_ZONE;
  weekdayFmt.dateFormat = "EEEE";
  const monthDayFmt = new DateFormatter();
  monthDayFmt.timeZone = TIME_ZONE;
  monthDayFmt.dateFormat = "MMMM d";
  return {
    weekday: weekdayFmt.string(now) + ",",
    monthDay: monthDayFmt.string(now),
  };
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
    urls: DEFAULT_URLS,
    counts: { events: 0, tasks: 0, drafts: 0, followUps: 0, overdueTasks: 0 },
    nextEvents: [],
    topFollowUps: [],
    topTasks: [],
  };
}

function payloadUrls(payload) {
  const urls = payload && payload.urls ? payload.urls : {};
  return {
    dashboard: urls.dashboard || payload.dashboardUrl || DEFAULT_URLS.dashboard,
    calendar: urls.calendar || DEFAULT_URLS.calendar,
    tasks: urls.tasks || DEFAULT_URLS.tasks,
    drafts: urls.drafts || DEFAULT_URLS.drafts,
    followUps: urls.followUps || DEFAULT_URLS.followUps,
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

function addDashboardHeader(widget, logo, payload, cached, error, size) {
  const isSmall = size === "small";
  const isLarge = size === "large";
  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();

  if (logo && !isSmall) {
    const img = row.addImage(logo);
    img.imageSize = isLarge ? new Size(134, 39) : new Size(112, 33);
    img.tintColor = palette.ink;
    row.addSpacer(12);
  } else if (logo && isSmall) {
    const img = row.addImage(logo);
    img.imageSize = new Size(74, 22);
    img.tintColor = palette.ink;
    row.addSpacer(6);
  } else {
    addText(row, "FDC", Font.boldSystemFont(isSmall ? 15 : 18), palette.ink);
    row.addSpacer(10);
  }

  const dates = headerDateLines();
  const dateCol = row.addStack();
  dateCol.layoutVertically();
  const dateFont = Font.boldSystemFont(isSmall ? 12 : isLarge ? 19 : 16);
  addText(dateCol, dates.weekday, dateFont, palette.ink, { minScale: 0.75 });
  addText(dateCol, dates.monthDay, dateFont, palette.ink, { minScale: 0.75 });

  row.addSpacer();

  if (error && cached) {
    widget.addSpacer(2);
    addText(widget, "Showing last update", Font.regularSystemFont(10), palette.muted);
  } else if (error) {
    widget.addSpacer(2);
    addText(widget, error, Font.regularSystemFont(10), palette.gold, { lineLimit: 2 });
  }
}

function addCountBox(row, label, value, compact, url) {
  const box = row.addStack();
  box.layoutVertically();
  box.backgroundColor = palette.box;
  box.cornerRadius = 10;
  box.setPadding(compact ? 4 : 5, 3, compact ? 4 : 5, 3);
  if (url) box.url = url;

  const valRow = box.addStack();
  valRow.layoutHorizontally();
  valRow.addSpacer();
  const valText = addText(
    valRow,
    String(value == null ? 0 : value),
    Font.boldSystemFont(compact ? 14 : 22),
    palette.ink,
    { minScale: 0.75 }
  );
  valText.centerAlignText();
  valRow.addSpacer();

  const lblRow = box.addStack();
  lblRow.layoutHorizontally();
  lblRow.addSpacer();
  const lblText = addText(
    lblRow,
    label,
    Font.semiboldSystemFont(compact ? 8 : 12),
    palette.muted,
    { minScale: 0.75 }
  );
  lblText.centerAlignText();
  lblRow.addSpacer();
}

function addCounts(widget, counts, compact, urls) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.spacing = compact ? 4 : 6;
  addCountBox(row, "Events", counts.events, compact, urls.calendar);
  addCountBox(row, "Tasks", counts.tasks, compact, urls.tasks);
  addCountBox(row, "Drafts", counts.drafts, compact, urls.drafts);
  addCountBox(row, compact ? "Follow" : "Follow-ups", counts.followUps, compact, urls.followUps);
}

function addSectionTitle(widget, title, topSpace, url) {
  widget.addSpacer(topSpace != null ? topSpace : 5);
  const row = widget.addStack();
  row.layoutHorizontally();
  if (url) row.url = url;
  addText(row, title, Font.semiboldSystemFont(11), palette.navy);
  widget.addSpacer(2);
}

function addAccentDot(row) {
  const dot = row.addText("●");
  dot.font = Font.regularSystemFont(7);
  dot.textColor = palette.coral;
  row.addSpacer(4);
}

function addEventRow(widget, event, url) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  if (url) row.url = url;
  const when = row.addStack();
  when.size = new Size(96, 0);
  const timeColor = event.isToday === false ? palette.muted : palette.gold;
  addText(when, event.timeLabel || (event.isAllDay ? "All day" : ""), Font.mediumSystemFont(10), timeColor, {
    minScale: 0.72,
  });
  row.addSpacer(6);
  const main = row.addStack();
  main.layoutVertically();
  addText(main, event.title || "(no title)", Font.mediumSystemFont(12), palette.ink, { minScale: 0.8 });
  if (event.location) addText(main, event.location, Font.regularSystemFont(10), palette.muted);
}

function addFollowUpRow(widget, item, fallbackUrl) {
  const row = widget.addStack();
  row.layoutVertically();
  row.url = item.gmailUrl || fallbackUrl;
  const titleRow = row.addStack();
  titleRow.layoutHorizontally();
  titleRow.centerAlignContent();
  if (item.isStale) addAccentDot(titleRow);
  addText(titleRow, item.subject || "(no subject)", Font.mediumSystemFont(12), palette.ink, { minScale: 0.8 });
  const meta = [item.fromName, item.dateLabel].filter(Boolean).join(" · ");
  if (meta) addText(row, meta, Font.regularSystemFont(10), item.isStale ? palette.coral : palette.muted);
}

function addTaskRow(widget, item, url) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  if (url) row.url = url;
  if (item.isOverdue) addAccentDot(row);
  addText(row, item.title || "(untitled)", Font.mediumSystemFont(12), palette.ink, { minScale: 0.8 });
  if (item.dueLabel) {
    row.addSpacer();
    addText(row, item.dueLabel, Font.regularSystemFont(10), item.isOverdue ? palette.coral : palette.muted);
  }
}

function addEmpty(widget, text) {
  addText(widget, text, Font.regularSystemFont(11), palette.muted);
}

function buildSmall(payload, cached, error, logo) {
  const widget = new ListWidget();
  widget.backgroundColor = palette.bg;
  widget.setPadding(10, 10, 10, 10);
  const urls = payloadUrls(payload);
  widget.url = urls.dashboard;
  addDashboardHeader(widget, logo, payload, cached, error, "small");
  widget.addSpacer(6);
  addCounts(widget, payload.counts || emptyPayload().counts, true, urls);
  widget.addSpacer(6);
  const next = (payload.nextEvents || [])[0];
  if (next) addEventRow(widget, next, urls.calendar);
  else addEmpty(widget, "Nothing coming up");
  return widget;
}

function buildMedium(payload, cached, error, logo) {
  const widget = new ListWidget();
  widget.backgroundColor = palette.bg;
  widget.setPadding(8, 12, 8, 12);
  const urls = payloadUrls(payload);
  widget.url = urls.dashboard;
  addDashboardHeader(widget, logo, payload, cached, error, "medium");
  widget.addSpacer(5);
  addCounts(widget, payload.counts || emptyPayload().counts, false, urls);

  const allEvents = payload.nextEvents || [];
  const events = allEvents.slice(0, 3);
  addSectionTitle(widget, "Up Next", 4, urls.calendar);
  if (events.length === 0) addEmpty(widget, "No upcoming events");
  events.forEach(function (event, index) {
    if (index) widget.addSpacer(2);
    addEventRow(widget, event, urls.calendar);
  });

  if (events.length <= 2) {
    const followUps = (payload.topFollowUps || []).slice(0, 1);
    const tasks = (payload.topTasks || []).slice(0, 1);
    if (followUps.length > 0) {
      addSectionTitle(widget, "Follow-ups", 4, urls.followUps);
      addFollowUpRow(widget, followUps[0], urls.followUps);
    } else if (tasks.length > 0) {
      addSectionTitle(widget, "Tasks", 4, urls.tasks);
      addTaskRow(widget, tasks[0], urls.tasks);
    }
  }
  widget.addSpacer();
  return widget;
}

function buildLarge(payload, cached, error, logo) {
  const widget = new ListWidget();
  widget.backgroundColor = palette.bg;
  widget.setPadding(12, 14, 12, 14);
  const urls = payloadUrls(payload);
  widget.url = urls.dashboard;
  addDashboardHeader(widget, logo, payload, cached, error, "large");
  widget.addSpacer(8);
  addCounts(widget, payload.counts || emptyPayload().counts, false, urls);

  const allEvents = payload.nextEvents || [];
  const events = allEvents.slice(0, 6);
  addSectionTitle(widget, "Up Next", 8, urls.calendar);
  if (events.length === 0) addEmpty(widget, "No upcoming events");
  events.forEach(function (event, index) {
    if (index) widget.addSpacer(4);
    addEventRow(widget, event, urls.calendar);
  });

  const maxFollowUps = events.length <= 3 ? 2 : events.length <= 5 ? 1 : 0;
  const followUps = (payload.topFollowUps || []).slice(0, maxFollowUps);
  if (maxFollowUps > 0) {
    addSectionTitle(widget, "Follow-ups", 8, urls.followUps);
    if (followUps.length === 0) addEmpty(widget, "No follow-ups");
    followUps.forEach(function (item, index) {
      if (index) widget.addSpacer(4);
      addFollowUpRow(widget, item, urls.followUps);
    });
  }

  const maxTasks = events.length <= 2 ? 2 : events.length <= 4 ? 1 : 0;
  const tasks = (payload.topTasks || []).slice(0, maxTasks);
  if (maxTasks > 0 && tasks.length > 0) {
    addSectionTitle(widget, "Tasks", 8, urls.tasks);
    tasks.forEach(function (item, index) {
      if (index) widget.addSpacer(4);
      addTaskRow(widget, item, urls.tasks);
    });
  }

  widget.addSpacer();
  return widget;
}

function buildWidget(family, payload, cached, error, logo) {
  if (family === "large" || family === "extraLarge") return buildLarge(payload, cached, error, logo);
  if (family === "small") return buildSmall(payload, cached, error, logo);
  return buildMedium(payload, cached, error, logo);
}

async function previewInApp(payload, cached, error, logo) {
  const menu = new Alert();
  menu.title = "FDC Today";
  menu.message = storedToken() ? "Preview a widget size, or update the saved token." : "Save the widget token first.";
  menu.addAction("Preview Large");
  menu.addAction("Preview Medium");
  menu.addAction("Preview Small");
  menu.addAction(storedToken() ? "Update token" : "Save token");
  menu.addCancelAction("Done");
  const choice = await menu.presentAlert();
  if (choice === 3) {
    await promptForToken(storedToken());
    const refreshed = await loadPayload();
    await previewInApp(refreshed.payload || emptyPayload(), refreshed.cached, refreshed.error, logo);
    return;
  }
  const family = choice === 0 ? "large" : choice === 2 ? "small" : "medium";
  if (choice === -1) return;
  const widget = buildWidget(family, payload, cached, error, logo);
  if (family === "large") await widget.presentLarge();
  else if (family === "small") await widget.presentSmall();
  else await widget.presentMedium();
}

async function main() {
  const [loaded, logo] = await Promise.all([loadPayload(), loadLogo()]);
  const payload = loaded.payload || emptyPayload();
  const family = config.widgetFamily || "large";
  const widget = buildWidget(family, payload, loaded.cached, loaded.error, logo);
  Script.setWidget(widget);
  if (config.runsInApp) {
    await previewInApp(payload, loaded.cached, loaded.error, logo);
  }
  Script.complete();
}

await main();
