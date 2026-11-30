"use client";

import { nextSort, type SortDir, type SortState } from "../../lib/crm/sort";

export type SortColumn<K extends string> = {
  key: K;
  label: string;
  firstDir?: SortDir;
};

function mark(dir: SortDir | "none"): string {
  if (dir === "asc") return "↑";
  if (dir === "desc") return "↓";
  return "↕";
}

function sortLabel(label: string, active: boolean, dir: SortDir | "none", next: SortDir): string {
  const going = next === "asc" ? "ascending" : "descending";
  if (!active || dir === "none") return `Sort by ${label}, ${going}`;
  const current = dir === "asc" ? "ascending" : "descending";
  return `${label}, sorted ${current}. Sort ${going}`;
}

export function SortableTh<K extends string>({
  label,
  column,
  sort,
  onSort,
  firstDir = "asc",
}: {
  label: string;
  column: K;
  sort: SortState<K> | null;
  onSort: (next: SortState<K>) => void;
  firstDir?: SortDir;
}) {
  const active = sort?.key === column;
  const dir: SortDir | "none" = active ? sort.dir : "none";
  const next = nextSort(sort, column, firstDir);
  return (
    <th scope="col" aria-sort={dir === "none" ? "none" : dir === "asc" ? "ascending" : "descending"}>
      <button type="button" className="sort-btn" onClick={() => onSort(next)} aria-label={sortLabel(label, active, dir, next.dir)}>
        {label}
        <span className="sort-mark" data-dir={dir} aria-hidden="true">{mark(dir)}</span>
      </button>
    </th>
  );
}

export function MobileSort<K extends string>({
  label,
  columns,
  sort,
  onSort,
}: {
  label: string;
  columns: readonly SortColumn<K>[];
  sort: SortState<K> | null;
  onSort: (next: SortState<K>) => void;
}) {
  return (
    <div className="mobile-sort" role="group" aria-label={label}>
      {columns.map((column) => {
        const active = sort?.key === column.key;
        const firstDir = column.firstDir ?? "asc";
        const dir: SortDir | "none" = active ? sort.dir : "none";
        const next = nextSort(sort, column.key, firstDir);
        return (
          <button
            key={column.key}
            type="button"
            className="pill"
            aria-pressed={active}
            onClick={() => onSort(next)}
            aria-label={sortLabel(column.label, active, dir, next.dir)}
          >
            {column.label}
            <span className="sort-mark" data-dir={dir} aria-hidden="true">{mark(dir)}</span>
          </button>
        );
      })}
    </div>
  );
}
