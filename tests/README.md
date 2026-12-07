# IskoRENT tests

Two automatic test scripts, plus a manual checklist (the "IskoRENT QA test cases" sheet).

## 1. API scenario tests (server + database) — `api_tests.php`

Signs up throwaway test students, has the admin verify them, then runs real
rentals, disputes and reviews against your local site, and tries what a
cheater would try, and re-checks every bug from the QA sheet (B1–B13).
About 110 checks. Deletes its test data at the end.

Before running:
- XAMPP: Apache and MySQL running
- `setup.php` already run once (so the admin `adviser@pup.edu.ph` / `demo1234` can sign in)
- `sql_update_2026-12.sql` already run in phpMyAdmin
- at least one active meetup spot

Run from the `iskorent` folder:

    Windows:  C:\xampp\php\php.exe tests\api_tests.php
    Mac:      /Applications/XAMPP/bin/php tests/api_tests.php

Options: `--base=http://localhost/iskorent` (if your folder differs),
`--admin=your-admin@pup.edu.ph`, `--keep` (keep the test data).

Note: the sign-in lock check (B3) locks one test account for 15 minutes.
That account is deleted at the end, so it doesn't affect real users.

Run it on a copy of your database if you can. It only touches accounts
whose emails start with `qa.test.`, but it does create real rows.

## 2. Browser tests (pages, filters, buttons, XSS) — `browser_tests.py`

Opens the real pages in Chrome with sample data in place of the server, so
no XAMPP is needed. 69 checks.

    pip install playwright
    playwright install chromium
    python tests/browser_tests.py

Delete or keep this `tests` folder out of the live server when you deploy:
`api_tests.php` refuses to run from a browser, but it doesn't belong online.
