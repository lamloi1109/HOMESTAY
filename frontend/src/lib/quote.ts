/**
 * Báo giá theo đêm từ backend (`GET /room-types/:id/quote`).
 * Module thuần (không import "@/..."), để test bằng node --test.
 */

export interface NightPrice {
  night: string;
  price: string;
}

export interface StayQuote {
  room_type_id: string;
  check_in: string;
  check_out: string;
  nights: NightPrice[];
  total_amount: string;
  currency: string;
}

/** Một dòng trong bảng giá: các đêm liền nhau cùng giá. */
export interface PriceRun {
  firstNight: string;
  lastNight: string;
  nights: number;
  price: string;
  subtotal: string;
}

/** Gộp các đêm liền nhau cùng giá để khách thấy đêm nào đắt hơn. Tiền tính bằng BigInt, không mất số. */
export function priceRuns(nights: NightPrice[]): PriceRun[] {
  const runs: PriceRun[] = [];
  for (const { night, price } of nights) {
    const last = runs.at(-1);
    if (last && last.price === price) {
      last.lastNight = night;
      last.nights += 1;
      last.subtotal = (BigInt(last.subtotal) + BigInt(price)).toString();
    } else {
      runs.push({ firstNight: night, lastNight: night, nights: 1, price, subtotal: price });
    }
  }
  return runs;
}
