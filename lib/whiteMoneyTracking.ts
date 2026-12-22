import { DbUser, Transaction, deduplicateTransactions, getTxMillis } from './GangContext';

export interface WhiteMoneyTrackingEntry {
  tx: Transaction;
  millis: number;
  delta: number;
  adminId: string;
  adminName: string;
  operatorName: string;
  cleanNote: string;
  categoryLabel: string;
  accountBalanceBefore: number;
  accountBalanceAfter: number;
  totalBalanceBefore: number;
  totalBalanceAfter: number;
}

export interface AccountTrackingSummary {
  adminId: string;
  adminName: string;
  username: string;
  currentBalance: number;
  openingBalance: number;
  totalInflow: number;
  totalOutflow: number;
  netChange: number;
  txCount: number;
}

export interface WhiteMoneyTrackingResult {
  entries: WhiteMoneyTrackingEntry[];
  accounts: AccountTrackingSummary[];
  totalCurrentBalance: number;
  totalOpeningBalance: number;
  totalInflow: number;
  totalOutflow: number;
}

export function isWhiteMoneyTransaction(tx: Transaction | null | undefined): boolean {
  if (!tx) return false;
  if ((tx.status || 'approved') !== 'approved') return false;

  const detailsStr = String(tx.details || tx.items || '').trim();
  const detailsLower = detailsStr.toLowerCase();
  const noteLower = String(tx.note || '').toLowerCase();

  if (tx.type === 'SHOP_PURCHASE') {
    const isRed = tx.paymentMethod === 'uang_merah' || noteLower.includes('merah');
    return !isRed;
  }

  if (tx.type === 'DEPOSIT' || tx.type === 'WITHDRAW') {
    const hasItemQty = Boolean(detailsStr.match(/\(\d+x\)/));
    const isItemTx = tx.asset === 'barang' || hasItemQty;
    if (isItemTx) return false;

    const isRedTx =
      tx.asset === 'uang_merah' ||
      tx.paymentMethod === 'uang_merah' ||
      detailsLower.includes('uang merah') ||
      noteLower.includes('uang merah');
    if (isRedTx) return false;

    return (
      tx.asset === 'uang_putih' ||
      tx.paymentMethod === 'uang_putih' ||
      detailsLower.includes('uang putih') ||
      detailsLower.includes('kas legal') ||
      noteLower.includes('uang putih') ||
      noteLower.includes('rek:')
    );
  }

  return false;
}

export function resolveWhiteMoneyAdmin(
  tx: Transaction,
  users: DbUser[],
  approvedAdmins: DbUser[]
): DbUser | null {
  const explicitId = tx.targetAdminId || (tx.note || '').match(/\[id:([^\]]+)\]/)?.[1]?.trim();
  let targetAdmin = explicitId
    ? users.find(
        u =>
          u.id === explicitId ||
          (u.username || '').replace('@', '').toLowerCase() === explicitId.replace('@', '').toLowerCase()
      ) || null
    : null;

  if (!targetAdmin) {
    const cleanDetails = (tx.details || '').replace(/\[id:[^\]]+\]/g, '');
    const cleanNote = (tx.note || '').replace(/\[id:[^\]]+\]/g, '');
    const combined = `${cleanDetails} ${cleanNote}`;
    const rekMatch =
      combined.match(/Rek:\s*@?([^\)\,\-\|]+)/i)?.[1]?.trim() ||
      combined.match(/\(@?([^\)\,\-\|]+)\)/i)?.[1]?.trim() ||
      combined.match(/@(\w+)/)?.[1];

    if (rekMatch) {
      const clean = rekMatch.toLowerCase();
      targetAdmin =
        users.find(
          u =>
            (u.username || '').replace('@', '').toLowerCase() === clean ||
            (u.icName || '').toLowerCase() === clean ||
            u.id === rekMatch
        ) || null;
    }
  }

  if (!targetAdmin) {
    targetAdmin = approvedAdmins[0] || users.find(u => u.role === 'admin') || null;
  }

  return targetAdmin;
}

function getOperatorIcName(identifier: string | undefined, users: DbUser[]): string {
  if (!identifier) return 'Member';
  const clean = identifier.replace('@', '').toLowerCase().trim();
  const found = users.find(
    u =>
      (u?.username || '').replace('@', '').toLowerCase() === clean ||
      (u?.icName || '').toLowerCase() === clean ||
      u?.id === identifier
  );
  return found?.icName || identifier.replace('@', '');
}

