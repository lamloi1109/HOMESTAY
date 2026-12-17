import type { Config } from './config.js';

/** Owner-facing events (#49). Expired holds deliberately have no event. */
export type NotificationEvent =
  | { type: 'inquiry_created'; guest_name: string; phone: string | null; zalo: string | null; wechat?: string | null;
      language?: string | null; unit_code: string | null;
      property_name: string | null; checkin_date: string | null; channel: string }
  | ({ type: 'booking_created' | 'booking_paid' | 'booking_cancelled' } & BookingNotice);

export interface BookingNotice {
  code: string;
  guest_name: string;
  guest_phone: string | null;
  room_code: string;
  property_name: string;
  check_in: string;
  check_out: string;
  total_amount: string;
  currency: string;
  /** The guest's special request, if any. */
  note: string | null;
}

export interface Notifier {
  notify(event: NotificationEvent): Promise<void>;
}

const CHANNEL_LABEL: Record<string, string> = { zalo: 'Zalo', phone: 'Gọi điện', web_form: 'Form web', wechat: 'WeChat', email: 'Email' };
const dmy = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
const money = (amount: string, currency: string) => `${new Intl.NumberFormat('vi-VN').format(BigInt(amount))} ${currency}`;
const nights = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Vietnamese plain-text message with no links, so nothing in it can be mistaken for a call to action. */
export function formatNotification(event: NotificationEvent): string {
  if (event.type === 'inquiry_created') {
    const unit = [event.unit_code, event.property_name].filter(Boolean).join(' – ') || 'Chưa chọn căn';
    const language = event.language ? { vi: 'Tiếng Việt', en: 'Tiếng Anh', cn: 'Tiếng Trung (giản thể)', tw: 'Tiếng Trung (phồn thể)' }[event.language] ?? event.language : null;
    return ['Yêu cầu tư vấn mới', `Khách: ${event.guest_name}`, `SĐT: ${event.phone ?? '—'}`, `Zalo: ${event.zalo ?? '—'}`,
      ...(event.wechat ? [`WeChat: ${event.wechat}`] : []), ...(language ? [`Ngôn ngữ web khách dùng: ${language}`] : []),
      `Căn: ${unit}`, `Ngày nhận: ${event.checkin_date ? dmy(event.checkin_date) : 'Chưa chọn'}`,
      `Kênh: ${CHANNEL_LABEL[event.channel] ?? event.channel}`].join('\n');
  }
  const title = { booking_created: 'Booking mới đang giữ phòng', booking_paid: 'Booking đã thanh toán / xác nhận',
    booking_cancelled: 'Booking đã hủy' }[event.type];
  const lines = [title, `Mã: ${event.code}`, `Khách: ${event.guest_name}`];
  if (event.type === 'booking_created') lines.push(`SĐT: ${event.guest_phone ?? '—'}`);
  lines.push(`Phòng: ${event.room_code} (${event.property_name})`,
    `Ngày: ${dmy(event.check_in)} → ${dmy(event.check_out)} (${nights(event.check_in, event.check_out)} đêm)`);
  if (event.type !== 'booking_cancelled') lines.push(`Tổng: ${money(event.total_amount, event.currency)}`);
  if (event.type === 'booking_created' && event.note) lines.push(`Ghi chú: ${event.note}`);
  return lines.join('\n');
}

export class TelegramNotifier implements Notifier {
  constructor(private readonly botToken: string, private readonly chatId: string,
    private readonly send: typeof fetch = fetch) {}
  async notify(event: NotificationEvent): Promise<void> {
    const response = await this.send(`https://api.telegram.org/bot${this.botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: this.chatId, text: formatNotification(event), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10_000),
    });
    // Never include the URL in errors: it carries the bot token.
    if (!response.ok) throw new Error(`Telegram sendMessage failed with HTTP ${response.status}`);
  }
}

/** Telegram when both settings exist; otherwise undefined, which makes publishing a no-op. */
export function notifierFromConfig(config: Config): Notifier | undefined {
  return config.telegramBotToken && config.telegramChatId
    ? new TelegramNotifier(config.telegramBotToken, config.telegramChatId) : undefined;
}

/**
 * Fire-and-forget after commit: call only once the transaction has succeeded. Loading
 * the details and sending both happen off the request path; failures are logged and
 * never change the HTTP response.
 */
export function publish(notifier: Notifier | undefined, load: () => Promise<NotificationEvent | null>): void {
  if (!notifier) return;
  void (async () => {
    const event = await load();
    if (event) await notifier.notify(event);
  })().catch((error: unknown) => {
    console.error('Notification failed:', error instanceof Error ? error.message : error);
  });
}
