# Mavuno database design

This is the design for version 1. Each build phase creates only the tables it needs, so most of these do not exist yet. [Section 11](#11-which-phase-creates-what) shows what is built, and [section 12](#12-try-it-yourself) has queries to run on it.

1. [Keys, indexes and join tables](#1-keys-indexes-and-join-tables)
2. [Overview](#2-overview)
3. [Rules used everywhere](#3-rules-used-everywhere)
4. [People and places](#4-people-and-places)
5. [Catalogue and listings](#5-catalogue-and-listings)
6. [Requests and orders](#6-requests-and-orders)
7. [Money](#7-money)
8. [Trust and disputes](#8-trust-and-disputes)
9. [Operations](#9-operations)
10. [One order, followed through the tables](#10-one-order-followed-through-the-tables)
11. [Which phase creates what](#11-which-phase-creates-what)
12. [Try it yourself](#12-try-it-yourself)

---

## 1. Keys, indexes and join tables

**Primary key (PK): "which row is this?"**
A column whose value is never empty and never repeated. Two farmers may both be called Wanjiru, but each has a different `users.id`.

**Foreign key (FK): "which row over there does this belong to?"**
A column that holds another table's primary key. `wards.constituency_id` points to `constituencies.id`. The database refuses a ward whose constituency does not exist, and refuses to delete a constituency that still has wards.

**Unique key (UK): "nobody else may have this value."**
A rule on a column that is not the primary key. `users.phone` is unique, so one phone number cannot open two accounts. It can cover several columns together: `ratings` is unique on (`lot_id`, `rater_id`), so you may rate many lots, but each lot only once.

**Secondary index: "find these rows quickly."**
Like the index at the back of a book. Without one on `listings.farmer_id`, "show my harvests" reads every listing in the country. It costs some space and makes each write slightly slower, so we add one only for a search we really do.

**Join table: "many of these go with many of those."**
One agent covers several counties, and one county has several agents. Neither table can hold that in one column, so a third table, `agent_counties`, has one row for each agent-county pair. Its primary key is the pair.

### Foreign key or secondary index?

People sometimes call either one a "secondary key", but they do different jobs.

| | Foreign key | Secondary index |
|---|---|---|
| Job | Keeps data **correct** | Makes searches **fast** |
| If you remove it | Bad data can get in | Same answers, only slower |
| Example | A lot must belong to a real order | Find all lots of one farmer |

They often sit on the same column. PostgreSQL creates an index for every primary and unique key, but **not** for foreign keys, so we add those ourselves where they are needed.

### Reading the diagrams

| Line | Meaning | Example |
|---|---|---|
| `\|\|--o{` | One to many (or none yet) | One county, many constituencies |
| `\|\|--\|{` | One to at least one | One order, one or more lots |
| `\|\|--o\|` | One to one (or none yet) | One staff user, one authenticator |
| `\|o--o{` | The "one" side is optional | A strike may come from a lot, or not |

Many-to-many is drawn as two one-to-many lines that meet at a join table. Boxes without columns belong to another area.

---

## 2. Overview

Only the main tables. An order is split into **lots**, one for each listing it buys from, so `lots` is the centre of the design. It is also a join table with its own data: one order takes from many listings, and one listing sells to many orders.

```mermaid
erDiagram
    wards ||--o{ users : "home of"
    wards ||--o{ farms : "contains"
    users ||--o{ farms : "owns"
    farms ||--o{ listings : "grows"
    products ||--o{ listings : "listed as"
    products ||--o{ requests : "wanted in"
    users ||--o{ requests : "posts"
    requests ||--o{ offers : "receives"
    listings ||--o{ offers : "supplies"
    users ||--o{ orders : "buys"
    orders ||--|{ lots : "split into"
    listings ||--o{ lots : "sold through"
    orders ||--o{ payments : "paid by"
    lots ||--o{ payouts : "releases"
    payments ||--o{ refunds : "returned by"
    lots ||--o{ ratings : "earns"
    lots ||--o| disputes : "may have"
```

---

## 3. Rules used everywhere

These are not repeated under each table.

- **IDs.** `uuid`, in time order, for anything a user creates, so that nobody can guess an order number or count our orders. Small whole numbers for places and products, which are public lists.
- **Every table has `created_at timestamptz`.** Times are stored in UTC and shown in Kenyan time. Harvest dates are plain `date`.
- **Money** is whole cents in a `bigint` column ending in `_cents`: KES 40,000 is `4000000`. M-Pesa moves whole shillings only, so fees and deposits are rounded to a whole shilling.
- **Quantities** are whole units (`integer`): 40 crates, never 39.5.
- **Statuses** are `text` with a `CHECK` that lists the allowed values. A status changes only with `UPDATE ... WHERE status = :expected`.
- **"?" after a type** means the value may be empty (`NULL`).
- **Two-column foreign keys** stop mismatches. A listing points to (`variety_id`, `product_id`) together, so a maize listing cannot have the variety "Ngowe", which is a mango. The table pointed to needs a unique key on the same pair.
- **Nothing with money or history is deleted.** When a user asks to be deleted, their personal details are emptied and the row stays, so that past orders still add up.

---

## 4. People and places

```mermaid
erDiagram
    counties ||--|{ constituencies : "has"
    constituencies ||--|{ wards : "has"
    wards ||--o{ users : "home of"
    wards ||--o{ farms : "contains"
    users ||--o{ farms : "owns"
    users ||--|{ user_roles : "has"
    users ||--o{ sessions : "signs in"
    users ||--o| staff_authenticators : "secures"
    users ||--o{ identity_checks : "proves ID"
    users ||--o{ agent_counties : "assigned"
    counties ||--o{ agent_counties : "covered by"

    counties {
        smallint id PK
        text name UK
    }
    constituencies {
        smallint id PK
        smallint county_id FK
        text name
    }
    wards {
        smallint id PK
        smallint constituency_id FK
        text name
        geography centre
    }
    users {
        uuid id PK
        text phone UK
        smallint ward_id FK
        uuid registered_by FK
        text language
        text status
    }
    user_roles {
        uuid user_id PK, FK
        text role PK
    }
    agent_counties {
        uuid user_id PK, FK
        smallint county_id PK, FK
    }
    sessions {
        uuid id PK
        uuid user_id FK
        bytea token_hash UK
    }
    sign_in_codes {
        uuid id PK
        text phone
        bytea code_hash
    }
    staff_authenticators {
        uuid user_id PK, FK
        bytea secret_encrypted
    }
    identity_checks {
        uuid id PK
        uuid user_id FK
        bytea id_number_hash
        uuid checked_by FK
    }
    farms {
        uuid id PK
        uuid owner_id FK
        smallint ward_id FK
        geography pin
        uuid verified_by FK
    }
```

`sign_in_codes` has no lines on purpose: the first code is sent before the user exists.

### `counties`
The 47 counties.

| Column | Type | Notes |
|---|---|---|
| `id` | smallint | **PK**, the official county code |
| `name` | text | **UK** |

### `constituencies`
The 290 constituencies.

| Column | Type | Notes |
|---|---|---|
| `id` | smallint | **PK**, the official code |
| `county_id` | smallint | **FK** → `counties` |
| `name` | text | |

- **Unique:** (`county_id`, `name`). This also serves as the index for "constituencies in this county".

### `wards`
The 1,450 wards.

| Column | Type | Notes |
|---|---|---|
| `id` | smallint | **PK**, the official code |
| `constituency_id` | smallint | **FK** → `constituencies` |
| `name` | text | Not unique alone: several wards in Kenya are called "Township" |
| `centre` | geography(Point) | Used for distance when a farm has no pin |

- **Unique:** (`constituency_id`, `name`), also the index for "wards in this constituency".
- **Index:** `centre` (GiST, the kind for map searches), for "wards within 300 km".

### `users`
One row for each person: farmer, buyer or staff.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `name` | text | |
| `business_name` | text? | |
| `phone` | text? | **UK**, as `+2547...`. Empty only for a deleted user |
| `phone_verified_at` | timestamptz? | Empty after an agent signs someone up, until they first sign in or dial our number |
| `email` | text? | **UK**, ignoring capital letters |
| `ward_id` | smallint | **FK** → `wards`: home, or usual delivery place |
| `language` | text | `sw` or `en` |
| `notes` | text? | Up to 300 characters |
| `trust_level` | text | `new`, `verified`, `trusted`. A copy of what the view `earned_trust` says |
| `status` | text | `active`, `limited`, `suspended`, `banned`, `deleted` |
| `status_until` | timestamptz? | When a limit or suspension ends |
| `registered_by` | uuid? | **FK** → `users`: the agent, if one signed them up |
| `payout_phone` | text? | Where payouts go, if different |
| `payouts_paused_until` | timestamptz? | Set for 48 hours after a phone change |
| `rules_version`, `rules_accepted_at` | text, timestamptz | Which rules they accepted, and when |

- **Indexes:** `payout_phone`, to flag two accounts paid on one number; `registered_by`, for the farmers an agent signed up. The ID, phone and email are already indexed by their keys.
- A `CHECK` makes sure that only a deleted user has no name or phone.
- `registered_by` points to another row of **the same table**. An agent and the farmer they signed up are both users.

### `user_roles`
What each person may do. One person can be both farmer and buyer.

| Column | Type | Notes |
|---|---|---|
| `user_id` | uuid | **PK** part 1, **FK** → `users` |
| `role` | text | **PK** part 2: `farmer`, `buyer`, `agent`, `support`, `admin` |

- A trigger refuses to mix staff roles with `farmer` or `buyer` (rule S1). A `CHECK` cannot do this, because it sees only its own row, and the answer is in the person's other rows.

### `agent_counties` *(added)*
Join table: which counties each agent covers.

| Column | Type | Notes |
|---|---|---|
| `user_id` | uuid | **PK** part 1, **FK** → `users` |
| `county_id` | smallint | **PK** part 2, **FK** → `counties` |

- **Index:** `county_id`. The primary key finds an agent's counties; this finds a county's agents.
- No `id` and no status: when an admin chooses again, the old rows are deleted and new ones added. What changed is in `audit_log`.

### `sessions`
Who is signed in, and on which device.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `user_id` | uuid | **FK** → `users` |
| `token_hash` | bytea | **UK**. Only a hash, so a stolen copy of the database signs nobody in |
| `expires_at` | timestamptz | |
| `revoked_at` | timestamptz? | Set on sign-out |

- **Index:** `user_id`, for "sign out everywhere".

### `sign_in_codes` *(added)*
One-time codes sent by SMS. Old rows are deleted daily.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `phone` | text | Not a foreign key: the user may not exist yet |
| `code_hash` | bytea | Hashed with a secret key, because 6 digits are easy to guess |
| `ip` | inet | For the limit per address. Of an IPv6 address, only the network part |
| `attempts` | smallint | At most 5 |
| `expires_at` | timestamptz | 5 minutes |
| `used_at` | timestamptz? | A code works once |

- **Indexes:** (`phone`, `created_at`) and (`ip`, `created_at`), to count recent codes for the limits.

### `staff_authenticators` *(added)*
The authenticator app that staff also need. One-to-one with `users`, because its primary key is also the foreign key.

| Column | Type | Notes |
|---|---|---|
| `user_id` | uuid | **PK**, **FK** → `users` |
| `secret_encrypted` | bytea | |
| `confirmed_at` | timestamptz? | Set by the first correct code. After that the secret is never shown again |
| `tries` | smallint | At most 5 for each SMS code |
| `last_step` | bigint? | The last code used, so that none works twice |

### `identity_checks` *(added)*
National ID checks for the Verified badge. Kept away from `users`, so that ordinary code never loads an ID number.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `user_id` | uuid | **FK** → `users` |
| `id_number_encrypted` | bytea? | Erased 5 years after it was sent |
| `id_number_hash` | bytea? | Lets us spot the same ID twice without reading it. Erased with the number |
| `status` | text | `pending`, `passed`, `failed` |
| `checked_by` | uuid? | **FK** → `users` (staff) |
| `checked_at` | timestamptz? | |

- **Indexes:** `user_id`, and `id_number_hash` to find matches. The hash is not unique, because a match is flagged for a person to review, not refused.
- **Unique:** `user_id` for rows that have not failed. So one person has one check that is open or passed, and may try again after a failed one.
- `erased_at` (timestamptz?) says when the number was erased. That the ID was checked, by whom and when, stays, so nobody loses a badge. One that nobody checked in 5 years is deleted as a whole.
- **Checks:** the number and its hash are both there, or both gone and `erased_at` filled. `checked_by` and `checked_at` are filled exactly when the status is no longer `pending`, and nobody checks their own ID.

### `farms`
Where produce grows and is collected.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `owner_id` | uuid | **FK** → `users` |
| `ward_id` | smallint | **FK** → `wards` |
| `name` | text? | |
| `pin` | geography(Point)? | **Private.** Never sent before a deposit |
| `verified_by` | uuid? | **FK** → `users` (agent) |
| `verified_at` | timestamptz? | |

- **Unique:** (`id`, `owner_id`), so that a listing can prove the farm is the farmer's own.
- **Indexes:** `owner_id` for "my farm"; `ward_id` for "farms to verify here".
- **Check:** `verified_by` and `verified_at` are both empty or both filled.
- A trigger refuses verification by the agent who registered the owner (rule S3).

---

## 5. Catalogue and listings

```mermaid
erDiagram
    products ||--o{ varieties : "has"
    products ||--|{ units : "sold in"
    products ||--o{ product_interest : "wanted by"
    users ||--o{ product_interest : "wants"
    users ||--o{ product_suggestions : "suggests"
    products |o--o{ product_suggestions : "became"
    users ||--o{ listings : "sells"
    farms ||--o{ listings : "grows"
    products ||--o{ listings : "listed as"
    varieties |o--o{ listings : "of kind"
    units ||--o{ listings : "counted in"
    listings ||--o{ listing_photos : "shows"

    products {
        integer id PK
        text slug UK
        text status
        integer max_distance_km
        jsonb questions
    }
    varieties {
        integer id PK
        integer product_id FK
        text name_en
    }
    units {
        integer id PK
        integer product_id FK
        text code
        integer grams
    }
    product_interest {
        uuid user_id PK, FK
        integer product_id PK, FK
    }
    product_suggestions {
        uuid id PK
        uuid user_id FK
        integer product_id FK
        uuid decided_by FK
        text status
    }
    listings {
        uuid id PK
        uuid farmer_id FK
        uuid farm_id FK
        integer product_id FK
        integer variety_id FK
        integer unit_id FK
        integer quantity_bookable
        integer quantity_held
        integer quantity_booked
        bigint price_per_unit_cents
        text status
    }
    listing_photos {
        uuid id PK
        uuid listing_id FK
        smallint position
        bytea content_hash
    }
```

### `products`
What can be traded, or is "coming soon".

| Column | Type | Notes |
|---|---|---|
| `id` | integer | **PK** |
| `slug` | text | **UK**, such as `maize-dry` |
| `name_en`, `name_sw` | text | |
| `menu_group` | text? | Puts dry and green maize under one "Maize" item |
| `status` | text | `active`, `coming_soon`, `hidden` |
| `max_distance_km` | integer? | Empty means no limit |
| `questions` | jsonb | What to ask when listing, such as ripeness |

- **Indexes:** none. About 50 rows are read faster without one.

### `varieties`
Kinds of one product, such as Kent mangoes.

| Column | Type | Notes |
|---|---|---|
| `id` | integer | **PK** |
| `product_id` | integer | **FK** → `products` |
| `name_en`, `name_sw` | text | |
| `needs_note` | boolean | True for "Other" |

- **Unique:** (`product_id`, `name_en`); and (`id`, `product_id`) for two-column foreign keys.

### `units`
How one product is measured. Units belong to a product because their weight does: a crate of mangoes is not a crate of oranges.

| Column | Type | Notes |
|---|---|---|
| `id` | integer | **PK** |
| `product_id` | integer | **FK** → `products` |
| `code` | text | `kg`, `crate`, `sack_90kg` |
| `name_en`, `name_sw` | text | |
| `grams` | integer? | Empty when the farmer must estimate it |

- **Unique:** (`product_id`, `code`); and (`id`, `product_id`) for two-column foreign keys.

### `product_interest`
Join table: who is waiting for which product.

| Column | Type | Notes |
|---|---|---|
| `user_id` | uuid | **PK** part 1, **FK** → `users` |
| `product_id` | integer | **PK** part 2, **FK** → `products` |

- **Index:** `product_id`, to count interest and tell people when it opens.

### `product_suggestions`
New products that users ask for.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `user_id` | uuid | **FK** → `users` |
| `name` | text | As the user wrote it |
| `notes` | text? | |
| `status` | text | `pending`, `approved`, `merged`, `declined` |
| `product_id` | integer? | **FK** → `products`: what it became or joined |
| `decided_by` | uuid? | **FK** → `users` (admin) |
| `decision_reason` | text? | Required when declined |

- **Indexes:** `user_id`; `created_at` for rows still `pending`, the admin's queue.
- **Checks:** a decided row names who decided; an approved or merged row names its product; a declined row has a reason.

### `listings`
One harvest that a farmer offers.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `farmer_id` | uuid | **FK** → `users` |
| `farm_id` | uuid | **FK** (`farm_id`, `farmer_id`) → `farms` |
| `product_id` | integer | **FK** → `products` |
| `variety_id` | integer? | **FK** (`variety_id`, `product_id`) → `varieties` |
| `variety_note` | text? | Required for "Other" |
| `unit_id` | integer | **FK** (`unit_id`, `product_id`) → `units` |
| `unit_grams` | integer | Weight of one unit, given by the farmer or copied from `units` |
| `price_per_unit_cents` | bigint | More than 0 |
| `quantity_estimated` | integer | What the farmer expects |
| `quantity_bookable` | integer | 80% of the estimate, until the harvest is confirmed |
| `quantity_held` | integer | Accepted, deposit not paid yet |
| `quantity_booked` | integer | Deposit paid. Collected produce stays counted here |
| `harvest_from`, `harvest_to` | date | In order |
| `last_pickup_date` | date | On or after `harvest_from` |
| `harvest_confirmed_at` | timestamptz? | |
| `answers` | jsonb | Answers to the product's questions |
| `notes` | text? | Up to 300 characters |
| `declared_at` | timestamptz? | When the farmer declared it is theirs and safe |
| `status` | text | `draft`, `active`, `closed`, `expired`, `withdrawn`, `suspended` |
| `hidden_at` | timestamptz? | Out of search, but its bookings go on |
| `reminders_sent`, `reminded_on` | smallint, date? | How often the farmer was asked to confirm, and when last. They start again when the date changes |
| `late_told_at` | timestamptz? | When buyers were told that the harvest was not confirmed in time |

- **Never oversell:** `CHECK (quantity_held + quantity_booked <= quantity_bookable)`. Even if the code has a bug, the database refuses.
- **Unique:** (`id`, `farmer_id`), so that a lot can prove who the seller is.
- **Indexes:**
  - (`product_id`, `harvest_from`) for `active` rows only: the main search. Old listings stay out, so it stays small.
  - `farmer_id` for "my harvests"; `farm_id` for the foreign key.
  - `harvest_from` for `active` rows that are not confirmed, for the timers.

### `listing_photos`
Up to 5 photos for each listing.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `listing_id` | uuid | **FK** → `listings` |
| `position` | smallint | 1 to 5 |
| `storage_key` | text | **UK**: where the file is |
| `content_hash` | bytea | A fingerprint of what the photo shows, to find copies |

- **Unique:** (`listing_id`, `position`). With the 1 to 5 check, a sixth photo is impossible.
- **Index:** `content_hash`, to flag copies (rule F8).

### `searchable_listings` *(added)*
A **view**: a saved query that can be read like a table. It holds no rows of its own.

It joins `listings` to `products`, `farms`, `wards` and `users`, and keeps only what buyers may find: published, not hidden, not sold out, not over, confirmed if the harvest should have begun, and from an account in good standing. It gives the county and the centre of the ward, and leaves out the farm's pin.

---

## 6. Requests and orders

```mermaid
erDiagram
    users ||--o{ requests : "posts"
    products ||--o{ requests : "wanted in"
    wards ||--o{ requests : "deliver to"
    requests ||--o{ offers : "receives"
    listings ||--o{ offers : "supplies"
    users ||--o{ orders : "buys"
    requests |o--o{ orders : "leads to"
    orders ||--|{ lots : "split into"
    listings ||--o{ lots : "sold through"
    offers |o--o| lots : "becomes"

    requests {
        uuid id PK
        uuid buyer_id FK
        integer product_id FK
        integer variety_id FK
        integer unit_id FK
        smallint ward_id FK
        integer quantity
        text status
    }
    offers {
        uuid id PK
        uuid request_id FK
        uuid listing_id FK
        uuid farmer_id FK
        integer quantity
        text status
    }
    orders {
        uuid id PK
        text reference UK
        uuid buyer_id FK
        uuid request_id FK
        timestamptz payment_due_at
    }
    lots {
        uuid id PK
        uuid order_id FK
        uuid listing_id FK
        uuid farmer_id FK
        uuid buyer_id FK
        uuid offer_id FK, UK
        integer quantity
        bigint deposit_cents
        bigint fee_cents
        text status
    }
```

### `requests`
What a buyer needs.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `buyer_id` | uuid | **FK** → `users` |
| `product_id` | integer | **FK** → `products` |
| `variety_id` | integer? | **FK** (`variety_id`, `product_id`) → `varieties` |
| `unit_id` | integer | **FK** (`unit_id`, `product_id`) → `units` |
| `quantity` | integer | More than 0 |
| `ward_id` | smallint | **FK** → `wards`: the delivery place |
| `needed_from`, `needed_by` | date | |
| `max_price_per_unit_cents` | bigint? | For one of `unit_id`. An offer in another unit is compared by weight |
| `notes` | text? | |
| `status` | text | `open`, `fulfilled`, `expired`, `withdrawn` |

- **Unique:** (`id`, `buyer_id`), so that an order can prove that it answers its own buyer's request.
- **Indexes:** (`product_id`, `needed_by`) for `open` rows, for matching and expiry; (`buyer_id`, `status`) for "my requests" and the limit of 5.

### `offers`
A farmer's answer to a request. Each offer comes from a listing, so that `listings` is the only place that counts stock. A farmer without one lists the harvest first. An offer holds nothing: several buyers may be offered the same sacks, and the first to accept gets them.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `request_id` | uuid | **FK** → `requests` |
| `listing_id` | uuid | **FK** (`listing_id`, `farmer_id`) → `listings` |
| `farmer_id` | uuid | **FK** → `users` |
| `quantity` | integer | In the listing's unit |
| `price_per_unit_cents` | bigint | |
| `status` | text | `pending`, `accepted`, `declined`, `withdrawn`, `expired` |

- **Unique:** (`request_id`, `listing_id`) for `pending` rows: one live offer at a time. Also (`id`, `listing_id`), so that a lot can prove which harvest was offered.
- **Indexes:** `request_id`, to show a request's offers; `farmer_id`; `listing_id`.

### `requests_near_farmers` *(added)*
A **view** with one row for each farmer and open request that go together: the farmer has a farm near enough for that product, and is not the buyer. `metres` is measured between the centres of the two wards, from the nearest farm if there are several.

### `orders`
One purchase by one buyer.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `reference` | text | **UK**, short enough to read on a phone, such as `MV-7K3Q9` |
| `buyer_id` | uuid | **FK** → `users` |
| `request_id` | uuid? | **FK** (`request_id`, `buyer_id`) → `requests`, if it began as one |
| `fee_rate_bps`, `deposit_rate_bps` | integer | Rates on that day: 300 = 3%. Later changes do not touch old orders |
| `fee_minimum_cents` | bigint | The smallest fee, for the whole order. Kept for the same reason |
| `payment_due_at` | timestamptz? | 2 hours after the last farmer has answered |

- **Unique:** (`id`, `buyer_id`), so that a lot can prove who the buyer is.
- **Indexes:** (`buyer_id`, `created_at`) for "my orders"; `request_id`.
- **No total and no status here.** Both are worked out from the lots, so they can never disagree with them.

### `lots`
One farmer's part of an order. It has its own price, state, handover and money.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `order_id` | uuid | **FK** (`order_id`, `buyer_id`) → `orders` |
| `listing_id` | uuid | **FK** (`listing_id`, `farmer_id`) → `listings` |
| `buyer_id`, `farmer_id` | uuid | **FK** → `users`, through the two keys above |
| `offer_id` | uuid? | **FK** (`offer_id`, `listing_id`) → `offers`, **UK**: an offer becomes one lot at most |
| `quantity` | integer | |
| `unit_grams` | integer | Copied; gives the weight for transport later |
| `price_per_unit_cents` | bigint | Copied: fixed at booking (rule F4) |
| `deposit_cents`, `fee_cents` | bigint | This lot's share, so that one lot can be refunded alone |
| `pickup_at` | timestamptz | Planned pickup. The place is the listing's farm |
| `respond_by` | timestamptz | 12 hours for the farmer to answer |
| `accepted_at` | timestamptz? | Tells a lot whose payment came too late from one that no farmer accepted: both are `expired` |
| `handover_code_hash` | bytea? | Hashed with a secret key |
| `handover_attempts` | smallint | Limits guessing |
| `quantity_collected` | integer? | Recorded at handover (rule F6) |
| `pickup_asked_at` | timestamptz? | When both sides were asked how the pickup went, because nobody had said |
| `disputed_at` | timestamptz? | Set when a problem is reported, and kept afterwards |
| `status` | text | `offered`, `accepted`, `booked`, `completed`, `declined`, `expired`, `cancelled`, `cancelled_by_buyer`, `cancelled_by_farmer`, `disputed`, `refunded`, `split` |
| `ended_at` | timestamptz? | Contacts disappear 30 days later |
| `broken_by` | text? | `buyer`, `farmer` or `both`: who did not keep to the agreement. Empty when all went well, or for a flood that was reported early |

- **Not from yourself:** `CHECK (buyer_id <> farmer_id)`. A check sees only its own row, which is why both IDs are copied here. The two-column foreign keys keep the copies true.
- **Unique:** (`order_id`, `listing_id`), also the index for "lots in this order".
- **Indexes:** (`farmer_id`, `status`) for "bookings to answer"; (`buyer_id`, `status`) for the buyer's limits; `listing_id`; `respond_by` for `offered` rows and `pickup_at` for `booked` rows, for the timer jobs.

---

## 7. Money

```mermaid
erDiagram
    orders ||--o{ payments : "paid by"
    payments ||--o{ refunds : "returned by"
    lots |o--o{ refunds : "for"
    lots ||--o{ payouts : "releases"
    users ||--o{ payouts : "receives"
    ledger_entries ||--|{ ledger_lines : "made of"
    payments |o--o{ ledger_entries : "recorded in"
    payouts |o--o{ ledger_entries : "recorded in"
    refunds |o--o{ ledger_entries : "recorded in"
    ledger_entries |o--o{ ledger_entries : "corrects"
    lots |o--o{ ledger_lines : "about"

    payments {
        uuid id PK
        uuid order_id FK
        text our_reference UK
        text provider_reference UK
        text mpesa_receipt UK
        bigint amount_cents
        text status
    }
    payouts {
        uuid id PK
        uuid lot_id FK
        uuid farmer_id FK
        text our_reference UK
        text mpesa_receipt UK
        bigint amount_cents
        text status
    }
    refunds {
        uuid id PK
        uuid payment_id FK
        uuid lot_id FK
        uuid requested_by FK
        uuid approved_by FK
        text our_reference UK
        text mpesa_receipt UK
        bigint amount_cents
        text status
    }
    ledger_entries {
        bigint id PK
        text event_key UK
        uuid payment_id FK
        uuid payout_id FK
        uuid refund_id FK
        bigint corrects_entry_id FK
    }
    ledger_lines {
        bigint entry_id PK, FK
        smallint line_no PK
        uuid lot_id FK
        text account
        bigint amount_cents
    }
```

`payments`, `payouts` and `refunds` track what we asked M-Pesa to do. The ledger records what really moved. The balance paid at the farm goes straight to the farmer, so it is not in either.

### `payments`
Money from a buyer: deposit and booking fee together.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `order_id` | uuid | **FK** → `orders` |
| `our_reference` | text | **UK**, made before we call M-Pesa |
| `provider_reference` | text? | **UK**, M-Pesa's ID for the request |
| `mpesa_receipt` | text? | **UK**. A repeated callback cannot be counted twice |
| `phone` | text | The number that pays |
| `amount_cents` | bigint | More than 0, whole shillings |
| `status` | text | `created`, `pending`, `succeeded`, `failed`. A timeout stays `pending` |
| `check_at` | timestamptz | When to send it, or to ask M-Pesa what became of it |
| `checks` | integer | How often that was. The wait grows each time |

- **Unique:** `order_id` for `created` and `pending` rows: only one payment prompt at a time.
- A `CHECK` refuses a receipt on a payment that was never sent, or that failed. A payment may succeed without one: M-Pesa tells the receipt separately, sometimes earlier and sometimes later. In `payouts` and `refunds` the two always come together.
- **Indexes:** `order_id`; `check_at` for unfinished rows, for the job that talks to M-Pesa.
- An order may have two `succeeded` rows if a late payment arrives. The extra one is refunded.

### `payouts`
Deposits released to farmers.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `lot_id` | uuid | **FK** (`lot_id`, `farmer_id`) → `lots` |
| `farmer_id` | uuid | **FK** → `users` |
| `phone` | text | Copied, so we know where it went |
| `amount_cents` | bigint | More than 0, whole shillings |
| `our_reference`, `provider_reference`, `mpesa_receipt` | text | Each **UK**, as in `payments` |
| `status` | text | `queued`, `pending`, `succeeded`, `failed` |
| `check_at`, `checks` | | As in `payments`. `check_at` starts later after a phone change, so the payout waits |

- **Unique:** `lot_id` for rows that are not `failed`: a lot is never paid out twice. `lots` gains a unique key on (`id`, `farmer_id`) for the foreign key.
- **Indexes:** (`farmer_id`, `created_at`) for "earnings"; `status` for `queued` and `pending` rows, for the job.

### `refunds`
Money back to a buyer.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `payment_id` | uuid | **FK** → `payments` |
| `lot_id` | uuid? | **FK** → `lots`; empty when a whole late payment goes back |
| `reason` | text | `farmer_cancelled`, `buyer_cancelled`, `smaller_harvest`, `dispute`, `late_payment` |
| `amount_cents` | bigint | More than 0, whole shillings |
| `phone` | text | The number that paid |
| `retry_of` | uuid? | **FK** → `refunds`, **UK**: the failed refund that this one tries again, once at most |
| `requested_by`, `approved_by` | uuid? | **FK** → `users`. Empty when the system does it by rule |
| `our_reference`, `provider_reference`, `mpesa_receipt` | text | Each **UK**, as in `payments` |
| `status` | text | `waiting_for_approval`, `queued`, `pending`, `succeeded`, `failed` |

- **Two people:** `CHECK (approved_by <> requested_by)`. The KES 10,000 line is a setting, so the code decides when approval is needed (rule S4).
- **Indexes:** `payment_id`; `lot_id`; `status` for unfinished rows.

### `ledger_entries`
One event that moved money. Rows can only be added.

| Column | Type | Notes |
|---|---|---|
| `id` | bigint | **PK**, counts up |
| `event_key` | text | **UK**, such as `payment:<id>:succeeded`. The same event cannot be recorded twice |
| `description` | text | |
| `payment_id`, `payout_id`, `refund_id` | uuid? | **FK** → their tables; at most one is filled |
| `corrects_entry_id` | bigint? | **FK** → `ledger_entries`: this entry fixes that one |

- **Indexes:** each of the four foreign keys, only where filled.

### `ledger_lines`
The two or more sides of an entry. Plus is money into an account, minus is money out, and each entry adds up to zero.

| Column | Type | Notes |
|---|---|---|
| `entry_id` | bigint | **PK** part 1, **FK** → `ledger_entries` |
| `line_no` | smallint | **PK** part 2 |
| `account` | text | `mpesa`, `deposits_held`, `owed_to_farmers`, `owed_to_buyers`, `fee_income`, `mpesa_charges` |
| `amount_cents` | bigint | Not 0 |
| `lot_id` | uuid? | **FK** → `lots` |

- **Must balance:** a trigger adds up the lines when the transaction ends, and cancels everything if the sum is not 0.
- **Append-only:** the application's database user may read and add ledger rows, but not change or delete them.
- **Indexes:** (`account`, `entry_id`) for balances; `lot_id` for "all money for this lot".

### `mpesa_checks` *(added)*
What each night's comparison of our ledger with M-Pesa's records found. It has no foreign keys, because M-Pesa may name a transfer that we do not have: that is one of the things it looks for.

| Column | Type | Notes |
|---|---|---|
| `day` | date | **PK**. Comparing the same day again replaces the row |
| `compared` | integer | How many transfers |
| `differences` | jsonb | Our reference and the problem, for each. Empty when all is well |
| `checked_at` | timestamptz | |

---

## 8. Trust and disputes

```mermaid
erDiagram
    lots ||--o{ ratings : "earns"
    users ||--o{ ratings : "gives"
    users ||--o{ strikes : "receives"
    lots |o--o{ strikes : "caused by"
    users ||--o{ flags : "raised on"
    users ||--o{ reports : "sends"
    lots |o--o{ reports : "about"
    listings |o--o{ reports : "about"
    lots ||--o| disputes : "may have"
    disputes ||--o{ dispute_photos : "supported by"
    disputes ||--o{ dispute_decisions : "decided in"
    disputes ||--o{ appeals : "appealed in"
    strikes ||--o| strike_appeals : "appealed in"

    ratings {
        uuid id PK
        uuid lot_id FK
        uuid rater_id FK
        uuid rated_id FK
        smallint score
    }
    strikes {
        uuid id PK
        uuid user_id FK
        uuid lot_id FK
        uuid given_by FK
        text severity
        timestamptz expires_at
    }
    strike_appeals {
        uuid strike_id PK, FK
        uuid given_by FK
        uuid decided_by FK
        text outcome
    }
    flags {
        uuid id PK
        uuid user_id FK
        uuid other_user_id FK
        uuid handled_by FK
        text kind
    }
    reports {
        uuid id PK
        uuid reporter_id FK
        uuid reported_id FK
        uuid lot_id FK
        uuid listing_id FK
        uuid handled_by FK
    }
    disputes {
        uuid id PK
        uuid lot_id FK, UK
        uuid buyer_id FK
        uuid farmer_id FK
        text status
    }
    dispute_photos {
        uuid id PK
        uuid dispute_id FK
        uuid submitted_by FK
    }
    dispute_decisions {
        uuid id PK
        uuid dispute_id FK
        uuid decided_by FK
        uuid checked_by FK
        smallint round
    }
    appeals {
        uuid id PK
        uuid dispute_id FK
        uuid appellant_id FK
        uuid decided_by FK
    }
```

### `ratings`
What each side says about the other after a lot ends.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `lot_id` | uuid | Part of the key below |
| `buyer_id`, `farmer_id` | uuid | **FK** (`lot_id`, `buyer_id`, `farmer_id`) → `lots`: really the two sides of that lot |
| `rater_id`, `rated_id` | uuid | A check: one of those two rates the other |
| `score` | smallint | 1 to 5 |
| `comment` | text? | Only the person it is about can read it |

- **Unique:** (`lot_id`, `rater_id`): one rating per person per lot.
- **Index:** `rated_id`, for a person's average.
- Rows are never changed or deleted. A rating that could be changed could be traded for a better one.

### `shown_ratings` and `user_records` *(added)*
Two **views**. `shown_ratings` has only the ratings that both sides have given, or that are more than 7 days old, so that nobody rates in revenge. `user_records` has one row for each person: bookings `kept` and `broken`, how many ratings, and their `average`. Everyone may see those numbers. It also has `strikes`, how many count now, which only search uses.

### `earned_trust` *(added)*
A **view** with one row for each person: the trust level they have earned. *Verified* needs an ID that passed and, for a farmer, a verified farm. *Trusted* also needs 10 bookings kept, and 90% of all. Both numbers are in `settings`. `users.trust_level` is a copy, refreshed when staff check an ID or a farm, and every 10 minutes.

### `strikes`
A breach that a person confirmed, and what it brought. Small ones, which bring only a warning, are here too.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `user_id` | uuid | **FK** → `users` |
| `severity` | text | `minor`, `serious`, `severe` |
| `rule` | text | Such as `F4` |
| `reason` | text | Shown to the user |
| `lot_id` | uuid? | **FK** → `lots` |
| `given_by` | uuid | **FK** → `users` (staff) |
| `consequence` | text | `warning`, `limited`, `strike`, `suspended`, `banned` |
| `until` | timestamptz? | When the limit or suspension ends. Empty for a suspension that waits for a second person |
| `reviewed_by` | uuid? | **FK** → `users` (staff): the second person, for a severe one. Never the same as `given_by` |
| `expires_at` | timestamptz | 6 months later |
| `removed_at` | timestamptz? | Set if an appeal succeeds |

- **Index:** (`user_id`, `expires_at`), to count strikes that still apply. `lot_id`.
- **Unique:** (`id`, `given_by`), only so that `strike_appeals` can point at both.

### `strike_appeals` *(added)*
Someone else looks at a strike again. One at most for each, because the foreign key is also the primary key.

| Column | Type | Notes |
|---|---|---|
| `strike_id` | uuid | **PK** |
| `given_by` | uuid | **FK** (`strike_id`, `given_by`) → `strikes`: really the person who gave it |
| `reason` | text | From the user |
| `outcome`, `answer` | text? | `upheld` or `removed`, and why |
| `decided_by`, `decided_at` | uuid?, timestamptz? | Staff. Never the same as `given_by` |

### `flags`
Something the **system** noticed, for a person to look at. It changes nothing for the user.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `kind` | text | `same_id`, `same_payout_phone`, `repeat_pair`, `cancels_after_contact`, `never_accepts`, `copied_photo` |
| `user_id` | uuid | **FK** → `users` |
| `other_user_id` | uuid? | **FK** → `users`, when it is about a pair |
| `times` | integer | How often it happened |
| `status` | text | `open`, `dismissed`, `acted_on` |
| `handled_by` | uuid? | **FK** → `users` (staff) |

- **Unique:** (`kind`, `user_id`, `other_user_id`) for `open` rows, so that two nights do not raise the same one twice.
- **Index:** `user_id`.

### `reports`
Something a **user** complained about.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `reporter_id`, `reported_id` | uuid | **FK** → `users`; must be different people |
| `lot_id` | uuid? | **FK** → `lots` |
| `listing_id` | uuid? | **FK** → `listings`. At least one of the two is filled in |
| `kind` | text | `abuse`, `unsafe_food`, `contact_sharing`, `false_listing`, `trade_outside`, `visit`, `other` |
| `text` | text | |
| `status` | text | `open`, `dismissed`, `acted_on` |
| `handled_by` | uuid? | **FK** → `users` (staff) |

- **Unique:** (`reporter_id`, `lot_id`, `listing_id`, `kind`) for `open` rows.
- **Indexes:** `reported_id`; `listing_id` for `open` rows.

### `disputes`
A problem with one lot. Its money is frozen until this is closed.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `lot_id` | uuid | **UK**: one dispute per lot |
| `buyer_id`, `farmer_id` | uuid | **FK** (`lot_id`, `buyer_id`, `farmer_id`) → `lots`: really the two sides of that lot |
| `opened_by` | uuid? | One of those two, by a check; empty when it was opened because nobody said how the pickup went |
| `kind`, `reason` | text, text? | What went wrong, as a choice and in words |
| `answer`, `answered_at` | text?, timestamptz? | From the other side |
| `answer_due_at`, `decision_due_at` | timestamptz? | 24 hours, and 3 working days |
| `status` | text | `waiting_for_answer`, `waiting_for_decision`, `waiting_for_second`, `decided`, `appealed`, `closed` |
| `appeal_until` | timestamptz? | 7 days after the first decision |
| `buyer_accepted_at`, `farmer_accepted_at` | timestamptz? | Once both are set, the money moves at once |
| `closed_at` | timestamptz? | |

- **Indexes:** `decision_due_at` for rows that are not `closed`: support's queue. `buyer_id`; `farmer_id`.

### `dispute_decisions` *(added)*
What staff decided, and who agreed. A second row is the decision after an appeal.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `dispute_id` | uuid | **FK** → `disputes` |
| `round` | smallint | 1, or 2 after an appeal |
| `outcome` | text | `completed`, `refunded`, `split` |
| `farmer_share_cents` | bigint | The farmer's part of the deposit. The rest goes back to the buyer |
| `reason` | text | Both sides read it |
| `decided_by` | uuid | **FK** → `users` (staff) |
| `needs_check` | boolean | A refund above KES 10,000 (rule S4) |
| `checked_by`, `check_result` | uuid?, text? | The second person, never the same as `decided_by`: `approved` or `sent_back` |

- **Unique:** (`dispute_id`, `round`), not counting those that were sent back.
- A trigger refuses, in round 2, whoever took part in round 1.

### `dispute_photos`
Photos from either side. Only the two sides and staff can see them.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `dispute_id` | uuid | **FK** → `disputes` |
| `submitted_by` | uuid | **FK** → `users` |
| `storage_key` | text | **UK**: where the photo is |

- **Index:** `dispute_id`.

### `appeals`
A request for a different person to look again at a dispute. Strikes have a table of their own, `strike_appeals`.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `dispute_id` | uuid | **FK** → `disputes` |
| `appellant_id` | uuid | **FK** → `users` |
| `reason` | text | |

- **Unique:** (`dispute_id`, `appellant_id`): each side once.

---

## 9. Operations

```mermaid
erDiagram
    users |o--o{ messages_out : "is sent"
    users |o--o{ ussd_sessions : "dials"
    users |o--o{ audit_log : "acts in"
    users |o--o{ settings : "last changed"
    users ||--o| demo_people : "is played as"

    messages_out {
        uuid id PK
        uuid user_id FK
        text event_key UK
        text template
        text status
    }
    ussd_sessions {
        uuid id PK
        text provider_session_id UK
        uuid user_id FK
        text step
    }
    audit_log {
        bigint id PK
        uuid actor_id FK
        text action
        text entity_type
        text entity_id
    }
    settings {
        text key PK
        jsonb value
        uuid updated_by FK
    }
    demo_people {
        uuid user_id PK, FK
        uuid cast_id
        text part
    }
```

### `messages_out`
Every SMS we mean to send. It is written in the same transaction as the change that caused it, so a booking can never be saved without its SMS, or the other way round.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `user_id` | uuid? | **FK** → `users`; empty for a first sign-in code |
| `phone` | text? | Emptied after 30 days |
| `event_key` | text | **UK**: the same event does not send two messages |
| `template`, `language` | text | Such as `sign_in_code`, `sw` |
| `params` | jsonb | Ordinary values. Never codes |
| `secret_params_encrypted` | bytea? | Codes. Emptied once the message is sent |
| `status` | text | `queued`, `sending`, `sent`, `failed` |
| `provider_reference` | text? | **UK** |
| `attempts` | smallint | Given up after 5 |
| `next_attempt_at` | timestamptz | Later after each failure. While `sending`, when to assume that the worker stopped |
| `expires_at` | timestamptz? | Not sent after this: an old code is no use |

- **Indexes:** `next_attempt_at` for rows still waiting, for the worker; `user_id`. The first is a **partial index**: it holds only the few waiting rows, so it stays small however many have been sent.
- A `CHECK` refuses a `sent` or `failed` row that still holds a secret.
- Its status changes are not copied to `audit_log`. This table is already the record.

### `ussd_sessions`
Where a farmer is in the USSD menu, so they can continue after the line drops.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | **PK** |
| `provider_session_id` | text | **UK** |
| `phone` | text | |
| `user_id` | uuid? | **FK** → `users` |
| `step` | text | The screen they are on |
| `answers` | jsonb | What they typed so far, but never a buyer's code |
| `inputs` | integer | How many answers have been dealt with |
| `screen` | text | The last screen, to send again if it was lost on the way |
| `expires_at` | timestamptz | Until then, dialling again goes on from here |
| `ended_at` | timestamptz? | |
| `created_at` | timestamptz | |

- **Indexes:** (`phone`, `created_at`), to find the unfinished session and to count new ones; `user_id`.
- Deleted a day after it expires, because it holds a phone number.

### `audit_log`
Who changed what, and when. Rows can only be added.

| Column | Type | Notes |
|---|---|---|
| `id` | bigint | **PK**, counts up |
| `actor_id` | uuid? | **FK** → `users`; empty for the system |
| `action` | text | `lot.status_changed`, `user.contact_viewed` |
| `entity_type`, `entity_id` | text | **Not** a foreign key, because it can point to a row in any table |
| `from_status`, `to_status` | text? | |
| `reason` | text? | Required when staff open personal details (rule S5) |
| `details` | jsonb | No phones, codes, ID numbers or pins |

- **Indexes:** (`entity_type`, `entity_id`, `id`) for the history of one thing; (`actor_id`, `id`) for what one person did.

### `settings` *(added)*
Fees, distances and limits that an admin can change without a release.

| Column | Type | Notes |
|---|---|---|
| `key` | text | **PK**, such as `booking_fee_bps` |
| `value` | jsonb | Checked by the application |
| `updated_by` | uuid? | **FK** → `users` |
| `updated_at` | timestamptz | |

### `demo_people` *(added)*
The made-up people that one visitor of the demo plays with: a **cast**. It is empty wherever the demo is off ([decision 9](adr/0009-demo-without-codes.md)).

| Column | Type | Notes |
|---|---|---|
| `user_id` | uuid | **PK**, **FK** → `users`: nobody is in two casts |
| `cast_id` | uuid | The same for everyone of one visitor. **Not** a foreign key: there is no table of casts, because we would know nothing else about one |
| `part` | text | `farmer`, `buyer`, `support`, `neighbour`, `other_neighbour` |
| `created_at` | timestamptz | To allow only so many visitors in an hour |

- **Unique:** (`cast_id`, `part`), so each part is played once. It also finds a whole cast quickly, because `cast_id` comes first.
- The function `cast_of(person)` gives someone's cast, or `NULL`. Search, requests and the list of disputes use it to keep visitors apart.

---

## 10. One order, followed through the tables

All made up. IDs are shortened, and money is in cents, as stored. Otieno in Nairobi wants 10 crates of mangoes. No single farmer has enough, so the system combines two.

**1. The people** (`users`)

| id | name | ward_id → `wards` |
|---|---|---|
| u1 | Otieno (buyer) | a ward in Nairobi |
| u2 | Wanjiru (farmer) | a ward in Makueni |
| u3 | Mutua (farmer) | a ward in Makueni |

**2. The harvests** (`listings`). Wanjiru expects 8 crates and has not confirmed yet, so only 80%, rounded down to 6, can be booked. Mutua has confirmed.

| id | farmer_id | product_id | price_per_unit_cents | estimated | bookable | held | booked |
|---|---|---|---|---|---|---|---|
| L1 | u2 | mangoes | 120000 | 8 | 6 | 0 | 0 |
| L2 | u3 | mangoes | 125000 | 5 | 5 | 0 | 0 |

**3. Otieno orders.** One row in `orders`, two in `lots`. Each lot points **up** to the order and **across** to a listing.

| orders.id | reference | buyer_id | fee_rate_bps | deposit_rate_bps |
|---|---|---|---|---|
| O1 | MV-7K3Q9 | u1 | 300 | 1000 |

| lots.id | order_id | listing_id | farmer_id | buyer_id | quantity | deposit_cents | fee_cents | status |
|---|---|---|---|---|---|---|---|---|
| T1 | O1 | L1 | u2 | u1 | 6 | 72000 | 21600 | offered |
| T2 | O1 | L2 | u3 | u1 | 4 | 50000 | 15000 | offered |

T1 is 6 × KES 1,200 = KES 7,200, so its deposit is KES 720 and its fee KES 216.

**4. Both farmers accept.** Each lot becomes `accepted`, and `listings.quantity_held` becomes 6 on L1 and 4 on L2. If another buyer now asks for one more crate from L1, 7 is more than 6, and the database refuses.

**5. Otieno pays** KES 1,586: both deposits (1,220) and both fees (366).

| payments.id | order_id | our_reference | mpesa_receipt | amount_cents | status |
|---|---|---|---|---|---|
| P1 | O1 | MVP-0001 | TEST123ABC | 158600 | succeeded |

The ledger gets one entry with three lines that add up to zero:

| entry_id | account | amount_cents |
|---|---|---|
| 1 | mpesa | +158600 |
| 1 | deposits_held | -122000 |
| 1 | fee_income | -36600 |

If M-Pesa sends the same callback again, the unique `event_key` stops a second entry. Both lots become `booked`, and the 6 and 4 move from `quantity_held` to `quantity_booked`. In the same transaction, `messages_out` gets the SMS messages with contacts and codes.

**6. Otieno collects from Wanjiru.** He pays her the KES 6,480 balance directly and gives her the code. She enters it, and T1 becomes `completed`. A `payouts` row is queued for her deposit:

| payouts.id | lot_id | farmer_id | amount_cents | status |
|---|---|---|---|---|
| Y1 | T1 | u2 | 72000 | succeeded |

| entry_id | account | amount_cents | Meaning |
|---|---|---|---|
| 2 | deposits_held | +72000 | No longer held... |
| 2 | owed_to_farmers | -72000 | ...now owed to Wanjiru |
| 3 | owed_to_farmers | +72000 | Debt cleared... |
| 3 | mpesa | -72000 | ...because the money was sent |

**7. They rate each other** (`ratings`): (T1, rater u1, rated u2, 5) and (T1, rater u2, rated u1, 5). Mutua's lot goes the same way on its own. If it went wrong, only T2 would be disputed, and Wanjiru would still be paid.

**Asking questions by following keys.** "Which wards did order MV-7K3Q9 come from?" walks along the foreign keys:

```sql
SELECT wards.name, lots.quantity
FROM orders
JOIN lots     ON lots.order_id = orders.id
JOIN listings ON listings.id = lots.listing_id
JOIN farms    ON farms.id = listings.farm_id
JOIN wards    ON wards.id = farms.ward_id
WHERE orders.reference = 'MV-7K3Q9';
```

---

## 11. Which phase creates what

Built so far: everything in phases 0 to 5, and the demo of phase 6.

| Phase | Tables |
|---|---|
| 0 Base | `counties`, `constituencies`, `wards`, `users`, `user_roles`, `sessions`, `sign_in_codes`, `messages_out`, `audit_log`, `settings` |
| 1 Catalogue and listings | `products`, `varieties`, `units`, `product_suggestions`, `product_interest`, `farms`, `listings`, `listing_photos`, `staff_authenticators` |
| 2 Search and matching | No tables, but one view: `searchable_listings`. With 35,000 open listings a search took under 0.2 seconds, so no index was added |
| 3 Orders and payments | `orders`, `lots`, `payments`, `payouts`, `refunds`, `ledger_entries`, `ledger_lines`, `mpesa_checks` |
| 4 Requests, SMS and USSD | `requests`, `offers`, `ussd_sessions` |
| 5 Trust | `ratings`, `strikes`, `strike_appeals`, `flags`, `reports`, `disputes`, `dispute_decisions`, `dispute_photos`, `appeals`, `identity_checks`, `agent_counties` |
| 6 Demo | `demo_people`, and the function `cast_of` |

A column that points to a table from a later phase, such as `lots.offer_id`, is added in that later phase.

---

## 12. Try it yourself

Start the database with `npm run db` and `npm run db:migrate`, then open it with `npm run db:psql`. Leave with `\q`. The real definitions are in [`apps/api/migrations`](../apps/api/migrations). In `psql`, `\d wards` shows a table's columns, its indexes, the keys it points **to**, and the tables that point **at** it.

### Places: a chain of one-to-many

**1. Follow the keys up.** A ward knows its constituency, and that knows its county. The ward does not store its county, because the answer is already there: storing a fact once means two copies can never disagree.

```sql
SELECT wards.name AS ward, constituencies.name AS constituency, counties.name AS county
FROM wards
JOIN constituencies ON constituencies.id = wards.constituency_id
JOIN counties       ON counties.id = constituencies.county_id
WHERE wards.name = 'Township';
```

Each `JOIN` is one step along a foreign key: "find the row over there whose `id` is written here". You get several rows, all called Township, which is why `wards.name` alone cannot be unique.

**2. Follow the keys down.** The same two joins, started from the county, give many rows for each one. `GROUP BY` folds them back into one.

```sql
SELECT counties.name, count(DISTINCT constituencies.id) AS constituencies, count(*) AS wards
FROM counties
JOIN constituencies ON constituencies.county_id = counties.id
JOIN wards          ON wards.constituency_id = constituencies.id
GROUP BY counties.id
ORDER BY wards DESC
LIMIT 5;
```

Why `DISTINCT`? After the second join, each constituency is repeated once for every ward it has. Take `DISTINCT` out and both columns show the same number. This is the most common mistake with joins.

**3. Watch a foreign key refuse bad data.**

```sql
INSERT INTO wards (id, constituency_id, name, centre)
VALUES (9999, 999, 'Nowhere', 'POINT(37 -1)');
-- ERROR: insert or update on table "wards" violates foreign key constraint
--        "wards_constituency_id_fkey"

DELETE FROM counties WHERE id = 1;
-- ERROR: update or delete on table "counties" violates foreign key constraint
--        "constituencies_county_id_fkey"
```

The first protects the "many" side: no ward without a constituency. The second protects the "one" side: no county may vanish while others point at it.

**4. See an index at work.** `EXPLAIN` shows how PostgreSQL plans to find the rows.

```sql
EXPLAIN SELECT * FROM wards WHERE constituency_id = 85;
EXPLAIN SELECT * FROM wards WHERE name = 'Township';
```

The first uses `wards_constituency_id_name_key`, the index behind the unique key on (`constituency_id`, `name`). The second says `Seq Scan`: it reads every ward. The same index cannot help there, because it is sorted by constituency first, just as a phone book sorted by surname cannot find everyone called Wanjiru.

**5. A relation without a key.** Nothing links two wards, yet we can still join them, by distance. `ST_DWithin` can use the `centre` index, and farmers are found this way too (lesson 26).

```sql
SELECT near.name, round(ST_Distance(here.centre, near.centre) / 1000) AS km
FROM wards AS here
JOIN wards AS near ON near.id <> here.id AND ST_DWithin(here.centre, near.centre, 10000)
WHERE here.id = 446
ORDER BY km;
```

The table is joined to itself, so each copy needs its own name: `here` and `near`.

### People: one-to-many, many-to-many, and no relation at all

Sign up first, so that there is something to see: `npm run dev`, then use the site, or the calls in the API's tests.

**6. A list inside a person.** One person can have two roles. Where do they go?

A column `roles = 'farmer,buyer'` looks easy, but the database could not check the words, stop a role being there twice, or quickly find every farmer. So each role gets its own row in `user_roles`, and the pair (`user_id`, `role`) is the primary key: the same role twice is refused.

```sql
SELECT users.name, array_agg(user_roles.role) AS roles
FROM users
JOIN user_roles ON user_roles.user_id = users.id
GROUP BY users.id;
```

`agent_counties`, in phase 5, has the same shape, but its second half points to another table. That makes it a true **join table**: many agents to many counties.

**7. `JOIN` hides, `LEFT JOIN` shows.** Which counties have no users yet?

```sql
SELECT counties.name, count(users.id) AS people
FROM counties
JOIN constituencies ON constituencies.county_id = counties.id
JOIN wards          ON wards.constituency_id = constituencies.id
LEFT JOIN users     ON users.ward_id = wards.id
GROUP BY counties.id
ORDER BY people DESC, counties.name;
```

A plain `JOIN users` would drop every ward without users, and most counties would vanish from the answer. `LEFT JOIN` keeps them and fills the user's columns with `NULL`. That is also why it says `count(users.id)`, which skips `NULL`, and not `count(*)`, which would count the empty rows too.

**8. Many rows, one owner.** Each device you sign in on is one row in `sessions`. Its foreign key has no index of its own unless we make one, and we did: "sign out everywhere" looks for exactly this.

```sql
SELECT users.name, sessions.created_at, sessions.revoked_at
FROM sessions JOIN users ON users.id = sessions.user_id
ORDER BY sessions.created_at DESC;
```

**9. A relation we chose not to have.** `sign_in_codes.phone` and `users.phone` hold the same kind of value, but there is no foreign key between them. With one, a new person could never get a first code: the code comes before the user. You may still join on the two columns. A key is a **promise** that the other row exists, not permission to compare.

`audit_log.entity_id` has none for another reason: one row names a user, the next a listing. A foreign key can point to only one table. The price is that the database cannot check it.

**10. Watch the rules say no.** `BEGIN` and `ROLLBACK` let you try things and leave no trace.

```sql
BEGIN;
INSERT INTO user_roles (user_id, role) SELECT id, 'admin' FROM users LIMIT 1;
-- ERROR: Staff may not trade
ROLLBACK;

BEGIN;
SET LOCAL ROLE mavuno_app;  -- what the API is allowed to do
DELETE FROM audit_log;
-- ERROR: permission denied for table audit_log
ROLLBACK;
```

**11. All or nothing.** Signing up writes to four tables: `users`, `user_roles`, `audit_log` and `sessions`. They share one **transaction**, so a crash half way leaves none of them. Without that, there could be a user with no role, who can do nothing and cannot sign up again because the phone is taken. The order matters too: the user comes first, because the other three point at it.

**12. One-to-one.** Add a member of staff with `npm run staff -- 0700000009 admin "Amina Mfano"`, sign in as them, then look:

```sql
SELECT users.name, user_roles.role, staff_authenticators.confirmed_at
FROM users
JOIN user_roles                ON user_roles.user_id = users.id
LEFT JOIN staff_authenticators ON staff_authenticators.user_id = users.id;
```

`staff_authenticators.user_id` is a foreign key **and** the primary key. As a foreign key it must name a real user. As a primary key it cannot repeat. Together: at most one authenticator each.

Why not put the secret in `users`? Nearly every query reads `users`, and almost no user is staff. Apart, the secret is loaded only by the code that checks it, and `users` has no column that is empty for everybody else.

### Catalogue: a real join table, and rules across columns

**13. A join table between two tables.** Sign up on the site, open Products, tick two products that are coming soon, then follow the relation in both directions:

```sql
-- What is each person waiting for?
SELECT users.name, array_agg(products.name_en) AS waiting_for
FROM product_interest
JOIN users    ON users.id = product_interest.user_id
JOIN products ON products.id = product_interest.product_id
GROUP BY users.id;

-- How many people wait for each product?
SELECT products.name_en, count(product_interest.user_id) AS people
FROM products
LEFT JOIN product_interest ON product_interest.product_id = products.id
WHERE products.status = 'coming_soon'
GROUP BY products.id
ORDER BY people DESC, products.name_en
LIMIT 5;
```

`product_interest` is "many of these go with many of those": many users, many products. Each row is one pair, and the pair is the primary key, so ticking twice still counts once.

The primary key's index is sorted by `user_id` first. That serves the first question, but not "who waits for avocados?", so `product_id` has an index of its own. A join table often needs both.

**14. The same word is a different row.** Why does `units` point to `products`, and not the other way round?

```sql
SELECT products.name_en AS product, units.name_en AS unit, units.grams
FROM units JOIN products ON products.id = units.product_id
WHERE products.status = 'active'
ORDER BY products.id, units.id;
```

"Crate" is there twice, once for mangoes and once for oranges, because they do not weigh the same. So a unit belongs to one product: one-to-many, not many-to-many. Ask "is it really the same thing, or only the same name?" before you share a row.

**15. A foreign key that may be empty.** `product_suggestions.product_id` is a foreign key, but a new suggestion has no product yet. `NULL` means "no row over there", and the key only checks values that are filled in. That is the `|o` in the diagram. A `CHECK` then says **when** it may be empty:

```sql
BEGIN;
INSERT INTO product_suggestions (user_id, name) SELECT id, 'Dragon fruit' FROM users LIMIT 1;
UPDATE product_suggestions SET status = 'approved', decided_by = user_id WHERE name = 'Dragon fruit';
-- ERROR: new row for relation "product_suggestions" violates check constraint
--        "product_suggestions_product"
ROLLBACK;
```

A foreign key compares a row with another table. A `CHECK` compares the columns of one row with each other. Here you need both.

This table also has two foreign keys to `users`: `user_id` suggested it, and `decided_by` answered. Two tables can be related in more than one way, and then you join the same table twice, under two names:

```sql
SELECT product_suggestions.name, person.name AS suggested_by, admin.name AS decided_by
FROM product_suggestions
JOIN users AS person     ON person.id = product_suggestions.user_id
LEFT JOIN users AS admin ON admin.id = product_suggestions.decided_by;
```

**16. An index on some of the rows.** `product_suggestions_pending_idx` holds only rows `WHERE status = 'pending'`. After a few years there may be thousands of old suggestions and five waiting: the index has five entries. This is a **partial index**. It is used only by a query that asks for the same condition.

### Farms: who may be related to whom

Add a farm on the site first, under "My farms".

**17. Two paths to a place.** A user has a ward, and so does each of their farms. That looks like the same fact twice, but it is not: a person may live in Nairobi and farm in Makueni.

```sql
SELECT users.name, home.name AS lives_in, farms.name AS farm, land.name AS farms_in
FROM farms
JOIN users         ON users.id = farms.owner_id
JOIN wards AS home ON home.id = users.ward_id
JOIN wards AS land ON land.id = farms.ward_id;
```

Before you remove a "copy", ask whether the two could ever differ. The county, on the other hand, is stored in neither, because the ward decides it.

**18. A rule that needs another table.** An agent may not verify a farm of someone they registered. A `CHECK` cannot say that: it sees one row of `farms`, and who registered the owner is in `users`. A **trigger** can look there. It is a function that the database runs by itself before it saves the row:

```sql
BEGIN;
UPDATE farms SET verified_by = owner_id, verified_at = now();
-- ERROR: An agent may not verify a farm of someone they registered
ROLLBACK;
```

`users.registered_by` is a foreign key to `users` itself: one user registers many others. A table may be related to itself.

Which tool for which rule?

| The rule looks at | Use |
|---|---|
| One value, or one row | `CHECK` |
| Whether a row exists elsewhere | Foreign key |
| Whether another row has the same value | Unique key |
| Anything else in other tables | Trigger, used rarely because it is easy to forget |

### Listings: where the relations meet

Add a farm and list a harvest on the site first. Dry maize gives the same answers as below.

**19. One row, five relations.** A listing says who sells, where it grows, what it is, which kind, and how it is counted. Each is a foreign key:

```sql
SELECT users.name AS farmer, wards.name AS ward, products.name_en AS product,
       varieties.name_en AS variety, listings.quantity_estimated, units.name_en AS unit
FROM listings
JOIN users          ON users.id = listings.farmer_id
JOIN farms          ON farms.id = listings.farm_id
JOIN wards          ON wards.id = farms.ward_id
JOIN products       ON products.id = listings.product_id
JOIN units          ON units.id = listings.unit_id
LEFT JOIN varieties ON varieties.id = listings.variety_id;
```

Why is only the last one a `LEFT JOIN`? `variety_id` may be empty: matoke has no varieties. With a plain `JOIN`, every matoke listing would vanish from the answer. A useful habit: **a foreign key that may be `NULL` needs a `LEFT JOIN`.**

**20. A foreign key of two columns.** Each of these keys alone could be right while the pair is nonsense: a real maize product, with a real variety, that is a mango.

```sql
BEGIN;
UPDATE listings SET variety_id = (SELECT id FROM varieties WHERE name_en = 'Kent')
WHERE product_id = (SELECT id FROM products WHERE slug = 'maize-dry');
-- ERROR: insert or update on table "listings" violates foreign key constraint
--        "listings_variety_id_product_id_fkey"
ROLLBACK;
```

The key is (`variety_id`, `product_id`) → `varieties` (`id`, `product_id`): "there must be a row over there with this ID **and** this product". That is why `varieties` has a unique key on the pair, although `id` alone is unique already.

(`farm_id`, `farmer_id`) → `farms` (`id`, `owner_id`) works the same way. Nobody can list a harvest from a neighbour's farm, even if the API had a mistake.

**21. Never oversell.** Before the harvest is confirmed, only 80% can be booked:

```sql
SELECT quantity_estimated, quantity_bookable, quantity_held, quantity_booked FROM listings;

BEGIN;
UPDATE listings SET quantity_held = quantity_bookable + 1;
-- ERROR: new row for relation "listings" violates check constraint "listings_never_oversell"
ROLLBACK;
```

**22. Two people at the same moment.** Open two windows with `npm run db:psql`. In the first:

```sql
BEGIN;
SELECT quantity_bookable, quantity_held FROM listings LIMIT 1 FOR UPDATE;
```

In the second, type the same two lines. It waits: `FOR UPDATE` locks the row until the first window ends its transaction. Type `ROLLBACK;` in the first, and the second goes on, with the newest values.

Without the lock, both could read "2 left" and both sell 2. The lock makes them take turns, and the `CHECK` is there in case someone forgets the lock.

**23. A fact that is copied on purpose.** `listings.unit_grams` is often the same as `units.grams`. Lesson 1 said to store a fact once, so why twice? Because they are two facts: what this kind of sack weighs **now**, and what it weighed **in this offer**. If an admin corrects the unit, offers already made must not change. In phase 3 the price is copied from the listing into each booking for the same reason.

**24. "At most five", without counting.** A listing has many photos, but never more than five. No trigger is needed:

```sql
SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
WHERE conrelid = 'listing_photos'::regclass ORDER BY conname;
```

`position` must be from 1 to 5, and (`listing_id`, `position`) is unique. So there are five places, and each holds one photo. A sixth has nowhere to go, even if six arrive at the same moment.

The picture itself is a file, and the row only holds its name. Large files would make the database slow to copy and back up. The price: a file is not part of a transaction. So the code saves the file **before** the row and removes it **after** the row. If something fails half way, there may be a file without a row, which harms nobody, but never a row without its file.

### Search: a question that is saved

**25. A view.** What may a buyer see? The answer needs five tables and eight conditions. Search, the page of one listing and the harvest map all ask it. If each had its own copy, one would sooner or later forget a condition. So the question is stored once, with a name:

```sql
SELECT id, quantity_free, harvest_from FROM searchable_listings;
\d+ searchable_listings
```

A view stores the **question**, not the answer. Publish a harvest, ask again, and it is there. Nothing was copied, so nothing can be out of date.

It also works as a fence. Try to get a pin through it:

```sql
SELECT pin FROM searchable_listings;
-- ERROR: column "pin" does not exist
```

The API reads this view when a buyer asks, so a mistake there cannot give away where a farm is.

**26. A join by distance, with a limit from another table.** `products.max_distance_km` says how far each product may travel. Which open harvests are near enough to ward 1439, in Nairobi?

```sql
SELECT products.name_en, wards.name AS ward, round(ST_Distance(found.ward_centre, here.centre) / 1000) AS km
FROM searchable_listings AS found
JOIN products ON products.id = found.product_id
JOIN wards ON wards.id = found.ward_id
JOIN wards AS here ON here.id = 1439
WHERE products.max_distance_km IS NULL
   OR ST_DWithin(found.ward_centre, here.centre, products.max_distance_km * 1000)
ORDER BY km;
```

`wards` is joined twice, for two different reasons: where the harvest is, and where the buyer is. And look at the `IS NULL`: dry maize has no limit, and `NULL * 1000` is `NULL`, which is not true. Without that line, dry maize would never appear.

**27. Comparing a row with all the others.** `GROUP BY` folds rows together. A **window function** looks at them all and keeps each one:

```sql
SELECT id, price_per_unit_cents, min(price_per_unit_cents) OVER (PARTITION BY product_id, unit_id) AS lowest
FROM searchable_listings;
```

`PARTITION BY` says which rows to compare with. This is how a result gets "Lowest price per kg" beside it.

**28. A table joined to itself, for pairs.** To put farmers together, we need to know which wards lie near each other. The same table is used twice, and each row of the answer is a pair:

```sql
SELECT a.name AS first, b.name AS other, round(ST_Distance(a.centre, b.centre) / 1000) AS km
FROM wards a
JOIN wards b ON a.id < b.id AND ST_DWithin(a.centre, b.centre, 30000)
WHERE a.id IN (411, 412, 413) AND b.id IN (411, 412, 413);
```

Why `a.id < b.id`? Without it, every ward would be paired with itself, and every pair would come twice: Tulimani with Mbooni, and Mbooni with Tulimani.

This is a many-to-many relation **without** a join table. A table of pairs would have to be kept right whenever a ward moved. Here the answer is worked out from the two centres, so there is nothing to keep.

**29. Counting people, not rows.** The harvest map adds up each county, and hides a figure that rests on fewer than five farmers:

```sql
SELECT counties.name, date_trunc('week', found.harvest_from::timestamp)::date AS week,
       count(*) AS listings, count(DISTINCT found.farmer_id) AS farmers,
       sum(found.quantity_free::bigint * found.unit_grams) / 1000000 AS tonnes
FROM searchable_listings AS found
JOIN counties ON counties.id = found.county_id
GROUP BY counties.name, week
HAVING count(DISTINCT found.farmer_id) >= 5;
```

- `count(*)` counts listings. One farmer with five listings would pass, so the rule needs `count(DISTINCT ...)`.
- `WHERE` chooses rows **before** they are grouped. `HAVING` chooses groups **after**. "At least five farmers" is about a group, so it cannot go in `WHERE`.

You will probably get no rows, because your own database has too few farmers. Change the 5 to a 1 to see them.

**30. A key of two columns can prove something.** A lot holds a buyer, and its order holds one too. What stops them from being different people? Not the application. Try it:

```sql
BEGIN;
INSERT INTO orders (reference, buyer_id, fee_rate_bps, fee_minimum_cents, deposit_rate_bps)
SELECT 'MV-TEST2', id, 300, 5000, 1000 FROM users ORDER BY id LIMIT 1;

-- The order belongs to the first user, but this lot names the last one.
INSERT INTO lots (order_id, buyer_id, listing_id, farmer_id, quantity, unit_grams,
                  price_per_unit_cents, deposit_cents, fee_cents, pickup_at, respond_by)
SELECT orders.id, (SELECT max(id::text)::uuid FROM users), gen_random_uuid(), gen_random_uuid(), 1, 90000,
       400000, 40000, 12000, now(), now()
FROM orders WHERE reference = 'MV-TEST2';
ROLLBACK;
```

The error names `lots_order_id_buyer_id_fkey`. The foreign key is on the **pair** (`order_id`, `buyer_id`), so the pair must exist in `orders`. That is also why `orders` has a second unique key on (`id`, `buyer_id`), which looks useless at first: a foreign key can only point at something unique.

Once the copies are proven true, a plain check on one row can use them: `CHECK (buyer_id <> farmer_id)`.

**31. Two people want the last sacks.** Never read a number, decide in the application, and then write. Someone else can come in between. Do all of it in one statement:

```sql
UPDATE listings
SET quantity_held = quantity_held + 6
WHERE id = '...' AND quantity_held + quantity_booked + 6 <= quantity_bookable;
```

`UPDATE 1` means you got them, `UPDATE 0` means that they are gone. The first `UPDATE` locks the row. The second waits, and then **checks its `WHERE` again** on the new values. To see it, open `npm run db:psql` in two windows, start with `BEGIN;` in both, run it in both, and watch the second one wait until the first says `COMMIT;` or `ROLLBACK;`.

A test does this with 50 farmers' answers for 10 sacks. Exactly 10 succeed.

**32. Every shilling is in two places.** The ledger never says "the balance is now 500". It says where money came from and where it went, so the lines of each entry add up to zero. What an account holds is a sum:

```sql
SELECT account, sum(amount_cents) / 100 AS shillings, count(*) AS lines
FROM ledger_lines GROUP BY account ORDER BY account;

SELECT sum(amount_cents) FROM ledger_lines;  -- always 0, or empty while there are no lines
```

A minus in `deposits_held` is no mistake: it is money that we hold but that belongs to someone else.

Now try to cheat:

```sql
BEGIN;
INSERT INTO ledger_entries (event_key, description) VALUES ('test', 'One line only');
INSERT INTO ledger_lines (entry_id, line_no, account, amount_cents)
SELECT id, 1, 'mpesa', 100 FROM ledger_entries WHERE event_key = 'test';
COMMIT;
```

Both `INSERT`s work, and the `COMMIT` fails. A `CHECK` sees one row, but "adds up to zero" is about many, so a trigger does it. It is **deferred**: it waits for the end of the transaction, because after the first line no entry balances yet.

**33. Unique, but only sometimes.** An order may have many payments, because the first ones can fail. It may have only one that is still going on. A **partial unique index** says exactly that:

```sql
SELECT indexname, indexdef FROM pg_indexes
WHERE indexname IN ('payments_one_open', 'payouts_one_for_each_lot');
```

The part after `WHERE` decides which rows count. A payment that failed is not in the index, so it is in nobody's way.

**34. The same news twice.** M-Pesa may tell us about a payment twice, or an hour late. Three things in the tables make that harmless, and each would be enough by itself:

- `UPDATE payments SET status = 'succeeded' ... WHERE status = 'pending'` changes a row only the first time.
- `mpesa_receipt` is unique, so one receipt cannot pay for two orders.
- `event_key` is unique, so the ledger refuses to write down the same event again.

**35. Rows that point at their own table.** A refund that M-Pesa refused is not changed: a new row tries again, and `retry_of` points at the old one. So `refunds` has a foreign key to `refunds`. To look at both, join the table to itself, with a name for each side:

```sql
SELECT again.our_reference, first.our_reference AS tries_again, first.status AS first_try
FROM refunds AS again
JOIN refunds AS first ON first.id = again.retry_of;
```

`retry_of` is also unique, so two members of staff who press "Send again" at the same moment cannot send the money twice.

**36. What is missing?** A join finds rows that have a partner. Often you want those without one, such as failed refunds that nobody has tried again:

```sql
SELECT our_reference FROM refunds AS failed
WHERE status = 'failed'
  AND NOT EXISTS (SELECT 1 FROM refunds WHERE retry_of = failed.id);
```

The same question finds mistakes. Collected lots without a payout should not exist:

```sql
SELECT lots.id FROM lots
LEFT JOIN payouts ON payouts.lot_id = lots.id
WHERE lots.status = 'completed' AND payouts.id IS NULL;
```

`LEFT JOIN` keeps every lot, and fills in `NULL` where there is no payout. `WHERE ... IS NULL` then keeps only those.

### Requests: optional relations, and pairs that go together

**37. A join table with a life of its own.** One request gets offers from many harvests, and one harvest can be offered to many requests. That is many-to-many, and `offers` is the join table between them. Unlike `user_roles`, its rows carry facts (a quantity, a price) and change over time (`status`), so it has an `id` of its own that other tables can point at.

Post a request and make two offers for it, and then:

```sql
SELECT requests.quantity AS asked, offers.quantity AS offered, offers.status, listings.quantity_held
FROM requests
JOIN offers ON offers.request_id = requests.id
JOIN listings ON listings.id = offers.listing_id;
```

Before the buyer accepts, `quantity_held` is not changed by any offer.

**38. A key that may be empty.** Most lots come straight from a search, and some from an offer. So `lots.offer_id` is a foreign key that may be `NULL`. It means "from no offer", and the database checks only the ones that are filled in. An inner join would lose the first kind, so ask with a `LEFT JOIN`:

```sql
SELECT lots.id, lots.price_per_unit_cents, offers.id IS NOT NULL AS came_from_an_offer
FROM lots LEFT JOIN offers ON offers.id = lots.offer_id;
```

The column is also **unique**. That makes it one-to-one: an offer becomes one lot at most, even if the buyer presses the button twice. Many lots may still have `NULL`, because in a unique column two `NULL`s do not count as the same.

**39. The path must lead back to the same place.** From a lot there are two ways to a listing: `lots.listing_id`, and `lots.offer_id` → `offers.listing_id`. If they ever differed, a farmer would lose sacks that were never offered. A foreign key of two columns closes the circle:

```sql
SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
WHERE conrelid = 'lots'::regclass AND contype = 'f';
```

`(offer_id, listing_id) REFERENCES offers (id, listing_id)` says: this offer exists, **and** it was for this listing. Whenever your diagram has a loop, ask whether both ways round must agree.

**40. A view that makes pairs.** Which requests may a farmer see? No foreign key connects a farmer to a request: they belong together because of a distance. `requests_near_farmers` joins them on that:

```sql
SELECT users.name, count(*) AS requests, round(min(metres) / 1000) AS nearest_km
FROM requests_near_farmers
JOIN users ON users.id = farmer_id
GROUP BY users.id;
```

A farmer with two farms near one request would appear twice, so the view has `GROUP BY` farmer and request, and keeps the shorter way with `min`.

**41. A timer that may run twice.** Every hour, a job asks farmers to confirm harvests that are three days away or less. It might run twice at the same moment, or not at all for a night. Finding the rows first and marking them afterwards would leave a gap in between. One statement does both, and gives back what it changed:

```sql
BEGIN;
UPDATE listings
SET reminders_sent = reminders_sent + 1, reminded_on = current_date
WHERE status = 'active' AND harvest_confirmed_at IS NULL
  AND harvest_from BETWEEN current_date AND current_date + 3
  AND reminders_sent < 2 AND (reminded_on IS NULL OR reminded_on < current_date)
RETURNING id, reminders_sent;
ROLLBACK;
```

Run the `UPDATE` twice before the `ROLLBACK`. The second time it finds nothing, because the row itself remembers that it was done today. The SMS is saved in `messages_out` in the same transaction, so there is never one without the other.

**42. When a column of JSON is right.** `listings` has a column for each fact, because we search and check them. The answers in `ussd_sessions` are different: they are half finished, each menu has others, and nobody ever searches them. A column for each would be nearly always empty. So they are one `jsonb` value, and become real columns only when the farmer says "publish":

```sql
SELECT step, inputs, answers, answers ->> 'quantity' AS quantity
FROM ussd_sessions ORDER BY id DESC LIMIT 5;
```

Look at what the database cannot promise here: nothing stops `quantity` from being a word, and `productId` is not a foreign key. That is the price, and the reason why nothing that lasts is kept this way.

**43. A request that arrives twice.** The phone company sends everything typed so far, such as `1*2*40`, and sends it again if our answer was lost. Doing the last step twice could publish two harvests. `inputs` says how many answers were dealt with, so a repeated request finds nothing new, and gets the saved `screen` back. It is the same idea as `event_key` in the ledger: remember what was done, next to what it changed, in the same transaction.

**44. Rules about two rows.** "The second person is not the first" is about one row, so a check can hold it: `CHECK (checked_by <> decided_by)`. "Whoever decides the appeal had no part in the first decision" is about two rows, and a check only ever sees its own. A trigger can look at the other row before it lets the new one in:

```sql
SELECT round, outcome, needs_check, check_result, decided_by = checked_by AS same_person
FROM dispute_decisions ORDER BY dispute_id, round;
```

The application hides the button as well, which is friendlier. But hiding a button is not a rule: the database is what makes sure.

**45. One row for each decision, and not more columns.** The first plan had `decision`, `decision_reason` and `decided_by` in `disputes`. An appeal would have needed all of them again, as `second_decision` and so on, and a decision that was sent back would have been overwritten. When something can happen more than once, it wants its own table. Compare it with `buyer_accepted_at` and `farmer_accepted_at`: there are always exactly two sides, so two columns are fine.

**46. Wait before what cannot be undone.** An appeal can change who gets the money, but M-Pesa cannot bring it back from a phone. So a decision moves nothing by itself. This finds the disputes whose time is over:

```sql
SELECT id FROM disputes WHERE status = 'decided' AND appeal_until <= now();
```

Until then the deposit stays in `deposits_held`, and the ledger needs no corrections.

### Trust: what one row cannot say alone

**47. A row that exists but may not be seen yet.** A rating is saved at once, and shown only when the other side has rated too. Nothing in the row itself says which it is: the answer is in **another** row, and changes without this one being touched.

```sql
SELECT lot_id, score FROM ratings;
SELECT lot_id, score FROM shown_ratings;
```

Rate one booking from one side and run both. The second is empty until the other side has rated, or 7 days are over. A column `is_visible` would need something to switch it on at the right moment, and it could be forgotten. A view asks the question again each time.

**48. Say whose fault it was, once.** How reliable is a farmer? You could work it out from `status`, but a cancelled booking may be a flood or a broken promise, and only the moment of cancelling knows which. So that moment writes it down in `broken_by`, and everything later only counts:

```sql
SELECT users.name, kept, broken, average
FROM user_records JOIN users ON users.id = user_id
WHERE kept + broken > 0 ORDER BY broken DESC;
```

`kept` and `broken` themselves are **not** stored, like the total of an order. Store what happened, and work out what it adds up to.

**49. Borrow a column to make a rule possible.** "Whoever decides the appeal is not the person who gave the strike" is about two rows, as in lesson 44. There it took a trigger. Here there is another way: copy `given_by` into the appeal, and let a foreign key of two columns prove that the copy is right. Now both are in **one** row, and a plain check can compare them:

```sql
SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
WHERE conrelid = 'strike_appeals'::regclass AND contype IN ('f', 'c');
```

It works because `given_by` never changes. Disputes needed the trigger, because there two people can have had a part in the first decision, or one.

**50. Work it out from everything, not from the last thing.** A farmer has two suspensions, and wins the appeal against one. Setting the account back to `active` would be wrong. So no code ever says "undo": after each change, the account gets whatever the strikes that are left call for:

```sql
SELECT consequence, until FROM strikes
WHERE user_id = '...' AND removed_at IS NULL AND (until IS NULL OR until > now())
  AND consequence IN ('limited', 'suspended', 'banned');
```

`users.status` is a copy of the answer, kept because every request asks for it. A copy is safe when one function writes it, always in full.

**51. When two `NULL`s should be the same.** A flag may be about one person, and then `other_user_id` is `NULL`. Lesson 38 said that a unique column may hold many `NULL`s, so the same flag could be raised again every night. `NULLS NOT DISTINCT` turns that around:

```sql
SELECT indexdef FROM pg_indexes WHERE indexname IN ('flags_one_open', 'reports_one_open');
```

Look at the `WHERE` too: once staff have dealt with a flag, a new one may be raised later.

**52. Compare without being able to read.** Two people send the same ID number. We must notice, but nobody with a copy of the database may read it. So each number is saved twice: encrypted, which our support can undo, and as a **hash**, which nobody can, and which is always the same for the same number:

```sql
SELECT a.user_id, b.user_id AS same_id_as
FROM identity_checks a JOIN identity_checks b
  ON b.id_number_hash = a.id_number_hash AND b.user_id > a.user_id;
```

This is a table joined to **itself**, so each side needs its own name. `>` instead of `<>` shows every pair once. The encrypted column could not do this: it looks different each time, even for the same number. A plain hash would be weak too, because someone could hash all the ID numbers there are and compare. This one also needs a secret key, which is not in the database.

**53. A copy, and the view it is copied from.** Search and every order ask for a trust level, and working it out reads four tables. So `users.trust_level` keeps a copy, and the view `earned_trust` is where the rule stands. That makes a question possible that you cannot ask of most copies: is it still right?

```sql
SELECT users.name, trust_level AS copy, level AS earned
FROM users JOIN earned_trust ON user_id = users.id
WHERE trust_level <> level;
```

Any row here is put right within 10 minutes. Move a verified farm to another ward, run it at once, and you can see one. A badge that is a few minutes late harms nobody. The number of crates left could not wait like that, so lesson 48's advice stands: do not store what you can work out, unless you know how late the copy may be.

**54. Forget the value, keep the fact.** An ID number is erased after 5 years, but the badge it earned must stay. Deleting the row would lose both. So the columns with the number may be `NULL`, and a `CHECK` allows only two shapes: number and hash both there, or both gone with a date in `erased_at`:

```sql
SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
WHERE conrelid = 'identity_checks'::regclass AND contype = 'c';
```

`num_nonnulls` counts how many of its values are filled. Without the check, a mistake could erase the number and leave the hash, and a hash can still tell who has the same ID.

### The demo: many worlds in the same tables

**55. Is `NULL` the same as `NULL`?** Each visitor of the demo has a cast, and a request may reach only farmers of the same cast. Everyone outside the demo has no cast, so for them `cast_of` is `NULL`. Compare the two ways to ask "the same cast?":

```sql
SELECT NULL::uuid = NULL::uuid                    AS equal,
       NULL::uuid IS NOT DISTINCT FROM NULL::uuid AS not_distinct;
```

`=` answers `NULL`, which means "unknown", and `WHERE` keeps only what is true. With `=`, all real requests would disappear. `IS NOT DISTINCT FROM` treats two `NULL`s as the same. It is the twin of lesson 51, which did this for a unique index.

Look at who would see whose requests, and then at the same rule inside the view:

```sql
SELECT name, part, cast_of(id) FROM users LEFT JOIN demo_people ON user_id = id ORDER BY cast_id NULLS FIRST LIMIT 20;
\d+ requests_near_farmers
```

The rule is in the view, and not in each query, for the reason of lesson 25: nobody can forget it there.

### Check yourself

1. Why is `wards.constituency_id` not unique, while `staff_authenticators.user_id` is?
2. A user moves to another ward. How many rows change?
3. Which would hurt more: losing the index on `sessions.user_id`, or its foreign key?
4. A user may rate a product from 1 to 5, once. Which table holds the rating, and what is its primary key?
5. Can one suggestion be approved without a product? Which kind of rule decides that?
6. "The last pickup date is after the harvest date." "A farm's owner must be a farmer." Which rule needs which tool?
7. Could `listings` do without `farmer_id`, since the farm knows its owner?
8. You add a column to `listings`. Can buyers see it in `searchable_listings`?
9. "Only maize" and "only counties with more than 10 tonnes": which goes in `WHERE`, and which in `HAVING`?
10. Why does `orders` have no column for its total?
11. A ledger entry has a wrong amount. May you `UPDATE` it?
12. A lot has two rows in `payouts`. Has the farmer been paid twice?
13. Why does `requests` not have a column `accepted_offer_id`?
14. Why is `strike_appeals.strike_id` a primary key, while `appeals.dispute_id` is not?
15. An agent covers three counties, and a county has two agents. Why is there no column `county_id` in `users`?
16. `demo_people.user_id` is a primary key and a foreign key. What would change if only (`cast_id`, `user_id`) together were the primary key?

<details>
<summary>Answers</summary>

1. A constituency has many wards, so its ID repeats. A staff member has one authenticator, and making the foreign key the primary key too is what turns one-to-many into one-to-one.
2. One: `users.ward_id`. The county follows by itself, because it is never copied into `users`.
3. The key. Without the index, answers are slow but right. Without the key, a session could belong to nobody.
4. A new join table, such as `product_ratings`, with the primary key (`user_id`, `product_id`) and a column for the rating. A join table may carry facts about the pair.
5. No. The foreign key would allow it, because it accepts `NULL`. The `CHECK` does not.
6. The first compares two columns of one row: a `CHECK`. The second depends on `user_roles`, so the database would need a trigger. Here the API checks it instead, because only farmers can call that route.
7. It could: the farmer can be found through the farm. It is kept because "my harvests" asks for it all the time, and because a booking will point to (`id`, `farmer_id`). It is safe to keep only because the two-column key makes it impossible for the copy to be wrong.
8. No. A view gives only the columns it names, so a new private column stays private until someone adds it on purpose.
9. "Only maize" is about one listing: `WHERE`. The tonnes are known only once a county is added up: `HAVING`.
10. It can be worked out from the lots. If it were stored too, the two could disagree, and nobody would know which was right.
11. No, and the application's user is not even allowed to. Add a new entry that undoes the difference, with `corrects_entry_id` pointing at the wrong one. Then everyone can see both what happened and that it was put right.
12. No. The partial unique index allows one row for each lot that has not failed, so all but one of them must be failed tries.
13. A request may need several offers to be met, and one column holds only one. The "many" side points at the "one" side: each offer says which request it is for, and whether it was accepted.
14. One person gets a strike, so there is one appeal at most. A dispute has two sides, and each may appeal once: there the unique pair is (`dispute_id`, `appellant_id`).
15. One column holds one county, and an agent has three. It is many-to-many, so each pair gets a row of its own in `agent_counties`. In `users` the column would also be empty for everyone who is not an agent.
16. One person could be in several casts, and two visitors could then meet through them. `cast_of` would find two rows, and fail.

</details>
