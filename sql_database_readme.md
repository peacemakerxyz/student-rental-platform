# PUP IskoRENT — Database & SQL Guide (`pup_iskorent`)

This document covers the relational schema, views, `setup.php` account initialization, recent migrations, and troubleshooting steps for the **`pup_iskorent`** MySQL/MariaDB database.

## 🗄️ Overview & Entity-Relationship Architecture

The database preserves a normalized **13-table core schema** (`InnoDB`, `utf8mb4_unicode_ci`) designed to support peer-to-peer campus rentals, hourly and daily scheduling, handover logistics, safety reporting, and administrative auditing.

### Core Tables (13)

 1. **`users`** — Student and admin accounts (`@pup.edu.ph` / `@iskolarngbayan.pup.edu.ph`), bcrypt `password_hash`, `student_number`, `role` (`'student'` or `'admin'`), `is_verified`, and off-platform chat handles (`messenger_handle`, `viber_handle`, `telegram_handle`).

 2. **`campuses`** — PUP Metro Manila campus branches (`Sta. Mesa Main`, `CEA`, `COC`, `Hasmin`, `iTech`).

 3. **`categories`** — Lookup table for academic/equipment classifications (retained for relational integrity and icon fallbacks).

 4. **`items`** — Rental listings, supporting daily/hourly rates (`daily_rate`, `hourly_rate`, `rental_mode`), security deposits, `tags` (comma-separated keywords), `photo_url`, and soft-deletion via `status = 'removed'`.

 5. **`item_availability`** — Blackout dates or maintenance windows set by item owners.

 6. **`rentals`** — Rental bookings supporting both daily (`rental_unit = 'day'`) and hourly (`rental_unit = 'hour'`) durations, `start_datetime`, `end_datetime`, computed totals, deposit status, and lifecycle states (`pending`, `approved`, `active`, `completed`, `declined`, `cancelled`).

 7. **`meetup_spots`** — Pre-approved safe campus handover zones per campus (manageable by admins).

 8. **`rental_meetups`** — Handover scheduling linked to a rental, supporting initial proposals, counter-proposals (`proposed_by`, `proposed_time`, `custom_location`), and mutual confirmation (`confirmed_at`).

 9. **`return_inspections`** — Post-rental condition checks logged exclusively by the item owner (`condition_status`, `notes`, `deposit_action`).

10. **`reviews`** — Two-way 1–5 star ratings and comments between renter and owner after a completed rental.

11. **`reports`** — Safety, no-show, or item damage dispute tickets reviewed by campus admins.

12. **`notifications`** — Event log for rental status changes, meetup counter-proposals, overdue alerts, and unlocked chat handles.

13. **`audit_logs`** — Immutable administrative and system action trail.

### Database Views

* **`v_items_catalog`** — Joins `items`, `users`, `campuses`, and `categories` (plus rating aggregates) while filtering out soft-deleted listings (`status != 'removed'`). Exposes `rental_mode`, `hourly_rate`, `daily_rate`, `tags`, `photo_url`, and owner verification status for fast catalog queries.

## 📥 Importing the Database & Running `setup.php`

### Step 1: Import `sql/iskorent.sql`

* **Using phpMyAdmin (XAMPP):**
  1. Start **MySQL** in the XAMPP Control Panel and open `http://localhost/phpmyadmin`.
  2. Click **Import** in the top navigation bar.
  3. Choose `sql/iskorent.sql` and click **Go**.
  4. Confirm that `pup_iskorent` appears on the left sidebar with **13 tables** and **`v_items_catalog`**.

* **Using MySQL CLI:**
  ```sql
  mysql -u root -p < sql/iskorent.sql
  ```

### Step 2: Run `setup.php` (Required for Demo Account Passwords)

After importing `sql/iskorent.sql`, open **`http://localhost/iskorent/setup.php`** in your browser once.

* **Why this is needed:** `api/auth.php` verifies logins using PHP's `password_verify()`. Running `setup.php` uses your local PHP runtime to generate fresh `PASSWORD_BCRYPT` hashes and updates the seeded accounts in `users` so they can log in immediately with **`demo1234`**.
* **Security note:** Once `setup.php` finishes initializing the demo accounts, delete or rename `setup.php` so it cannot be re-run publicly.