function getCleanTxNote(tx: Transaction, users: DbUser[]): string {
  const clean = (tx.note || '')
    .replace(/\[id:[^\]]+\]/g, '')
    .replace(/\(Rek:\s*[^\)]+\)/gi, '')
    .replace(/Rek:\s*@?[^\s\,\-\|]+/gi, '')
    .replace(/@(\w+)/g, (_, u: string) => getOperatorIcName(u, users))
    .trim()
    .replace(/[-–—\s\(\)]+$/g, '')
    .trim();

  if (clean && clean !== '-' && clean !== '()') return clean;
  if (tx.type === 'SHOP_PURCHASE') return tx.details || tx.items || 'Pembelian Toko Internal';
  return tx.type === 'DEPOSIT' ? 'Setoran Kas Uang Putih' : 'Penarikan Kas Uang Putih';
}

export function buildWhiteMoneyTracking(
  transactions: Transaction[],
  users: DbUser[],
  admins: DbUser[]
): WhiteMoneyTrackingResult {
  const approvedAdmins = (admins || []).filter(a => a && a.status === 'approved');
  const activeAdmins =
    approvedAdmins.length > 0
      ? approvedAdmins
      : (users || []).filter(u => u && u.role === 'admin' && u.status === 'approved');

  const accountCursor = new Map<string, number>();
  const summaryMap = new Map<string, AccountTrackingSummary>();

  for (const acc of activeAdmins) {
    const bal = Number(acc.whiteMoney) || 0;
    accountCursor.set(acc.id, bal);
    summaryMap.set(acc.id, {
      adminId: acc.id,
      adminName: acc.icName || (acc.username || 'Admin').replace('@', ''),
      username: (acc.username || '').replace('@', ''),
      currentBalance: bal,
      openingBalance: bal,
      totalInflow: 0,
      totalOutflow: 0,
      netChange: 0,
      txCount: 0
    });
  }

  const totalCurrentBalance = activeAdmins.reduce((sum, a) => sum + (Number(a.whiteMoney) || 0), 0);
  let totalCursor = totalCurrentBalance;

  const whiteTxs = deduplicateTransactions((transactions || []).filter(isWhiteMoneyTransaction)).sort((a, b) => {
    const diff = getTxMillis(b) - getTxMillis(a);
    if (diff !== 0) return diff;
    return (b.id || '').localeCompare(a.id || '');
  });

  let totalInflow = 0;
  let totalOutflow = 0;
  const entries: WhiteMoneyTrackingEntry[] = [];

  for (const tx of whiteTxs) {
    const rawAmount = Number(tx.totalPrice || tx.amount) || 0;
    const delta = tx.type === 'WITHDRAW' ? -rawAmount : rawAmount;
    const targetAdmin = resolveWhiteMoneyAdmin(tx, users || [], activeAdmins);
    const adminId = targetAdmin?.id || '__unknown__';
    const adminName = targetAdmin?.icName || (targetAdmin?.username || 'Admin').replace('@', '');

    if (!accountCursor.has(adminId)) {
      const bal = Number(targetAdmin?.whiteMoney) || 0;
      accountCursor.set(adminId, bal);
      summaryMap.set(adminId, {
        adminId,
        adminName,
        username: (targetAdmin?.username || '').replace('@', ''),
        currentBalance: bal,
        openingBalance: bal,
        totalInflow: 0,
        totalOutflow: 0,
        netChange: 0,
        txCount: 0
      });
    }

    const accountBalanceAfter = accountCursor.get(adminId) || 0;
    const accountBalanceBefore = accountBalanceAfter - delta;
    accountCursor.set(adminId, accountBalanceBefore);

    const totalBalanceAfter = totalCursor;
    const totalBalanceBefore = totalBalanceAfter - delta;
    totalCursor = totalBalanceBefore;

    const accSummary = summaryMap.get(adminId)!;
    if (delta >= 0) {
      totalInflow += delta;
      accSummary.totalInflow += delta;
    } else {
      totalOutflow += Math.abs(delta);
      accSummary.totalOutflow += Math.abs(delta);
    }
    accSummary.netChange += delta;
    accSummary.txCount += 1;
    accSummary.openingBalance = accountBalanceBefore;

    const categoryLabel =
      tx.type === 'SHOP_PURCHASE'
        ? 'Pembelian Toko'
        : tx.type === 'DEPOSIT'
        ? 'Deposit Masuk'
        : 'Withdraw Keluar';

    entries.push({
      tx,
      millis: getTxMillis(tx),
      delta,
      adminId,
      adminName,
      operatorName: getOperatorIcName(tx.user, users || []),
      cleanNote: getCleanTxNote(tx, users || []),
      categoryLabel,
      accountBalanceBefore,
      accountBalanceAfter,
      totalBalanceBefore,
      totalBalanceAfter
    });
  }

  return {
    entries,
    accounts: Array.from(summaryMap.values()),
    totalCurrentBalance,
    totalOpeningBalance: totalCursor,
    totalInflow,
    totalOutflow
  };
}
