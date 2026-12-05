"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import BirthdayFields from "./BirthdayFields";
import { crmSend } from "./api";
import { parseBirthdayParts } from "../../lib/crm/birthday";
import type { Contact } from "../../lib/crm/types";

export default function ContactForm({
  contact,
  companies,
  companyId,
  heading,
}: {
  contact?: Contact;
  companies: { id: string; name: string }[];
  companyId?: string;
  heading?: string;
}) {
  const router = useRouter();
  const editing = contact != null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [added, setAdded] = useState<{ id: string; name: string } | null>(null);
  const [formKey, setFormKey] = useState(0);
  const lockedCompany = !editing && companyId ? companyId : "";
  const title = heading === undefined ? (editing ? "Edit contact" : "Add a contact") : heading;
  const editKey = contact
    ? [
        contact.id,
        contact.companyId,
        contact.name,
        contact.email,
        contact.phone ?? "",
        contact.title ?? "",
        contact.birthday?.month ?? "",
        contact.birthday?.day ?? "",
        contact.birthday?.year ?? "",
      ].join("|")
    : String(formKey);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = parseBirthdayParts(form.get("birthdayMonth"), form.get("birthdayDay"), form.get("birthdayYear"));
    if (parsed.issue) {
      setSaved("");
      setAdded(null);
      setError(parsed.issue);
      return;
    }
    const body = {
      companyId: String(form.get("companyId") ?? ""),
      name: String(form.get("name") ?? ""),
      email: String(form.get("email") ?? ""),
      phone: String(form.get("phone") ?? ""),
      title: String(form.get("title") ?? ""),
      birthday: parsed.birthday,
    };
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const data = await crmSend(contact ? `/api/crm/contacts/${contact.id}` : "/api/crm/contacts", contact ? "PATCH" : "POST", body);
      if (editing) {
        setSaved("Saved.");
        setAdded(null);
      } else {
        const created = data.contact as { id?: string; name?: string } | undefined;
        if (created?.id) setAdded({ id: created.id, name: created.name || "Contact" });
        setSaved("");
        setFormKey((value) => value + 1);
      }
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That did not save.");
    } finally {
      setBusy(false);
    }
  }

  if (!editing && companies.length === 0) {
    return <p className="empty">Add a company before adding a contact.</p>;
  }

  return (
    <form key={editKey} className="stack contact-form" onSubmit={(event) => void onSubmit(event)}>
      {title ? <h3>{title}</h3> : null}
      {added ? (
        <p className="quiet" role="status">
          <Link href={`/crm/contacts/${added.id}`}>{added.name}</Link> added.
        </p>
      ) : null}
      {lockedCompany ? (
        <input type="hidden" name="companyId" value={lockedCompany} />
      ) : (
        <label className="field">
          <span>Company</span>
          <select name="companyId" defaultValue={contact?.companyId || companies[0]?.id || ""} required>
            {companies.map((company) => (
              <option key={company.id} value={company.id}>{company.name}</option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        <span>Name</span>
        <input name="name" required defaultValue={contact?.name ?? ""} autoComplete="name" />
      </label>
      <div className="two">
        <label className="field">
          <span>Title</span>
          <input name="title" defaultValue={contact?.title ?? ""} />
        </label>
        <label className="field">
          <span>Email</span>
          <input name="email" type="email" defaultValue={contact?.email ?? ""} autoComplete="email" />
        </label>
      </div>
      <label className="field">
        <span>Phone</span>
        <input name="phone" type="tel" defaultValue={contact?.phone ?? ""} autoComplete="tel" />
      </label>
      <BirthdayFields birthday={contact?.birthday} />
      {error ? <p className="error" role="alert">{error}</p> : null}
      {saved ? <p className="quiet" role="status">{saved}</p> : null}
      <button className="primary solid" type="submit" disabled={busy}>
        {busy ? "Saving…" : editing ? "Save contact" : "Add contact"}
      </button>
    </form>
  );
}
