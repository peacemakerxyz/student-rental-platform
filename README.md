# PUP IskoRENT 🎓🤝

A peer-to-peer campus equipment and academic item rental web application built for **Polytechnic University of the Philippines (PUP)** students across Metro Manila campuses (Sta. Mesa Main, CEA, COC, Hasmin, and iTech).

Built with **PHP 8+**, **MySQL / MariaDB**, **Vanilla JavaScript (ES6+)**, and **CSS3**, designed to run locally on **XAMPP**.

---

## ✨ Key Features

### 1. Flexible Rental Modes (Daily & Hourly)
- Listers can configure items as **Daily only**, **Hourly only**, or **Both daily and hourly** (`₱/DAY` and `₱/HR`).
- Renters can book exact multi-day ranges or specific hourly time slots.
- **Upcoming Booked-Slot Previews:** Hourly item detail modals display currently booked time slots so renters can avoid scheduling conflicts before submitting a request.

### 2. Multi-Attribute Catalog Discovery & Search
- Students can filter listings using multi-attribute controls:
  - **Rental Type** (All, Daily, Hourly, Both)
  - **PUP Campus** (Sta. Mesa Main, CEA, COC, Hasmin, iTech)
  - **Price Range** (Min / Max `₱`)
  - **Availability** (Available now vs. all active listings)
  - **Sort Order** (Newest, Lowest Price, Highest Price, Highest Rated)
- **Tags & Keywords:** Listers can attach comma-separated tags (e.g., `calculator, casio, engineering, tripod`) searchable directly from the catalog search bar.
- One-click **Clear filters** button to reset search states quickly.

### 3. Item Photo Uploads & Listing Management
- Upload item photos (`JPG`, `PNG`, `WEBP`, `GIF` up to **5 MB**) stored locally in `uploads/items/`, with automatic category-emoji fallbacks if no photo is provided.
- **Edit Listing Modal:** Owners can update titles, descriptions, tags, rental modes, rates, deposits, and photos on active listings.
- **Soft-Delete Removal:** Owners can remove listings (`status = 'removed'`) from **Your items** while preserving historical rental and audit records.

### 4. Handover Meetups, Counter-Proposals & Return Inspection
- **Meetup Scheduling & Counter-Proposals:** Once a rental is approved, both renter and owner can propose or **counter-propose a campus meetup spot and time** (e.g., *Charlie del Rosario Bldg. Lobby*, *Main Library Entrance*) until confirmed.
- **Owner Return Inspection:** Only the **item owner** can log the return condition (`good`, `minor_wear`, `damaged`, `lost`) and finalize deposit release/forfeiture.
- **Overdue Rental Alerts:** Active rentals past their `end_datetime` are flagged with overdue badges and priority reminders.

### 5. Off-Platform Chat Handoff & Notifications
- **Live Notification Bell:** Top-bar notification bell with unread badge counter alerts users to pending rental approvals, meetup proposals/counter-proposals, overdue returns, and unlocked chat handles.
- **One-Click Copy Chat Handles:** Once a rental is approved, verified PUP Messenger, Viber, or Telegram handles unlock with a one-click **Copy** button.
- **My Profile Modal:** Click your user pill in the header anytime to update your Messenger, Viber, or Telegram handles.

### 6. Admin Moderation & Campus Meetup Spots
- Campus administrators (`admin` role) can verify student accounts, review dispute/safety reports, view audit logs, and add or toggle official campus handover meetup locations.

---

## 📁 Project Structure

```text
iskorent/
├── index.html              # Single-page frontend shell & modals
├── setup.php               # One-time setup script to initialize/reset demo account bcrypt passwords
├── assets/
│   ├── css/
│   │   └── style.css       # PUP Maroon & Gold UI theme, cards, modals & responsive layout
│   └── js/
│       └── app.js          # Client-side state, API fetchers, filters, modals & notifications
├── api/
│   ├── auth.php            # Registration, login, session check, logout & profile handle updates
│   ├── catalog.php         # Multi-attribute item filtering, create, edit, photo upload & soft-delete
│   ├── rentals.php         # Rental requests, hourly/daily conflict checks, approvals & owner returns
│   ├── meetups.php         # Handover meetup scheduling, counter-proposals & confirmations
│   ├── reviews.php         # Two-way renter/owner ratings & feedback
│   ├── reports.php         # Incident/dispute filing
│   └── admin.php           # Admin verification, report resolution, meetup spots & audit logs
├── config/
│   └── db.php              # PDO MySQL connection & session/JSON helpers
├── uploads/
│   └── items/              # Uploaded listing images (ensure writable by Apache/PHP)
├── sql/
│   ├── iskorent.sql        # Full 13-table database schema, views, triggers & seed data
│   └── README_SQL.md       # Database setup, ERD documentation & troubleshooting guide
└── README.md               # Main project documentation
```

