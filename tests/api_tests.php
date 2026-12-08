<?php
declare(strict_types=1);
/* =====================================================================
   IskoRENT API scenario tests

   What it does: signs up fresh test students, has the admin verify them,
   then walks through real rentals, disputes and reviews against your local
   website, and tries the things a cheater would try. Each check prints
   PASS or FAIL. The "Fixed bugs" section re-checks every bug from the QA
   sheet (B1-B13); run sql_update_2026-12.sql in phpMyAdmin first.

   How to run (XAMPP, Apache + MySQL running, setup.php already run):
     1. Open a terminal in the iskorent folder
     2. Windows:  C:\xampp\php\php.exe tests\api_tests.php
        Mac:      /Applications/XAMPP/bin/php tests/api_tests.php
   Options:
     --base=http://localhost/iskorent   where the site is (default shown)
     --admin=adviser@pup.edu.ph         admin email (password: DEMO_ADMIN_PASSWORD)
     --keep                             keep the test data instead of deleting it

   It creates users whose emails start with "qa.test." and deletes them
   (with their items, rentals and photos) at the end.
   ===================================================================== */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("Run this from a terminal, not the browser.\n");
}
if (!function_exists('curl_init')) {
    exit("This script needs the PHP curl extension (enabled by default in XAMPP).\n");
}

require __DIR__ . '/../api/config.php';

$options = getopt('', ['base::', 'admin::', 'keep']);
$BASE  = rtrim($options['base'] ?? 'http://localhost/iskorent', '/') . '/api/';
$ADMIN = $options['admin'] ?? 'adviser@pup.edu.ph';
$KEEP  = isset($options['keep']);
$RUN   = substr(bin2hex(random_bytes(3)), 0, 5);   // makes every run's emails unique
date_default_timezone_set('Asia/Manila');

/* ---------------------------------------------------------------- tiny HTTP client */
final class Client
{
    private string $jar;
    public ?array $user = null;

    public function __construct(public string $name)
    {
        $this->jar = tempnam(sys_get_temp_dir(), 'qa');
    }

    /** @return array{0:int,1:array} status code and decoded JSON */
    public function call(string $method, string $path, array|null $body = null, bool $csrf = true, ?array $files = null): array
    {
        global $BASE;
        $ch = curl_init($BASE . $path);
        $headers = [];
        if ($method === 'POST' && $csrf) {
            $headers[] = 'X-Requested-With: renthub';
        }
        if ($method === 'POST') {
            curl_setopt($ch, CURLOPT_POST, true);
            if ($files !== null) {
                curl_setopt($ch, CURLOPT_POSTFIELDS, array_merge(array_map('strval', $body ?? []), $files));
            } else {
                $headers[] = 'Content-Type: application/json';
                curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body ?? []));
            }
        }
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HTTPHEADER     => $headers,
            CURLOPT_COOKIEJAR      => $this->jar,
            CURLOPT_COOKIEFILE     => $this->jar,
            CURLOPT_TIMEOUT        => 20,
        ]);
        $raw = curl_exec($ch);
        if ($raw === false) {
            exit("\nCannot reach $BASE ($path): " . curl_error($ch) . "\nIs Apache running? Use --base=... if the folder is different.\n");
        }
        $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $data = json_decode((string) $raw, true);
        return [$status, is_array($data) ? $data : ['ok' => false, 'error' => 'Not JSON: ' . substr((string) $raw, 0, 200)]];
    }

    public function get(string $path): array { return $this->call('GET', $path); }
    public function post(string $path, array $body = []): array { return $this->call('POST', $path, $body); }
}

/* ---------------------------------------------------------------- reporting */
$results = ['pass' => 0, 'fail' => 0, 'failed' => []];
$section = '';

function section(string $title): void
{
    global $section;
    $section = $title;
    echo "\n== $title ==\n";
}

