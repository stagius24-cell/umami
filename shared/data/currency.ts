import type { CurrencyCode } from '../types/domain';

// Reference approximate rates relative to 1 USD (updated offline table; clearly noted as approximate estimate).
export const FX_RATES_PER_USD: Record<CurrencyCode, number> = {
  USD: 1,
  JPY: 152,
  VND: 25400,
  EUR: 0.92,
  GBP: 0.79,
  KRW: 1390,
  THB: 34.5,
};

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  USD: '$',
  JPY: '¥',
  VND: '₫',
  EUR: '€',
  GBP: '£',
  KRW: '₩',
  THB: '฿',
};

const ZERO_DECIMAL = new Set<CurrencyCode>(['JPY', 'VND', 'KRW']);

export function normalizeCurrencyCode(code: string | null | undefined): CurrencyCode {
  const upper = (code ?? 'USD').trim().toUpperCase();
  if (upper in FX_RATES_PER_USD) return upper as CurrencyCode;
  if (upper === '¥' || upper === 'YEN') return 'JPY';
  if (upper === 'Đ' || upper === 'DONG') return 'VND';
  return 'USD';
}

export function convertCurrency(
  amount: number,
  fromCurrency: string,
  toCurrency: CurrencyCode,
): number {
  const from = normalizeCurrencyCode(fromCurrency);
  if (from === toCurrency) return amount;
  const usd = amount / FX_RATES_PER_USD[from];
  const converted = usd * FX_RATES_PER_USD[toCurrency];
  return ZERO_DECIMAL.has(toCurrency)
    ? Math.round(converted)
    : Math.round(converted * 100) / 100;
}

export function formatCurrency(amount: number, currency: string): string {
  const code = normalizeCurrencyCode(currency);
  const symbol = CURRENCY_SYMBOLS[code];
  const isZero = ZERO_DECIMAL.has(code);
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: isZero ? 0 : 2,
    maximumFractionDigits: isZero ? 0 : 2,
  }).format(amount);
  return code === 'VND' ? `${formatted}${symbol}` : `${symbol}${formatted}`;
}
