'use client';

import React, { useMemo, useState, useEffect } from 'react';
import {
  X,
  Landmark,
  Search,
  ArrowDownLeft,
  ArrowUpRight,
  ShoppingCart,
  CreditCard,
  TrendingUp,
  ChevronLeft,
  ChevronRight,
  ArrowRight
} from 'lucide-react';
import { useGang } from '@/lib/GangContext';
import { formatMoney } from '@/lib/firebase';
import { buildWhiteMoneyTracking } from '@/lib/whiteMoneyTracking';

interface WhiteMoneyTrackerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialAdminId?: string;
}

export default function WhiteMoneyTrackerModal({
  isOpen,
  onClose,
  initialAdminId = 'ALL'
}: WhiteMoneyTrackerModalProps) {
  const { transactions, users, admins, isAdmin } = useGang();
  const [selectedAccountId, setSelectedAccountId] = useState<string>(initialAdminId || 'ALL');
  const [search, setSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 12;

  useEffect(() => {
    if (isOpen) {
      setSelectedAccountId(initialAdminId || 'ALL');
      setCurrentPage(1);
    }
  }, [isOpen, initialAdminId]);

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedAccountId, search]);

  const tracking = useMemo(
    () => buildWhiteMoneyTracking(transactions, users, admins),
    [transactions, users, admins]
  );

  if (!isOpen || !isAdmin) return null;

  const selectedSummary =
    selectedAccountId === 'ALL'
      ? null
      : tracking.accounts.find(a => a.adminId === selectedAccountId) || null;

  const activeCurrent = selectedSummary ? selectedSummary.currentBalance : tracking.totalCurrentBalance;
  const activeInflow = selectedSummary ? selectedSummary.totalInflow : tracking.totalInflow;
  const activeOutflow = selectedSummary ? selectedSummary.totalOutflow : tracking.totalOutflow;
  const activeOpening = selectedSummary ? selectedSummary.openingBalance : tracking.totalOpeningBalance;

  const scopedEntries = tracking.entries.filter(entry => {
    if (selectedAccountId !== 'ALL' && entry.adminId !== selectedAccountId) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      entry.operatorName.toLowerCase().includes(q) ||
      entry.adminName.toLowerCase().includes(q) ||
      entry.cleanNote.toLowerCase().includes(q) ||
      entry.categoryLabel.toLowerCase().includes(q) ||
      String(entry.tx.details || '').toLowerCase().includes(q)
    );
  });

  const totalItems = scopedEntries.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * ITEMS_PER_PAGE;
  const displayed = scopedEntries.slice(startIdx, startIdx + ITEMS_PER_PAGE);

  const formatDate = (millis: number) => {
    if (!millis) return '-';
    const d = new Date(millis);
    if (isNaN(d.getTime())) return '-';
    return `${d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })} • ${d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col bg-[#0B0E14] border border-amber-500/30 rounded-3xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#080A0E] border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400">
              <TrendingUp size={20} />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-display font-extrabold text-white tracking-tight">
                Tracking Saldo <span className="text-gold">Uang Putih & Rekening</span>
              </h2>
              <p className="text-[11px] text-gray-400">
                Riwayat mutasi masuk/keluar beserta saldo sebelum dan sesudah pada setiap rekening admin.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
            title="Tutup"
          >
            <X size={18} />
          </button>
        </div>

        {/* Account Selector + Search */}
        <div className="px-5 py-3.5 bg-[#090C11] border-b border-white/10 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedAccountId('ALL')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 border ${
                selectedAccountId === 'ALL'
                  ? 'bg-amber-500 text-black border-amber-400 shadow-glow-gold'
                  : 'bg-[#050608] text-gray-300 border-white/10 hover:border-amber-500/40'
              }`}
            >
              <Landmark size={13} />
              <span>Semua Rekening</span>
              <span className="font-mono-tech text-[11px] opacity-85">
                ({formatMoney(tracking.totalCurrentBalance)})
              </span>
            </button>

            {tracking.accounts.map(acc => (
              <button
                key={acc.adminId}
                type="button"
                onClick={() => setSelectedAccountId(acc.adminId)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border ${
                  selectedAccountId === acc.adminId
                    ? 'bg-amber-500 text-black border-amber-400 shadow-glow-gold'
                    : 'bg-[#050608] text-gray-300 border-white/10 hover:border-amber-500/40'
                }`}
              >
                <CreditCard size={12} />
                <span>{acc.adminName}</span>
                <span className="font-mono-tech text-[11px] opacity-85">
                  ({formatMoney(acc.currentBalance)})
                </span>
              </button>
            ))}
          </div>

          {/* Summary Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-[#05070A] border border-amber-500/25 rounded-xl p-2.5">
              <p className="text-[9.5px] font-bold uppercase tracking-wider text-amber-400/80">Saldo Saat Ini</p>
              <p className="text-sm sm:text-base font-mono-tech font-extrabold text-white mt-0.5">
                {formatMoney(activeCurrent)}
              </p>
            </div>
            <div className="bg-[#05070A] border border-emerald-500/25 rounded-xl p-2.5">
              <p className="text-[9.5px] font-bold uppercase tracking-wider text-emerald-400/80">Total Masuk (+)</p>
              <p className="text-sm sm:text-base font-mono-tech font-extrabold text-emerald-400 mt-0.5">
                +{formatMoney(activeInflow)}
              </p>
            </div>
            <div className="bg-[#05070A] border border-rose-500/25 rounded-xl p-2.5">
              <p className="text-[9.5px] font-bold uppercase tracking-wider text-rose-400/80">Total Keluar (-)</p>
              <p className="text-sm sm:text-base font-mono-tech font-extrabold text-rose-400 mt-0.5">
                -{formatMoney(activeOutflow)}
              </p>
            </div>
            <div className="bg-[#05070A] border border-white/10 rounded-xl p-2.5">
              <p className="text-[9.5px] font-bold uppercase tracking-wider text-gray-400">Saldo Awal Tercatat</p>
              <p className="text-sm sm:text-base font-mono-tech font-extrabold text-gray-200 mt-0.5">
                {formatMoney(activeOpening)}
              </p>
            </div>
          </div>

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 w-3.5 h-3.5" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Cari nama pemohon, rekening, barang, atau keterangan..."
              className="w-full bg-[#050608] border border-white/10 rounded-xl pl-9 pr-3.5 py-2 text-xs text-white focus:outline-none focus:border-amber-500/50 placeholder:text-gray-600"
            />
          </div>
        </div>

        {/* Table Body */}
        <div className="flex-1 overflow-auto custom-scrollbar">
          <table className="w-full text-left text-xs whitespace-nowrap">
            <thead className="bg-[#080A0E] text-gray-400 border-b border-white/10 sticky top-0 z-10">
              <tr>
                <th className="px-4 py-3 font-bold uppercase tracking-wider text-[10px]">Waktu</th>
                <th className="px-4 py-3 font-bold uppercase tracking-wider text-[10px]">Rekening</th>
                <th className="px-4 py-3 font-bold uppercase tracking-wider text-[10px]">Aktivitas & Pemohon</th>
                <th className="px-4 py-3 font-bold uppercase tracking-wider text-[10px] text-right">Mutasi</th>
                <th className="px-4 py-3 font-bold uppercase tracking-wider text-[10px]">
                  Saldo Rekening (Sebelum → Sesudah)
                </th>
                {selectedAccountId === 'ALL' && (
                  <th className="px-4 py-3 font-bold uppercase tracking-wider text-[10px]">
                    Total Uang Putih (Sebelum → Sesudah)
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {displayed.length === 0 ? (
                <tr>
                  <td
                    colSpan={selectedAccountId === 'ALL' ? 6 : 5}
                    className="px-5 py-12 text-center text-gray-500 text-xs"
                  >
                    Belum ada riwayat mutasi Uang Putih yang tercatat untuk filter ini.
                  </td>
                </tr>
              ) : (
                displayed.map((entry, idx) => {
                  const isPositive = entry.delta >= 0;
                  return (
                    <tr key={entry.tx.id || idx} className="hover:bg-white/[0.02] transition-colors">
                      <td className="px-4 py-2.5 font-mono-tech text-[11px] text-gray-400">
                        {formatDate(entry.millis)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-300 font-bold text-[11px]">
                          <CreditCard size={10} className="text-amber-400" />
                          {entry.adminName}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 max-w-[260px]">
                        <div className="flex items-center gap-1.5">
                          {entry.tx.type === 'SHOP_PURCHASE' && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-amber-500/10 text-amber-300 border border-amber-500/25">
                              <ShoppingCart size={9} /> Toko
                            </span>
                          )}
                          {entry.tx.type === 'DEPOSIT' && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-emerald-500/10 text-emerald-400 border border-emerald-500/25">
                              <ArrowDownLeft size={9} /> Deposit
                            </span>
                          )}
                          {entry.tx.type === 'WITHDRAW' && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase bg-rose-500/10 text-rose-400 border border-rose-500/25">
                              <ArrowUpRight size={9} /> Withdraw
                            </span>
                          )}
                          <span className="text-white font-bold text-[11px] truncate">{entry.operatorName}</span>
                        </div>
                        <p className="text-[10.5px] text-gray-400 truncate mt-0.5" title={entry.cleanNote}>
                          {entry.cleanNote}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-tech font-extrabold">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md border text-[11px] ${
                            isPositive
                              ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30'
                              : 'text-rose-400 bg-rose-500/10 border-rose-500/30'
                          }`}
                        >
                          {isPositive ? `+${formatMoney(entry.delta)}` : `-${formatMoney(Math.abs(entry.delta))}`}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono-tech text-[11px]">
                        <div className="inline-flex items-center gap-1.5">
                          <span className="text-gray-400">{formatMoney(entry.accountBalanceBefore)}</span>
                          <ArrowRight size={11} className="text-amber-500/70 shrink-0" />
                          <span className="text-white font-bold">{formatMoney(entry.accountBalanceAfter)}</span>
                        </div>
                      </td>
                      {selectedAccountId === 'ALL' && (
                        <td className="px-4 py-2.5 font-mono-tech text-[11px]">
                          <div className="inline-flex items-center gap-1.5">
                            <span className="text-gray-400">{formatMoney(entry.totalBalanceBefore)}</span>
                            <ArrowRight size={11} className="text-amber-400 shrink-0" />
                            <span className="text-amber-300 font-bold">{formatMoney(entry.totalBalanceAfter)}</span>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#080A0E] border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-gray-400">
          <span>
            Dihitung mundur dari saldo terkini berdasarkan{' '}
            <strong className="text-white font-mono-tech">{totalItems}</strong> transaksi Uang Putih yang sudah di-ACC.
          </span>

          {totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={safePage === 1}
                className="p-1.5 rounded-lg bg-white/5 border border-white/10 text-gray-300 hover:border-amber-500/40 disabled:opacity-30"
              >
                <ChevronLeft size={13} />
              </button>
              <span className="font-mono-tech text-xs px-2 text-white">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={safePage === totalPages}
                className="p-1.5 rounded-lg bg-white/5 border border-white/10 text-gray-300 hover:border-amber-500/40 disabled:opacity-30"
              >
                <ChevronRight size={13} />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