function check(string $name, bool $ok, $detail = null): bool
{
    global $results, $section;
    $results[$ok ? 'pass' : 'fail']++;
    echo ($ok ? '  PASS  ' : '  FAIL  ') . $name . "\n";
    if (!$ok) {
        $text = is_string($detail) ? $detail : json_encode($detail, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        echo "          -> $text\n";
        $results['failed'][] = "[$section] $name";
    }
    return $ok;
}

/** Expect a request to be refused with one of the given status codes */
function refused(string $name, array $answer, array $codes = [400, 403, 409]): bool
{
    [$status, $data] = $answer;
    return check($name, in_array($status, $codes, true) && empty($data['ok']), "HTTP $status " . json_encode($data));
}

/** Expect a request to work */
function works(string $name, array $answer): bool
{
    [$status, $data] = $answer;
    return check($name, $status >= 200 && $status < 300 && !empty($data['ok']), "HTTP $status " . json_encode($data));
}

/* ---------------------------------------------------------------- helpers */
function day(int $offset): string
{
    return (new DateTimeImmutable('today'))->modify("+$offset day")->format('Y-m-d');
}

function signup(string $label, ?string $email = null, ?string $studentId = null): array
{
    global $RUN;
    static $n = 0;
    $n++;
    $c = new Client($label);
    $email ??= "qa.test.$RUN.$n@iskolarngbayan.pup.edu.ph";
    $studentId ??= sprintf('2025-%05d-MN-%d', random_int(10000, 99999), $n % 10);
    $answer = $c->post('auth.php?action=signup', [
        'fullName' => "QA $label", 'email' => $email, 'studentId' => $studentId, 'campus' => CAMPUSES[0],
        'platform' => 'Messenger', 'handle' => "qa.$label.$RUN", 'password' => 'qa-password-1', 'acceptTerms' => true,
    ]);
    // Sign-up now emails a 6-digit code (MAIL_MODE 'log' writes it to storage/mail.log) and does not sign in
    if (($answer[1]['needsVerification'] ?? false) === true) {
        $code = last_code_for($email);
        $answer = $c->post('auth.php?action=verify_email', ['email' => $email, 'code' => $code ?? '000000']);
    }
    $c->user = $answer[1]['user'] ?? null;
    return [$c, $answer];
}

/** Reads the newest code for an email from storage/mail.log (works when MAIL_MODE is 'log'). */
function last_code_for(string $email): ?string
{
    $file = dirname(__DIR__) . '/storage/mail.log';
    $found = null;
    foreach (is_file($file) ? file($file, FILE_IGNORE_NEW_LINES) : [] as $line) {
        if (str_contains($line, "To: $email |") && preg_match('/Code: (\d+)/', $line, $m)) {
            $found = $m[1];
        }
    }
    return $found;
}

/** The renter confirms receiving the item (needed before the owner can log the return). */
function confirm_received(Client $renter, int $rentalId): void
{
    $renter->post('meetups.php?action=confirm_received', ['rentalId' => $rentalId]);
}

function login(string $email, string $password): Client
{
    $c = new Client($email);
    [$status, $data] = $c->post('auth.php?action=signin', ['email' => $email, 'password' => $password]);
    if ($status !== 200) {
        exit("\nCould not sign in as $email (HTTP $status: " . ($data['error'] ?? '') . ").\n"
           . ($status >= 500 ? "Is MySQL running in XAMPP, and does api/config.php match your database?\n"
                             : "Run setup.php first, or pass --admin=youradmin@pup.edu.ph\n"));
    }
    $c->user = $data['user'];
    return $c;
}

function uid(Client $c): int { return (int) $c->user['user_id']; }

/** A real 1x1 PNG, plus a fake "image" that is really PHP code */
function png_file(): CURLFile
{
    $path = sys_get_temp_dir() . '/qa_pixel.png';
    file_put_contents($path, base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='));
    return new CURLFile($path, 'image/png', 'pixel.png');
}
function php_file(): CURLFile
{
    $path = sys_get_temp_dir() . '/qa_shell.php';
    file_put_contents($path, '<?php echo "hacked"; ?>');
    return new CURLFile($path, 'image/png', 'photo.png');   // lies about its type
}

function create_item(Client $owner, array $overrides = []): ?int
{
    global $RUN;
    $fields = array_merge(['title' => "QA item $RUN", 'description' => 'Made by the QA script', 'conditionNotes' => 'Good',
        'pricePerDay' => 20, 'depositAmount' => 100, 'replacementValue' => 500, 'category' => 'Calculators',
        'allowHourly' => '0'], $overrides);
    [, $data] = $owner->call('POST', 'catalog.php?action=create_item', $fields, true, []);
    return isset($data['item_id']) ? (int) $data['item_id'] : null;
}

function find_rental(Client $c, int $rentalId): ?array
{
    [, $data] = $c->get('rentals.php?action=mine');
    foreach ($data['rentals'] ?? [] as $r) {
        if ((int) $r['rental_id'] === $rentalId) {
            return $r;
        }
    }
    return null;
}

function find_item(Client $c, int $itemId): ?array
{
    [, $data] = $c->get('catalog.php?action=items');
    foreach ($data['items'] ?? [] as $it) {
        if ((int) $it['item_id'] === $itemId) {
            return $it;
        }
    }
    return null;
}

/** Runs one rental from request to the "handed over" stage. Returns the rental id. */
function rent_until_handover(Client $owner, Client $renter, int $itemId, string $start, string $end, int $spotId): ?int
{
    [, $data] = $renter->post('rentals.php?action=request',
        ['itemId' => $itemId, 'startAt' => $start, 'endAt' => $end, 'billingUnit' => 'day', 'acceptTerms' => true]);
    $id = (int) ($data['rental_id'] ?? 0);
    if (!$id) { return null; }
    $owner->post('rentals.php?action=approve', ['rentalId' => $id]);
    $renter->post('meetups.php?action=propose', ['rentalId' => $id, 'locationId' => $spotId,
        'scheduledAt' => (new DateTimeImmutable('+1 day'))->format('Y-m-d\T10:00')]);
    $owner->post('meetups.php?action=agree', ['rentalId' => $id]);
    $renter->post('rentals.php?action=pay', ['rentalId' => $id]);
    $owner->call('POST', 'meetups.php?action=log', ['rentalId' => $id, 'stage' => 'handover', 'condition' => 'good',
        'notes' => 'QA handover'], true, ['photo' => png_file()]);
    confirm_received($renter, $id);
    return $id;
}

/* =================================================================== TESTS */
echo "IskoRENT API scenario tests against $BASE\n";

$admin = login($ADMIN, DEMO_ADMIN_PASSWORD);
[, $meta] = $admin->get('catalog.php?action=meta');
$spotId = (int) ($meta['spots'][0]['location_id'] ?? 0);
if (!$spotId) {
    exit("No active meetup spot found. Turn one on in the admin page first.\n");
}

/* ------------------------------------------------------------ accounts */
section('Sign-up and sign-in');
$probe = new Client('probe');
$signupBase = ['fullName' => 'QA Bad', 'campus' => CAMPUSES[0], 'platform' => 'Messenger', 'handle' => 'x',
               'password' => 'qa-password-1', 'acceptTerms' => true];
refused('Sign-up refuses a Gmail address', $probe->post('auth.php?action=signup',
    $signupBase + ['email' => "qa.test.$RUN.gmail@gmail.com", 'studentId' => '2025-11111-MN-0']));
refused('Sign-up refuses a fake domain ending in pup.edu.ph.evil.com', $probe->post('auth.php?action=signup',
    $signupBase + ['email' => "qa.test.$RUN@pup.edu.ph.evil.com", 'studentId' => '2025-11112-MN-0']));
refused('Sign-up refuses a badly formatted student ID', $probe->post('auth.php?action=signup',
    $signupBase + ['email' => "qa.test.$RUN.badid@iskolarngbayan.pup.edu.ph", 'studentId' => '12345']));
refused('Sign-up refuses a 5-character password', $probe->post('auth.php?action=signup',
    ['password' => 'abc12'] + $signupBase + ['email' => "qa.test.$RUN.short@iskolarngbayan.pup.edu.ph", 'studentId' => '2025-11113-MN-0']));
refused('Sign-up refuses when Terms are not accepted', $probe->post('auth.php?action=signup',
    ['acceptTerms' => false] + $signupBase + ['email' => "qa.test.$RUN.terms@iskolarngbayan.pup.edu.ph", 'studentId' => '2025-11114-MN-0']));

// Email code (OTP)
$otpEmail = "qa.test.$RUN.otp@iskolarngbayan.pup.edu.ph";
$otp = new Client('otp');
$su = $otp->post('auth.php?action=signup', $signupBase + ['email' => $otpEmail, 'studentId' => '2025-22221-MN-0']);
check('Sign-up asks for the emailed code and does not sign in', ($su[1]['needsVerification'] ?? false) === true && !isset($su[1]['user']), $su);
refused('Signed-in pages stay closed before the code is entered', $otp->get('rentals.php?action=mine'), [401]);
refused('Right password still cannot sign in before the email is confirmed', $otp->post('auth.php?action=signin',
    ['email' => $otpEmail, 'password' => 'qa-password-1']), [403]);
$goodCode = last_code_for($otpEmail);
check('A 6-digit code was "emailed"', $goodCode !== null && strlen($goodCode) === 6, $goodCode);
$wrong = $goodCode === '000000' ? '111111' : '000000';
refused('A wrong code is refused', $otp->post('auth.php?action=verify_email', ['email' => $otpEmail, 'code' => $wrong]));
refused('A too-short code is refused', $otp->post('auth.php?action=verify_email', ['email' => $otpEmail, 'code' => '123']));
for ($i = 0; $i < 5; $i++) {
    $otp->post('auth.php?action=verify_email', ['email' => $otpEmail, 'code' => $wrong]);
}
refused('After 5 wrong tries even the right code is refused', $otp->post('auth.php?action=verify_email', ['email' => $otpEmail, 'code' => $goodCode]));
refused('Asking for another code right away is refused (60 s wait)', $otp->post('auth.php?action=resend_code', ['email' => $otpEmail]), [429]);
refused('The admin list does not show students who never confirmed their email', (function () use ($admin, $otpEmail) {
    [, $d] = $admin->get('admin.php?action=users');
    foreach ($d['users'] ?? [] as $u) { if ($u['school_email'] === $otpEmail) { return [200, ['ok' => true]]; } }
    return [400, ['ok' => false]];
})());

[$owner, $a] = signup('owner');
works('A valid student can sign up', $a);
check('A new account starts as pending', ($owner->user['verification_status'] ?? '') === 'pending', $owner->user);
[$renter]  = signup('renter');
[$renter2] = signup('renter2');
[$outsider] = signup('outsider');
[$cheater] = signup('cheater');

[, $dupe] = signup('dupe', $owner->user['school_email']);
refused('Sign-up refuses an email that is already registered', $dupe);
[, $dupeId] = signup('dupeid', null, $owner->user['student_id_no']);
refused('Sign-up refuses a student ID that is already registered', $dupeId);

refused('Sign-in with the wrong password is refused', (new Client('x'))->post('auth.php?action=signin',
    ['email' => $owner->user['school_email'], 'password' => 'wrong-password']), [401]);
refused('A POST without the X-Requested-With header is blocked (CSRF guard)',
    $owner->call('POST', 'rentals.php?action=request', ['itemId' => 1], false), [403]);

section('Pending, declined and verified accounts');
refused('A pending student cannot post an item', $owner->call('POST', 'catalog.php?action=create_item',
    ['title' => 'x', 'description' => 'x', 'conditionNotes' => 'x', 'pricePerDay' => 10, 'depositAmount' => 0,
     'replacementValue' => 10], true, []), [403]);
refused('A pending student cannot request a rental', $owner->post('rentals.php?action=request',
    ['itemId' => 1, 'startAt' => day(30), 'endAt' => day(30), 'billingUnit' => 'day', 'acceptTerms' => true]), [403]);
refused('A student cannot open the admin user list', $owner->get('admin.php?action=users'), [403]);
refused('A student cannot verify themselves', $owner->post('admin.php?action=set_verification',
    ['userId' => uid($owner), 'status' => 'verified']), [403]);
refused('Signed-out visitors cannot see rentals', (new Client('anon'))->get('rentals.php?action=mine'), [401]);

$declineAnswer = $admin->post('admin.php?action=set_verification', ['userId' => uid($cheater), 'status' => 'declined']);
works('Admin can decline a student', $declineAnswer);
if (!empty($declineAnswer[1]['ok'])) {
    [$st, $d] = $cheater->post('rentals.php?action=request',
        ['itemId' => 1, 'startAt' => day(30), 'endAt' => day(30), 'billingUnit' => 'day', 'acceptTerms' => true]);
    check('A declined student cannot rent, and is told why', $st === 403 && str_contains((string) ($d['error'] ?? ''), 'declined'), [$st, $d]);
} else {
    echo "          (Run the ALTER TABLE ... 'declined' update in phpMyAdmin, then run the tests again.)\n";
}
refused('Admin cannot set an unknown status', $admin->post('admin.php?action=set_verification',
    ['userId' => uid($cheater), 'status' => 'superuser']), [400]);
foreach ([$owner, $renter, $renter2, $outsider] as $c) {
    $admin->post('admin.php?action=set_verification', ['userId' => uid($c), 'status' => 'verified']);
}
[, $me] = $owner->get('auth.php?action=me');
check('Admin approval takes effect right away', ($me['user']['verification_status'] ?? '') === 'verified', $me);

/* ------------------------------------------------------------ listings */
section('Listings');
$base = ['title' => 'QA', 'description' => 'x', 'conditionNotes' => 'x', 'pricePerDay' => 10, 'depositAmount' => 50,
         'replacementValue' => 100, 'allowHourly' => '0'];
refused('An item with a negative price is refused', $owner->call('POST', 'catalog.php?action=create_item',
    ['pricePerDay' => -5] + $base, true, []));
refused('An item with a price of 0 (daily only) is refused', $owner->call('POST', 'catalog.php?action=create_item',
    ['pricePerDay' => 0] + $base, true, []));
refused('An item whose replacement value is below its deposit is refused', $owner->call('POST', 'catalog.php?action=create_item',
    ['depositAmount' => 500, 'replacementValue' => 100] + $base, true, []));
refused('A PHP file pretending to be a photo is refused', $owner->call('POST', 'catalog.php?action=create_item',
    $base, true, ['photo' => php_file()]));

$itemId = create_item($owner);
check('A verified student can post an item', $itemId !== null);
$item2 = create_item($owner, ['title' => "QA item 2 $RUN"]);
$item3 = create_item($owner, ['title' => "QA item 3 $RUN"]);
refused('Another student cannot edit my item', $outsider->call('POST', 'catalog.php?action=update_item',
    ['itemId' => $itemId] + $base, true, []), [403]);
refused('Another student cannot remove my item', $outsider->post('catalog.php?action=remove_item', ['itemId' => $itemId]), [403]);
works('I can edit my own item', $owner->call('POST', 'catalog.php?action=update_item',
    ['itemId' => $itemId, 'title' => "QA item $RUN", 'description' => 'edited', 'conditionNotes' => 'Good',
     'pricePerDay' => 20, 'depositAmount' => 100, 'replacementValue' => 500, 'allowHourly' => '0'], true, []));

/* ------------------------------------------------------------ booking rules */
section('Booking different days (the "rented on Monday" fix)');
$mon = day(10);
$tue = day(11);
refused('I cannot rent my own item', $owner->post('rentals.php?action=request',
    ['itemId' => $itemId, 'startAt' => $mon, 'endAt' => $mon, 'billingUnit' => 'day', 'acceptTerms' => true]));
refused('A start date in the past is refused', $renter->post('rentals.php?action=request',
    ['itemId' => $itemId, 'startAt' => day(-2), 'endAt' => day(-1), 'billingUnit' => 'day', 'acceptTerms' => true]));
refused('An end date before the start date is refused', $renter->post('rentals.php?action=request',
    ['itemId' => $itemId, 'startAt' => $tue, 'endAt' => $mon, 'billingUnit' => 'day', 'acceptTerms' => true]));
refused('Hourly booking of a daily-only item is refused', $renter->post('rentals.php?action=request',
    ['itemId' => $itemId, 'startAt' => "{$mon}T10:00", 'endAt' => "{$mon}T12:00", 'billingUnit' => 'hour', 'acceptTerms' => true]));
refused('A request without accepting the Terms is refused', $renter->post('rentals.php?action=request',
    ['itemId' => $itemId, 'startAt' => $mon, 'endAt' => $mon, 'billingUnit' => 'day']));

[, $r1] = $renter->post('rentals.php?action=request',
    ['itemId' => $itemId, 'startAt' => $mon, 'endAt' => $mon, 'billingUnit' => 'day', 'acceptTerms' => true]);
$monRental = (int) ($r1['rental_id'] ?? 0);
check('Renter 1 can request day 10', $monRental > 0, $r1);
check('The fee is 1 day x price (20)', (float) ($r1['rental_fee'] ?? 0) === 20.0, $r1);
refused('Renter 1 cannot approve their own request', $renter->post('rentals.php?action=approve', ['rentalId' => $monRental]), [403]);
refused('An outsider cannot approve it', $outsider->post('rentals.php?action=approve', ['rentalId' => $monRental]), [403]);
works('The owner approves day 10', $owner->post('rentals.php?action=approve', ['rentalId' => $monRental]));
refused('Approving the same request twice is refused', $owner->post('rentals.php?action=approve', ['rentalId' => $monRental]), [409]);

refused('Renter 2 cannot book day 10 (overlap)', $renter2->post('rentals.php?action=request',
    ['itemId' => $itemId, 'startAt' => $mon, 'endAt' => $mon, 'billingUnit' => 'day', 'acceptTerms' => true]), [409]);
refused('Renter 2 cannot book days 9 to 11 (overlaps day 10)', $renter2->post('rentals.php?action=request',
    ['itemId' => $itemId, 'startAt' => day(9), 'endAt' => $tue, 'billingUnit' => 'day', 'acceptTerms' => true]), [409]);
[, $r2] = $renter2->post('rentals.php?action=request',
    ['itemId' => $itemId, 'startAt' => $tue, 'endAt' => $tue, 'billingUnit' => 'day', 'acceptTerms' => true]);
$tueRental = (int) ($r2['rental_id'] ?? 0);
check('Renter 2 CAN request day 11 even though day 10 is booked', $tueRental > 0, $r2);
works('The owner can approve day 11 as well', $owner->post('rentals.php?action=approve', ['rentalId' => $tueRental]));

$cat = find_item($renter2, $itemId);
check('Catalog shows the item as not out right now', $cat !== null && $cat['out_now'] === false, $cat);
check('Catalog shows the next booking (day 10)', str_starts_with((string) ($cat['next_booked']['start_at'] ?? ''), $mon), $cat['next_booked'] ?? null);
check('Catalog lists both bookings for the "Free on" filter', count($cat['booked_slots'] ?? []) === 2, $cat['booked_slots'] ?? null);

[, $r3] = $outsider->post('rentals.php?action=request',
    ['itemId' => $itemId, 'startAt' => day(20), 'endAt' => day(20), 'billingUnit' => 'day', 'acceptTerms' => true]);
$pendingRental = (int) ($r3['rental_id'] ?? 0);
refused('Renter 2 cannot cancel someone else\'s request', $renter2->post('rentals.php?action=cancel', ['rentalId' => $pendingRental]), [403]);
works('The outsider can cancel their own pending request', $outsider->post('rentals.php?action=cancel', ['rentalId' => $pendingRental]));

/* ------------------------------------------------------------ full rental */
section('Full rental: meetup, payment, handover, return, settle, review');
refused('Paying before a meetup is agreed is refused', $renter->post('rentals.php?action=pay', ['rentalId' => $monRental]), [409]);
refused('An outsider cannot propose a meetup', $outsider->post('meetups.php?action=propose',
    ['rentalId' => $monRental, 'locationId' => $spotId, 'scheduledAt' => (new DateTimeImmutable('+1 day'))->format('Y-m-d\T10:00')]), [403]);
refused('A meetup time in the past is refused', $renter->post('meetups.php?action=propose',
    ['rentalId' => $monRental, 'locationId' => $spotId, 'scheduledAt' => (new DateTimeImmutable('-1 day'))->format('Y-m-d\T10:00')]));
works('Renter proposes a meetup', $renter->post('meetups.php?action=propose',
    ['rentalId' => $monRental, 'locationId' => $spotId, 'scheduledAt' => (new DateTimeImmutable('+1 day'))->format('Y-m-d\T10:00')]));
refused('Renter cannot agree to their own proposal', $renter->post('meetups.php?action=agree', ['rentalId' => $monRental]));
refused('A handover meetup after the rental ends is refused (B13)', $owner->post('meetups.php?action=propose',
    ['rentalId' => $monRental, 'locationId' => $spotId, 'scheduledAt' => day(15) . 'T10:00']));
works('Owner agrees', $owner->post('meetups.php?action=agree', ['rentalId' => $monRental]));
refused('Once the meetup is agreed, the rental can no longer be cancelled', $renter->post('rentals.php?action=cancel', ['rentalId' => $monRental]), [409]);
refused('Owner cannot pay (only the renter pays)', $owner->post('rentals.php?action=pay', ['rentalId' => $monRental]), [403]);
works('Renter pays', $renter->post('rentals.php?action=pay', ['rentalId' => $monRental]));
refused('Paying twice is refused', $renter->post('rentals.php?action=pay', ['rentalId' => $monRental]), [409]);
refused('Handover with a PHP file as the photo is refused', $owner->call('POST', 'meetups.php?action=log',
    ['rentalId' => $monRental, 'stage' => 'handover', 'condition' => 'good'], true, ['photo' => php_file()]));
refused('Handover with a made-up condition is refused', $owner->call('POST', 'meetups.php?action=log',
    ['rentalId' => $monRental, 'stage' => 'handover', 'condition' => 'perfect'], true, ['photo' => png_file()]));
works('Handover is logged with a photo', $owner->call('POST', 'meetups.php?action=log',
    ['rentalId' => $monRental, 'stage' => 'handover', 'condition' => 'good', 'notes' => 'QA'], true, ['photo' => png_file()]));
refused('The renter cannot log the handover (only the owner hands over)', $renter->call('POST', 'meetups.php?action=log',
    ['rentalId' => $monRental, 'stage' => 'handover', 'condition' => 'good'], true, ['photo' => png_file()]), [403, 409]);
refused('The owner cannot confirm receiving their own item', $owner->post('meetups.php?action=confirm_received', ['rentalId' => $monRental]), [403]);
refused('The owner cannot log the return before the renter confirms receiving', $owner->call('POST', 'meetups.php?action=log',
    ['rentalId' => $monRental, 'stage' => 'return', 'condition' => 'good', 'locationId' => $spotId,
     'scheduledAt' => date('Y-m-d\TH:i')], true, ['photo' => png_file()]), [409]);
works('Renter confirms receiving the item', $renter->post('meetups.php?action=confirm_received', ['rentalId' => $monRental]));
refused('Confirming twice is refused', $renter->post('meetups.php?action=confirm_received', ['rentalId' => $monRental]), [409]);
refused('The renter cannot log the return (only the owner inspects)', $renter->call('POST', 'meetups.php?action=log',
    ['rentalId' => $monRental, 'stage' => 'return', 'condition' => 'good', 'locationId' => $spotId,
     'scheduledAt' => date('Y-m-d\TH:i')], true, ['photo' => png_file()]), [403]);
refused('Reviews are not allowed before the rental is closed', $renter->post('reviews.php',
    ['rentalId' => $monRental, 'rating' => 5, 'comment' => 'early']), [409]);
refused('A return time in the future is refused (B13)', $owner->call('POST', 'meetups.php?action=log',
    ['rentalId' => $monRental, 'stage' => 'return', 'condition' => 'good', 'locationId' => $spotId,
     'scheduledAt' => day(3) . 'T10:00'], true, ['photo' => png_file()]));
works('Owner logs the return', $owner->call('POST', 'meetups.php?action=log',
    ['rentalId' => $monRental, 'stage' => 'return', 'condition' => 'good', 'locationId' => $spotId,
     'scheduledAt' => date('Y-m-d\TH:i')], true, ['photo' => png_file()]));
refused('The renter cannot settle (only the owner)', $renter->post('rentals.php?action=settle', ['rentalId' => $monRental]), [403]);
works('Owner settles', $owner->post('rentals.php?action=settle', ['rentalId' => $monRental]));
$closed = find_rental($renter, $monRental);
$types = array_map(fn ($p) => $p['type'] . ':' . $p['status'], $closed['payments'] ?? []);
check('After settling: fee completed and deposit refunded', in_array('fee:completed', $types, true)
    && in_array('refund:completed', $types, true), $types);
refused('A rating of 6 stars is refused', $renter->post('reviews.php', ['rentalId' => $monRental, 'rating' => 6, 'comment' => 'x']), [400]);
works('Renter reviews the owner', $renter->post('reviews.php', ['rentalId' => $monRental, 'rating' => 5, 'comment' => 'QA review']));
refused('Reviewing the same rental twice is refused', $renter->post('reviews.php', ['rentalId' => $monRental, 'rating' => 1, 'comment' => 'again']), [409]);
refused('An outsider cannot review this rental', $outsider->post('reviews.php', ['rentalId' => $monRental, 'rating' => 1, 'comment' => 'x']), [403]);

section('Privacy');
$view = find_rental($outsider, $monRental);
check('An outsider cannot see someone else\'s rental', $view === null, $view);
[, $prof] = $outsider->get('user.php?id=' . uid($owner));
check('Student profiles do not show email or student ID to other students',
    !isset($prof['email']) && !isset($prof['student_id']), array_keys($prof));

/* ------------------------------------------------------------ disputes */
section('Disputes');
$disputeRental = rent_until_handover($owner, $renter, (int) $item2, day(12), day(12), $spotId);
check('Set-up: a second rental reached "handed over"', ($r = find_rental($owner, (int) $disputeRental)) && $r['status'] === 'handed_over', $r ?? null);
refused('An outsider cannot file a dispute', $outsider->post('disputes.php?action=file',
    ['rentalId' => $disputeRental, 'reason' => 'Damage', 'details' => 'x', 'claim' => 10]), [403]);
refused('A made-up dispute reason is refused', $owner->post('disputes.php?action=file',
    ['rentalId' => $disputeRental, 'reason' => 'Bored', 'details' => 'x', 'claim' => 10]), [400]);
[$st, $d] = $owner->post('disputes.php?action=file',
    ['rentalId' => $disputeRental, 'reason' => 'Damage', 'details' => 'QA cracked screen', 'claim' => 999999]);
check('Owner files a dispute; a huge claim is capped at the replacement value (500)',
    $st === 201 && !empty($d['claim_capped']) && (float) $d['claimed_amount'] === 500.0, [$st, $d]);
refused('A second dispute on the same rental is refused', $renter->post('disputes.php?action=file',
    ['rentalId' => $disputeRental, 'reason' => 'Late Return', 'details' => 'x', 'claim' => 0]), [409]);
refused('The owner cannot settle while it is disputed', $owner->post('rentals.php?action=settle', ['rentalId' => $disputeRental]), [409]);
[, $list] = $admin->get('disputes.php?action=list');
$disputeId = 0;
foreach ($list['disputes'] ?? [] as $row) {
    if ((int) $row['rental_id'] === $disputeRental) { $disputeId = (int) $row['dispute_id']; }
}
refused('A student cannot resolve a dispute', $owner->post('disputes.php?action=resolve',
    ['disputeId' => $disputeId, 'award' => 100, 'notes' => 'x']), [403]);
works('Admin resolves with an award of 150 (deposit is 100)', $admin->post('disputes.php?action=resolve',
    ['disputeId' => $disputeId, 'award' => 150, 'notes' => 'QA resolution']));
$r = find_rental($renter, $disputeRental);
$comp = array_values(array_filter($r['payments'] ?? [], fn ($p) => $p['type'] === 'compensation'));
check('Award uses the 100 deposit, and the other 50 is recorded as owed',
    count($comp) === 2 && (float) $comp[0]['amount'] === 100.0 && (float) $comp[1]['amount'] === 50.0, $r['payments'] ?? null);
refused('Resolving the same dispute twice is refused', $admin->post('disputes.php?action=resolve',
    ['disputeId' => $disputeId, 'award' => 0, 'notes' => 'again']), [409]);

/* ------------------------------------------------------------ fixed bugs */
section('Fixed bugs (B1-B13 from the QA sheet)');

// B1: a renter who files and wins keeps the whole deposit; the owner owes the award
$rid = rent_until_handover($owner, $renter2, (int) $item3, day(14), day(14), $spotId);
$renter2->post('disputes.php?action=file', ['rentalId' => $rid, 'reason' => 'No-Show',
    'details' => 'QA: owner did not show up for the return meetup', 'claim' => 100]);
[, $list] = $admin->get('disputes.php?action=list');
foreach ($list['disputes'] ?? [] as $row) {
    if ((int) $row['rental_id'] === $rid) {
        check('B1: the admin list marks the dispute as filed by the renter', (int) $row['filed_by_renter'] === 1, $row);
        $admin->post('disputes.php?action=resolve', ['disputeId' => $row['dispute_id'], 'award' => 100, 'notes' => 'QA: renter wins']);
    }
}
$pays = find_rental($renter2, (int) $rid)['payments'] ?? [];
$took = array_sum(array_map(fn ($p) => $p['type'] === 'compensation' && $p['status'] === 'completed' ? (float) $p['amount'] : 0, $pays));
$refund = array_sum(array_map(fn ($p) => $p['type'] === 'refund' ? (float) $p['amount'] : 0, $pays));
$owed = array_sum(array_map(fn ($p) => $p['type'] === 'compensation' && $p['status'] === 'pending' ? (float) $p['amount'] : 0, $pays));
check('B1: renter who wins gets the full 100 deposit back, nothing taken', $took == 0 && $refund == 100.0, $pays);
check('B1: the 100 award is recorded as owed (by the owner)', $owed == 100.0, $pays);

// B9: dispute before handover -> fee refunded too
[, $r] = $renter2->post('rentals.php?action=request',
    ['itemId' => $item3, 'startAt' => day(16), 'endAt' => day(16), 'billingUnit' => 'day', 'acceptTerms' => true]);
$early = (int) ($r['rental_id'] ?? 0);
$owner->post('rentals.php?action=approve', ['rentalId' => $early]);
$renter2->post('meetups.php?action=propose', ['rentalId' => $early, 'locationId' => $spotId,
    'scheduledAt' => (new DateTimeImmutable('+1 day'))->format('Y-m-d\T10:00')]);
$owner->post('meetups.php?action=agree', ['rentalId' => $early]);
$renter2->post('rentals.php?action=pay', ['rentalId' => $early]);
$renter2->post('disputes.php?action=file', ['rentalId' => $early, 'reason' => 'No-Show', 'details' => 'QA: owner never came', 'claim' => 0]);
[, $list] = $admin->get('disputes.php?action=list');
foreach ($list['disputes'] ?? [] as $row) {
    if ((int) $row['rental_id'] === $early) {
        $admin->post('disputes.php?action=resolve', ['disputeId' => $row['dispute_id'], 'award' => 0, 'notes' => 'QA: no handover']);
    }
}
$pays = find_rental($renter2, $early)['payments'] ?? [];
$refund = array_sum(array_map(fn ($p) => $p['type'] === 'refund' ? (float) $p['amount'] : 0, $pays));
check('B9: no handover -> fee (20) and deposit (100) both refunded', $refund == 120.0, $pays);

// B3: password guessing is slowed down
$blocked = false;
for ($i = 0; $i < 7; $i++) {
    [$st, $d] = (new Client('guess'))->post('auth.php?action=signin', ['email' => $renter->user['school_email'], 'password' => "guess$i"]);
    if ($st === 429) { $blocked = true; break; }
}
check('B3: after 5 wrong passwords, sign-in is locked for 15 minutes', $blocked && $i === 5, "locked after try " . ($i + 1));
[$st] = (new Client('right'))->post('auth.php?action=signin', ['email' => $renter->user['school_email'], 'password' => 'qa-password-1']);
check('B3: even the right password waits until the lock ends', $st === 429, "HTTP $st");

// B4 + B5: revoked owner
$rid5 = rent_until_handover($owner, $renter, (int) $item2, day(18), day(18), $spotId);
[, $p5] = $renter2->post('rentals.php?action=request',
    ['itemId' => $item2, 'startAt' => day(19), 'endAt' => day(19), 'billingUnit' => 'day', 'acceptTerms' => true]);
$admin->post('admin.php?action=set_verification', ['userId' => uid($owner), 'status' => 'pending']);
check('B4: a revoked owner\'s items disappear from Home', find_item($outsider, (int) $itemId) === null);
refused('B4: a revoked owner\'s item cannot be requested', $outsider->post('rentals.php?action=request',
    ['itemId' => $itemId, 'startAt' => day(25), 'endAt' => day(25), 'billingUnit' => 'day', 'acceptTerms' => true]), [404]);
refused('B4: a revoked owner cannot approve new requests', $owner->post('rentals.php?action=approve', ['rentalId' => $p5['rental_id'] ?? 0]), [403]);
works('B5: a revoked owner can still log the return of a rental in progress', $owner->call('POST', 'meetups.php?action=log',
    ['rentalId' => $rid5, 'stage' => 'return', 'condition' => 'good', 'locationId' => $spotId,
     'scheduledAt' => date('Y-m-d\TH:i')], true, ['photo' => png_file()]));
works('B5: ...and settle it, so the renter gets the deposit back', $owner->post('rentals.php?action=settle', ['rentalId' => $rid5]));
$admin->post('admin.php?action=set_verification', ['userId' => uid($owner), 'status' => 'verified']);

// B6: maximum length
refused('B6: a 3-year rental is refused', $outsider->post('rentals.php?action=request',
    ['itemId' => $item3, 'startAt' => day(40), 'endAt' => day(40 + 3 * 365), 'billingUnit' => 'day', 'acceptTerms' => true]), [400]);
refused('B6: 31 days is refused (maximum 30)', $outsider->post('rentals.php?action=request',
    ['itemId' => $item3, 'startAt' => day(40), 'endAt' => day(70), 'billingUnit' => 'day', 'acceptTerms' => true]), [400]);
[, $ok30] = $outsider->post('rentals.php?action=request',
    ['itemId' => $item3, 'startAt' => day(40), 'endAt' => day(69), 'billingUnit' => 'day', 'acceptTerms' => true]);
check('B6: exactly 30 days is allowed', !empty($ok30['rental_id']), $ok30);
if (!empty($ok30['rental_id'])) { $outsider->post('rentals.php?action=cancel', ['rentalId' => $ok30['rental_id']]); }

// B7: edit text while booked, but not the prices
[, $fb] = $renter->post('rentals.php?action=request',
    ['itemId' => $item2, 'startAt' => day(50), 'endAt' => day(50), 'billingUnit' => 'day', 'acceptTerms' => true]);
$owner->post('rentals.php?action=approve', ['rentalId' => $fb['rental_id'] ?? 0]);
$edit = ['itemId' => $item2, 'title' => "QA item 2 $RUN", 'description' => 'typo fixed', 'conditionNotes' => 'Good',
         'pricePerDay' => 20, 'depositAmount' => 100, 'replacementValue' => 500, 'allowHourly' => '0'];
works('B7: the owner can fix the description while a booking 50 days away exists', $owner->call('POST', 'catalog.php?action=update_item', $edit, true, []));
refused('B7: ...but cannot change the price while booked', $owner->call('POST', 'catalog.php?action=update_item',
    ['pricePerDay' => 99] + $edit, true, []), [409]);
refused('B7: ...or lower the replacement value (the dispute cap)', $owner->call('POST', 'catalog.php?action=update_item',
    ['replacementValue' => 100] + $edit, true, []), [409]);

// B8: either student can cancel an approved rental before the meetup is agreed
works('B8: the renter can cancel an approved rental', $renter->post('rentals.php?action=cancel', ['rentalId' => $fb['rental_id'] ?? 0]));
[, $fb2] = $renter->post('rentals.php?action=request',
    ['itemId' => $item2, 'startAt' => day(51), 'endAt' => day(51), 'billingUnit' => 'day', 'acceptTerms' => true]);
$owner->post('rentals.php?action=approve', ['rentalId' => $fb2['rental_id'] ?? 0]);
refused('B8: an outsider cannot cancel it', $outsider->post('rentals.php?action=cancel', ['rentalId' => $fb2['rental_id'] ?? 0]), [403]);
works('B8: the owner can cancel an approved rental too', $owner->post('rentals.php?action=cancel', ['rentalId' => $fb2['rental_id'] ?? 0]));
[, $again] = $outsider->post('rentals.php?action=request',
    ['itemId' => $item2, 'startAt' => day(51), 'endAt' => day(51), 'billingUnit' => 'day', 'acceptTerms' => true]);
check('B8: the cancelled dates are free to book again', !empty($again['rental_id']), $again);

// B10: admin can remove a declined account with no history, freeing its email
if (!empty($declineAnswer[1]['ok'])) {
    refused('B10: a verified account cannot be removed', $admin->post('admin.php?action=delete_user', ['userId' => uid($outsider)]), [409]);
    works('B10: admin removes the declined account', $admin->post('admin.php?action=delete_user', ['userId' => uid($cheater)]));
    [, $back] = signup('cheater-again', $cheater->user['school_email'], $cheater->user['student_id_no']);
    works('B10: the freed email and student ID can sign up again', $back);
}

// B11: a refused handover leaves no stray photo (checked by counting files)
$folder = dirname(__DIR__) . '/uploads';
$before = count(glob($folder . '/*'));
$owner->call('POST', 'meetups.php?action=log', ['rentalId' => $monRental, 'stage' => 'handover', 'condition' => 'good'], true, ['photo' => png_file()]);
check('B11: a refused handover log does not leave a photo behind', count(glob($folder . '/*')) === $before,
    'uploads/ grew (only checkable when the test runs on the same computer as the site)');

/* ------------------------------------------------------------ clean-up */
section('Clean-up');
if ($KEEP) {
    echo "  Kept the test data (--keep). Emails start with qa.test.$RUN.\n";
} else {
    try {
        $pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS,
                       [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        $users = $pdo->query("SELECT user_id FROM users WHERE school_email LIKE 'qa.test.%'")->fetchAll(PDO::FETCH_COLUMN);
        if ($users) {
            $u = implode(',', array_map('intval', $users));
            $items = $pdo->query("SELECT item_id FROM items WHERE owner_id IN ($u)")->fetchAll(PDO::FETCH_COLUMN);
            $i = $items ? implode(',', array_map('intval', $items)) : '0';
            $rentals = $pdo->query("SELECT rental_id FROM rentals WHERE item_id IN ($i) OR renter_id IN ($u)")->fetchAll(PDO::FETCH_COLUMN);
            $r = $rentals ? implode(',', array_map('intval', $rentals)) : '0';
            $root = dirname(__DIR__) . '/';
            $photos = array_merge(
                $pdo->query("SELECT photo_url FROM condition_reports WHERE rental_id IN ($r)")->fetchAll(PDO::FETCH_COLUMN),
                $pdo->query("SELECT photo_url FROM items WHERE item_id IN ($i)")->fetchAll(PDO::FETCH_COLUMN));
            foreach (array_unique(array_filter($photos)) as $photo) {
                if (str_starts_with($photo, 'uploads/')) { @unlink($root . $photo); }
            }
            foreach (["DELETE FROM reviews WHERE rental_id IN ($r)", "DELETE FROM disputes WHERE rental_id IN ($r)",
                      "DELETE FROM payments WHERE rental_id IN ($r)", "DELETE FROM condition_reports WHERE rental_id IN ($r)",
                      "DELETE FROM meetups WHERE rental_id IN ($r)", "DELETE FROM terms_acceptances WHERE user_id IN ($u) OR rental_id IN ($r)",
                      "DELETE FROM rentals WHERE rental_id IN ($r)", "DELETE FROM items WHERE item_id IN ($i)",
                      "DELETE FROM social_handles WHERE user_id IN ($u)", "DELETE FROM users WHERE user_id IN ($u)"] as $sql) {
                $pdo->exec($sql);
            }
            try { $pdo->exec("DELETE FROM login_attempts WHERE email LIKE 'qa.test.%'"); } catch (Throwable $e) { /* table not there */ }
        }
        echo '  Removed ' . count($users) . " test accounts and everything they made.\n";
    } catch (Throwable $e) {
        echo "  Could not clean up automatically: {$e->getMessage()}\n  Delete users whose email starts with qa.test. in phpMyAdmin.\n";
    }
}

/* ------------------------------------------------------------ summary */
$total = $results['pass'] + $results['fail'];
echo "\n{$results['pass']}/$total checks passed.\n";
if ($results['failed']) {
    echo "Failed:\n  - " . implode("\n  - ", $results['failed']) . "\n";
}
exit($results['fail'] ? 1 : 0);
