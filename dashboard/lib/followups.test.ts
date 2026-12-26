import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  addressedToEric,
  isAutomatedMailHeaders,
  isAutomatedSender,
  isAutomatedSubject,
  isColdOutreach,
  isEmergencyServicesQuickBooks,
  isEventOrLeadEmail,
  isGenericHolidayGreeting,
  isNewsletter,
  isPublicSafetyCustomer,
  isUpdatesCategory,
  shouldKeepFollowUp,
} from "./followups.ts";

const ERIC = ["fetcho@firstduecom.com", "fetcho@fdcav.com", "eric@fdcav.com", "eric@firstduecom.com"];

function keep(
  overrides: Partial<Parameters<typeof shouldKeepFollowUp>[0]> & {
    lastHeaders: Parameters<typeof shouldKeepFollowUp>[0]["lastHeaders"];
  },
) {
  return shouldKeepFollowUp({
    subject: overrides.subject ?? overrides.lastHeaders.subject ?? "",
    snippet: overrides.snippet ?? "",
    ericAddresses: ERIC,
    ericParticipated: false,
    ...overrides,
  });
}

test("skips newsletter headers", () => {
  assert.equal(isNewsletter({ "list-unsubscribe": "<mailto:bye@example.com>" }), true);
  assert.equal(isNewsletter({ "list-id": "news.example.com" }), true);
  assert.equal(isNewsletter({ precedence: "bulk" }), true);
  assert.equal(isNewsletter({ from: "Planner <planner@example.com>", subject: "Dock time" }), false);
});

test("skips fire and police QuickBooks documents only", () => {
  assert.equal(
    isEmergencyServicesQuickBooks(
      "From: quickbooks@notification.intuit.com\nSubject: Invoice 1042 for Allen County Fire Department",
    ),
    true,
  );
  assert.equal(
    isEmergencyServicesQuickBooks("QuickBooks estimate for Fort Wayne Police Department"),
    true,
  );
  assert.equal(
    isEmergencyServicesQuickBooks("intuit.com sales receipt · Pleasant Township Fire"),
    true,
  );
  assert.equal(isPublicSafetyCustomer("sheriff's office estimate"), true);
  assert.equal(
    isEmergencyServicesQuickBooks(
      "From: quickbooks@notification.intuit.com\nSubject: Invoice 100 for the annual meeting, Acme Corp",
    ),
    false,
  );
  assert.equal(
    isEmergencyServicesQuickBooks("quickbooks invoice for the Fire and Ice gala"),
    false,
  );
  assert.equal(
    isEmergencyServicesQuickBooks("Please send the revised quote for the leadership summit"),
    false,
  );
});

test("skips automated and transactional senders", () => {
  assert.equal(isAutomatedSender("Store <noreply@shop.example.com>"), true);
  assert.equal(isAutomatedSender("No Reply <no-reply@vendor.example>"), true);
  assert.equal(isAutomatedSender("Do Not Reply <donotreply@alerts.example>"), true);
  assert.equal(isAutomatedSender("Orders <orders@retail.example>"), true);
  assert.equal(isAutomatedSender("Shipping <shipping@warehouse.example>"), true);
  assert.equal(isAutomatedSender("Tracking <tracking@carrier.example>"), true);
  assert.equal(isAutomatedSender("Receipts <receipts@pay.example>"), true);
  assert.equal(isAutomatedSender("Billing <billing@saas.example>"), true);
  assert.equal(isAutomatedSender("Notifications <notifications@app.example>"), true);
  assert.equal(isAutomatedSender("UPS <auto-confirm@ups.com>"), true);
  assert.equal(isAutomatedSender("UPS <mcinfo@ups.com>"), true);
  assert.equal(isAutomatedSender("American Express <AmericanExpress@welcome.americanexpress.com>"), true);
  assert.equal(isAutomatedSender("Full Compass <fcswebsales@fullcompass.com>"), true);
  assert.equal(isAutomatedSender("TransactionReceipt@tdsynnex.com"), true);
  assert.equal(isAutomatedSender("orderstatus@xpresstrak.com"), true);
  assert.equal(isAutomatedSender("Planner <planner@example.com>"), false);
  assert.equal(isAutomatedSender("Hotel AV <av@hotel.example>"), false);
  assert.equal(isAutomatedSender("Patrick Aiken, CTS <paiken@roadcase.com>"), false);
});

