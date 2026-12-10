export function CountBadges({
  items,
  children,
}: {
  items: { label: string; value: number }[];
  children?: React.ReactNode;
}) {
  return (
    <div className="wh-badge-row">
      <div className="wh-badges" role="status">
        {items.map((item) => (
          <span className="wh-badge" key={item.label}>{item.label} {item.value}</span>
        ))}
      </div>
      {children}
    </div>
  );
}
