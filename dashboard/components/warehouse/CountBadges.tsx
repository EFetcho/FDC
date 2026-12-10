export function CountBadges({ items }: { items: { label: string; value: number; always?: boolean }[] }) {
  const shown = items.filter((item) => item.always || item.value !== 0);
  return (
    <div className="wh-badges" role="status">
      {shown.map((item) => (
        <span className="wh-badge" key={item.label}>{item.label} {item.value}</span>
      ))}
    </div>
  );
}