test("skips automated mail headers", () => {
  assert.equal(isAutomatedMailHeaders({ "auto-submitted": "auto-generated" }), true);
  assert.equal(isAutomatedMailHeaders({ "auto-submitted": "auto-replied" }), true);
  assert.equal(isAutomatedMailHeaders({ "auto-submitted": "no" }), false);
  assert.equal(isAutomatedMailHeaders({ "x-auto-response-suppress": "All" }), true);
  assert.equal(isAutomatedMailHeaders({ "x-autoreply": "yes" }), true);
  assert.equal(isAutomatedMailHeaders({ from: "planner@example.com" }), false);
});

test("skips automated order, shipping, receipt, ticket, and security subjects", () => {
  assert.equal(isAutomatedSubject("Your order confirmation #18422"), true);
  assert.equal(isAutomatedSubject("Your package has shipped"), true);
  assert.equal(isAutomatedSubject("Out for delivery today"), true);
  assert.equal(isAutomatedSubject("Tracking number for your shipment"), true);
  assert.equal(isAutomatedSubject("Payment receipt from Acme"), true);
  assert.equal(isAutomatedSubject("Support ticket created: login help"), true);
  assert.equal(isAutomatedSubject("Your verification code is 448291"), true);
  assert.equal(isAutomatedSubject("Revised quote for the leadership summit"), false);
  assert.equal(isAutomatedSubject("Dock reservation for load-in"), false);
  assert.equal(isAutomatedSubject("Here's your weekly account snapshot"), true);
  assert.equal(isAutomatedSubject("Your December 2026 statement is ready – please review important notices"), true);
  assert.equal(isAutomatedSubject("Thank you for ordering with Full Compass"), true);
  assert.equal(isAutomatedSubject("Receipt for Settled Charge (ICSReq#90611039)"), true);
  assert.equal(isAutomatedSubject("Receipt for Authorized Charge (ICSReq#U48NXXSF4O28)"), true);
  assert.equal(isAutomatedSubject("Order#180700551 has been shipped by TD SYNNEX Corp. - (Event ID:14197781)"), true);
  assert.equal(isAutomatedSubject("Order#180700551 has been Credit Released by TD SYNNEX Corp. - (Event ID:14197781)"), true);
  assert.equal(isAutomatedSubject("Your Package Was Delivered"), true);
  assert.equal(isAutomatedSubject("Your Package Is Coming Today"), true);
  assert.equal(isGenericHolidayGreeting("Re: Season's greetings from CLT/Vera"), true);
  assert.equal(isGenericHolidayGreeting("RE: Gamma Iota Sigma Annual Conference – AV Request"), false);
  assert.equal(isUpdatesCategory(["UNREAD", "CATEGORY_UPDATES", "INBOX"]), true);
  assert.equal(isUpdatesCategory(["UNREAD", "IMPORTANT", "CATEGORY_PERSONAL", "INBOX"]), false);
});

test("skips unsolicited cold sales pitches", () => {
  assert.equal(
    isColdOutreach(
      { from: "Alex <alex@growth.example>" },
      "Quick question — I help companies grow. Book a demo or unsubscribe here.",
    ),
    true,
  );
  assert.equal(
    isColdOutreach({ "x-outreach": "1", from: "Sam <sam@pitch.example>" }, "Intro"),
    true,
  );
  assert.equal(
    isColdOutreach(
      { from: "Planner <planner@example.com>" },
      "Can we schedule a call about the summit stage plot?",
    ),
    false,
  );
});

test("keeps direct human mail, event leads, event QuickBooks, and threads Eric joined", () => {
  assert.equal(
    keep({
      lastHeaders: {
        from: "Pat Planner <planner@example.com>",
        to: "Eric Fetcho <fetcho@firstduecom.com>",
        subject: "Need a wireless count",
      },
      snippet: "Can you confirm how many handhelds you are bringing?",
    }),
    true,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "Venue Events <events@hall.example>",
        to: "crew@fdcav.com",
        subject: "RFP for the convention center gala",
      },
      snippet: "Please send an AV quote for ballroom lighting and audio.",
    }),
    true,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "QuickBooks <quickbooks@notification.intuit.com>",
        to: "fetcho@firstduecom.com",
        subject: "Invoice 2201 for the annual meeting, Acme Corp",
      },
      snippet: "QuickBooks invoice for Acme Corp",
      eventDivisionQuickBooks: true,
    }),
    true,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "Alex <alex@growth.example>",
        to: "fetcho@firstduecom.com",
        subject: "Quick question",
      },
      snippet: "I help companies grow. Book a demo or unsubscribe.",
      ericParticipated: true,
    }),
    true,
  );
});

