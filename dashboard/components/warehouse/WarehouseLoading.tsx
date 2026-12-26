export default function WarehouseLoading({
  title,
  variant,
}: {
  title: string;
  variant: "jobs" | "job" | "sheet" | "bulk";
}) {
  return (
    <div className="wh-shell" aria-busy="true">
      <p className="wh-sr">Loading {title}</p>
      <header className="wh-top">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/logo" alt="" />
        <div className="wh-title">
          <p className="eyebrow">Event Technology</p>
          <h1>{title}</h1>
        </div>
        <span className="wh-menu" aria-hidden="true">Menu</span>
      </header>
      {variant === "jobs" ? <JobsSkeleton /> : null}
      {variant === "job" ? <JobSkeleton /> : null}
      {variant === "sheet" ? <SheetSkeleton /> : null}
      {variant === "bulk" ? <BulkSkeleton /> : null}
    </div>
  );
}

function JobsSkeleton() {
  return (
    <>
      <div className="wh-tabs" aria-hidden="true">
        <span aria-current="page">Pulls</span>
        <span>Returns</span>
      </div>
      <div className="wh-tools" aria-hidden="true">
        <div className="wh-scope">
          <span aria-current="page">Confirmed</span>
          <span>All</span>
        </div>
        <span className="wh-refresh">Refresh</span>
      </div>
      <section className="wh-group" aria-hidden="true">
        <h2>Today</h2>
        {[0, 1, 2].map((item) => (
          <div className="wh-card" key={item}>
            <span className="wh-skel short" />
            <span className="wh-skel wide" />
            <span className="wh-skel mid" />
            <span className="wh-skel short" />
          </div>
        ))}
      </section>
    </>
  );
}

function JobSkeleton() {
  return (
    <>
      <p className="wh-lead" aria-hidden="true">Jobs · Pulls</p>
      <section className="wh-asset" aria-hidden="true">
        <span className="wh-skel short" />
        <span className="wh-skel wide" />
        <span className="wh-skel mid" />
        <span className="wh-skel mid" />
      </section>
      <div className="wh-lines" aria-hidden="true">
        <LineBlock />
      </div>
    </>
  );
}

function SheetSkeleton() {
  return (
    <>
      <p className="wh-lead" aria-hidden="true">Jobs · Pull sheet</p>
      <div className="wh-field" aria-hidden="true">
        <span className="wh-skel short" />
        <div className="wh-skel-input" />
      </div>
      <div className="wh-lines" aria-hidden="true">
        <LineBlock />
      </div>
    </>
  );
}

function BulkSkeleton() {
  return (
    <>
      <p className="wh-lead" aria-hidden="true">Jobs</p>
      <div className="wh-picker" aria-hidden="true">
        <span className="wh-task"><strong>RFID conversion</strong></span>
        <span className="wh-task"><strong>Identification scan</strong></span>
        <span className="wh-task"><strong>Item lookup</strong></span>
      </div>
      <div className="wh-queue-list" aria-hidden="true">
        {[0, 1, 2].map((item) => (
          <div className="wh-queue-row" key={item}>
            <span className="wh-skel wide" />
          </div>
        ))}
      </div>
    </>
  );
}

function LineBlock() {
  return (
    <section>
      <h2><span className="wh-skel mid" /></h2>
      {[0, 1, 2, 3].map((item) => (
        <div className="wh-line" key={item}>
          <span className="wh-skel wide" />
          <span className="wh-skel short" />
        </div>
      ))}
    </section>
  );
}
