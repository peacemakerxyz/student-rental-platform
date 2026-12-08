# IskoRENT security update: summary of changes

## How to apply (localhost, XAMPP)
1. Copy these files over your project (keep your `images/` folder). `api/config.local.php` is new and must NOT be committed (it is in `.gitignore`).
2. Database: either re-import `iskorent.sql` then `db_user.sql` (fresh start), or run `migration_security_update.sql` once on your current database.
3. Run `php setup.php` once (it then locks itself). Sample passwords: students `demo1234`, admin `admin1234`.
4. Sign-up codes: with `MAIL_MODE = 'log'` (default) the code is written to `storage/mail.log`. For real emails set `MAIL_MODE = 'smtp'` in `api/config.local.php`, fill in the Gmail App Password, and install PHPMailer (`composer require phpmailer/phpmailer` inside `api/`).

## What changed
**Email verification (6-digit code)**
- Sign-up no longer logs the student in. A 6-digit code is emailed to the PUP address; the student enters it on a new "Check your PUP email" page, and only then gets a session.
- Code: random, valid 10 minutes, max 5 wrong tries, 60 s between resends, max 5 codes/hour. Only an HMAC hash is stored; the code is never returned by the API.
- Admins only see students who confirmed their email. Unconfirmed accounts can't block the real owner of an email or student ID.

**Access control**
- Item catalog now requires login (visitors see a sign-in notice). Profiles and avatar upload need a verified account.
- Only the item **owner** logs the handover; the **renter** must press "Confirm I received the item" before the owner can log the return.
- Admin verify/decline now records who did it and when (`status_changed_by/at`). The app no longer runs `ALTER TABLE` (no DDL from the website).

**Hardening**
- Sessions: strict mode, Secure cookie on HTTPS. PHP errors hidden from visitors.
- Headers: Content-Security-Policy, X-Frame-Options, Referrer-Policy, nosniff (`.htaccess`).
- Uploads folder cannot run scripts; config, SQL, logs, tests and `setup.php` are blocked from the browser.
- Login lockout is now per email + computer (strangers can't lock a student out); old attempt rows are cleaned up.
- DB password moved out of the code into `api/config.local.php`; DB account creation moved to `db_user.sql`. Sample data uses fake names. `setup.php` locks itself after one run and gives the admin `admin1234`.

**Other**
- Sample data now has 20 items.
- Tests updated: API tests 124/124 passed on a real MariaDB (includes OTP and handover checks); browser tests 77/78 (the one failure is a missing logo image in the test folder only).

## Known limits
- The code proves control of a PUP mailbox, not enrollment; admins still check name and student ID (COR sent to the group mailbox, deleted after approval).
- Item photos are reachable by direct URL (random file names).
