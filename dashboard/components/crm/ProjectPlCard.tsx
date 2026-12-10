import { formatMoney, formatEventWhen } from "../../lib/crm/format";
import {
  COSTS_UNTRACKED_WARNING,
  ESTIMATE_TAG,
  NET_AFTER_HOUSE_PENDING_LABEL,
  PAYROLL_PENDING_LABEL,
  PAYROLL_PENDING_NOTE,
  expenseWho,
  formatMarginPct,
  groupExpenses,
  houseAllocation,
  houseOverheadLabel,
  marginIsOverstated,
  sourceLabel,
  type ProjectPlRecord,
} from "../../lib/crm/pl";
import { TIME_ZONE } from "../../lib/time";
import PlStatus from "./PlStatus";

const PAYROLL_STATUS_LABEL = {
  PENDING: "Pending",
  ESTIMATED: "Estimated",
  FINAL: "Final",
} as const;

function formatPlUpdated(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function Money({ value }: { value: number }) {
  return <span className={value < 0 ? "neg" : undefined}>{formatMoney(value)}</span>;
}

export default function ProjectPlCard({
  state,
}: {
  state: { status: "empty" } | { status: "error" } | { status: "ready"; record: ProjectPlRecord };
}) {
  return (
    <section className="card" aria-label="Project P&L">
      <header>
        <h2>Project P&L</h2>
        {state.status === "ready" ? (
          <p>
            <PlStatus status={state.record.status} />{" "}
            <span className="quiet">Updated {formatPlUpdated(state.record.updatedAt)}</span>
          </p>
        ) : (
          <p className="quiet">Direct costs, margin, in-house payroll, and house overhead for this Lasso event.</p>
        )}
      </header>
      {state.status === "empty" ? <p>No P&L data yet</p> : null}
      {state.status === "error" ? <p>P&L data could not be read.</p> : null}
      {state.status === "ready" ? <RecordBody record={state.record} /> : null}
    </section>
  );
}

function RecordBody({ record }: { record: ProjectPlRecord }) {
  const groups = groupExpenses(record.expenses);
  const overstated = marginIsOverstated(record.costCoverage);
  const payrollPending = record.inHousePayroll.amount == null;
  const house = houseAllocation({
    contracted: record.revenue.contracted,
    grossProfit: record.totals.grossProfit,
    inHousePayroll: record.inHousePayroll.amount,
  });
  const quotes = record.quoteNumbers.join(", ");
  const invoices = record.qboInvoiceNumbers.join(", ");

  return (
    <>
      <p className="quiet">
        {record.lassoCode}
        {record.client ? ` · ${record.client}` : ""}
        {` · ${formatEventWhen(record.startDate, record.endDate)}`}
      </p>
      {quotes || invoices ? (
        <p className="quiet">
          {quotes ? `Quotes ${quotes}` : ""}
          {quotes && invoices ? " · " : ""}
          {invoices ? `Invoices ${invoices}` : ""}
        </p>
      ) : null}
      {overstated ? (
        <p className="warn" role="status">
          <strong>{COSTS_UNTRACKED_WARNING}</strong> These figures are not a final profit number.
        </p>
      ) : null}
      <dl className="pl-metrics">
        <dt>Contracted</dt>
        <dd><Money value={record.revenue.contracted} /></dd>
        <dt>Invoiced</dt>
        <dd><Money value={record.revenue.invoiced} /></dd>
        <dt>Collected</dt>
        <dd><Money value={record.revenue.collected} /></dd>
      </dl>
      <p className="quiet">Revenue is before tax.</p>
      <div className="pl-groups">
        {groups.map((group) => (
          <details key={group.category} className="pl-category">
            <summary>
              <span>{group.label}</span>
              <Money value={group.total} />
            </summary>
            <ul className="pl-lines">
              {group.lines.map((line, index) => (
                <li key={`${line.date}-${line.ref}-${index}`}>
                  <span>
                    {formatEventWhen(line.date)}
                    {" · "}
                    {expenseWho(line)}
                    {" · "}
                    {sourceLabel(line.source)}
                    {line.estimated ? <span className="pl-est" title="Estimated">{ESTIMATE_TAG}</span> : null}
                  </span>
                  <Money value={line.amount} />
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
      <dl className="pl-metrics pl-totals">
        <dt>Direct costs</dt>
        <dd><Money value={record.totals.directCosts} /></dd>
        <dt>Gross profit</dt>
        <dd><Money value={record.totals.grossProfit} /></dd>
        <dt>Margin</dt>
        <dd>{formatMarginPct(record.totals.marginPct)}{overstated ? <span className="quiet"> Overstated</span> : null}</dd>
        <dt>In-house payroll</dt>
        <dd>
          {payrollPending ? PAYROLL_PENDING_LABEL : <Money value={record.inHousePayroll.amount ?? 0} />}
          {payrollPending ? null : <span className="quiet"> {PAYROLL_STATUS_LABEL[record.inHousePayroll.status]}</span>}
        </dd>
        <dt>Net after payroll</dt>
        <dd>{record.totals.netAfterPayroll == null ? "Pending" : <Money value={record.totals.netAfterPayroll} />}</dd>
        <dt>{houseOverheadLabel()}</dt>
        <dd><Money value={house.houseOverhead} /></dd>
        <dt>
          Net after house
          {house.beforePayroll ? <span className="quiet"> {NET_AFTER_HOUSE_PENDING_LABEL}</span> : null}
        </dt>
        <dd>
          <Money value={house.netAfterHouse} />
          <span className="quiet"> {formatMarginPct(house.pctOfRevenue)} of revenue</span>
        </dd>
      </dl>
      {payrollPending ? <p className="note">{PAYROLL_PENDING_NOTE}</p> : null}
      {record.notes.length > 0 ? (
        <ul className="pl-notes">
          {record.notes.map((note, index) => (
            <li key={`${index}-${note}`}>{note}</li>
          ))}
        </ul>
      ) : null}
      {record.sourceNote ? <p className="quiet pl-note">{record.sourceNote}</p> : null}
    </>
  );
}
