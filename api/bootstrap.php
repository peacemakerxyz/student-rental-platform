<?php
declare(strict_types=1);
/* =====================================================================
   bootstrap.php - shared helpers loaded by every API file.

   What it gives the other files:
     db()                 one PDO connection to MySQL (prepared statements only)
     input()              the request data (JSON body or form fields)
     respond() / fail()   send a JSON answer and stop
     current_user()       the signed-in user (read fresh from the database)
     require_login(), require_verified_student(), require_admin()
     (sessions are only created after the PUP email code is confirmed - see auth.php)
     load_rental(), is_participant()   shared rental checks
   ===================================================================== */

require __DIR__ . '/config.php';

date_default_timezone_set('Asia/Manila');

// Never show PHP errors to visitors (they can reveal file paths and table names); errors go to the server log
ini_set('display_errors', '0');
ini_set('log_errors', '1');

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');                       // other websites cannot put this site in a frame
header('Referrer-Policy: same-origin');
header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
header('Cache-Control: no-store');

// Session cookie: not readable by JavaScript, not sent on cross-site requests, HTTPS-only when the site uses HTTPS
$onHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off');
ini_set('session.use_strict_mode', '1');               // PHP refuses a session id it did not create (blocks fixation)
ini_set('session.use_only_cookies', '1');
session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'httponly' => true, 'secure' => $onHttps, 'samesite' => 'Lax']);
session_start();


/* ---------- Database ---------- */
function db(): PDO
{
    static $connection = null;
    if ($connection === null) {
        $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4';
        $connection = new PDO($dsn, DB_USER, DB_PASS, [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,   // real prepared statements block SQL injection
        ]);
    }
    return $connection;
}

// Run a query with ? placeholders and return the statement
function run_query(string $sql, array $values = []): PDOStatement
{
    $statement = db()->prepare($sql);
    $statement->execute($values);
    return $statement;
}