test("drops automated notices, cold pitches, and mail not addressed to Eric", () => {
  assert.equal(
    keep({
      lastHeaders: {
        from: "Amazon <order-update@amazon.com>",
        to: "fetcho@firstduecom.com",
        subject: "Your order confirmation",
      },
      snippet: "Thanks for your order.",
    }),
    false,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "Support <noreply@help.example>",
        to: "fetcho@firstduecom.com",
        subject: "Ticket created",
        "auto-submitted": "auto-generated",
      },
      snippet: "We have received your request.",
    }),
    false,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "Alex <alex@growth.example>",
        to: "fetcho@firstduecom.com",
        subject: "Quick question",
      },
      snippet: "I help companies grow. Book a 15-min call or unsubscribe.",
    }),
    false,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "Jordan <jordan@vendor.example>",
        to: "team@fdcav.com",
        cc: "fetcho@firstduecom.com",
        subject: "Lunch next week?",
      },
      snippet: "Are you free Thursday?",
    }),
    false,
  );
  assert.equal(addressedToEric("Eric <fetcho@firstduecom.com>", ERIC), true);
  assert.equal(addressedToEric("team@fdcav.com", ERIC), false);
  assert.equal(isEventOrLeadEmail("Please send the AV quote for the venue"), true);
  assert.equal(isEventOrLeadEmail("Order#180700551 has been shipped by TD SYNNEX Corp. - (Event ID:14197781)"), false);
});

test("drops the live inbox order, bank, receipt, shipping, and holiday noise", () => {
  assert.equal(
    keep({
      lastHeaders: {
        from: '"American Express" <AmericanExpress@welcome.americanexpress.com>',
        to: "fetcho@firstduecom.com",
        subject: "Here's your weekly account snapshot",
      },
      snippet: "Here's your weekly account snapshot for your Business Platinum Card",
      labelIds: ["UNREAD", "CATEGORY_UPDATES", "INBOX"],
    }),
    false,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "vera <vera@cltchina.com>",
        to: "eric@firstduecom.com",
        subject: "Re: Season's greetings from CLT/Vera",
      },
      snippet: "Dear Eric Fetcho, Merry Christmas! This is Vera from CLT. Wishing you and your family a joyful holiday season!",
      labelIds: ["UNREAD", "IMPORTANT", "CATEGORY_PERSONAL", "INBOX"],
    }),
    false,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: '"American Express" <AmericanExpress@welcome.americanexpress.com>',
        to: "fetcho@firstduecom.com",
        subject: "Your December 2026 statement is ready – please review important notices",
      },
      snippet: "Your December 2026 statement is ready",
      labelIds: ["UNREAD", "CATEGORY_UPDATES", "INBOX"],
    }),
    false,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "Full Compass <fcswebsales@fullcompass.com>",
        to: "fetcho@firstduecom.com",
        subject: "Thank you for ordering with Full Compass",
      },
      snippet: "Thank you for shopping at Full Compass, Eric We have received your order",
      labelIds: ["UNREAD", "CATEGORY_UPDATES", "INBOX"],
    }),
    false,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "TransactionReceipt@tdsynnex.com",
        to: "FETCHO@FIRSTDUECOM.COM",
        subject: "Receipt for Settled Charge (ICSReq#90611039)",
      },
      snippet: "Thank you for choosing TD Synnex Corporation. Credit Card Transaction Details",
      labelIds: ["UNREAD", "CATEGORY_UPDATES", "INBOX"],
    }),
    false,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "TransactionReceipt@tdsynnex.com",
        to: "FETCHO@FIRSTDUECOM.COM",
        subject: "Receipt for Settled Charge (ICSReq#90611155)",
      },
      snippet: "Thank you for choosing TD Synnex Corporation. Credit Card Transaction Details",
      labelIds: ["UNREAD", "CATEGORY_UPDATES", "INBOX"],
    }),
    false,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "orderstatus@xpresstrak.com",
        to: "fetcho@firstduecom.com",
        subject: "Order#180700551 has been shipped by TD SYNNEX Corp. - (Event ID:14197781)",
      },
      snippet: "Thank you for your Order. The following items have been shipped.",
      labelIds: ["UNREAD", "CATEGORY_UPDATES", "INBOX"],
    }),
    false,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "TransactionReceipt@tdsynnex.com",
        to: "FETCHO@FIRSTDUECOM.COM",
        subject: "Receipt for Authorized Charge (ICSReq#U48NXXSF4O28)",
      },
      snippet: "The credit card below was authorized",
      labelIds: ["UNREAD", "CATEGORY_UPDATES", "INBOX"],
    }),
    false,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "orderstatus@xpresstrak.com",
        to: "fetcho@firstduecom.com",
        subject: "Order#180700551 has been Credit Released by TD SYNNEX Corp. - (Event ID:14197781)",
      },
      snippet: "The following items have been Credit released.",
      labelIds: ["CATEGORY_UPDATES", "INBOX"],
    }),
    false,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "UPS <mcinfo@ups.com>",
        to: "fetcho@firstduecom.com",
        subject: "Your Package Was Delivered",
      },
      snippet: "Your package was delivered. From JOE LYONS",
      labelIds: ["UNREAD", "CATEGORY_UPDATES", "INBOX"],
    }),
    false,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "UPS <mcinfo@ups.com>",
        to: "fetcho@firstduecom.com",
        subject: "Your Package Is Coming Today",
      },
      snippet: "Your package is arriving today.",
      labelIds: ["UNREAD", "CATEGORY_UPDATES", "INBOX"],
    }),
    false,
  );
});

