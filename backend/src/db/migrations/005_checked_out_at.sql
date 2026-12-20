-- When staff checked the guest out. The Today board lists a departure on that day, also when the guest
-- stayed past check_out. NULL for stays checked out before this column existed and for stays not checked out.
ALTER TABLE bookings ADD COLUMN checked_out_at TIMESTAMP WITH TIME ZONE;
