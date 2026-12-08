"""End-to-end smoke tests against a running IskoRENT site and its real API."""
import os
import sys
import traceback

from playwright.sync_api import sync_playwright


BASE_URL = os.environ.get(
    "ISKORENT_BASE_URL", "http://localhost/student-rental-platform/"
).rstrip("/") + "/"
EMAIL = os.environ.get("ISKORENT_TEST_EMAIL", "")
PASSWORD = os.environ.get("ISKORENT_TEST_PASSWORD", "")


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def main():
    if not EMAIL or not PASSWORD:
        print(
            "Set ISKORENT_TEST_EMAIL and ISKORENT_TEST_PASSWORD to a verified "
            "student test account before running system tests.",
            file=sys.stderr,
        )
        return 2

    checks = []
    api_failures = []
    page_errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 900})
        page.on("pageerror", lambda error: page_errors.append(str(error)))
        page.on(
            "response",
            lambda response: api_failures.append(
                f"{response.status} {response.url}"
            )
            if "/api/" in response.url and response.status >= 400
            else None,
        )

        response = page.goto(BASE_URL, wait_until="domcontentloaded")
        require(response is not None and response.status == 200, "Homepage did not return HTTP 200.")
        page.wait_for_selector("#grid", timeout=15000)
        require(
            "verified PUP students only" in page.locator("#grid").inner_text(),
            "Guest browse page did not show the sign-in notice.",
        )
        checks.append("Homepage loads and renders the guest browse state")

        page.locator('[data-act="navigate"][data-tab="signin"]').first.click()
        page.locator('form#form-signin input[name="email"]').fill(EMAIL)
        page.locator('form#form-signin input[name="password"]').fill(PASSWORD)
        page.locator('form#form-signin button[type="submit"]').click()
        page.wait_for_function(
            """() => document.querySelector('[data-act="logout"]') ||
                document.querySelector('#toast.show')""",
            timeout=15000,
        )
        if not page.locator('[data-act="logout"]').count():
            message = page.locator("#toast").inner_text().strip()
            if not message and api_failures:
                message = "API response error(s): " + "; ".join(api_failures)
            if not message and page_errors:
                message = "Browser error(s): " + "; ".join(page_errors)
            if not message:
                message = "No sign-in error was displayed; confirm the account and server."
            raise AssertionError("Sign-in did not complete. " + message)
        checks.append("Student can sign in through the website")

        page.locator('[data-act="openProfile"]').click()
        page.locator("#dlg").wait_for(state="visible")
        profile_text = page.locator("#dlg").inner_text()
        require(EMAIL.lower() in profile_text.lower(), "Profile modal did not show the signed-in test account.")
        require("Student" in profile_text, "The configured account is not a student account.")
        page.locator("#dlg [data-act='closeModal']").click()
        checks.append("Signed-in profile data is rendered in the browser")

        page.locator('[data-act="navigate"][data-tab="rentals"]').first.click()
        require("Requests" in page.locator("#view").inner_text(), "Requests page did not render.")
        page.locator('[data-act="navigate"][data-tab="listings"]').first.click()
        require("Your items" in page.locator("#view").inner_text(), "Your items page did not render.")
        page.locator('[data-act="navigate"][data-tab="browse"]').first.click()
        page.wait_for_selector("#grid", timeout=10000)
        checks.append("Student pages render using live API responses")

        page.locator('[data-act="logout"]').click()
        page.wait_for_selector('[data-act="navigate"][data-tab="signin"]', timeout=15000)
        require(
            "verified PUP students only" in page.locator("#grid").inner_text(),
            "Signing out did not return to the guest browse state.",
        )
        checks.append("Sign-out ends the browser session")

        browser.close()

    if api_failures:
        raise AssertionError("API requests failed: " + "; ".join(api_failures))
    if page_errors:
        raise AssertionError("Browser JavaScript errors: " + "; ".join(page_errors))
    for check in checks:
        print("PASS  " + check)
    print(f"\n{len(checks)}/{len(checks)} system checks passed")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        print("FAIL  " + str(error), file=sys.stderr)
        traceback.print_exc()
        sys.exit(1)
