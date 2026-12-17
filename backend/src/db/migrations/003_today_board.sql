-- The "Today" board: cleaning flag per room, nationality and residence registration per nightly stay.
ALTER TABLE rooms ADD COLUMN housekeeping VARCHAR(16) NOT NULL DEFAULT 'clean'
    CONSTRAINT ck_rooms_housekeeping CHECK (housekeeping IN ('clean', 'dirty'));
ALTER TABLE rooms ADD COLUMN housekeeping_updated_at TIMESTAMP WITH TIME ZONE;

-- NULL means staff have not written the nationality down yet; web bookings do not ask for it.
ALTER TABLE bookings ADD COLUMN guest_nationality VARCHAR(120);
-- When staff registered a foreign guest's temporary residence with the police; NULL means not yet.
ALTER TABLE bookings ADD COLUMN residence_registered_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX ix_bookings_org_check_in ON bookings (org_id, check_in);
CREATE INDEX ix_bookings_org_check_out ON bookings (org_id, check_out);
