import { json } from "../guard";
import type { CrmDb, Deal } from "./types";
import { presentDeal } from "./view";

export function publish(db: CrmDb, today: string, deal?: Deal) {
  return json({
    deal: deal ? presentDeal(db, deal, today) : undefined,
    companies: db.companies,
    contacts: db.contacts,
    team: db.team,
  });
}
