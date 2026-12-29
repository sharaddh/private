import { useState, useEffect, useCallback, useMemo, Fragment } from 'react';
import api from '../api';
import {
  Users as UsersIcon,
  ChevronDown,
  ChevronRight,
  Clock,
  PackageMinus,
  CheckCircle2,
  Boxes,
  Wallet,
  Coins,
} from 'lucide-react';
import EmptyState from '../components/EmptyState';
import StatCard from '../components/StatCard';
import {
  formatDate,
  formatCurrency,
  fmtPairs,
  formatLensPower,
  lensTypeLabel,
  powerChipClass,
} from '../utils/helpers';

interface WarehouseUser {
  id: string;
  username: string;
  name: string;
  mobile: string;
  role: string;
  createdAt: string;
}

interface WithdrawalItem {
  coating: string;
  lensType: string;
  powerKey: string;
  quantity: number;
  price?: number;
  fogMark?: string;
}

interface WithdrawalRecord {
  _id: string;
  user: string;
  username: string;
  items: WithdrawalItem[];
  totalQuantity: number;
  totalPrice?: number;
  paid?: boolean;
  withdrawnAt: string;
}

function OwnerAvatar({ name }: { name: string }) {
  return (
    <div className="w-10 h-10 rounded-full bg-primary-500/15 flex items-center justify-center shrink-0">
      <span className="text-body-bold text-primary-500">
        {(name || '?').charAt(0).toUpperCase()}
      </span>
    </div>
  );
}

