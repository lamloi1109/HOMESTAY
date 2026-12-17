-- Nights a room cannot be sold: maintenance, owner use, a stay agreed elsewhere.
-- end_date is the first night the room is open again (exclusive), like bookings.check_out.
CREATE TABLE room_blocks (
    id UUID DEFAULT gen_random_uuid() NOT NULL,
    org_id UUID NOT NULL,
    room_id UUID NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    reason VARCHAR(500),
    created_by_user_id UUID,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(org_id) REFERENCES organizations (id) ON DELETE CASCADE,
    FOREIGN KEY(room_id) REFERENCES rooms (id) ON DELETE CASCADE,
    FOREIGN KEY(created_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT ck_room_block_range CHECK (end_date > start_date)
);

CREATE INDEX ix_room_blocks_room_dates ON room_blocks (room_id, start_date, end_date);

-- Where a booking came from. Bookings made on the website keep 'web'; staff pick one when they type a stay in.
ALTER TABLE bookings ADD COLUMN channel VARCHAR(20) NOT NULL DEFAULT 'web'
  CONSTRAINT ck_bookings_channel CHECK (channel IN ('web','phone','zalo','wechat','booking','agoda','airbnb','walk_in','other'));

-- Payments marked before this release wrote no ledger rows, so the revenue report showed 0.
-- Post the same balanced pair mark-paid now writes, dated when the payment was recorded.
-- Cancelled or expired bookings are left out, and so is any booking that already has ledger rows.
WITH missing AS (
  SELECT p.id AS payment_id, p.amount, p.created_at, b.id AS booking_id, b.org_id, b.code, gen_random_uuid() AS grp
  FROM payments p JOIN bookings b ON b.id = p.booking_id
  WHERE p.status = 'success' AND p.amount > 0 AND b.status NOT IN ('cancelled','expired')
    AND NOT EXISTS (SELECT 1 FROM ledger_entries le WHERE le.payment_id = p.id OR le.booking_id = b.id)
)
INSERT INTO ledger_entries (txn_group_id, org_id, account, booking_id, payment_id, debit, credit, memo, created_at, updated_at)
SELECT grp, org_id, 'cash', booking_id, payment_id, amount, 0, 'Thanh toán booking ' || code || ' (ghi bù)', created_at, created_at FROM missing
UNION ALL
SELECT grp, org_id, 'room_revenue', booking_id, payment_id, 0, amount, 'Thanh toán booking ' || code || ' (ghi bù)', created_at, created_at FROM missing;