/* ---------- Answering the browser ---------- */
function respond(array $data, int $status = 200): never
{
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function fail(string $message, int $status = 400): never
{
    respond(['ok' => false, 'error' => $message], $status);
}

// MySQL/MariaDB trigger messages (SQLSTATE 45000) are written for users, so show them.
// Any other database error is logged and hidden behind a generic message.
set_exception_handler(function (Throwable $error): void {
    if ($error instanceof PDOException && ($error->errorInfo[0] ?? '') === '45000') {
        fail((string) $error->errorInfo[2], 409);
    }
    error_log('RentHub error: ' . $error->getMessage());
    fail('Something went wrong on the server.', 500);
});


/* ---------- Reading the request ---------- */
function require_method(string $method): void
{
    if ($_SERVER['REQUEST_METHOD'] !== $method) {
        fail('Use ' . $method . ' for this action.', 405);
    }
    // Simple CSRF defence for every POST: a custom header that other websites cannot add
    if ($method === 'POST' && ($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') !== 'renthub') {
        fail('Missing X-Requested-With header.', 403);
    }
}

function input(): array
{
    static $data = null;
    if ($data === null) {
        $contentType = $_SERVER['CONTENT_TYPE'] ?? '';
        if (str_contains($contentType, 'application/json')) {
            $decoded = json_decode(file_get_contents('php://input') ?: '', true);
            $data = is_array($decoded) ? $decoded : [];
        } else {
            $data = $_POST;
        }
    }
    return $data;
}

// Length of a text in characters (uses mbstring when the server has it, as XAMPP does)
function text_length(string $value): int
{
    return function_exists('mb_strlen') ? mb_strlen($value) : strlen($value);
}

// A required text field: trimmed, and not empty
function text_field(string $key, string $label, int $maxLength = 255): string
{
    $value = input()[$key] ?? '';
    $value = is_string($value) ? trim($value) : '';
    if ($value === '') {
        fail($label . ' is required.');
    }
    if (text_length($value) > $maxLength) {
        fail($label . ' is too long (maximum ' . $maxLength . ' characters).');
    }
    return $value;
}

// A required whole number such as an id
function id_field(string $key, string $label): int
{
    $value = input()[$key] ?? null;
    if (!is_numeric($value) || (int) $value < 1 || (int) $value != $value) {
        fail($label . ' is required.');
    }
    return (int) $value;
}

// A money amount that must be 0 or more
function money_field(string $key, string $label, bool $required = true): ?float
{
    $value = input()[$key] ?? null;
    if ($value === null || $value === '') {
        return $required ? fail($label . ' is required.') : null;
    }
    if (!is_numeric($value) || (float) $value < 0 || (float) $value > 99999999) {
        fail($label . ' must be a number of 0 or more.');
    }
    return round((float) $value, 2);
}

// Accepts "2026-12-01", "2026-12-01T14:30" or "2026-12-01 14:30(:00)"
function parse_datetime(mixed $value, string $label): DateTimeImmutable
{
    if (is_string($value)) {
        foreach (['Y-m-d', 'Y-m-d\TH:i', 'Y-m-d\TH:i:s', 'Y-m-d H:i', 'Y-m-d H:i:s'] as $format) {
            $date = DateTimeImmutable::createFromFormat('!' . $format, trim($value));
            if ($date !== false && $date->format($format) === trim($value)) {
                return $date;
            }
        }
    }
    fail($label . ' is not a valid date.');
}


/* ---------- Who is signed in? ---------- */
function current_user(): ?array
{
    if (empty($_SESSION['user_id'])) {
        return null;
    }
    // Read from the database on every request, so a change by an admin applies immediately
    $user = run_query(
        'SELECT user_id, full_name, school_email, student_id_no, campus, avatar_url, verification_status, role, email_verified_at
           FROM users WHERE user_id = ?',
        [$_SESSION['user_id']]
    )->fetch();
    return $user ?: null;
}

function require_login(): array
{
    $user = current_user();
    if ($user === null) {
        fail('Please sign in first.', 401);
    }
    return $user;
}

function require_verified_student(): array
{
    $user = require_login();
    if ($user['role'] !== 'student') {
        fail('Admin accounts cannot do this.', 403);
    }
    if ($user['email_verified_at'] === null) {
        fail('Verify your PUP email with the 6-digit code first.', 403);
    }
    if ($user['verification_status'] !== 'verified') {
        fail($user['verification_status'] === 'declined'
            ? 'Your account verification was declined. Contact an admin from the About us page.'
            : 'Your account is pending verification by staff.', 403);
    }
    return $user;
}

// A signed-in student, verified or not. Used for steps of a rental that already exists,
// so revoking one student does not freeze the rental for the other one.
function require_student(): array
{
    $user = require_login();
    if ($user['role'] !== 'student') {
        fail('Admin accounts cannot do this.', 403);
    }
    return $user;
}

function require_admin(): array
{
    $user = require_login();
    if ($user['role'] !== 'admin') {
        fail('Staff only.', 403);
    }
    return $user;
}


/* ---------- Shared rental helpers ---------- */
function load_rental(int $rentalId, bool $lockRow = false): array
{
    $sql = 'SELECT r.*, i.owner_id, i.title AS item_title, i.replacement_value
              FROM rentals r JOIN items i ON i.item_id = r.item_id
             WHERE r.rental_id = ?' . ($lockRow ? ' FOR UPDATE' : '');
    $rental = run_query($sql, [$rentalId])->fetch();
    if (!$rental) {
        fail('Rental not found.', 404);
    }
    return $rental;
}

function is_participant(array $rental, array $user): bool
{
    return (int) $user['user_id'] === (int) $rental['renter_id']
        || (int) $user['user_id'] === (int) $rental['owner_id'];
}

function require_participant(array $rental, array $user): void
{
    if (!is_participant($rental, $user)) {
        fail('This rental belongs to other students.', 403);
    }
}

function current_terms_id(): int
{
    return (int) run_query('SELECT terms_id FROM terms_versions ORDER BY effective_date DESC, terms_id DESC LIMIT 1')
        ->fetchColumn();
}
