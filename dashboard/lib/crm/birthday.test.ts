import assert from "node:assert/strict";
import test from "node:test";
import {
  birthdayFromDate,
  birthdayIssue,
  birthdaySortKey,
  formatBirthday,
  isBirthday,
  parseBirthdayParts,
  storedBirthdayAllowed,
  upcomingBirthdays,
} from "./birthday.ts";
import { readStoredCrm } from "./db.ts";
import { contactPatchFromJson, createContact, createDeal, dealFromJson, updateContact } from "./mutate.ts";
import { buildSeed } from "./seed.ts";
import { compareBlankLast } from "./sort.ts";
import { dateKey } from "../time.ts";
import type { CrmDb } from "./types.ts";

const actor = { email: "fetcho@fdcav.com", name: "Eric Fetcho" };
const now = new Date("2026-12-05T16:00:00.000Z");

function crm(): CrmDb {
  return {
    version: 1,
    companies: [{ id: "co", name: "Embassy Theatre", city: "Fort Wayne, IN" }],
    contacts: [{ id: "ct", companyId: "co", name: "Lena Ortiz", email: "lena@example.com" }],
    deals: [],
    team: [{ email: actor.email, name: actor.name, role: "ADMIN", slackUserId: "U01ERICFDC" }],
    audit: [],
    presence: [],
  };
}

function legacyRecord() {
  return {
    version: 1,
    companies: [{ id: "co", name: "Acme", city: "Fort Wayne, IN" }],
    contacts: [{ id: "ct", companyId: "co", name: "Pat Kim", email: "pat@example.com", phone: "2605550100", title: "Buyer" }],
    deals: [
      {
        id: "deal-1",
        eventName: "Gala",
        companyId: "co",
        contactId: "ct",
        ownerEmail: "pat@example.com",
        stage: "New Lead",
        eventStart: "2026-12-01",
        venue: "Hall",
        guestCount: 10,
        value: 1000,
        repeatClient: false,
        lassoUrl: "",
        source: "Referral",
        createdAt: "2026-12-01T15:00:00.000Z",
        updatedAt: "2026-12-01T15:00:00.000Z",
        lastActivityAt: "2026-12-01T15:00:00.000Z",
        activities: [],
      },
    ],
    team: [],
    audit: [],
    presence: [],
  };
}

test("a birthday needs a month and day, and the year is optional", () => {
  assert.equal(birthdayIssue({ month: 3, day: 15 }), null);
  assert.equal(isBirthday({ month: 3, day: 15 }), true);
  assert.deepEqual(formatBirthday({ month: 3, day: 15 }), "Mar 15");
  assert.deepEqual(formatBirthday({ month: 3, day: 15, year: 1984 }, "long"), "March 15, 1984");
  assert.equal(birthdayIssue({ month: 2, day: 29 }), null);
  assert.equal(birthdayIssue({ month: 2, day: 29, year: 2024 }), null);
  assert.match(birthdayIssue({ month: 2, day: 29, year: 2023 }) ?? "", /not a leap year/);
  assert.match(birthdayIssue({ month: 2, day: 30 }) ?? "", /February/);
  assert.match(birthdayIssue({ month: 13, day: 1 }) ?? "", /January to December/);
  assert.match(birthdayIssue({ month: 4, day: 31 }) ?? "", /April/);
  assert.match(birthdayIssue({ month: 1, day: 1, year: 1899 }) ?? "", /1900/);
  const maxYear = Number(dateKey(new Date()).slice(0, 4));
  assert.equal(birthdayIssue({ month: 1, day: 1, year: maxYear }), null);
  assert.match(birthdayIssue({ month: 1, day: 1, year: maxYear + 1 }) ?? "", /future/);
  assert.match(birthdayIssue({ month: 1, day: 1, note: "party" }) ?? "", /optional year/);
  assert.equal(storedBirthdayAllowed(undefined), true);
  assert.equal(storedBirthdayAllowed(null), true);
  assert.equal(storedBirthdayAllowed({ month: 12, day: 5 }), true);
  assert.equal(storedBirthdayAllowed({ month: 12, day: 5, year: 1978 }), true);
  assert.equal(storedBirthdayAllowed("December 5"), false);
  assert.equal(storedBirthdayAllowed({ month: 2, day: 31 }), false);
});

