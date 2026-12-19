# Backend HTTP compatibility inventory

Baseline: Python `backend/app/api/v1/*.py` and `backend/app/schemas/*.py` at
`bdd15d182bd942e9565b702b1bcc7b87fcd436db`, before the Node.js replacement (#35).
Historical source remains in Git for comparison and rollback. This inventory records
the application API, rather than the framework-generated OpenAPI documentation UI.

All application paths below are relative to `/api/v1`. `/health` and `/uploads/*`
are outside that prefix. UUIDs are JSON strings; dates are `YYYY-MM-DD`; timestamps
are timezone-aware ISO strings. PostgreSQL `numeric` amounts are JSON strings in
schema-based responses, preserving precision. Revenue explicitly returns an integer.
Unknown JSON request properties are ignored. Optional output properties are present
with JSON null where no value exists. Errors use a `detail` property; request
validation returns 422. Missing/invalid/expired bearer credentials and inactive users
return 401 for protected endpoints; organization permission failures return 403.

## Authentication and organizations

| Method/path | Authorization | Request | Success / meaningful errors |
| --- | --- | --- | --- |
| POST `/auth/register` | Public, only when `HOMESTAY_ALLOW_REGISTRATION=true` | `email`, `password` (8–128), `full_name` (1–255), optional nullable `phone` (≤32) | 201 User; 403 registration closed (default); 409 duplicate normalized email; 429 rate limited |
| POST `/auth/login` | Public | `email`, `password` | 200 `{access_token,token_type:"bearer"}`; 401 unknown, inactive or wrong-password account |
| GET `/auth/me` | Active account | — | 200 User |
| GET `/auth/me/orgs` | Active account | — | 200 `[{org_id,slug,name,role_code,permissions}]` memberships of the caller with the role's permission codes, oldest first; `[]` without membership |
| POST `/orgs` | `system:admin` in any organization | `name`, `slug` (1–255, lowercase letters/digits/hyphens) | 201 `{id,name,slug}`, with owner membership created atomically; 403 without `system:admin`; 409 slug duplicate; 500 missing seeded owner role |
| POST `/orgs/:org_id/members` | `org:manage` in org | `email`, `role_code` | 201 `{user_id,org_id,role}`; replaces an existing membership's role; 404 user; 422 role |
| GET `/orgs/:org_id/revenue` | `revenue:read` in org | — | 200 `{org_id,room_revenue,currency:"VND"}` from ledger credits to `room_revenue` |
| GET `/orgs/:org_id/revenue/monthly` | `revenue:read` in org | query `month=YYYY-MM` | 200 `{org_id,month,currency,nightly:{total,rows},monthly:{total,rows}}`: nightly = `room_revenue` ledger credits recorded in that month (Vietnam time) with booking, room, channel and payment provider; monthly = each lease overlapping the month, `amount = round(monthly_rent × days / days_in_month)` (an estimate from the contract, not money received); 422 bad month |
| GET `/orgs/:org_id/revenue/monthly.csv` | `revenue:read` in org | query `month=YYYY-MM` | 200 `text/csv; charset=utf-8`, `attachment; filename="doanh-thu-YYYY-MM.csv"`, UTF-8 BOM, CRLF lines, the same two sections with totals; text cells starting with `= + - @` get a leading `'` so spreadsheets never run them; 422 bad month |

User projection: `id,email,full_name,phone`. Email lookup is normalized lowercase,
retaining Unicode local parts, NFC normalization and Unicode IDNA domains (including
punycode input). Booking guest emails preserve local-part case. Existing bcrypt
hashes and HS256 JWT claims remain usable with the same secret; expired tokens and
future `iat` values are rejected as in PyJWT. `system:admin` bypasses individual permission checks only when
that permission belongs to a membership in the relevant organization. Membership
in a different organization grants no access.

## Catalog and property images

| Method/path | Authorization | Request/query | Success / meaningful errors |
| --- | --- | --- | --- |
| GET `/properties` | Public | — | 200 active properties in ascending creation order, each with nullable `cover_image` from first sorted image |
| GET `/properties/:property_id` | Public | — | 200 PropertyDetail (including inactive properties by ID); 404 missing property |
| POST `/orgs/:org_id/properties` | `property:write` in org | `name`,`slug`, optional nullable `description`,`address` (≤500),`city` (≤120) | 201 Property, status `active` |
| POST `/properties/:property_id/room-types` | `property:write` in property's org | `name`, positive `base_price`, optional nullable `description`, `capacity_adults` (default 2, 1–20), `capacity_children` (default 0, 0–20) | 201 RoomType; 404 property |
| POST `/room-types/:room_type_id/rooms` | `property:write` in property's org | `code` (1–64) | 201 Room with `active` status; 404 room type/property |
| GET `/orgs/:org_id/pricing` | `property:read` in org | — | 200 room types of the org `[{id,name,base_price,property:{id,name},price_rules}]` sorted by property then name; rules sorted priority desc, newest first |
| POST `/room-types/:room_type_id/price-rules` | `property:write` in the room type's org | `name` (1–255), nullable `date_start`,`date_end` (inclusive, end ≥ start), nullable `weekday_mask` 1–127 (Monday = bit 0), positive integer `price`, integer `priority` (default 0, ±1000) | 201 PriceRule; 422 invalid body; 404 room type |
| PUT `/price-rules/:rule_id` | `property:write` in the rule's org | Same body as POST (full replacement) | 200 PriceRule; 422; 404 rule |
| DELETE `/price-rules/:rule_id` | `property:write` in the rule's org | — | 204; 404 rule |
| GET `/amenities` | Public | — | 200 Amenity list sorted by `group_name,name` |
| PUT `/properties/:property_id/amenities` | `property:write` in property's org | `{amenity_codes:string[]}` | 200 replacement Amenity list; duplicates collapse; 422 unknown codes without changing existing links; 404 property |
| POST `/properties/:property_id/images` | `property:write` in property's org | Multipart `file`, optional `alt` | 201 Image; 422 missing file, invalid magic bytes, >10 MiB; 404 property |
| DELETE `/property-images/:image_id` | `property:write` in property's org | — | 204; 404 missing image; database metadata removed and storage object deleted |

Property projection: `id,org_id,name,slug,unit_code,tower,floor,view_type,
price_monthly,price_nightly,sqm,bedrooms,bathrooms,max_guests,room_layout,
operational_status,description,address,city,status`. Status values: `draft,active,inactive`.
Creation defaults: bedrooms 1, bathrooms 1, max_guests 2, operational_status `available`.
RoomType: `id,property_id,name,description,base_price,capacity_adults,capacity_children`.
Room: `id,room_type_id,code,status` (`active,maintenance`).
PriceRule: `id,room_type_id,name,date_start,date_end,weekday_mask,price,priority`. A rule replaces the base price on
nights inside its date range and weekdays; the matching rule with the highest priority (then newest) wins.
Amenity: `code,name,icon,group_name`. Image: `id,url,alt,sort_order`.
PropertyDetail adds `room_types` (each adds `rooms`), `amenities`, `images` (sort_order ascending).

Uploads trust JPEG/PNG/WebP signatures, not filename or supplied MIME. Stored names
are generated, preserving original_name metadata. Concurrent uploads serialize
`max(sort_order)+1` using the property row lock. Local URLs remain `/uploads/:name`;
R2 URLs keep the configured public base and prefix (default `properties`). R2
objects have accurate ContentType and `public, max-age=31536000, immutable` cache
control. Existing objects/keys and curated frontend asset URLs are not moved.

## Booking and availability

| Method/path | Authorization | Request/query | Success / meaningful errors |
| --- | --- | --- | --- |
| POST `/bookings` | Public; optional valid account binds user_id | `room_id,check_in,check_out,guest_name` (1–255),`guest_email`; optional nullable `guest_phone` (≤32),`note` (≤1000); `num_guests` default 1 (1–40, and at most the room type's `capacity_adults + capacity_children`) | 201 Booking; `note` is stored trimmed (blank → null) and shown only to staff; 422 invalid/past dates, stay over configured max, missing or maintenance room, more guests than the room type sleeps; 409 overlap with another booking, a monthly lease on the room's unit (lease nights run through `end_date` inclusive) or a room block |
| GET `/bookings/:code` | Public | Case-insensitive booking code | 200 Booking; 404 missing code |
| POST `/bookings/:booking_id/confirm` | `booking:write` in booking's org | `{version:integer≥0}` | 200 Booking; 404 missing; 409 stale version/state/expired hold |
| POST `/bookings/:booking_id/cancel` | Booking's account holder or `booking:write` in org | `{version:integer≥0}` | 200 Booking; 404 missing; 409 stale version/invalid state, or the booking already has a successful payment (refunds are not built yet, so recorded revenue is never cancelled away) |
| POST `/bookings/:booking_id/check-in` | `booking:write` in booking's org | `{version:integer≥0}` | 200 Booking (`checked_in`, version+1); only from `confirmed` and when today in Asia/Ho_Chi_Minh is on or after `check_in`; 404 missing; 409 stale version/invalid state, or `chưa tới ngày nhận phòng` before the arrival date |
| POST `/bookings/:booking_id/check-out` | `booking:write` in booking's org | `{version:integer≥0}` | 200 Booking (`checked_out`, version+1); only from `checked_in`; nights from today (Vietnam time) onward are released, so an early departure frees the room; 404 missing; 409 stale version/invalid state |
| POST `/bookings/:booking_id/mark-paid` | `booking:write` in booking's org | `{version:integer≥0}` | 200 Booking (version+1, expiry cleared; `pending` becomes `confirmed`, `confirmed`/`checked_in`/`checked_out` keep their status) and, in the same transaction, a payment row `provider=manual,status=success`, amount = booking total, booking currency, plus a balanced ledger pair (`cash` debit, `room_revenue` credit) when the total is above zero, so the revenue report counts it; allowed from `pending` with an unexpired hold, `confirmed`, `checked_in` or `checked_out` while the booking has no payment, or only a `failed` one (that row becomes the manual payment); 404 missing; 409 expired hold, a `pending`/`success`/`refunded` payment, stale version or cancelled/expired booking (no partial writes) |
| POST `/orgs/:org_id/bookings` | `booking:write` in org | Same fields as POST `/bookings` except `guest_email` may be blank (default `""`); optional `total_amount` (integer 0–999 999 999 999, null = price-list quote), `paid` (default false) and `channel` (`phone` default, `zalo`,`wechat`,`booking`,`agoda`,`airbnb`,`walk_in`,`other`,`web`); optional `guest_nationality` (≤120 chars, blank = unknown) | 201 Booking created by staff: `confirmed` at once, no hold expiry, no account bound, no Telegram alert; past dates allowed; with `paid:true` records the payment and ledger like `mark-paid`; 422 room outside the org, maintenance room, empty range or over max nights, too many guests; 409 overlap with a booking, lease or block |
| POST `/orgs/:org_id/room-blocks` | `booking:write` in org | `room_id,start_date,end_date` (`end_date` is the reopen day, nights `[start_date,end_date)`, 1–366 nights); optional nullable `reason` (≤500) | 201 `{id,org_id,room_id,start_date,end_date,reason,created_by_user_id,created_at}`; blocks may overlap other blocks; 422 empty/too long range or room outside the org; 409 overlap with a booking or lease |
| DELETE `/room-blocks/:block_id` | `booking:write` in the block's org | — | 204; 404 missing |
| GET `/orgs/:org_id/bookings` | `booking:read` in org | Optional `status` alias | 200 Booking list, creation descending, maximum 200 |
| GET `/orgs/:org_id/calendar` | `booking:read` in org | Required `from`,`to` dates; nights `[from,to)`, 1–62 days | 200 `{org_id,from,to,rooms,bookings,leases,blocks}`. `rooms`: every room of the org `{id,code,status,room_type:{id,name},property:{id,name}}` sorted by property name then code. `bookings`: Booking projection plus `guest_phone` and `note`, for `pending` (unexpired hold), `confirmed` and `checked_in` stays with `check_in < to AND check_out > from`, plus `checked_out` stays with no successful payment (so unpaid stays are not forgotten), sorted by check-in, each with `channel` and `payment_status` (`null` when no payment row, else `pending`/`success`/`failed`/`refunded`). `leases`: `{id,property_id,guest_name,nationality,phone,start_date,end_date,monthly_rent,residence_status}` for leases of the org's units overlapping the range (nights through `end_date` inclusive). `blocks`: `{id,room_id,start_date,end_date,reason}` overlapping `[from,to)`; 422 missing/invalid dates or range outside 1–62 days |
| GET `/orgs/:org_id/today` | `booking:read` in org | Optional `date` (YYYY-MM-DD); default is today in Asia/Ho_Chi_Minh | 200 `{org_id,date,arrivals,departures,residence_pending,leases_ending,rooms}`. Stays are `{kind:'booking',id,code,version,status,room_id,room_code,property_id,property_name,unit_code,guest_name,guest_phone,num_guests,check_in,check_out,total_amount,channel,payment_status,nationality,foreign,residence_registered,residence_registered_at,room_housekeeping,no_show,overstay}` or `{kind:'lease',id,property_id,property_name,unit_code,guest_name,guest_phone,check_in:start_date,check_out:end_date,nationality,foreign,residence_registered,residence_status}`; `foreign` is `null` while nationality is blank. `arrivals`: bookings with `check_in=date` still holding (unexpired pending, confirmed, checked_in), confirmed no-shows from earlier days, leases with `start_date=date`. `departures`: bookings due out on `date` (confirmed/checked_in), checked-out bookings that left on `date`, the Vietnam day of `checked_out_at` (early and late check-outs show on the day they left; stays checked out before that column existed use the day after their last night), checked-in guests past `check_out` (overstay), leases with `end_date=date`. `residence_pending`: checked-in guests, confirmed arrivals of `date` and guests who left on `date`, whose nationality is not Vietnamese or not yet written, not registered; plus active leases with a foreign nationality and `residence_status<>'registered'`; earliest check-in first. `leases_ending`: leases ending in `(date, date+30]` with `document_status`. `rooms`: every room `{id,code,status,property_id,property_name,unit_code,housekeeping,housekeeping_updated_at,occupant}` where `occupant` is `{kind:'booking'|'lease',guest_name}`, `{kind:'block',guest_name:null}` or `null`; 422 invalid date |
| PATCH `/rooms/:room_id/housekeeping` | `booking:write` in the room's org | `{housekeeping:'clean'|'dirty'}` | 200 `{id,code,housekeeping,housekeeping_updated_at}`; 404 unknown room; 422 other values. Check-out sets the room to `dirty` automatically |
| PATCH `/bookings/:booking_id/guest` | `booking:write` in org | `{guest_nationality?: string ≤120 | null, residence_registered?: boolean}`; blank nationality is stored as `null` | 200 `{id,code,guest_nationality,residence_registered_at}`; `true` keeps the first registration time, `false` clears it |
| GET `/rooms/:room_id/availability` | Public | Required `from`,`to` dates | 200 `{room_id,date_from,date_to,unavailable_nights}`; nonexistent room gives empty nights |
| GET `/room-types/:room_type_id/available-rooms` | Public | Required `check_in`,`check_out` dates | 200 Room list, sorted code; invalid range gives empty list; 404 missing room type |
| GET `/room-types/:room_type_id/quote` | Public | Required `check_in`,`check_out` dates | 200 `{room_type_id,check_in,check_out,nights:[{night,price}],total_amount,currency:"VND"}` using the same price rules as booking creation; 422 same stay rules as POST `/bookings` (range, past date, max nights); 404 missing room type |
| POST `/internal/expire-bookings` | Header `X-Internal-Token` equal to `HOMESTAY_INTERNAL_TOKEN` | — | 200 `{expired:integer}`, repeated calls safely return zero when none remain; 404 when no token is configured; 401 missing/wrong token |

Owner notifications: when `HOMESTAY_TELEGRAM_BOT_TOKEN` and `HOMESTAY_TELEGRAM_CHAT_ID`
are both set, the backend sends a plain-text Vietnamese Telegram message after a new
inquiry, a new booking hold, a booking becoming paid/confirmed (`mark-paid` or manual
`confirm`), and a cancellation.
The new-hold message adds the guest's `note` on a `Ghi chú:` line when present.
Expired holds send nothing. Sending is fire-and-forget: a Telegram failure is logged and
never changes the HTTP response.

Booking projection: `id,code,org_id,property_id,room_id,guest_name,guest_email,
check_in,check_out,num_guests,status,expires_at,version,total_amount,currency`.
Enums: `pending,confirmed,checked_in,checked_out,cancelled,expired`. Every Booking object also carries `channel` (where the guest booked; `web` for bookings made on the site).
The backend process also expires stale holds every 60 seconds by itself.
Stay nights are half-open `[check_in,check_out)`. Holds default to 15 minutes (production sets 60) and
maximum stay defaults to 30 nights; both are configuration. Pricing uses the
room-type base price with each date's override, accumulated without binary-float
money arithmetic. Codes retain `BK` plus eight unambiguous uppercase characters.
The room-row transaction lock, overlap check inside it and unique `(room_id,night)`
constraint remain in force. Stale holds are reclaimed inside a new booking attempt.
Cancellation and expiry release nights; valid confirmed and checked-in nights stay
occupied. Confirmation accepts pending holds only and clears expiry; cancellation
accepts pending/confirmed only. Successful transitions increment version. The new
service also enforces the issue's explicit requirement that an already expired hold
cannot be confirmed (the original Python confirm implementation lacked that guard).

## Public inquiries and services

| Method/path | Authorization | Request/query | Success / meaningful errors |
| --- | --- | --- | --- |
| POST `/inquiries` | Public | Required `guest_name` (1–255) and at least one of `phone` (8–32) or `wechat` (1–64), blank strings counting as missing; optional nullable `language` (`vi`,`en`,`cn`,`tw`: the language the guest used), `zalo` (defaults to the phone), `email,property_id,unit_code,checkin_date,rental_term,note`; `guest_count` default 2 (1–20); `channel` default `web_form` | 201 `{success:true,message,inquiry_id}`; 422 neither phone nor WeChat, short phone or unknown language; 500 if no organization exists |
| GET `/services` | Public | Optional `category` exact match | 200 active TourService list ordered `sort_order,created_at` ascending |

Inquiry matching prefers property_id over unit_code. Missing/unmatched property
falls back to org slug `gaoji-house`, then the first org, with null property_id.
Guest name, phone, email and zalo are trimmed; missing/empty zalo falls back to
trimmed phone. New stage is `new`. Channels: `zalo,phone,web_form,wechat,email`;
stages: `new,talking,hold,won,lost`.

## Administrative operations

All `/admin/*` routes require an active account **and** a permission in the
record's organization (#51; this replaces the legacy "active account only" policy):

- Inquiries and leases: `booking:read` for GET, `booking:write` for POST/PATCH.
- Units and tour services: `property:read` for GET, `property:write` for POST/PATCH/DELETE.
- Single-record routes look the record up first (404 if missing), then check the
  permission in that record's organization (403 if missing).
- List routes return only records from organizations where the caller holds the
  read permission. A caller holding it in no organization gets 403, never an empty list.
- POST `/admin/services` keeps the gaoji-house/first-organization fallback, then
  checks `property:write` in the chosen organization.
- `system:admin` passes every check, in the organizations where the account holds it
  (same rule as every other permission check; see Authentication).

No new permissions or roles were added. Run `grant-owner` for the real admin before
deploying this change (see README deploy checklist).

| Method/path | Request/query | Success / meaningful errors |
| --- | --- | --- |
| GET `/admin/inquiries` | Optional `stage,channel,search`; `limit` default 50 (1–100), `offset` default 0 (≥0) | 200 Inquiry list, creation descending; search is case-insensitive substring across guest_name, phone, zalo, email (legacy behavior does not search unit_code despite old route's prose) |
| GET `/admin/inquiries/:inquiry_id` | — | 200 Inquiry; 404 missing |
| PATCH `/admin/inquiries/:inquiry_id` | Optional nullable `stage,note,assigned_to_user_id,rental_term,checkin_date` | 200 Inquiry; 404 missing; explicit null values are ignored; updated_at refreshed |
| GET `/admin/units` | — | 200 Property list ordered `unit_code ASC NULLS LAST,created_at ASC` |
| GET `/admin/units/:property_id` | — | 200 PropertyDetail; 404 missing (Node explicitly projects nested data rather than relying on legacy ORM lazy serialization) |
| PATCH `/admin/units/:property_id` | Optional nullable `price_monthly,price_nightly,operational_status,description,status,view_type,sqm,bedrooms,bathrooms,max_guests,room_layout` | 200 Property; 404 missing; omitted fields untouched, explicit null stored where schema permits |
| GET `/admin/services` | — | 200 all TourService records (including inactive), `sort_order,created_at` ascending |
| POST `/admin/services` | `name` (1–255),`category` (1–120), nonnegative `price`; `price_unit` default `lần` (≤64), nullable optional `description,icon`; `is_active` default true, `sort_order` default 0 | 201 TourService; org chosen by gaoji-house/first fallback; 400 no org |
| PATCH `/admin/services/:service_id` | Optional nullable `name,category,price,price_unit,description,icon,is_active,sort_order` | 200 TourService; 404 missing; omitted fields untouched, explicit null passed to persistence |
| DELETE `/admin/services/:service_id` | — | 204; 404 missing |
| GET `/admin/leases` | Optional integer `expiring_days` | 200 Lease list ordered end_date ascending; filter retains inclusive `0≤days_remaining≤expiring_days` |
| POST `/admin/leases` | `property_id,guest_name` (1–255),`start_date,end_date`, positive `monthly_rent`; `nationality` default `Việt Nam` (≤120), nullable optional `phone` (≤32),`note`; `residence_status` default `pending`, `document_status` default `complete` | 201 Lease using property's org; 404 property; 422 `end_date` before `start_date`; 409 when a booking holds, or a block closes, any room of the unit on a night from `start_date` through `end_date` |
| PATCH `/admin/leases/:lease_id` | Optional nullable `guest_name,nationality,phone,start_date,end_date,monthly_rent,residence_status,document_status,note` | 200 Lease; 404 missing; omitted fields untouched, explicit null passed to persistence; 422 `end_date` before `start_date`; 409 when nights the change adds are held by a booking or closed by a block (nights already in the lease are not rechecked) |

Inquiry projection: `id,org_id,property_id,unit_code,property_name,guest_name,phone,
zalo,email,checkin_date,rental_term,guest_count,note,channel,stage,assigned_to_user_id,
created_at,updated_at`.
TourService: `id,org_id,name,category,price,price_unit,description,icon,is_active,
sort_order,created_at,updated_at`.
Lease: `id,org_id,property_id,unit_code,property_name,guest_name,nationality,phone,
start_date,end_date,days_remaining,monthly_rent,residence_status,document_status,
note,created_at,updated_at`. `days_remaining` is end_date minus today's calendar
date. Residence values: `registered,pending,expired`; document values: `complete,missing`.

Framework-specific validation error wording is replaced by equivalent 422 errors
with a detail envelope. Database integrity violations are returned as controlled
4xx errors instead of uncaught framework 500s. These do not expand access or change
successful response projections.

## Recorded differences from the Python service

These differences were reviewed during the Express parity audit and are kept on
purpose. Clients in this repository are not affected.

- **Stricter input types.** JSON integers, booleans and UUIDs must be sent in
  their native form. The canonical hyphenated UUID form is required. Pydantic's
  lax coercions are rejected with 422: `"2"` for an integer, `"yes"` for a
  boolean, and unhyphenated, `{…}` or `urn:uuid:` UUIDs. Money values that
  round to 0 in `numeric(12,0)` are rejected where the legacy schema required a
  value greater than 0.
- **Validation error shape.** 422 responses keep `{detail:[{type,loc,msg}]}`.
  However, `type` holds Zod issue codes, `loc` always starts with `body`, and
  only the first invalid parameter group is reported. Invalid JSON returns the
  string detail `Invalid JSON`.
- **Integrity errors** return 409 (unique) or 422 (other constraint, length or
  range violations) instead of 500.
- **Oversized JSON bodies** (over 100 KB) return 413. FastAPI applied no limit.
- **Passwords longer than 72 UTF-8 bytes.** Registration rejects them with 422,
  and login returns 401. Legacy bcrypt raised an error (500 on register) rather
  than silently truncating them.
- **Timestamps** serialize with millisecond precision, as JavaScript `Date`
  values do. Pydantic emitted microseconds.
- **Lease `days_remaining`** is computed against the current UTC date. Python
  used the server's local date.
- **R2 configuration** is validated when the app starts. An incomplete R2
  configuration aborts startup instead of failing on the first request.
- **Multipart uploads** accept exactly one part named `file`. Extra file parts
  return 422.

## Security rules (public site)

- Public reads (`GET /properties`, `GET /properties/:id`, `GET /services`, `GET /room-types/:id/quote`),
  `POST /bookings` and the unit match in `POST /inquiries` only see `active` units of the organization
  named by `HOMESTAY_PUBLIC_ORG_SLUG` (default `gaoji-house`). Other units answer 404 (reads, quote) or
  422 (booking); an inquiry naming one is filed under the public organization with no unit.
- `POST /orgs/:org_id/properties` creates units as `draft`.
- Granting a role whose permissions include `system:admin` through `POST /orgs/:org_id/members` needs
  `system:admin` in that organization (403 otherwise).
- Per-client limits return 429 with `Retry-After`: login 10/15 min per IP and per email, register 5/hour,
  inquiries 5/10 min, bookings 10/10 min. `HOMESTAY_TRUST_PROXY` and `HOMESTAY_CLIENT_IP_HEADER` decide
  the client address.
- `POST /inquiries` accepts an optional `website` honeypot; when it is non-empty the API answers like a
  success and stores and sends nothing.
