import assert from "node:assert/strict";
import test from "node:test";
import { paymentInfo } from "./vietqr.ts";

const config = { bankBin: "970436", accountNo: "0123456789", accountName: "NGUYEN VAN A" };
const now = Date.parse("2026-12-12T10:00:00Z");
const pending = { code: "BKABCDEFGH", status: "pending", expires_at: "2026-12-12T11:00:00Z", total_amount: "6300000" };

test("a pending, unexpired hold gets a VietQR link for the exact amount with the booking code as note", () => {
  const info = paymentInfo(pending, config, now);
  assert.ok(info && info.kind === "qr");
  assert.equal(
    info.imageUrl,
    "https://img.vietqr.io/image/970436-0123456789-compact2.png?amount=6300000&addInfo=BKABCDEFGH&accountName=NGUYEN+VAN+A",
  );
  assert.equal(info.amount, 6300000);
  assert.equal(info.note, "BKABCDEFGH");
  assert.equal(info.accountNo, "0123456789");
  assert.equal(info.accountName, "NGUYEN VAN A");
});

test("expired holds and other statuses show no payment block", () => {
  assert.equal(paymentInfo({ ...pending, expires_at: "2026-12-12T09:59:59Z" }, config, now), null);
  assert.equal(paymentInfo({ ...pending, expires_at: null }, config, now), null);
  for (const status of ["confirmed", "checked_in", "checked_out", "cancelled", "expired"]) {
    assert.equal(paymentInfo({ ...pending, status }, config, now), null);
  }
});

test("missing bank settings fall back to contact instructions", () => {
  for (const missing of ["bankBin", "accountNo", "accountName"] as const) {
    const info = paymentInfo(pending, { ...config, [missing]: " " }, now);
    assert.deepEqual(info, { kind: "contact", amount: 6300000, note: "BKABCDEFGH" });
  }
  assert.equal(paymentInfo(pending, {}, now)?.kind, "contact");
});
