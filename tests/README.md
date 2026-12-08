# IskoRENT tests

The test suite includes unit, integration, browser UI, and end-to-end system
coverage.

## 1. Unit tests — `unit_tests.php`

Tests shared PHP validation, date, and rental-participant helpers without
connecting to MySQL:

    C:\xampp\php\php.exe tests\unit_tests.php

## 2. Integration tests — `api_tests.php`

Signs up throwaway test students, has the admin verify them, then runs real
rentals, disputes and reviews against your local site, and tries what a
cheater would try, and re-checks every bug from the QA sheet (B1–B13).
About 110 checks. Deletes its test data at the end.

Before running:
- XAMPP: Apache and MySQL running
- `setup.php` already run once (so the admin `adviser@pup.edu.ph` / `admin1234` can sign in)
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

## 3. Browser UI tests (pages, filters, buttons, XSS) — `browser_tests.py`

Opens the real frontend in Chrome with sample data in place of the API, so no
XAMPP is needed. 69 checks.

    pip install playwright
    playwright install chromium
    python tests/browser_tests.py

## 4. End-to-end system tests — `system_tests.py`

Opens the running site in Chromium and tests guest browsing, student sign-in,
profile display, student pages, and sign-out against the real PHP API/database.
Use a verified student test account; the test does not create or edit listings
and signs out when finished.

    set ISKORENT_BASE_URL=http://localhost/student-rental-platform/
    set ISKORENT_TEST_EMAIL=your-verified-test-account@pup.edu.ph
    set ISKORENT_TEST_PASSWORD=your-test-password
    python tests/system_tests.py

`ISKORENT_BASE_URL` defaults to `http://localhost/student-rental-platform/`.
The system test needs Apache and MySQL running and Playwright's Chromium
installed. Use a test account rather than personal credentials.

Delete or keep this `tests` folder out of the live server when you deploy:
`api_tests.php` refuses to run from a browser, but it doesn't belong online.
