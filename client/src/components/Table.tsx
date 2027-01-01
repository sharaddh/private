import { useTranslate } from '../context/TranslateContext';
import './table.css';
import React, { useState, useMemo } from 'react';
import { Search, ChevronDown, ChevronUp, ChevronLeft, ChevronRight } from 'lucide-react';

interface Column {
  key: string;
  label: string;
  render?: (value: any, row: any) => React.ReactNode;
  sortable?: boolean;
  textValue?: (row: any) => string;
  numeric?: boolean;
}

interface TableProps {
  columns: Column[];
  data: any[];
  actions?: (row: any) => React.ReactNode;
  searchable?: boolean;
  searchPlaceholder?: string;
  pageSize?: number;
  onRowClick?: (row: any) => void;
}

export default function Table({
  columns,
  data,
  actions,
  searchable = true,
  searchPlaceholder = 'Search...',
  pageSize = 10,
  onRowClick,
}: TableProps) {
  const { uiT } = useTranslate();
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<string>('');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [requestedPage, setPage] = useState(0);

  const filtered = useMemo(() => {
    if (!search.trim()) return data;
    const q = search.trim().toLowerCase();
    return data.filter((row) =>
      columns.some((col) => {
        const val = row[col.key];
        return (
          (val != null && typeof val !== 'object' && String(val).toLowerCase().includes(q)) ||
          col.textValue?.(row).toLowerCase().includes(q)
        );
      })
    );
  }, [data, search, columns]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    const text = columns.find((c) => c.key === sortKey)?.textValue;
    return [...filtered].sort((a, b) => {
      const av = text?.(a) ?? a[sortKey] ?? '';
      const bv = text?.(b) ?? b[sortKey] ?? '';
      const cmp = typeof av === 'number' ? av - Number(bv) : String(av).localeCompare(String(bv));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [filtered, sortKey, sortDir, columns]);

  const totalPages = Math.ceil(sorted.length / pageSize);
  const page = Math.min(requestedPage, Math.max(0, totalPages - 1));
  const paged = sorted.slice(page * pageSize, (page + 1) * pageSize);

  const handleSort = (key: string) => {
    setPage(0);
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  return (
    <div className="data-table space-y-3">
      <div className="flex gap-2 items-center">
        {searchable && (
          <div className="relative flex-1 min-w-0">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-th-secondary"
            />
            <input
              type="search"
              aria-label={searchPlaceholder}
              placeholder={searchPlaceholder}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              className="w-full pl-10 pr-3 h-11 rounded-lg border border-th-border bg-th-surface text-th-text placeholder-th-muted text-sm focus:border-[#1ed760]"
            />
          </div>
        )}
        <select
          className="table-sort max-w-[40%] h-11 border border-th-border bg-th-surface rounded-lg text-sm text-th-text px-2"
          aria-label={uiT('Sort by', 'क्रम चुनें')}
          value={sortKey ? sortKey + '-' + sortDir : ''}
          onChange={(e) => {
            const key = e.target.value;
            setSortKey(key.slice(0, key.lastIndexOf('-')));
            setSortDir(key.endsWith('-desc') ? 'desc' : 'asc');
            setPage(0);
          }}
        >
          <option value="">{uiT('Sort by', 'क्रम चुनें')}</option>
          {columns
            .filter((c) => c.sortable !== false)
            .map((c) => (
              <optgroup label={c.label} key={c.key}>
                <option value={c.key + '-asc'}>{c.label} ↑</option>
                <option value={c.key + '-desc'}>{c.label} ↓</option>
              </optgroup>
            ))}
        </select>
      </div>
      <table className="w-full text-sm text-th-text">
        <thead>
          <tr className="text-xs text-th-secondary">
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                aria-sort={
                  sortKey === col.key ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined
                }
                className={col.numeric ? 'text-right' : 'text-left'}
              >
                {col.sortable === false ? (
                  col.label
                ) : (
                  <button
                    onClick={() => handleSort(col.key)}
                    className="inline-flex gap-1 items-center font-semibold hover:text-th-text"
                  >
                    {col.label}
                    {sortKey === col.key &&
                      (sortDir === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />)}
                  </button>
                )}
              </th>
            ))}
            {actions && (
              <th scope="col" className="text-right font-semibold">
                {uiT('Actions', 'कार्रवाई')}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {paged.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length + (actions ? 1 : 0)}
                className="text-center text-th-secondary"
              >
                <div className="flex flex-col items-center gap-2 py-8">
                  <Search size={24} />
                  {search.trim()
                    ? uiT('No matching records', 'कोई मिलान नहीं')
                    : uiT('No records for these dates', 'इन तारीखों का कोई रिकॉर्ड नहीं')}
                </div>
              </td>
            </tr>
          ) : (
            paged.map((row, idx) => (
              <tr
                key={row._id || idx}
                onClick={() => onRowClick?.(row)}
                className={onRowClick ? 'cursor-pointer' : ''}
              >
                {columns.map((col) => (
                  <td key={col.key} className={col.numeric ? 'tabular-nums text-right' : ''}>
                    <span className="cell-label text-xs text-th-secondary">{col.label}</span>
                    <div>{col.render ? col.render(row[col.key], row) : (row[col.key] ?? '—')}</div>
                  </td>
                ))}
                {actions && <td className="table-actions">{actions(row)}</td>}
              </tr>
            ))
          )}
        </tbody>
      </table>

      {totalPages > 1 && (
        <div className="flex flex-wrap gap-2 items-center justify-between">
          <p className="text-sm text-th-secondary">
            {uiT('Showing', 'दिखा रहे हैं')} {page * pageSize + 1}–
            {Math.min((page + 1) * pageSize, sorted.length)} {uiT('of', 'कुल')} {sorted.length}
          </p>
          <div className="flex items-center gap-1">
            <button
              aria-label="Previous page"
              onClick={() => setPage(page - 1)}
              disabled={page === 0}
              className="p-2 rounded-md hover:bg-th-elevated disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-th-text"
            >
              <ChevronLeft size={16} />
            </button>
            {Array.from({ length: Math.min(totalPages, 5) }, (_, i) => {
              const start = Math.max(0, Math.min(page - 2, totalPages - 5));
              const pg = start + i;
              return (
                <button
                  key={pg}
                  aria-current={pg === page ? 'page' : undefined}
                  onClick={() => setPage(pg)}
                  className={`w-8 h-8 rounded-md text-sm font-medium transition-colors ${
                    pg === page
                      ? 'bg-[#1ed760] text-black'
                      : 'hover:bg-th-elevated text-th-secondary'
                  }`}
                >
                  {pg + 1}
                </button>
              );
            })}
            <button
              aria-label="Next page"
              onClick={() => setPage(page + 1)}
              disabled={page >= totalPages - 1}
              className="p-2 rounded-md hover:bg-th-elevated disabled:opacity-30 disabled:cursor-not-allowed transition-colors text-th-text"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