function WithdrawalDetail({ rec }: { rec: WithdrawalRecord }) {
  return (
    <div className="bg-th-elevated/50 rounded-lg p-3 border border-th-border">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
        <div className="flex items-center gap-1.5">
          <Clock size={14} className="text-th-muted shrink-0" />
          <span className="text-small text-th-muted">
            {formatDate(rec.withdrawnAt)}
            {' · '}
            {new Date(rec.withdrawnAt).toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
        </div>
        <span className="text-small font-bold text-th-secondary">
          {fmtPairs(rec.totalQuantity)}
        </span>
      </div>
      <div className="flex flex-wrap gap-1">
        {rec.items.map((it, idx) => (
          <span
            key={idx}
            className={`px-2 py-0.5 rounded text-small font-medium ${powerChipClass(it.powerKey)}`}
          >
            {it.coating} · {lensTypeLabel(it.lensType)} · {formatLensPower(it.powerKey)} x
            {fmtPairs(it.quantity)}
            {it.fogMark ? ` · ${it.fogMark}` : ''}
          </span>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2 flex-wrap mt-2 pt-2 border-t border-th-border">
        <span className="text-body-bold text-th-text">{formatCurrency(rec.totalPrice ?? 0)}</span>
        {rec.paid ? (
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-pill bg-emerald-500/15 text-emerald-500 text-small-bold">
            <CheckCircle2 size={14} /> Paid
          </span>
        ) : (
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-pill bg-amber-500/15 text-amber-500 text-small-bold">
            <Clock size={14} /> Due {formatCurrency(rec.totalPrice ?? 0)}
          </span>
        )}
      </div>
    </div>
  );
}

export default function Users() {
  const [users, setUsers] = useState<WarehouseUser[]>([]);
  const [loading, setLoading] = useState(true);

  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [expandedUser, setExpandedUser] = useState<string | null>(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    const res = await api.get<WarehouseUser[]>('/api/auth/warehouse-users');
    if (res.success && Array.isArray(res.data)) setUsers(res.data);
    setLoading(false);
  }, []);

  const fetchWithdrawals = useCallback(async () => {
    const res = await api.get<WithdrawalRecord[]>('/api/cart/withdrawals/all');
    if (res.success && Array.isArray(res.data)) setWithdrawals(res.data);
  }, []);

  useEffect(() => {
    fetchUsers();
    fetchWithdrawals();
  }, [fetchUsers, fetchWithdrawals]);

  const filteredWithdrawals = useMemo(() => {
    const from = dateFrom ? new Date(dateFrom + 'T00:00:00').getTime() : null;
    const to = dateTo ? new Date(dateTo + 'T23:59:59.999').getTime() : null;
    if (!from && !to) return withdrawals;
    return withdrawals.filter((w) => {
      const t = new Date(w.withdrawnAt).getTime();
      if (from !== null && t < from) return false;
      if (to !== null && t > to) return false;
      return true;
    });
  }, [withdrawals, dateFrom, dateTo]);

  const withdrawalsByUser = useMemo(() => {
    const map = new Map<string, WithdrawalRecord[]>();
    for (const w of filteredWithdrawals) {
      const existing = map.get(w.user);
      if (existing) existing.push(w);
      else map.set(w.user, [w]);
    }
    return map;
  }, [filteredWithdrawals]);

  const userTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const [userId, recs] of withdrawalsByUser) {
      map.set(
        userId,
        recs.reduce((sum, w) => sum + w.totalQuantity, 0)
      );
    }
    return map;
  }, [withdrawalsByUser]);

  const userAmounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const [userId, recs] of withdrawalsByUser) {
      map.set(
        userId,
        recs.reduce((sum, w) => sum + (w.totalPrice ?? 0), 0)
      );
    }
    return map;
  }, [withdrawalsByUser]);

  const userDueAmounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const [userId, recs] of withdrawalsByUser) {
      map.set(
        userId,
        recs.filter((w) => !w.paid).reduce((sum, w) => sum + (w.totalPrice ?? 0), 0)
      );
    }
    return map;
  }, [withdrawalsByUser]);

  const totalItemsAll = useMemo(
    () => filteredWithdrawals.reduce((sum, w) => sum + w.totalQuantity, 0),
    [filteredWithdrawals]
  );
  const totalAmountAll = useMemo(
    () => filteredWithdrawals.reduce((sum, w) => sum + (w.totalPrice ?? 0), 0),
    [filteredWithdrawals]
  );
  const unpaidTotal = useMemo(
    () =>
      filteredWithdrawals.filter((w) => !w.paid).reduce((sum, w) => sum + (w.totalPrice ?? 0), 0),
    [filteredWithdrawals]
  );

  if (loading) {
    return (
      <div className="space-y-4 pb-20 lg:pb-0">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-th-hover animate-pulse" />
          <div className="space-y-1.5">
            <div className="h-5 w-24 rounded bg-th-hover animate-pulse" />
            <div className="h-3 w-40 rounded bg-th-hover animate-pulse" />
          </div>
        </div>

        {/* Date filter */}
        <div className="card p-3 flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <div className="h-3 w-8 rounded bg-th-hover animate-pulse" />
            <div className="h-10 w-40 rounded-lg bg-th-hover animate-pulse" />
          </div>
          <div className="space-y-1.5">
            <div className="h-3 w-8 rounded bg-th-hover animate-pulse" />
            <div className="h-10 w-40 rounded-lg bg-th-hover animate-pulse" />
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="card p-4 space-y-2.5">
              <div className="w-9 h-9 rounded-lg bg-th-hover animate-pulse" />
              <div className="h-6 w-14 rounded bg-th-hover animate-pulse" />
              <div className="h-3 w-20 rounded bg-th-hover animate-pulse" />
            </div>
          ))}
        </div>

        {/* Desktop: table */}
        <div className="hidden lg:block card overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="border-b border-th-border bg-th-base">
                {['Branch Owner', 'Withdrawals', 'Total Amount', 'Due Amount'].map((h) => (
                  <th
                    key={h}
                    className="text-left text-badge text-th-muted px-4 py-3 uppercase tracking-wider"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="animate-pulse">
              {Array.from({ length: 5 }).map((_, i) => (
                <tr key={i} className="border-b border-th-border">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-th-hover" />
                      <div className="h-4 w-32 rounded bg-th-hover" />
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="h-4 w-24 rounded bg-th-hover" />
                  </td>
                  <td className="px-4 py-3">
                    <div className="h-4 w-20 rounded bg-th-hover" />
                  </td>
                  <td className="px-4 py-3">
                    <div className="h-4 w-16 rounded bg-th-hover" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile: card list */}
        <div className="lg:hidden space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="card p-3 space-y-2.5">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-full bg-th-hover animate-pulse" />
                <div className="flex-1 space-y-1.5 pt-0.5">
                  <div className="h-4 w-32 rounded bg-th-hover animate-pulse" />
                  <div className="h-3 w-20 rounded bg-th-hover animate-pulse" />
                </div>
              </div>
              <div className="border-t border-th-border pt-2 space-y-1.5">
                <div className="h-3 w-40 rounded bg-th-hover animate-pulse" />
                <div className="h-3 w-32 rounded bg-th-hover animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-20 lg:pb-0 animate-page-enter">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-primary-500/15 flex items-center justify-center">
          <UsersIcon size={22} className="text-primary-500" />
        </div>
        <div>
          <h1 className="page-title leading-tight">Users</h1>
          <p className="page-subtitle">
            {users.length} owner(s) &middot; {filteredWithdrawals.length} withdrawal(s)
          </p>
        </div>
      </div>

      {/* Date filter */}
      <div className="card p-3 flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-badge text-th-muted uppercase tracking-wider mb-1.5">
            From
          </label>
          <input
            type="date"
            aria-label="Start date"
            className="input-field"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(e) => setDateFrom(e.target.value)}
          />
        </div>
        <div>
          <label className="block text-badge text-th-muted uppercase tracking-wider mb-1.5">
            To
          </label>
          <input
            type="date"
            aria-label="End date"
            className="input-field"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(e) => setDateTo(e.target.value)}
          />
        </div>
        {(dateFrom || dateTo) && (
          <button
            onClick={() => {
              setDateFrom('');
              setDateTo('');
            }}
            className="px-3.5 py-2 rounded-pill bg-th-elevated text-th-secondary hover:text-negative text-small-bold border border-th-border"
          >
            Clear
          </button>
        )}
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
        <StatCard
          icon={UsersIcon}
          iconColor="text-primary-500"
          iconBg="bg-primary-500/10"
          value={users.length}
          label="Owners"
        />
        <StatCard
          icon={PackageMinus}
          iconColor="text-blue-500"
          iconBg="bg-blue-500/10"
          value={filteredWithdrawals.length}
          label="Withdrawals"
        />
        <StatCard
          icon={Boxes}
          iconColor="text-amber-500"
          iconBg="bg-amber-500/10"
          value={fmtPairs(totalItemsAll)}
          label="Pairs Withdrawn"
        />
        <StatCard
          icon={Coins}
          iconColor="text-primary-500"
          iconBg="bg-primary-500/10"
          value={formatCurrency(totalAmountAll)}
          label="Total Amount"
        />
        <StatCard
          icon={Wallet}
          iconColor="text-negative"
          iconBg="bg-negative/10"
          value={formatCurrency(unpaidTotal)}
          label="Due Total"
        />
      </div>

      {users.length === 0 ? (
        <EmptyState
          icon={UsersIcon}
          title="No owners yet"
          message="Create the first owner to get started"
        />
      ) : (
        <>
          {/* Desktop: table */}
          <div className="hidden lg:block card overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="border-b border-th-border bg-th-base">
                  <th className="text-left text-badge text-th-muted px-4 py-3 uppercase tracking-wider">
                    Branch Owner
                  </th>
                  <th className="text-left text-badge text-th-muted px-4 py-3 uppercase tracking-wider">
                    Withdrawals
                  </th>
                  <th className="text-left text-badge text-th-muted px-4 py-3 uppercase tracking-wider">
                    Total Amount
                  </th>
                  <th className="text-left text-badge text-th-muted px-4 py-3 uppercase tracking-wider">
                    Due Amount
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const userWithdrawals = withdrawalsByUser.get(u.id) || [];
                  const totalItems = userTotals.get(u.id) || 0;
                  const dueAmount = userDueAmounts.get(u.id) || 0;
                  const isExpanded = expandedUser === u.id;

                  return (
                    <Fragment key={u.id}>
                      <tr className="border-b border-th-border hover:bg-th-hover transition-colors">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <OwnerAvatar name={u.name || u.username} />
                            <div className="min-w-0">
                              <span className="text-body-bold text-th-text">
                                {u.name || u.username}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {userWithdrawals.length > 0 ? (
                            <button
                              onClick={() =>
                                setExpandedUser((prev) => (prev === u.id ? null : u.id))
                              }
                              className="flex items-center gap-1.5 text-body text-primary-500 font-medium hover:underline"
                            >
                              {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                              {userWithdrawals.length} withdrawal
                              {userWithdrawals.length !== 1 ? 's' : ''} ({fmtPairs(totalItems)})
                            </button>
                          ) : (
                            <span className="text-body text-th-muted">No withdrawals</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="text-body-bold text-th-text">
                            {formatCurrency(userAmounts.get(u.id) || 0)}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {dueAmount > 0 ? (
                            <span className="flex items-center gap-1.5 text-body-bold text-amber-500">
                              <Clock size={14} /> {formatCurrency(dueAmount)}
                            </span>
                          ) : (
                            <span className="text-body-bold text-emerald-500">Paid</span>
                          )}
                        </td>
                      </tr>

                      {isExpanded && userWithdrawals.length > 0 && (
                        <tr className="bg-th-elevated/50">
                          <td colSpan={3} className="px-4 py-3">
                            <div className="space-y-2">
                              {userWithdrawals.map((rec, idx) => (
                                <div
                                  key={rec._id}
                                  style={{ animationDelay: `${Math.min(idx, 8) * 30}ms` }}
                                  className="animate-fade-up"
                                >
                                  <WithdrawalDetail rec={rec} />
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile: card list */}
          <div className="lg:hidden space-y-2">
            {users.map((u) => {
              const userWithdrawals = withdrawalsByUser.get(u.id) || [];
              const totalItems = userTotals.get(u.id) || 0;
              const dueAmount = userDueAmounts.get(u.id) || 0;
              const isExpanded = expandedUser === u.id;

              return (
                <div key={u.id} className="card p-3">
                  <div className="flex items-start gap-3">
                    <OwnerAvatar name={u.name || u.username} />
                    <div className="min-w-0 flex-1">
                      <span className="text-body-bold font-bold text-th-text">
                        {u.name || u.username}
                      </span>
                    </div>
                  </div>

                  {userWithdrawals.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-th-border space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-small font-bold text-th-text uppercase tracking-wider">
                          Total Amount
                        </span>
                        <span className="text-body-bold text-primary-500">
                          {formatCurrency(userAmounts.get(u.id) || 0)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-small font-bold text-th-text uppercase tracking-wider">
                          Due Amount
                        </span>
                        {dueAmount > 0 ? (
                          <span className="flex items-center gap-1.5 text-body-bold text-amber-500">
                            <Clock size={14} /> {formatCurrency(dueAmount)}
                          </span>
                        ) : (
                          <span className="text-body-bold text-emerald-500">Paid</span>
                        )}
                      </div>
                      <button
                        onClick={() => setExpandedUser((prev) => (prev === u.id ? null : u.id))}
                        className="flex items-center gap-2 w-full"
                      >
                        {isExpanded ? (
                          <ChevronDown size={14} className="text-th-muted" />
                        ) : (
                          <ChevronRight size={14} className="text-th-muted" />
                        )}
                        <PackageMinus size={14} className="text-primary-500" />
                        <span className="text-small font-bold text-th-text uppercase tracking-wider">
                          Withdrawals
                        </span>
                        <span className="text-small text-th-muted font-medium ml-auto">
                          {userWithdrawals.length} ({fmtPairs(totalItems)})
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="mt-2 space-y-2 pl-2">
                          {userWithdrawals.map((rec, idx) => (
                            <div
                              key={rec._id}
                              style={{ animationDelay: `${Math.min(idx, 8) * 30}ms` }}
                              className="animate-fade-up"
                            >
                              <WithdrawalDetail rec={rec} />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
