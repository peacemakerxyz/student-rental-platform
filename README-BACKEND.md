# PUP IskoRENT – PHP backend

A JSON API between the website and MySQL:

    Browser (HTML/CSS/JS)  →  PHP (api/*.php)  →  MySQL (IskoRENT.sql)

## Files
```
IskoRENT/                (your project folder inside xampp/htdocs)
├── index.html, style.css, app.js     your existing website
├── IskoRENT.sql                      the database (with resolve_dispute)
├── setup.php                         run once, then delete
├── uploads/                          confirmation photos (.htaccess blocks code from running here)
└── api/
    ├── config.php        database login and settings
    ├── bootstrap.php     shared helpers: PDO, sessions, JSON answers, permission checks
    ├── rental_view.php   builds a rental with meetups, payments, reports, dispute, reviews
    ├── auth.php          sign up, sign in, sign out, me
    ├── catalog.php       browse items, categories, spots, terms; list a new item
    ├── rentals.php       request, approve, decline, cancel, pay, settle, my rentals
    ├── meetups.php       propose, agree, log handover / return (with photo)
    ├── disputes.php      file, list (staff), resolve (staff)
    ├── reviews.php       rate the other student
    └── admin.php         verify students, meetup spots, terms log
```

## Set up (XAMPP)
1. Start **Apache** and **MySQL** in the XAMPP Control Panel.
2. Copy the project folder to `C:\xampp\htdocs\IskoRENT`.
3. In phpMyAdmin (http://localhost/phpmyadmin) open the **Import** tab and import `IskoRENT.sql`.
   Before that, change `CHANGE_THIS_PASSWORD` in section 6 of the SQL file, and put the same
   password in `api/config.php` (`DB_PASS`).
4. Open http://localhost/IskoRENT/setup.php once. It gives the four sample accounts real bcrypt
   password hashes (password `demo1234`). Then delete `setup.php`.
5. Test: http://localhost/IskoRENT/api/catalog.php?action=items should show the items as JSON.

## How the API works
- Every answer is JSON: `{"ok": true, ...}` or `{"ok": false, "error": "message"}`.
- Reads use GET. Every change uses POST with the header `X-Requested-With: IskoRENT`
  (the website's `fetch` must send it) and a JSON body, except photo logs, which are `multipart/form-data`.
- Sign in once; the session cookie is sent automatically. Use `fetch(url, { credentials: 'same-origin' })`.

| What the website did | Endpoint (POST unless noted) |
|---|---|
| browse / filters | GET `catalog.php?action=items&search=&category=&availability=` |
| categories, active spots, terms | GET `catalog.php?action=meta` |
| sign up / in / out / who am I | `auth.php?action=signup|signin|signout`, GET `me` |
| list an item | `catalog.php?action=create_item` |
| my rentals and listings | GET `rentals.php?action=mine` |
| request, approve, decline, cancel | `rentals.php?action=request|approve|decline|cancel` |
| propose / agree to meetup | `meetups.php?action=propose|agree` |
| pay fee + deposit | `rentals.php?action=pay` |
| log handover / return | `meetups.php?action=log` (multipart, field `photo`) |
| settle and refund | `rentals.php?action=settle` (calls `settle_rental`) |
| file a dispute | `disputes.php?action=file` |
| staff: disputes, resolve | GET `disputes.php?action=list`, POST `resolve` (calls `resolve_dispute`) |
| review | `reviews.php` |
| staff: users, spots, terms log | `admin.php?action=users|set_verification|spots|toggle_spot|terms_log` |

Each rental from `rentals.php?action=mine` has a `can` object (`approve`, `pay`, `settle`, ...)
that says which buttons the signed-in student may press, so the website needs no workflow rules.

## What changes in app.js when you connect it
- Data comes from the API instead of `localStorage`. The demo role switcher and "Reset demo data" go away.
- The database uses lowercase values: item `status` is `available` / `rented`, `condition_rating` is `good`, etc.
  Dispute reasons are accepted as the labels you already show ("Late Return").
- Column names are snake_case (`price_per_day`, `rental_fee`, `start_at`).
- Dates: send `startAt` and `endAt` as `YYYY-MM-DD` for daily rentals (both days count), or
  `YYYY-MM-DDTHH:MM` with `billingUnit: "hour"` for hourly items.

## Security built in
- **Prepared statements** everywhere (no user text is ever put into SQL).
- **bcrypt** passwords (`password_hash` / `password_verify`), session id renewed at login.
- **Permission checks in PHP**: only the owner approves or settles, only the renter pays or cancels,
  only staff resolve disputes, admins cannot rent, pending students cannot act.
- **Database rules still apply** (triggers, CHECKs, unique keys), so a bug in PHP cannot break them.
- **Photos**: type checked by reading the file, 5 MB limit, random file names, code execution disabled in `uploads/`.
- **CSRF**: session cookie is `SameSite=Lax` and every POST needs the `X-Requested-With` header.
- The website's database account (`IskoRENT_app`) can read and write only the `pup_IskoRENT` database.