test("blank birthday parts clear the field and partial parts fail", () => {
  assert.deepEqual(parseBirthdayParts("", "", ""), { birthday: null, issue: null });
  assert.deepEqual(parseBirthdayParts(null, null, "  "), { birthday: null, issue: null });
  assert.deepEqual(parseBirthdayParts("5", "2", ""), { birthday: { month: 5, day: 2 }, issue: null });
  assert.deepEqual(parseBirthdayParts("5", "2", "1988"), { birthday: { month: 5, day: 2, year: 1988 }, issue: null });
  assert.match(parseBirthdayParts("5", "", "").issue ?? "", /month and a day/);
  assert.match(parseBirthdayParts("", "", "1988").issue ?? "", /month and a day/);
  assert.match(parseBirthdayParts("2", "29", "2023").issue ?? "", /leap year/);
  assert.match(parseBirthdayParts("2", "29", "88").issue ?? "", /four digits/);
});

test("sort key is month and day, with missing birthdays last", () => {
  assert.equal(birthdaySortKey({ month: 3, day: 1, year: 1990 }), birthdaySortKey({ month: 3, day: 1 }));
  assert.equal(birthdaySortKey({ month: 1, day: 31 }), "01-31");
  assert.equal(birthdaySortKey(undefined), "");
  assert.equal(birthdaySortKey(null), "");
  assert.ok(birthdaySortKey({ month: 1, day: 2 }) < birthdaySortKey({ month: 12, day: 1 }));
  const january = birthdaySortKey({ month: 1, day: 9 });
  const december = birthdaySortKey({ month: 12, day: 2 });
  assert.ok(compareBlankLast(january, "", "asc") < 0);
  assert.ok(compareBlankLast(january, "", "desc") < 0);
  assert.ok(compareBlankLast(january, december, "asc") < 0);
  assert.ok(compareBlankLast(january, december, "desc") > 0);
});

test("upcoming birthdays cover the next 7 days, including today and the new year", () => {
  const companies = [{ id: "c", name: "Parkview Health" }];
  const contacts = [
    { id: "today", name: "Lena Ortiz", companyId: "c", birthday: { month: 12, day: 30 } },
    { id: "soon", name: "Amy Brooks", companyId: "c", birthday: { month: 1, day: 2, year: 1991 } },
    { id: "same", name: "Bob Brooks", companyId: "c", birthday: { month: 1, day: 2 } },
    { id: "late", name: "Late Person", companyId: "c", birthday: { month: 1, day: 6 } },
    { id: "past", name: "Past Person", companyId: "c", birthday: { month: 12, day: 29 } },
    { id: "none", name: "No Date", companyId: "c" },
  ];
  const rows = upcomingBirthdays(contacts, companies, "2026-12-30");
  assert.deepEqual(
    rows.map((row) => [row.contactId, row.daysAway, row.companyName]),
    [
      ["today", 0, "Parkview Health"],
      ["soon", 3, "Parkview Health"],
      ["same", 3, "Parkview Health"],
    ],
  );
  assert.equal(rows[1]?.name, "Amy Brooks");
  assert.equal(rows[0]?.date, "2026-12-30");
  assert.equal(rows[1]?.date, "2027-01-02");

  const leap = [{ id: "leap", name: "Leap", companyId: "c", birthday: { month: 2, day: 29 } }];
  assert.equal(upcomingBirthdays(leap, companies, "2027-02-28").length, 0);
  assert.equal(upcomingBirthdays(leap, companies, "2028-02-23")[0]?.daysAway, 6);
  assert.equal(upcomingBirthdays(leap, companies, "2028-02-22").length, 0);
  assert.equal(upcomingBirthdays(leap, companies, "2028-02-29")[0]?.daysAway, 0);
});

test("stored contacts without a birthday still load, and a bad birthday does not", () => {
  const legacy = legacyRecord();
  const loaded = readStoredCrm(JSON.stringify(legacy));
  assert.equal(loaded.contacts[0]?.name, "Pat Kim");
  assert.equal(loaded.contacts[0]?.birthday, undefined);
  assert.equal(loaded.deals[0]?.eventName, "Gala");

  const cleared = legacyRecord();
  (cleared.contacts[0] as { birthday?: unknown }).birthday = null;
  const withoutNull = readStoredCrm(JSON.stringify(cleared));
  assert.equal(Object.hasOwn(withoutNull.contacts[0] ?? {}, "birthday"), false);

  const valid = legacyRecord();
  (valid.contacts[0] as { birthday?: unknown }).birthday = { month: 2, day: 29 };
  assert.deepEqual(readStoredCrm(JSON.stringify(valid)).contacts[0]?.birthday, { month: 2, day: 29 });

  const invalid = legacyRecord();
  (invalid.contacts[0] as { birthday?: unknown }).birthday = { month: 2, day: 29, year: 2023 };
  assert.throws(() => readStoredCrm(JSON.stringify(invalid)), /could not be read/);
});

