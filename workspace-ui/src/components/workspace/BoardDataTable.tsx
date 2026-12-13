import { useEffect, useState } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type PaginationState,
  type SortingState,
} from '@tanstack/react-table';
import { Pagination } from '@/components/base/pagination/pagination';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import {
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
  type TableSize,
} from '@/components/base/table/table';
import { ChevronSortDown } from '@/components/foundations/icons/chevrons';
import { cx } from '@/utils/cx';
import { formatNumber } from '../../utils/formatters';
import { BoardCountBadge } from './BoardSurface';

interface BoardDataTableProps<TData> {
  ariaLabel: string;
  data: TData[];
  columns: ColumnDef<TData>[];
  getRowId: (row: TData) => string;
  onRowAction?: (row: TData) => void;
  pageSize?: number;
  initialSorting?: SortingState;
  itemLabel?: string;
  displayTotalCount?: number;
  columnClassNames?: Record<string, string>;
  minWidthClassName?: string;
}

function SortChevron({ dir }: { dir: false | 'asc' | 'desc' }) {
  return (
    <ChevronSortDown
      aria-hidden="true"
      className={cx(
        'size-4 shrink-0 transition-transform duration-150',
        dir === 'asc' && 'rotate-180',
        !dir && 'opacity-45',
      )}
    />
  );
}

/**
 * Shared TanStack + BoardUI React Aria Table card body with sortable headers,
 * density toggle (`Normal` / `Compact`), and numbered pagination.
 */
export function BoardDataTable<TData>({
  ariaLabel,
  data,
  columns,
  getRowId,
  onRowAction,
  pageSize = 8,
  initialSorting = [],
  itemLabel = 'records',
  displayTotalCount,
  columnClassNames = {},
  minWidthClassName = 'min-w-[820px]',
}: BoardDataTableProps<TData>) {
  const [sorting, setSorting] = useState<SortingState>(initialSorting);
  const [size, setSize] = useState<TableSize>('md');
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize,
  });

  useEffect(() => {
    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
  }, [data.length]);

  const table = useReactTable({
    data,
    columns,
    getRowId,
    state: { sorting, pagination },
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  const effectiveTotal = displayTotalCount ?? data.length;
  const totalPages = Math.max(1, table.getPageCount());
  const rows = table.getRowModel().rows;
  const headers = table.getHeaderGroups()[0]?.headers ?? [];
  const startItem = effectiveTotal === 0 ? 0 : pagination.pageIndex * pagination.pageSize + 1;
  const endItem = Math.min((pagination.pageIndex + 1) * pagination.pageSize, effectiveTotal);

  const resolvedItemLabel =
    effectiveTotal === 1 && itemLabel.endsWith('s') && !itemLabel.endsWith('ss')
      ? itemLabel.slice(0, -1)
      : itemLabel;

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator-border bg-background-secondary-default/70 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2 text-body-2-medium text-text-secondary tabular-nums">
          <span>
            Showing {formatNumber(startItem)}–{formatNumber(endItem)}
          </span>
          <span className="text-text-tertiary">of</span>
          <BoardCountBadge count={formatNumber(effectiveTotal)} />
          <span className="truncate">{resolvedItemLabel}</span>
        </div>

        <SegmentedControl
          aria-label="Table density"
          selectedKeys={new Set([size])}
          onSelectionChange={(keys) => {
            const next = [...keys][0];
            if (next) setSize(next as TableSize);
          }}
        >
          <SegmentedControlItem id="md">Normal</SegmentedControlItem>
          <SegmentedControlItem id="sm">Compact</SegmentedControlItem>
        </SegmentedControl>
      </div>

      <Table
        aria-label={ariaLabel}
        size={size}
        selectionMode="none"
        className={minWidthClassName}
        onRowAction={(key) => {
          if (!onRowAction) return;
          const match = rows.find((r) => r.id === String(key));
          if (match) onRowAction(match.original);
        }}
      >
        <TableHeader>
          {headers.map((header, idx) => {
            const id = header.column.id;
            const canSort = header.column.getCanSort();
            const label = flexRender(header.column.columnDef.header, header.getContext());

            return (
              <TableColumn
                key={header.id}
                id={header.id}
                isRowHeader={idx === 0}
                className={columnClassNames[id]}
              >
                {canSort ? (
                  <button
                    type="button"
                    onClick={header.column.getToggleSortingHandler()}
                    className="flex cursor-pointer items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                  >
                    <span>{label}</span>
                    <SortChevron dir={header.column.getIsSorted()} />
                  </button>
                ) : (
                  label
                )}
              </TableColumn>
            );
          })}
        </TableHeader>

        <TableBody>
          {rows.map((row) => (
            <TableRow
              key={row.id}
              id={row.id}
              className={
                onRowAction
                  ? 'cursor-pointer [@media(hover:hover)_and_(pointer:fine)]:hover:bg-background-primary-hover/65'
                  : undefined
              }
            >
              {row.getVisibleCells().map((cell) => (
                <TableCell key={cell.id} className={columnClassNames[cell.column.id]}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {totalPages > 1 && (
        <div className="border-t border-separator-border bg-background-secondary-default/40 px-4 py-3">
          <Pagination
            page={pagination.pageIndex + 1}
            totalPages={totalPages}
            onChange={(nextPage) => table.setPageIndex(nextPage - 1)}
          />
        </div>
      )}
    </div>
  );
}