---

## 🚀 Local Setup (XAMPP)

1. **Clone or Copy Project Files:**
   Place the `iskorent` folder inside your XAMPP `htdocs` directory:
   ```text
   C:\xampp\htdocs\iskorent
   ```
2. **Start XAMPP Services:**
   Open the **XAMPP Control Panel** and start **Apache** and **MySQL**.
3. **Import the Database:**
   - Open `http://localhost/phpmyadmin` in your browser.
   - Import `sql/iskorent.sql` (it automatically creates `pup_iskorent`, all 13 tables, `v_items_catalog`, and the seeded demo accounts). See `sql/README_SQL.md` for details.
4. **Verify Database Credentials:**
   Check `config/db.php` and ensure the credentials match your local MySQL setup (default XAMPP uses `root` with an empty password `""`).
5. **Run `setup.php` to Initialize Demo Accounts (Required on First Install):**
   - Visit `http://localhost/iskorent/setup.php` in your browser once after importing `iskorent.sql`.
   - This script generates valid PHP `PASSWORD_BCRYPT` hashes on your local machine and sets the demo accounts' passwords to **`demo1234`** (and removes/locks setup afterward).
   - *(Security tip: Delete or disable `setup.php` once your demo accounts are initialized.)*
6. **Check Upload Folder Permissions:**
   Ensure `uploads/items/` exists so item photo uploads save properly.
7. **Launch the App:**
   Visit `http://localhost/iskorent/` in your browser.

---

## 👤 Account Setup, Registration & Demo Accounts

### How Student & Admin Accounts Work
- **Allowed Email Domains:** Only official PUP student/staff domains (`@pup.edu.ph` and `@iskolarngbayan.pup.edu.ph`) are accepted during registration.
- **Required Registration Fields:**
  - Full Name & PUP Email
  - Student Number (e.g., `2023-00142-MN-0`)
  - Home PUP Campus (`Sta. Mesa Main`, `CEA`, `COC`, `Hasmin`, or `iTech`)
  - Password (minimum 8 characters, stored securely as a `PASSWORD_BCRYPT` hash)
  - Optional Off-Platform Chat Handles (**Messenger**, **Viber**, or **Telegram**) — can also be added or edited later by clicking your profile pill in the top header.
- **Account Verification:** Newly registered students can browse and request items immediately, while an **Admin** can mark student accounts as **Verified** (`is_verified = 1`) in the **Admin Panel** to display the verified badge on their listings.
- **Creating an Admin Account:** New sign-ups default to `role = 'student'`. To promote an account to administrator, update its `role` column to `'admin'` in the `users` table via phpMyAdmin (or use the pre-seeded admin account below).

### Pre-Seeded Demo Accounts (Initialized via `setup.php`)
After importing `sql/iskorent.sql` and running `http://localhost/iskorent/setup.php`, you can log in with the following accounts (all use password **`demo1234`**):

| Role | Name | PUP Email | Password | Campus |
| :--- | :--- | :--- | :--- | :--- |
| **Student (Lister/Renter)** | Miguel M. Garcia | `miguelmgarcia@pup.edu.ph` | `demo1234` | Sta. Mesa Main |
| **Student (Lister/Renter)** | Nick Vinasoy | `nickvinasoy@pup.edu.ph` | `demo1234` | CEA |
| **Campus Admin** | PUP Admin | `admin@pup.edu.ph` | `demo1234` | Sta. Mesa Main |

---

## 🔒 Security & Academic Integrity Notes
- Only `@pup.edu.ph` and `@iskolarngbayan.pup.edu.ph` email domains are accepted at registration.
- Passwords are hashed using PHP's `password_hash(..., PASSWORD_BCRYPT)`.
- All database queries use PDO prepared statements to prevent SQL injection.
- File uploads validate MIME types (`image/jpeg`, `image/png`, `image/webp`, `image/gif`) and enforce a 5 MB file size ceiling.
