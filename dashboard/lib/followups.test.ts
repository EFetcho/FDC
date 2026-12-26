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
  isNewsletter,
  isPublicSafetyCustomer,
  shouldKeepFollowUp,
} from "./followups.ts";

const ERIC = ["fetcho@firstduecom.com", "eric@fdcav.com"];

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
  assert.equal(isAutomatedSender("Planner <planner@example.com>"), false);
  assert.equal(isAutomatedSender("Hotel AV <av@hotel.example>"), false);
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
});