test("keeps Patrick Aiken, conference AV leads, caption replies, vendor quotes, and event QuickBooks", () => {
  assert.equal(
    keep({
      lastHeaders: {
        from: '"Patrick Aiken, CTS" <paiken@roadcase.com>',
        to: "Eric Fetcho <fetcho@fdcav.com>",
        subject: "Re: Chauvet COLORado Batten Q15 Trunk",
      },
      snippet: "Excellent! Here's the quote with estimated shipping for that.",
      labelIds: ["UNREAD", "IMPORTANT", "CATEGORY_PERSONAL", "INBOX"],
      ericParticipated: true,
    }),
    true,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "Ashley Ganoe <Ashley.Ganoe@gammaiotasigma.org>",
        to: "Eric Fetcho <fetcho@fdcav.com>",
        subject: "RE: Gamma Iota Sigma Annual Conference – AV Request",
      },
      snippet: "Hi Eric, Received! Thank you! I'll review and get back to you ASAP after the holiday! Happy Holidays!",
      labelIds: ["UNREAD", "IMPORTANT", "CATEGORY_PERSONAL", "INBOX"],
      ericParticipated: true,
    }),
    true,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "Cooper Gill <cooper@kalopai.com>",
        to: "fetcho@fdcav.com",
        subject: "Re: Captions for general sessions",
      },
      snippet: "Hi Eric, Here's what it looks like in the room. The captions run along the bottom of the screen as the speaker talks.",
      labelIds: ["UNREAD", "IMPORTANT", "CATEGORY_PERSONAL", "INBOX"],
    }),
    true,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "Venue Events <events@hall.example>",
        to: "Eric Fetcho <fetcho@fdcav.com>",
        subject: "Need AV for the spring conference",
      },
      snippet: "Can you send a quote for ballroom audio and lighting?",
      labelIds: ["CATEGORY_PERSONAL", "INBOX"],
    }),
    true,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: '"Roadcase.com" <quickbooks@notification.intuit.com>',
        to: "fetcho@fdcav.com",
        subject: "New payment request from Roadcase.com - invoice RC-5329 Dep",
      },
      snippet: "QuickBooks invoice for the Chauvet case deposit",
      labelIds: ["UNREAD", "CATEGORY_PERSONAL", "INBOX"],
      eventDivisionQuickBooks: true,
    }),
    true,
  );
  assert.equal(
    keep({
      lastHeaders: {
        from: "Pat Planner <planner@example.com>",
        to: "Eric Fetcho <fetcho@firstduecom.com>",
        subject: "Need a wireless count",
      },
      snippet: "Can you confirm how many handhelds you are bringing?",
      labelIds: ["CATEGORY_UPDATES", "INBOX"],
      ericParticipated: true,
    }),
    true,
  );
});

test("gmail client never sends mail", () => {
  const source = readFileSync(new URL("./gmail.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /messages\/send|drafts\/send|gmail\.send/);
  assert.match(source, /Sending email is turned off/);
  assert.match(source, /metadataHeaders=\$\{encodeURIComponent\(name\)\}|metadataHeaders=To/);
  assert.match(source, /"To"/);
  assert.match(source, /"Auto-Submitted"/);
  assert.match(source, /"X-Auto-Response-Suppress"/);
  assert.match(source, /"X-Autoreply"/);
  assert.match(source, /-category:updates/);
  assert.match(source, /SIGN_IN_EMAIL_ALIASES/);
  assert.match(source, /eric@firstduecom\.com/);
});
