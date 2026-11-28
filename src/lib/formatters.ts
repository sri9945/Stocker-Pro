import type { OrderSide, ProductType } from '../types/market';

export const INITIAL_VIRTUAL_CAPITAL = 500000;

export function formatINR(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '₹0.00';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  return `${sign}₹${abs.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatSignedINR(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '₹0.00';
  const prefix = value > 0 ? '+' : value < 0 ? '-' : '';
  return `${prefix}₹${Math.abs(value).toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatCompactINR(value: number): string {
  if (!Number.isFinite(value)) return '₹0';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
  return formatINR(value, 2);
}

export function formatVolume(vol: number): string {
  if (!Number.isFinite(vol) || vol <= 0) return '—';
  if (vol >= 1e7) return `${(vol / 1e7).toFixed(2)} Cr`;
  if (vol >= 1e5) return `${(vol / 1e5).toFixed(2)} L`;
  if (vol >= 1e3) return `${(vol / 1e3).toFixed(1)} K`;
  return vol.toLocaleString('en-IN');
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '0.00%';
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(2)}%`;
}

export function toSafeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned.length > 0 ? cleaned : 'UNKNOWN';
}

export function generateOrderId(): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `ORD_${Date.now()}_${rand}`;
}

export interface ChargeBreakdown {
  brokerage: number;
  stt: number;
  exchangeTxn: number;
  sebiCharges: number;
  stampDuty: number;
  gst: number;
  total: number;
}

/**
 * Computes realistic Indian NSE/BSE equity statutory charges (Groww / Alice Blue / Zerodha structure)
 */
export function calculateIndianCharges(
  turnover: number,
  side: OrderSide,
  productType: ProductType,
  enabled: boolean
): ChargeBreakdown {
  if (!enabled || turnover <= 0) {
    return {
      brokerage: 0,
      stt: 0,
      exchangeTxn: 0,
      sebiCharges: 0,
      stampDuty: 0,
      gst: 0,
      total: 0,
    };
  }

  // Equity Delivery (CNC): ₹20 or 0.05% whichever is lower; Intraday (MIS): ₹20 or 0.03%
  const brokerage =
    productType === 'CNC'
      ? Math.min(20, turnover * 0.0005)
      : Math.min(20, turnover * 0.0003);

  // STT: 0.1% on both sides for CNC; 0.025% on sell side for MIS
  const stt =
    productType === 'CNC'
      ? turnover * 0.001
      : side === 'SELL'
      ? turnover * 0.00025
      : 0;

  // NSE transaction charge ~0.00307%
  const exchangeTxn = turnover * 0.0000307;

  // SEBI turnover fee ₹10 per crore (0.0001%)
  const sebiCharges = turnover * 0.000001;

  // Stamp duty on BUY side: 0.015% CNC, 0.003% MIS
  const stampDuty =
    side === 'BUY'
      ? turnover * (productType === 'CNC' ? 0.00015 : 0.00003)
      : 0;

  // 18% GST on brokerage + exchange txn + SEBI charges
  const gst = (brokerage + exchangeTxn + sebiCharges) * 0.18;

  const total = Number((brokerage + stt + exchangeTxn + sebiCharges + stampDuty + gst).toFixed(2));
  return {
    brokerage: Number(brokerage.toFixed(2)),
    stt: Number(stt.toFixed(2)),
    exchangeTxn: Number(exchangeTxn.toFixed(2)),
    sebiCharges: Number(sebiCharges.toFixed(2)),
    stampDuty: Number(stampDuty.toFixed(2)),
    gst: Number(gst.toFixed(2)),
    total,
  };
}

export function formatRelativeTime(timestamp: { seconds?: number; toDate?: () => Date } | null | undefined): string {
  if (!timestamp) return 'Just now';
  const date =
    typeof timestamp.toDate === 'function'
      ? timestamp.toDate()
      : typeof timestamp.seconds === 'number'
      ? new Date(timestamp.seconds * 1000)
      : null;
  if (!date) return 'Just now';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}