## 👤 User Accounts & Seed Data (`users` Table)

Once `sql/iskorent.sql` is imported and `setup.php` has been executed, the following accounts are ready to use (all with password **`demo1234`**):

| `role` | `full_name` | `email` | Password | `campus_id` | `is_verified` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `student` | Miguel M. Garcia | `miguelmgarcia@pup.edu.ph` | `demo1234` | Sta. Mesa Main | `1` |
| `student` | Nick Vinasoy | `nickvinasoy@pup.edu.ph` | `demo1234` | CEA | `1` |
| `admin` | PUP Admin | `admin@pup.edu.ph` | `demo1234` | Sta. Mesa Main | `1` |

### Managing Accounts Manually in SQL

* **Registering via the App:** New sign-ups through the frontend must use an `@pup.edu.ph` or `@iskolarngbayan.pup.edu.ph` email address. Self-registered accounts default to `role = 'student'` and `is_verified = 0`.
* **Promoting a Student to Admin:**
  ```sql
  UPDATE users
  SET role = 'admin', is_verified = 1
  WHERE email = 'yourname@pup.edu.ph';
  ```
* **Manually Resetting a Password (Bcrypt Required):**
  If you ever need to reset a password without `setup.php`, generate a bcrypt hash via PHP CLI (`php -r "echo password_hash('demo1234', PASSWORD_BCRYPT);"`) or select **`PASSWORD_BCRYPT`** in phpMyAdmin's **Function** dropdown when editing `users.password_hash`.

## 🔄 Incremental Migration Notes (Existing Installations)

**December 2026 bug fixes:** if your database was imported before December 2026, open phpMyAdmin as root, select `pup_iskorent`, and run everything in **`sql_update_2026-12.sql`** (SQL tab → paste → Go). It adds the `declined` status, the `login_attempts` table for the sign-in limit, and the corrected `resolve_dispute` procedure. It is safe to run more than once.

If you already imported an earlier version of `iskorent.sql` and want to update your existing database without wiping local test records, verify that the following columns exist on `items` and `rentals`:

```sql
-- 1. Ensure items supports hourly rates, rental modes, photos, tags, and soft-deletion
ALTER TABLE items
  MODIFY COLUMN status ENUM('available','rented','unavailable','removed') NOT NULL DEFAULT 'available',
  ADD COLUMN IF NOT EXISTS rental_mode ENUM('daily','hourly','both') NOT NULL DEFAULT 'daily' AFTER condition_grade,
  ADD COLUMN IF NOT EXISTS hourly_rate DECIMAL(10,2) NULL DEFAULT NULL AFTER daily_rate,
  ADD COLUMN IF NOT EXISTS photo_url VARCHAR(255) NULL DEFAULT NULL AFTER tags;

-- 2. Ensure rentals supports hourly bookings
ALTER TABLE rentals
  ADD COLUMN IF NOT EXISTS rental_unit ENUM('day','hour') NOT NULL DEFAULT 'day' AFTER renter_id,
  ADD COLUMN IF NOT EXISTS duration_units INT NOT NULL DEFAULT 1 AFTER rental_unit;

-- 3. Let admins decline a student's verification
--    (run this as root in phpMyAdmin; the website's iskorent_app account cannot change tables)
ALTER TABLE users
  MODIFY COLUMN verification_status ENUM('pending','verified','declined') NOT NULL DEFAULT 'pending';
```

*(Note: After altering `items`, re-run the `CREATE OR REPLACE VIEW v_items_catalog AS ...` block from `sql/iskorent.sql` so the view exposes `rental_mode`, `hourly_rate`, and `photo_url`.)*

## 🛠️ Troubleshooting

### 1. Login fails with "Invalid email or password" on demo accounts
* **Did you run `setup.php`?** Visit `http://localhost/iskorent/setup.php` once after importing `iskorent.sql` to populate valid `PASSWORD_BCRYPT` hashes for `demo1234`.
* **Check the email spelling:** Miguel's seeded email is `miguelmgarcia@pup.edu.ph` (with the middle initial `m`), and Nick's is `nickvinasoy@pup.edu.ph`.