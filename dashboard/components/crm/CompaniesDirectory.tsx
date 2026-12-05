"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import ContactForm from "./ContactForm";
import { MobileSort, SortableTh, type SortColumn } from "./SortHeader";
import { compareBlankLast, compareNumber, compareText, type SortState } from "../../lib/crm/sort";

export type CompanyListRow = {
  id: string;
  name: string;
  city: string;
  openCount: number;
  wonCount: number;
  openValue: number;
  totalValue: number;
  openLabel: string;
  totalLabel: string;
  salesManagerEmail: string;
  salesManagerName: string;
  salesManagerAlso: string[];
};

export type ContactListRow = {
  id: string;
  name: string;
  title: string;
  email: string;
  phoneLabel: string;
  phoneHref: string;
  companyId: string;
  companyName: string;
  birthdayLabel: string;
  birthdaySort: string;
  openCount: number;
  totalValue: number;
  totalLabel: string;
};

type Person = { email: string; name: string };

const COMPANY_COLUMNS = [
  { key: "name", label: "Company" },
  { key: "manager", label: "Sales manager" },
  { key: "open", label: "Open", firstDir: "desc" },
  { key: "won", label: "Won", firstDir: "desc" },
  { key: "openValue", label: "Open value", firstDir: "desc" },
  { key: "totalValue", label: "Total value", firstDir: "desc" },
] as const satisfies readonly SortColumn<string>[];

const CONTACT_COLUMNS = [
  { key: "name", label: "Name" },
  { key: "company", label: "Company" },
  { key: "phone", label: "Phone" },
  { key: "birthday", label: "Birthday" },
  { key: "open", label: "Open deals", firstDir: "desc" },
  { key: "totalValue", label: "Total value", firstDir: "desc" },
] as const satisfies readonly SortColumn<string>[];

type CompanySortKey = (typeof COMPANY_COLUMNS)[number]["key"];
type ContactSortKey = (typeof CONTACT_COLUMNS)[number]["key"];

const UNASSIGNED = "__unassigned__";

