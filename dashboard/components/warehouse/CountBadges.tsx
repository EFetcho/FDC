export function CountBadges({
  items,
  compact = false,
}: {
  items: { label: string; value: number; always?: boolean }[];
  compact?: boolean;
}) {
  const shown = items.filter((item) => item.always || item.value !== 0);
  return (
    <div className={compact ? "wh-badges compact" : "wh-badges"} role="status">
      {shown.map((item) => (
        <span className="wh-badge" key={item.label}>{item.label} {item.value}</span>
      ))}
    </div>
  );
}