test("creating and editing a contact keeps birthday optional", () => {
  const db = crm();
  const plain = createContact(db, { companyId: "co", name: "Plain Person", email: "plain@example.com" });
  assert.equal(Object.hasOwn(plain, "birthday"), false);

  const born = createContact(db, {
    companyId: "co",
    name: "Ada Stone",
    birthday: { month: 5, day: 2, year: 1988 },
  });
  assert.deepEqual(born.birthday, { month: 5, day: 2, year: 1988 });

  const before = db.contacts.length;
  assert.throws(() => createContact(db, { companyId: "co", name: "Bad", birthday: { month: 2, day: 29, year: 2023 } }), /leap year/);
  assert.equal(db.contacts.length, before);

  updateContact(db, born.id, { birthday: null });
  assert.equal(Object.hasOwn(born, "birthday"), false);
  updateContact(db, born.id, { name: "Ada Stone" });
  assert.equal(born.birthday, undefined);

  const patch = contactPatchFromJson({ birthdayMonth: "11", birthdayDay: "4", birthdayYear: "" });
  updateContact(db, born.id, patch);
  assert.deepEqual(born.birthday, { month: 11, day: 4 });
  updateContact(db, born.id, contactPatchFromJson({ email: "ada@example.com" }));
  assert.deepEqual(born.birthday, { month: 11, day: 4 });
  assert.equal(born.email, "ada@example.com");
});

test("new leads can store a birthday on a new contact and leave existing contacts alone", () => {
  const db = crm();
  const existing = db.contacts[0];
  assert.ok(existing);
  existing.birthday = { month: 1, day: 1 };

  const blank = dealFromJson({
    eventName: "No Birthday",
    eventStart: "2026-12-20",
    companyId: "co",
    contactName: "Casey",
    birthdayMonth: "",
    birthdayDay: "",
    birthdayYear: "",
    ownerEmail: actor.email,
    value: 1000,
  });
  assert.equal(blank.contactBirthday, null);
  const createdBlank = createDeal(db, blank, actor, now);
  assert.equal(Object.hasOwn(createdBlank.contact, "birthday"), false);

  const dated = dealFromJson({
    eventName: "With Birthday",
    eventStart: "2026-12-21",
    companyId: "co",
    contactName: "Riley",
    birthdayMonth: "5",
    birthdayDay: "2",
    birthdayYear: "1988",
    ownerEmail: actor.email,
    value: 1000,
  });
  assert.deepEqual(dated.contactBirthday, { month: 5, day: 2, year: 1988 });
  const created = createDeal(db, dated, actor, now);
  assert.deepEqual(created.contact.birthday, { month: 5, day: 2, year: 1988 });

  assert.equal(dealFromJson({ eventName: "Old", eventStart: "2026-12-22" }).contactBirthday, undefined);
  assert.throws(() => dealFromJson({ eventName: "Bad", eventStart: "2026-12-22", birthdayMonth: "2", birthdayDay: "31" }), /February/);

  createDeal(
    db,
    dealFromJson({
      eventName: "Existing",
      eventStart: "2026-12-23",
      companyId: "co",
      contactId: existing.id,
      birthdayMonth: "8",
      birthdayDay: "9",
      ownerEmail: actor.email,
      value: 10,
    }),
    actor,
    now,
  );
  assert.deepEqual(existing.birthday, { month: 1, day: 1 });
});

test("sample contacts keep working with and without birthdays", () => {
  const db = buildSeed("2026-12-05");
  const lena = db.contacts.find((contact) => contact.id === "ct-lena");
  const marcus = db.contacts.find((contact) => contact.id === "ct-marcus");
  const june = db.contacts.find((contact) => contact.id === "ct-june");
  const sam = db.contacts.find((contact) => contact.id === "ct-sam");
  const chris = db.contacts.find((contact) => contact.id === "ct-chris");
  assert.deepEqual(lena?.birthday, birthdayFromDate("2026-12-05"));
  assert.equal(marcus?.birthday?.year, 1978);
  assert.equal(june?.birthday?.year, undefined);
  assert.equal(chris?.birthday, undefined);
  assert.ok(db.contacts.some((contact) => contact.birthday == null));

  const loaded = readStoredCrm(JSON.stringify(db));
  assert.equal(loaded.contacts.find((contact) => contact.id === "ct-chris")?.birthday, undefined);
  assert.deepEqual(loaded.contacts.find((contact) => contact.id === "ct-lena")?.birthday, { month: 12, day: 5 });

  const upcoming = upcomingBirthdays(db.contacts, db.companies, "2026-12-05");
  assert.deepEqual(
    upcoming.map((row) => [row.name, row.daysAway]),
    [
      ["Lena Ortiz", 0],
      ["Marcus Hale", 3],
      ["June Adler", 6],
    ],
  );
  assert.equal(upcoming.some((row) => row.name === sam?.name), false);
});
