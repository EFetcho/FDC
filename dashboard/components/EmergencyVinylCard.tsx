import { formatWebsiteTrafficCount, formatWebsiteTrafficUpdated } from "../lib/website-traffic-format";
import type { EmergencyVinylSnapshot } from "../lib/website-traffic";

export default function EmergencyVinylCard({ snapshot }: { snapshot: EmergencyVinylSnapshot }) {
  const { ga4 } = snapshot;
  const maxSessions = Math.max(1, ...ga4.channels.map((row) => row.sessions));

  return (
    <section className="card traffic-card" id="fdcemergency">
      <header className="traffic-head">
        <div>
          <h2>
            FDC Emergency Vinyl Co <span className="traffic-site">(fdcemergency.com)</span>
          </h2>
          <p className="traffic-updated">
            <span className="badge">{snapshot.periodLabel}</span>
            <span>{formatWebsiteTrafficUpdated(snapshot.updatedAt)}</span>
          </p>
        </div>
      </header>

      <div className="traffic-kpis traffic-kpis-5" aria-label="fdcemergency.com totals">
        <Kpi value={ga4.activeUsers} label="Visitors" hint="Active users" />
        <Kpi value={ga4.sessions} label="Sessions" />
        <Kpi value={ga4.clicks} label="Clicks" />
        <Kpi value={ga4.addToCarts} label="Add-to-Carts" />
        <Kpi value={ga4.purchases} label="Purchases" />
      </div>

      <div>
        <h3>Traffic Sources</h3>
        {ga4.channels.length === 0 ? <p className="empty">No channel data in this snapshot.</p> : null}
        <ul className="traffic-sources">
          {ga4.channels.map((row) => (
            <li key={row.channel}>
              <div className="traffic-source-meta">
                <span>{row.channel}</span>
                <b>{formatWebsiteTrafficCount(row.sessions)}</b>
              </div>
              <div className="traffic-bar" aria-hidden="true">
                <span style={{ width: `${Math.max(4, (row.sessions / maxSessions) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Kpi({ value, label, hint }: { value: number; label: string; hint?: string }) {
  return (
    <div className="traffic-kpi">
      <b>{formatWebsiteTrafficCount(value)}</b>
      <span>{label}</span>
      {hint ? <small>{hint}</small> : null}
    </div>
  );
}
