import { zonedDateTime, addDays } from "../time";
import { birthdayFromDate } from "./birthday";
import { addMonths } from "./status";
import type { Activity, AuditEntry, Company, Contact, CrmDb, Deal, Presence, TeamMember } from "./types";

const ERIC = "fetcho@fdcav.com";
const JORDAN = "jordan.hale@fdcav.com";
const PRIYA = "priya.shah@fdcav.com";

function at(key: string, hour = 10): string {
  return zonedDateTime(key, hour).toISOString();
}

function monthDate(today: string, monthsBack: number): string {
  const [year, month] = today.split("-").map(Number);
  const cursor = new Date(Date.UTC(year, month - 1 - monthsBack, 12));
  const y = cursor.getUTCFullYear();
  const m = String(cursor.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}-12`;
}

function ytd(today: string, daysBack: number): string {
  const candidate = addDays(today, -daysBack);
  return candidate.slice(0, 4) === today.slice(0, 4) ? candidate : today;
}

function act(id: string, key: string, kind: Activity["kind"], text: string, by: string, hour = 10): Activity {
  return { id, at: at(key, hour), kind, text, by };
}

export function buildSeed(today: string): CrmDb {
  const companies: Company[] = [
    { id: "co-embassy", name: "Embassy Theatre", city: "Fort Wayne, IN", website: "https://www.fwembassytheatre.org" },
    { id: "co-parkview", name: "Parkview Health", city: "Fort Wayne, IN", website: "https://www.parkview.com" },
    { id: "co-komets", name: "Fort Wayne Komets", city: "Fort Wayne, IN", website: "https://www.komets.com" },
    { id: "co-grandwayne", name: "Grand Wayne Convention Center", city: "Fort Wayne, IN", website: "https://www.grandwayne.com" },
    { id: "co-rivers", name: "Three Rivers Festival", city: "Fort Wayne, IN" },
    { id: "co-clyde", name: "The Clyde Theatre", city: "Fort Wayne, IN" },
    { id: "co-headwaters", name: "Headwaters Park Alliance", city: "Fort Wayne, IN" },
    { id: "co-foellinger", name: "Foellinger Theatre", city: "Fort Wayne, IN" },
    { id: "co-usf", name: "University of Saint Francis", city: "Fort Wayne, IN", website: "https://www.sf.edu" },
    { id: "co-sweetwater", name: "Sweetwater", city: "Fort Wayne, IN", website: "https://www.sweetwater.com" },
    { id: "co-botanical", name: "Foellinger-Freimann Botanical Conservatory", city: "Fort Wayne, IN" },
    { id: "co-city", name: "City of Fort Wayne", city: "Fort Wayne, IN" },
    { id: "co-tincaps", name: "Fort Wayne TinCaps", city: "Fort Wayne, IN", website: "https://www.tincaps.com" },
    { id: "co-promenade", name: "Downtown Fort Wayne", city: "Fort Wayne, IN" },
    { id: "co-leanscaper", name: "Leanscaper", city: "Fort Wayne, IN" },
  ];

  const contacts: Contact[] = [
    { id: "ct-lena", companyId: "co-embassy", name: "Lena Ortiz", email: "lena.ortiz@fwembassy.example", phone: "2605550141", title: "Events Manager" },
    { id: "ct-marcus", companyId: "co-parkview", name: "Marcus Hale", email: "marcus.hale@parkview.example", phone: "2605550142", title: "Corporate Events" },
    { id: "ct-chris", companyId: "co-komets", name: "Chris Ball", email: "chris.ball@komets.example", phone: "2605550143", title: "Game Ops" },
    { id: "ct-mia", companyId: "co-grandwayne", name: "Mia Chen", email: "mia.chen@grandwayne.example", phone: "2605550144", title: "Sales Manager" },
    { id: "ct-andre", companyId: "co-rivers", name: "Andre Brooks", email: "andre.brooks@3riversfest.example", phone: "2605550145", title: "Festival Director" },
    { id: "ct-sam", companyId: "co-clyde", name: "Sam Ivers", email: "sam.ivers@clydetheatre.example", phone: "2605550146", title: "Talent Buyer" },
    { id: "ct-elena", companyId: "co-headwaters", name: "Elena Voss", email: "elena.voss@headwaters.example", phone: "2605550147", title: "Wedding Coordinator" },
    { id: "ct-mark", companyId: "co-foellinger", name: "Mark Hale", email: "mark.hale@foellinger.example", phone: "2605550148", title: "Venue Director" },
    { id: "ct-helen", companyId: "co-usf", name: "Helen Cho", email: "helen.cho@sf.example", phone: "2605550149", title: "Commencement" },
    { id: "ct-noah", companyId: "co-sweetwater", name: "Noah Peck", email: "noah.peck@sweetwater.example", phone: "2605550150", title: "Campus Events" },
    { id: "ct-june", companyId: "co-botanical", name: "June Adler", email: "june.adler@botanical.example", phone: "2605550151", title: "Development" },
    { id: "ct-pat", companyId: "co-city", name: "Pat Kim", email: "pat.kim@cityoffortwayne.example", phone: "2605550152", title: "Public Affairs" },
    { id: "ct-riley", companyId: "co-tincaps", name: "Riley Dunn", email: "riley.dunn@tincaps.example", phone: "2605550153", title: "Community" },
    { id: "ct-alex", companyId: "co-promenade", name: "Alex Ruiz", email: "alex.ruiz@downtownfw.example", phone: "2605550154", title: "Programming" },
    { id: "ct-leanscaper", companyId: "co-leanscaper", name: "Morgan Ellis", email: "morgan.ellis@leanscaper.example", phone: "2605550155", title: "Program Director" },
  ];

  const team: TeamMember[] = [
    { email: ERIC, name: "Eric Fetcho", role: "ADMIN", slackUserId: "U01ERICFDC" },
    { email: JORDAN, name: "Jordan Hale", role: "SALES", slackUserId: "U01JORDANH" },
    { email: PRIYA, name: "Priya Shah", role: "SALES", slackUserId: "U01PRIYASH" },
  ];

  const sweetwaterWon = ytd(today, 15);
  const botanicalWon = ytd(today, 40);

  const deals: Deal[] = [
    deal({
      id: "deal-embassy-gala",
      today,
      eventName: "Embassy Theatre Gala",
      companyId: "co-embassy",
      contactId: "ct-lena",
      ownerEmail: ERIC,
      stage: "Discovery / Site Visit",
      eventStart: addDays(today, 18),
      venue: "Embassy Theatre",
      guestCount: 480,
      value: 24500,
      repeatClient: false,
      lassoUrl: "",
      source: "Referral",
      followUpDate: today,
      followUpNote: "Confirm LED wall power with the house electrician.",
      followUpAssigneeEmail: ERIC,
      activities: [
        act("a-embassy-1", addDays(today, -6), "system", "Lead created from a board member referral.", ERIC),
        act("a-embassy-2", addDays(today, -1), "call", "Site walk with Lena. Ballroom needs a 12-foot LED wall and 8 wireless handhelds.", ERIC, 15),
      ],
    }),
    deal({
      id: "deal-parkview-summit",
      today,
      eventName: "Parkview Leadership Summit",
      companyId: "co-parkview",
      contactId: "ct-marcus",
      ownerEmail: JORDAN,
      stage: "Quote Sent",
      eventStart: addDays(today, 45),
      venue: "Parkview Mirro Center",
      guestCount: 220,
      value: 41200,
      repeatClient: true,
      lassoUrl: "https://app.lasso.io/quotes/parkview-summit",
      source: "Repeat Client",
      followUpDate: addDays(today, 6),
      followUpNote: "Marcus is reviewing the breakout-room package.",
      followUpAssigneeEmail: JORDAN,
      activities: [
        act("a-park-1", addDays(today, -12), "system", "Repeat client. Last year's summit was won.", JORDAN),
        act("a-park-2", addDays(today, -2), "email", "Sent the Lasso quote for general session, two breakouts, and recording.", JORDAN, 11),
      ],
    }),
    deal({
      id: "deal-komets-watch",
      today,
      eventName: "Komets Watch Party",
      companyId: "co-komets",
      contactId: "ct-chris",
      ownerEmail: PRIYA,
      stage: "Negotiating",
      eventStart: addDays(today, 30),
      venue: "Allen County War Memorial Coliseum",
      guestCount: 1500,
      value: 18750,
      repeatClient: false,
      lassoUrl: "https://app.lasso.io/quotes/komets-watch",
      source: "Venue Partner",
      followUpDate: addDays(today, 4),
      followUpNote: "Waiting on a sponsor to approve the video wall.",
      followUpAssigneeEmail: PRIYA,
      activities: [
        act("a-komets-1", addDays(today, -21), "system", "Venue partner intro from the Coliseum.", PRIYA),
        act("a-komets-2", addDays(today, -8), "note", "Quote is with the sponsor. No reply since the walkthrough.", PRIYA),
      ],
    }),
    deal({
      id: "deal-wedding-showcase",
      today,
      eventName: "Fort Wayne Wedding Showcase",
      companyId: "co-grandwayne",
      contactId: "ct-mia",
      ownerEmail: JORDAN,
      stage: "Contacted",
      eventStart: addDays(today, 60),
      venue: "Grand Wayne Convention Center",
      guestCount: 300,
      value: 9800,
      repeatClient: false,
      lassoUrl: "",
      source: "Website",
      followUpDate: addDays(today, -4),
      followUpNote: "Mia asked for a callback after the bridal show meeting.",
      followUpAssigneeEmail: JORDAN,
      activities: [
        act("a-wed-1", addDays(today, -9), "system", "Website form: uplighting and a dance-floor package.", JORDAN),
        act("a-wed-2", addDays(today, -4), "call", "Left a voicemail. Promised a callback the same week.", JORDAN, 16),
      ],
    }),
    deal({
      id: "deal-three-rivers",
      today,
      eventName: "Three Rivers Festival Main Stage",
      companyId: "co-rivers",
      contactId: "ct-andre",
      ownerEmail: ERIC,
      stage: "Nurture",
      eventStart: addDays(today, 210),
      eventEnd: addDays(today, 219),
      venue: "Headwaters Park",
      guestCount: 8000,
      value: 62000,
      repeatClient: true,
      lassoUrl: "",
      source: "Repeat Client",
      followUpDate: addMonths(today, 6),
      followUpNote: "Pitch next summer once the board sets the entertainment budget.",
      followUpAssigneeEmail: ERIC,
      activities: [
        act("a-rivers-1", addDays(today, -40), "note", "This year's stage is wrapped. Andre wants a check-in after the new year.", ERIC),
        act("a-rivers-2", addDays(today, -20), "followup", "Snoozed until the festival board meets.", ERIC),
      ],
    }),
    deal({
      id: "deal-clyde",
      today,
      eventName: "Clyde Theatre Private Buyout",
      companyId: "co-clyde",
      contactId: "ct-sam",
      ownerEmail: PRIYA,
      stage: "New Lead",
      eventStart: addDays(today, 25),
      venue: "The Clyde Theatre",
      guestCount: 180,
      value: 6400,
      repeatClient: false,
      lassoUrl: "",
      source: "Cold Outreach",
      followUpAssigneeEmail: PRIYA,
      activities: [
        act("a-clyde-1", addDays(today, -40), "email", "Intro email sent. No reply and no reminder was set.", PRIYA),
      ],
    }),
    deal({
      id: "deal-headwaters-wedding",
      today,
      eventName: "Headwaters Park Wedding",
      companyId: "co-headwaters",
      contactId: "ct-elena",
      ownerEmail: JORDAN,
      stage: "New Lead",
      eventStart: addDays(today, 90),
      venue: "Headwaters Park",
      guestCount: 140,
      value: 11200,
      repeatClient: false,
      lassoUrl: "",
      source: "Website",
      followUpDate: addDays(today, 2),
      followUpNote: "Send ceremony and reception package options.",
      followUpAssigneeEmail: JORDAN,
      activities: [
        act("a-head-1", addDays(today, -1), "system", "Website inquiry for outdoor ceremony plus tent reception.", JORDAN, 9),
      ],
    }),
    deal({
      id: "deal-foellinger",
      today,
      eventName: "Foellinger Summer Kickoff",
      companyId: "co-foellinger",
      contactId: "ct-mark",
      ownerEmail: ERIC,
      stage: "Quote Sent",
      eventStart: addDays(today, 40),
      venue: "Foellinger Theatre",
      guestCount: 600,
      value: 15800,
      repeatClient: false,
      lassoUrl: "https://app.lasso.io/quotes/foellinger-kickoff",
      source: "Venue Partner",
      followUpDate: addDays(today, -2),
      followUpNote: "Quote has been quiet. Ask if they are comparing in-house audio.",
      followUpAssigneeEmail: ERIC,
      activities: [
        act("a-foel-1", addDays(today, -14), "system", "Venue asked for a support quote beside their house PA.", ERIC),
        act("a-foel-2", addDays(today, -7), "email", "Lasso quote delivered. No reply since.", ERIC),
      ],
    }),
    deal({
      id: "deal-usf",
      today,
      eventName: "USF Commencement",
      companyId: "co-usf",
      contactId: "ct-helen",
      ownerEmail: PRIYA,
      stage: "Negotiating",
      eventStart: addDays(today, 170),
      venue: "University of Saint Francis",
      guestCount: 2000,
      value: 53600,
      repeatClient: true,
      lassoUrl: "https://app.lasso.io/quotes/usf-commencement",
      source: "Referral",
      followUpDate: addDays(today, 12),
      followUpNote: "Helen is confirming the overflow room with facilities.",
      followUpAssigneeEmail: PRIYA,
      activities: [
        act("a-usf-1", addDays(today, -18), "system", "Referral from last year's stage manager.", PRIYA),
        act("a-usf-2", addDays(today, -1), "call", "Walked the arena. IMAG package is the open question.", PRIYA, 14),
      ],
    }),
    deal({
      id: "deal-sweetwater",
      today,
      eventName: "Sweetwater Holiday Party",
      companyId: "co-sweetwater",
      contactId: "ct-noah",
      ownerEmail: ERIC,
      stage: "Won",
      eventStart: addDays(sweetwaterWon, -5),
      venue: "Sweetwater Campus",
      guestCount: 350,
      value: 28400,
      repeatClient: true,
      lassoUrl: "https://app.lasso.io/quotes/sweetwater-holiday",
      source: "Repeat Client",
      followUpDate: addMonths(today, 9),
      followUpNote: "Pitch next year's party.",
      followUpAssigneeEmail: ERIC,
      wonAt: sweetwaterWon,
      activities: [
        act("a-sweet-1", addDays(sweetwaterWon, -22), "system", "Repeat holiday party. Started the quote.", ERIC),
        act("a-sweet-2", sweetwaterWon, "stage", "Marked won. Production is on the calendar.", ERIC, 16),
      ],
    }),
    deal({
      id: "deal-botanical",
      today,
      eventName: "Botanical Conservatory Fundraiser",
      companyId: "co-botanical",
      contactId: "ct-june",
      ownerEmail: JORDAN,
      stage: "Won",
      eventStart: addDays(botanicalWon, -3),
      venue: "Foellinger-Freimann Botanical Conservatory",
      guestCount: 120,
      value: 9600,
      repeatClient: true,
      lassoUrl: "https://app.lasso.io/quotes/botanical-fundraiser",
      source: "Referral",
      followUpDate: addMonths(today, 10),
      followUpNote: "Ask June about next year's donor night.",
      followUpAssigneeEmail: JORDAN,
      wonAt: botanicalWon,
      activities: [
        act("a-bot-1", botanicalWon, "stage", "Marked won after the deposit landed.", JORDAN),
      ],
    }),
    deal({
      id: "deal-council",
      today,
      eventName: "City Council Reception",
      companyId: "co-city",
      contactId: "ct-pat",
      ownerEmail: PRIYA,
      stage: "Lost",
      eventStart: addDays(today, 20),
      venue: "Citizens Square",
      guestCount: 80,
      value: 12100,
      repeatClient: false,
      lassoUrl: "https://app.lasso.io/quotes/council-reception",
      source: "Cold Outreach",
      lostReason: "Price",
      lostNote: "They kept the house podium kit and a smaller vendor.",
      activities: [
        act("a-city-1", addDays(today, -25), "note", "Pat said the number was over the public-event cap.", PRIYA),
        act("a-city-2", addDays(today, -18), "stage", "Marked lost. Reason: Price.", PRIYA),
      ],
    }),
    deal({
      id: "deal-tincaps",
      today,
      eventName: "TinCaps Community Day",
      companyId: "co-tincaps",
      contactId: "ct-riley",
      ownerEmail: JORDAN,
      stage: "Lost",
      eventStart: addDays(today, 15),
      venue: "Parkview Field",
      guestCount: 900,
      value: 7400,
      repeatClient: false,
      lassoUrl: "",
      source: "Venue Partner",
      lostReason: "Event Canceled",
      lostNote: "The team moved the community day to a rain date they will staff in house.",
      activities: [
        act("a-tin-1", addDays(today, -12), "stage", "Marked lost. Reason: Event Canceled.", JORDAN),
      ],
    }),
    deal({
      id: "deal-promenade",
      today,
      eventName: "Promenade Park Summer Concert",
      companyId: "co-promenade",
      contactId: "ct-alex",
      ownerEmail: ERIC,
      stage: "Discovery / Site Visit",
      eventStart: addDays(today, 80),
      eventEnd: addDays(today, 81),
      venue: "Promenade Park",
      guestCount: 2500,
      value: 33400,
      repeatClient: false,
      lassoUrl: "",
      source: "Website",
      followUpDate: addDays(today, 21),
      followUpNote: "Walk the lawn with parks after the power map arrives.",
      followUpAssigneeEmail: ERIC,
      activities: [
        act("a-prom-1", addDays(today, -8), "system", "Website request for a two-day outdoor concert.", ERIC),
        act("a-prom-2", addDays(today, -3), "call", "Alex confirmed the stage plot is still being drawn.", ERIC),
      ],
    }),
    deal({
      id: "deal-leanscaper-2027",
      today,
      eventName: "2027 Leanscaper Revenue Intensive",
      companyId: "co-leanscaper",
      contactId: "ct-leanscaper",
      ownerEmail: ERIC,
      stage: "Quote Sent",
      eventStart: "2027-04-16",
      eventEnd: "2027-04-17",
      venue: "Grand Wayne Convention Center",
      guestCount: 400,
      value: 149496.18,
      repeatClient: true,
      lassoUrl: "",
      source: "Repeat Client",
      followUpDate: addDays(today, 7),
      followUpNote: "Confirm the 2027 room block and the revised quote.",
      followUpAssigneeEmail: ERIC,
      activities: [
        act("a-lean-1", addDays(today, -20), "system", "Lead created from last year's intensive.", ERIC),
        act("a-lean-2", addDays(today, -2), "note", "Quote is sitting at $149,496.18.", ERIC),
      ],
    }),
    closedDeal(today, {
      id: "deal-spring-gala",
      eventName: "Embassy Spring Gala",
      companyId: "co-embassy",
      contactId: "ct-lena",
      ownerEmail: ERIC,
      stage: "Won",
      when: monthDate(today, 8),
      cycleDays: 34,
      value: 22000,
      guestCount: 360,
      venue: "Embassy Theatre",
      source: "Referral",
      repeatClient: true,
      lassoUrl: "https://app.lasso.io/quotes/embassy-spring",
    }),
    closedDeal(today, {
      id: "deal-june-show",
      eventName: "Komets Fan Fest",
      companyId: "co-komets",
      contactId: "ct-chris",
      ownerEmail: JORDAN,
      stage: "Won",
      when: monthDate(today, 5),
      cycleDays: 28,
      value: 18500,
      guestCount: 900,
      venue: "Allen County War Memorial Coliseum",
      source: "Venue Partner",
      repeatClient: false,
      lassoUrl: "https://app.lasso.io/quotes/komets-fan-fest",
    }),
    closedDeal(today, {
      id: "deal-august-summit",
      eventName: "Parkview Donor Evening",
      companyId: "co-parkview",
      contactId: "ct-marcus",
      ownerEmail: PRIYA,
      stage: "Won",
      when: monthDate(today, 3),
      cycleDays: 41,
      value: 31000,
      guestCount: 180,
      venue: "Parkview Mirro Center",
      source: "Website",
      repeatClient: true,
      lassoUrl: "https://app.lasso.io/quotes/parkview-donor",
    }),
    closedDeal(today, {
      id: "deal-ghosted",
      eventName: "Clyde Album Release",
      companyId: "co-clyde",
      contactId: "ct-sam",
      ownerEmail: ERIC,
      stage: "Lost",
      when: monthDate(today, 7),
      cycleDays: 21,
      value: 8900,
      guestCount: 200,
      venue: "The Clyde Theatre",
      source: "Cold Outreach",
      lostReason: "Ghosted",
    }),
    closedDeal(today, {
      id: "deal-inhouse",
      eventName: "Foellinger Jazz Night",
      companyId: "co-foellinger",
      contactId: "ct-mark",
      ownerEmail: JORDAN,
      stage: "Lost",
      when: monthDate(today, 4),
      cycleDays: 18,
      value: 14200,
      guestCount: 450,
      venue: "Foellinger Theatre",
      source: "Venue Partner",
      lostReason: "Venue In-House AV",
    }),
    closedDeal(today, {
      id: "deal-conflict",
      eventName: "Embassy Date Hold",
      companyId: "co-embassy",
      contactId: "ct-lena",
      ownerEmail: PRIYA,
      stage: "Lost",
      when: monthDate(today, 2),
      cycleDays: 12,
      value: 6700,
      guestCount: 150,
      venue: "Embassy Theatre",
      source: "Referral",
      lostReason: "Date Conflict",
    }),
    closedDeal(today, {
      id: "deal-other-lost",
      eventName: "Grand Wayne Breakout",
      companyId: "co-grandwayne",
      contactId: "ct-mia",
      ownerEmail: ERIC,
      stage: "Lost",
      when: monthDate(today, 6),
      cycleDays: 16,
      value: 4200,
      guestCount: 80,
      venue: "Grand Wayne Convention Center",
      source: "Other",
      lostReason: "Other",
      lostNote: "They postponed the series and did not pick a new producer.",
    }),
  ];

  const audit: AuditEntry[] = [
    {
      id: "audit-signin-eric",
      at: at(addDays(today, -5), 8),
      actorEmail: ERIC,
      actorName: "Eric Fetcho",
      action: "session.signin",
      summary: "Eric Fetcho signed in.",
    },
    {
      id: "audit-slack-jordan",
      at: at(addDays(today, -4), 9),
      actorEmail: ERIC,
      actorName: "Eric Fetcho",
      action: "team.slack",
      field: "slackUserId",
      oldValue: "None",
      newValue: "U01JORDANH",
      summary: "Eric Fetcho updated the Slack ID for Jordan Hale.",
    },
    {
      id: "audit-role-jordan",
      at: at(addDays(today, -4), 9),
      actorEmail: ERIC,
      actorName: "Eric Fetcho",
      action: "team.role",
      field: "role",
      oldValue: "ADMIN",
      newValue: "SALES",
      summary: "Eric Fetcho changed Jordan Hale from ADMIN to SALES.",
    },
    {
      id: "audit-foellinger-follow",
      at: at(addDays(today, -2), 11),
      actorEmail: ERIC,
      actorName: "Eric Fetcho",
      action: "deal.followup",
      dealId: "deal-foellinger",
      dealName: "Foellinger Summer Kickoff",
      field: "followUpDate",
      oldValue: addDays(today, 5),
      newValue: addDays(today, -2),
      summary: `Follow-up on Foellinger Summer Kickoff: ${addDays(today, 5)} → ${addDays(today, -2)}.`,
    },
    {
      id: "audit-parkview-value",
      at: at(addDays(today, -2), 11),
      actorEmail: JORDAN,
      actorName: "Jordan Hale",
      action: "deal.value",
      dealId: "deal-parkview-summit",
      dealName: "Parkview Leadership Summit",
      field: "value",
      oldValue: "$38,400",
      newValue: "$41,200",
      summary: "Estimated value on Parkview Leadership Summit: $38,400 → $41,200.",
    },
    {
      id: "audit-embassy-stage",
      at: at(addDays(today, -1), 15),
      actorEmail: ERIC,
      actorName: "Eric Fetcho",
      action: "deal.stage",
      dealId: "deal-embassy-gala",
      dealName: "Embassy Theatre Gala",
      field: "stage",
      oldValue: "Contacted",
      newValue: "Discovery / Site Visit",
      summary: "Moved Embassy Theatre Gala from Contacted to Discovery / Site Visit.",
    },
    {
      id: "audit-headwaters",
      at: at(addDays(today, -1), 9),
      actorEmail: JORDAN,
      actorName: "Jordan Hale",
      action: "deal.created",
      dealId: "deal-headwaters-wedding",
      dealName: "Headwaters Park Wedding",
      newValue: "Headwaters Park Wedding · $11,200",
      summary: "Created Headwaters Park Wedding for Headwaters Park Alliance.",
    },
    {
      id: "audit-usf-call",
      at: at(addDays(today, -1), 14),
      actorEmail: PRIYA,
      actorName: "Priya Shah",
      action: "deal.call",
      dealId: "deal-usf",
      dealName: "USF Commencement",
      newValue: "Walked the arena. IMAG package is the open question.",
      summary: "Call on USF Commencement.",
    },
  ] satisfies AuditEntry[];
  audit.sort((a, b) => b.at.localeCompare(a.at));

  const presence: Presence[] = [
    { email: ERIC, name: "Eric Fetcho", lastSignInAt: at(today, 8), lastActiveAt: at(today, 9) },
    { email: JORDAN, name: "Jordan Hale", lastSignInAt: at(addDays(today, -1), 11), lastActiveAt: at(addDays(today, -1), 16) },
    { email: PRIYA, name: "Priya Shah", lastSignInAt: at(addDays(today, -3), 10), lastActiveAt: at(addDays(today, -1), 14) },
  ];

  const giveBirthday = (id: string, key: string, year?: number) => {
    const contact = contacts.find((item) => item.id === id);
    if (contact) contact.birthday = birthdayFromDate(key, year);
  };
  giveBirthday("ct-lena", today);
  giveBirthday("ct-marcus", addDays(today, 3), 1978);
  giveBirthday("ct-june", addDays(today, 6));
  giveBirthday("ct-helen", addDays(today, 40), 1991);
  giveBirthday("ct-sam", addDays(today, -1), 1986);

  return { version: 1, companies, contacts, deals, team, audit, presence };
}

function deal(input: {
  id: string;
  today: string;
  eventName: string;
  companyId: string;
  contactId: string;
  ownerEmail: string;
  stage: Deal["stage"];
  eventStart: string;
  eventEnd?: string;
  venue: string;
  guestCount: number;
  value: number;
  repeatClient: boolean;
  lassoUrl: string;
  source: Deal["source"];
  followUpDate?: string;
  followUpNote?: string;
  followUpAssigneeEmail?: string;
  lostReason?: Deal["lostReason"];
  lostNote?: string;
  wonAt?: string;
  activities: Activity[];
}): Deal {
  const activities = [...input.activities].sort((a, b) => a.at.localeCompare(b.at));
  const last = activities[activities.length - 1];
  const createdAt = activities[0]?.at ?? at(input.today);
  return {
    id: input.id,
    eventName: input.eventName,
    companyId: input.companyId,
    contactId: input.contactId,
    ownerEmail: input.ownerEmail,
    stage: input.stage,
    eventStart: input.eventStart,
    eventEnd: input.eventEnd,
    venue: input.venue,
    guestCount: input.guestCount,
    value: input.value,
    repeatClient: input.repeatClient,
    lassoUrl: input.lassoUrl,
    source: input.source,
    lostReason: input.lostReason,
    lostNote: input.lostNote,
    followUpDate: input.followUpDate,
    followUpNote: input.followUpNote,
    followUpAssigneeEmail: input.followUpAssigneeEmail,
    createdAt,
    updatedAt: last?.at ?? createdAt,
    lastActivityAt: last?.at ?? createdAt,
    wonAt: input.wonAt,
    activities,
  };
}

function closedDeal(
  today: string,
  input: {
    id: string;
    eventName: string;
    companyId: string;
    contactId: string;
    ownerEmail: string;
    stage: "Won" | "Lost";
    when: string;
    cycleDays: number;
    value: number;
    guestCount: number;
    venue: string;
    source: Deal["source"];
    repeatClient?: boolean;
    lassoUrl?: string;
    lostReason?: Deal["lostReason"];
    lostNote?: string;
  },
): Deal {
  const opened = addDays(input.when, -input.cycleDays);
  return deal({
    id: input.id,
    today,
    eventName: input.eventName,
    companyId: input.companyId,
    contactId: input.contactId,
    ownerEmail: input.ownerEmail,
    stage: input.stage,
    eventStart: input.when,
    venue: input.venue,
    guestCount: input.guestCount,
    value: input.value,
    repeatClient: Boolean(input.repeatClient),
    lassoUrl: input.lassoUrl ?? "",
    source: input.source,
    lostReason: input.lostReason,
    lostNote: input.lostNote,
    wonAt: input.stage === "Won" ? input.when : undefined,
    followUpAssigneeEmail: input.ownerEmail,
    activities: [
      act(`${input.id}-open`, opened, "system", "Lead created.", input.ownerEmail),
      act(
        `${input.id}-close`,
        input.when,
        "stage",
        input.stage === "Won" ? "Marked won." : `Marked lost. Reason: ${input.lostReason}.`,
        input.ownerEmail,
        16,
      ),
    ],
  });
}