export default function CompaniesDirectory({
  companies,
  contacts,
  team,
  totalLabel,
}: {
  companies: CompanyListRow[];
  contacts: ContactListRow[];
  team: Person[];
  totalLabel: string;
}) {
  const [manager, setManager] = useState("");
  const [companySort, setCompanySort] = useState<SortState<CompanySortKey>>({ key: "name", dir: "asc" });
  const [contactSort, setContactSort] = useState<SortState<ContactSortKey>>({ key: "name", dir: "asc" });

  const managers = useMemo(() => {
    const byEmail = new Map(team.map((person) => [person.email, person.name]));
    for (const row of companies) {
      if (row.salesManagerEmail && !byEmail.has(row.salesManagerEmail)) byEmail.set(row.salesManagerEmail, row.salesManagerName);
    }
    return [...byEmail.entries()]
      .map(([email, name]) => ({ email, name }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  }, [companies, team]);
  const showUnassigned = companies.some((row) => row.salesManagerEmail === "");

  const companyRows = useMemo(() => {
    const filtered = companies.filter((row) => {
      if (!manager) return true;
      if (manager === UNASSIGNED) return row.salesManagerEmail === "";
      return row.salesManagerEmail === manager;
    });
    return orderBy(filtered, (row, other) => compareCompany(row, other, companySort));
  }, [companies, manager, companySort]);

  const contactRows = useMemo(
    () => orderBy(contacts, (row, other) => compareContact(row, other, contactSort)),
    [contacts, contactSort],
  );

  return (
    <div className="directory">
      <section className="card">
        <header>
          <h2>Companies</h2>
          <p>Venues and clients, who owns the account, and the deals and value tied to each one.</p>
        </header>
        <div className="crm-tools">
          <div className="filters">
            <div className="filter-group" role="group" aria-label="Sales manager">
              <span className="label">Sales manager</span>
              <button type="button" className="pill" aria-pressed={manager === ""} onClick={() => setManager("")}>All</button>
              {managers.map((person) => (
                <button
                  key={person.email}
                  type="button"
                  className="pill"
                  aria-pressed={manager === person.email}
                  onClick={() => setManager(manager === person.email ? "" : person.email)}
                >
                  {person.name}
                </button>
              ))}
              {showUnassigned ? (
                <button type="button" className="pill" aria-pressed={manager === UNASSIGNED} onClick={() => setManager(manager === UNASSIGNED ? "" : UNASSIGNED)}>
                  Unassigned
                </button>
              ) : null}
            </div>
          </div>
        </div>
        <p className="quiet">{companyRows.length} compan{companyRows.length === 1 ? "y" : "ies"}</p>
        <MobileSort label="Sort companies" columns={COMPANY_COLUMNS} sort={companySort} onSort={setCompanySort} />
        <div className="table-wrap">
          <table className="crm-table">
            <thead>
              <tr>
                {COMPANY_COLUMNS.map((column) => (
                  <SortableTh
                    key={column.key}
                    label={column.label}
                    column={column.key}
                    sort={companySort}
                    onSort={setCompanySort}
                    firstDir={"firstDir" in column ? column.firstDir : "asc"}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {companyRows.map((row) => (
                <tr key={row.id}>
                  <td data-label="Company">
                    <Link href={`/crm/companies/${row.id}`}>{row.name}</Link>
                    <p className="quiet">{row.city}</p>
                  </td>
                  <td data-label="Sales manager">
                    <span className={row.salesManagerEmail ? undefined : "quiet"}>{row.salesManagerName}</span>
                    {row.salesManagerAlso.length > 0 ? <p className="quiet">Also {row.salesManagerAlso.join(", ")}</p> : null}
                  </td>
                  <td data-label="Open">{row.openCount}</td>
                  <td data-label="Won">{row.wonCount}</td>
                  <td data-label="Open value">{row.openLabel}</td>
                  <td data-label="Total value">{row.totalLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {companyRows.length === 0 ? <p className="empty">No companies for that sales manager.</p> : null}
      </section>
      <section className="card">
        <header>
          <h2>Contacts</h2>
          <p>People on those accounts, and the work attached to them.</p>
        </header>
        <details className="contact-create">
          <summary>Add a contact</summary>
          <ContactForm heading="" companies={companies.map((row) => ({ id: row.id, name: row.name }))} />
        </details>
        <MobileSort label="Sort contacts" columns={CONTACT_COLUMNS} sort={contactSort} onSort={setContactSort} />
        <div className="table-wrap">
          <table className="crm-table">
            <thead>
              <tr>
                {CONTACT_COLUMNS.map((column) => (
                  <SortableTh
                    key={column.key}
                    label={column.label}
                    column={column.key}
                    sort={contactSort}
                    onSort={setContactSort}
                    firstDir={"firstDir" in column ? column.firstDir : "asc"}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {contactRows.map((row) => (
                <tr key={row.id}>
                  <td data-label="Name">
                    <Link href={`/crm/contacts/${row.id}`}>{row.name}</Link>
                    {row.title ? <p className="quiet">{row.title}</p> : null}
                    {row.email ? <p className="quiet"><a href={`mailto:${row.email}`}>{row.email}</a></p> : null}
                  </td>
                  <td data-label="Company"><Link href={`/crm/companies/${row.companyId}`}>{row.companyName}</Link></td>
                  <td data-label="Phone">{row.phoneHref ? <a href={row.phoneHref}>{row.phoneLabel}</a> : "—"}</td>
                  <td data-label="Birthday">{row.birthdayLabel || "—"}</td>
                  <td data-label="Open deals">{row.openCount}</td>
                  <td data-label="Total value">{row.totalLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {contactRows.length === 0 ? <p className="empty">No contacts yet.</p> : null}
      </section>
      <p className="quiet">Combined directory value {totalLabel}.</p>
    </div>
  );
}

function orderBy<T>(rows: T[], compare: (a: T, b: T) => number): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => compare(a.row, b.row) || a.index - b.index)
    .map((item) => item.row);
}

function compareCompany(a: CompanyListRow, b: CompanyListRow, sort: SortState<CompanySortKey>): number {
  switch (sort.key) {
    case "name":
      return compareText(a.name, b.name, sort.dir) || compareText(a.city, b.city, "asc");
    case "manager":
      return compareText(a.salesManagerName, b.salesManagerName, sort.dir) || compareText(a.name, b.name, "asc");
    case "open":
      return compareNumber(a.openCount, b.openCount, sort.dir);
    case "won":
      return compareNumber(a.wonCount, b.wonCount, sort.dir);
    case "openValue":
      return compareNumber(a.openValue, b.openValue, sort.dir);
    case "totalValue":
      return compareNumber(a.totalValue, b.totalValue, sort.dir);
  }
}

function compareContact(a: ContactListRow, b: ContactListRow, sort: SortState<ContactSortKey>): number {
  switch (sort.key) {
    case "name":
      return compareText(a.name, b.name, sort.dir);
    case "company":
      return compareText(a.companyName, b.companyName, sort.dir) || compareText(a.name, b.name, "asc");
    case "phone":
      return compareBlankLast(a.phoneLabel, b.phoneLabel, sort.dir);
    case "birthday":
      return compareBlankLast(a.birthdaySort, b.birthdaySort, sort.dir) || compareText(a.name, b.name, "asc");
    case "open":
      return compareNumber(a.openCount, b.openCount, sort.dir);
    case "totalValue":
      return compareNumber(a.totalValue, b.totalValue, sort.dir);
  }
}
