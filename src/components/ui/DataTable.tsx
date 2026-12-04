import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export type SortDirection = 'asc' | 'desc';

export interface SortState<K extends string = string> {
  key: K;
  direction: SortDirection;
}

interface SortableHeaderProps<K extends string = string> {
  label: string;
  sortKey: K;
  sort: SortState<K> | null;
  onSort: (key: K) => void;
  align?: 'left' | 'right';
  className?: string;
}

export function toggleSortState<K extends string>(
  current: SortState<K> | null,
  key: K,
  defaultDir: SortDirection = 'asc'
): SortState<K> {
  if (current && current.key === key) {
    return {
      key,
      direction: current.direction === 'asc' ? 'desc' : 'asc',
    };
  }
  return { key, direction: defaultDir };
}

export function SortableHeader<K extends string = string>({
  label,
  sortKey,
  sort,
  onSort,
  align = 'left',
  className = '',
}: SortableHeaderProps<K>) {
  const isActive = sort?.key === sortKey;
  const dir = isActive ? sort?.direction : undefined;

  return (
    <th
      aria-sort={
        isActive ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'
      }
      className={className}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 font-medium transition-colors cursor-pointer select-none ${
          align === 'right' ? 'flex-row-reverse ml-auto' : ''
        } ${
          isActive
            ? 'text-[var(--color-add-graphite)]'
            : 'text-[var(--color-add-text-secondary)] hover:text-[var(--color-add-graphite)]'
        }`}
      >
        <span>{label}</span>
        {isActive ? (
          dir === 'asc' ? (
            <ArrowUp className="w-3 h-3 text-[var(--color-add-red)] shrink-0" aria-hidden="true" />
          ) : (
            <ArrowDown className="w-3 h-3 text-[var(--color-add-red)] shrink-0" aria-hidden="true" />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 text-[#9CA3AF] shrink-0" aria-hidden="true" />
        )}
      </button>
    </th>
  );
}

export interface DataTableColumn<T, K extends string = string> {
  id: string;
  header: string;
  sortKey?: K;
  align?: 'left' | 'right';
  headerClassName?: string;
  cellClassName?: string;
  render: (row: T) => React.ReactNode;
}

interface DataTableProps<T, K extends string = string> {
  rows: T[];
  rowKey: (row: T) => string;
  columns: DataTableColumn<T, K>[];
  sort?: SortState<K> | null;
  onSort?: (key: K) => void;
  onRowClick?: (row: T) => void;
  minWidthClass?: string;
  emptyContent?: React.ReactNode;
}

export function DataTable<T, K extends string = string>({
  rows,
  rowKey,
  columns,
  sort = null,
  onSort,
  onRowClick,
  minWidthClass = 'min-w-[840px]',
  emptyContent,
}: DataTableProps<T, K>) {
  if (rows.length === 0 && emptyContent) {
    return <>{emptyContent}</>;
  }

  return (
    <div className="overflow-x-auto">
      <table className={`w-full ${minWidthClass} text-left border-collapse`}>
        <thead>
          <tr className="border-b border-[var(--color-add-border)] bg-[var(--color-add-canvas)] text-[12px] font-medium text-[var(--color-add-text-secondary)]">
            {columns.map((col) => {
              if (col.sortKey && onSort) {
                return (
                  <SortableHeader
                    key={col.id}
                    label={col.header}
                    sortKey={col.sortKey}
                    sort={sort}
                    onSort={onSort}
                    align={col.align}
                    className={`py-2.5 px-4 whitespace-nowrap ${
                      col.align === 'right' ? 'text-right' : ''
                    } ${col.headerClassName || ''}`}
                  />
                );
              }
              return (
                <th
                  key={col.id}
                  className={`py-2.5 px-4 whitespace-nowrap ${
                    col.align === 'right' ? 'text-right' : ''
                  } ${col.headerClassName || ''}`}
                >
                  {col.header}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--color-add-border)] text-[13px] font-normal text-[var(--color-add-graphite)] tabular-nums">
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={`transition-colors ${
                onRowClick
                  ? 'hover:bg-[var(--color-add-canvas)] cursor-pointer'
                  : 'hover:bg-[var(--color-add-canvas)]/60'
              }`}
            >
              {columns.map((col) => (
                <td
                  key={col.id}
                  className={`py-3 px-4 align-top ${
                    col.align === 'right' ? 'text-right' : ''
                  } ${col.cellClassName || ''}`}
                >
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
