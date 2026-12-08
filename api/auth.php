<?php
declare(strict_types=1);
/* =====================================================================
   auth.php - sign up, sign in, sign out, who am I

     POST auth.php?action=signup        fullName, email, studentId, campus, platform, handle, password, acceptTerms
                                        (creates the account and emails a 6-digit code; does NOT sign in)
     POST auth.php?action=verify_email  email, code   (confirms the PUP mailbox, then signs in)
     POST auth.php?action=resend_code   email
     POST auth.php?action=signin        email, password   (only after the email is verified)
     POST auth.php?action=signout
     GET  auth.php?action=me
   ===================================================================== */
require __DIR__ . '/bootstrap.php';
require __DIR__ . '/mailer.php';

$action = $_GET['action'] ?? '';

// The signed-in user plus their primary chat handle, shaped for the website
function user_for_browser(int $userId): array
{
    $user = run_query(
        "SELECT u.user_id, u.full_name, u.school_email, u.student_id_no, u.campus,
                u.avatar_url, u.verification_status, u.role,
                CONCAT(h.platform, ': ', h.handle) AS handle
           FROM users u
           LEFT JOIN social_handles h ON h.user_id = u.user_id AND h.is_primary = 1
          WHERE u.user_id = ?",
        [$userId]
    )->fetch();
    return $user;
}


/* ---------- Email verification code (OTP) ---------- */

// Only a keyed hash of the code is stored, so a leaked database does not leak usable codes
function otp_hash(string $code): string
{
    if (OTP_SECRET === '' || strlen(OTP_SECRET) < 16) {
        error_log('IskoRENT: OTP_SECRET is missing in api/config.local.php');
        fail('Email verification is not set up on the server.', 500);
    }
    return hash_hmac('sha256', $code, OTP_SECRET);
}

// Create a fresh code for the user and email it. Returns false when it must wait (cooldown / hourly limit).
function issue_email_code(array $user): bool
{
    $uid = (int) $user['user_id'];
    $row = run_query('SELECT last_sent_at, window_started_at, sends_in_window FROM email_verifications WHERE user_id = ?', [$uid])->fetch();
    $now = time();
    $windowStart = $now;
    $sends = 0;
    if ($row) {
        if ($now - strtotime($row['last_sent_at']) < OTP_RESEND_SECONDS) {
            return false;
        }
        if ($now - strtotime($row['window_started_at']) < 3600) {
            $windowStart = strtotime($row['window_started_at']);
            $sends = (int) $row['sends_in_window'];
            if ($sends >= OTP_MAX_SENDS_HOUR) {
                return false;
            }
        }
    }
    $code = str_pad((string) random_int(0, 10 ** OTP_LENGTH - 1), OTP_LENGTH, '0', STR_PAD_LEFT);
    run_query(
        'REPLACE INTO email_verifications (user_id, code_hash, expires_at, attempts, last_sent_at, window_started_at, sends_in_window)
         VALUES (?, ?, ?, 0, ?, ?, ?)',
        [$uid, otp_hash($code), date('Y-m-d H:i:s', $now + OTP_TTL_MINUTES * 60), date('Y-m-d H:i:s', $now),
         date('Y-m-d H:i:s', $windowStart), $sends + 1]
    );
    send_verification_email((string) $user['school_email'], (string) $user['full_name'], $code);
    return true;
}

if ($action === 'me') {
    require_method('GET');
    $user = current_user();
    respond(['ok' => true, 'user' => $user ? user_for_browser((int) $user['user_id']) : null]);
}

if ($action === 'signout') {
    require_method('POST');
    $_SESSION = [];
    session_destroy();
    respond(['ok' => true]);
}

if ($action === 'signin') {
    require_method('POST');
    $email    = strtolower(text_field('email', 'Email', 150));
    $password = (string) (input()['password'] ?? '');

    // Slow down password guessing: 5 wrong tries per email (or 20 per computer) locks sign-in for 15 minutes
    $ip    = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    $since = date('Y-m-d H:i:s', time() - LOGIN_LOCK_MINUTES * 60);
    $limitsOn = true;
    try {
        // Old rows are cleaned up now and then so the table stays small
        if (random_int(1, 50) === 1) {
            run_query('DELETE FROM login_attempts WHERE attempted_at < ?', [date('Y-m-d H:i:s', time() - 86400)]);
        }
        // Counted per email AND computer: a stranger guessing from another computer cannot lock the real student out
        $byEmail = (int) run_query('SELECT COUNT(*) FROM login_attempts WHERE email = ? AND ip = ? AND attempted_at > ?', [$email, $ip, $since])->fetchColumn();
        $byIp    = (int) run_query('SELECT COUNT(*) FROM login_attempts WHERE ip = ? AND attempted_at > ?', [$ip, $since])->fetchColumn();
    } catch (PDOException $error) {
        $limitsOn = false;            // the login_attempts table is not there yet (database update not run)
        $byEmail = $byIp = 0;
    }
    if ($byEmail >= LOGIN_MAX_TRIES_PER_EMAIL || $byIp >= LOGIN_MAX_TRIES_PER_IP) {
        fail('Too many wrong passwords. Try again in ' . LOGIN_LOCK_MINUTES . ' minutes.', 429);
    }

    $user = run_query('SELECT user_id, full_name, school_email, password_hash, email_verified_at FROM users WHERE school_email = ?', [$email])->fetch();

    // Same message for "no such email" and "wrong password" so nobody can probe which emails exist
    if (!$user || !password_verify($password, $user['password_hash'])) {
        if ($limitsOn) {
            run_query('INSERT INTO login_attempts (email, ip, attempted_at) VALUES (?, ?, ?)', [$email, $ip, date('Y-m-d H:i:s')]);
        }
        fail('Wrong email or password.', 401);
    }
    if ($limitsOn) {
        run_query('DELETE FROM login_attempts WHERE email = ? AND ip = ?', [$email, $ip]);
    }
    // The password is right but the PUP mailbox was never confirmed: send a new code instead of signing in
    if ($user['email_verified_at'] === null) {
        issue_email_code($user);
        respond(['ok' => false, 'error' => 'Confirm your PUP email first. We sent a 6-digit code to ' . $email . '.',
                 'needsVerification' => true, 'email' => $email], 403);
    }
    session_regenerate_id(true);    // a fresh session id after login blocks session fixation
    $_SESSION['user_id'] = (int) $user['user_id'];
    respond(['ok' => true, 'user' => user_for_browser((int) $user['user_id'])]);
}

if ($action === 'signup') {
    require_method('POST');
    $fullName  = text_field('fullName', 'Full name', 100);
    $email     = strtolower(text_field('email', 'Email', 150));
    $studentId = strtoupper(text_field('studentId', 'Student ID', 30));
    $campus    = str_replace('–', '-', text_field('campus', 'Campus', 60));   // en dash -> hyphen
    $platform  = text_field('platform', 'Social platform', 20);
    $handle    = text_field('handle', 'Social handle', 120);
    $password  = (string) (input()['password'] ?? '');

    if (!preg_match('/^[^@\s]+@([a-z0-9-]+\.)*pup\.edu\.ph$/i', $email)) {
        fail('Use your PUP school email ending in pup.edu.ph.');
    }
    if (!preg_match('/^\d{4}-\d{5}-MN-\d$/', $studentId)) {
        fail('Student ID format: 2023-01234-MN-0.');
    }
    if (!in_array($campus, CAMPUSES, true)) {
        fail('Choose one of the listed campuses.');
    }
    if (!in_array($platform, ['Messenger', 'Instagram', 'Telegram'], true)) {
        fail('Choose Messenger, Instagram or Telegram.');
    }
    if (strlen($password) < 8 || strlen($password) > 72) {   // bcrypt only reads the first 72 bytes
        fail('Password must be 8 to 72 characters.');
    }
    if (empty(input()['acceptTerms'])) {
        fail('You must accept the Terms of Service.');
    }

    $pdo = db();
    try {
        $pdo->beginTransaction();
        // An account whose email was never confirmed proves nothing, so it cannot block the real owner of that
        // email or student ID: it is replaced by this new sign-up.
        foreach (run_query('SELECT user_id FROM users WHERE email_verified_at IS NULL AND role = \'student\'
                             AND (school_email = ? OR student_id_no = ?)', [$email, $studentId])->fetchAll() as $stale) {
            foreach (['email_verifications', 'terms_acceptances', 'social_handles'] as $table) {
                run_query("DELETE FROM $table WHERE user_id = ?", [$stale['user_id']]);
            }
            run_query('DELETE FROM users WHERE user_id = ?', [$stale['user_id']]);
        }
        run_query(
            "INSERT INTO users (full_name, school_email, password_hash, student_id_no, campus)
             VALUES (?, ?, ?, ?, ?)",
            [$fullName, $email, password_hash($password, PASSWORD_BCRYPT), $studentId, $campus]
        );
        $newUserId = (int) $pdo->lastInsertId();
        run_query('INSERT INTO social_handles (user_id, platform, handle, is_primary) VALUES (?, ?, ?, 1)',
                  [$newUserId, $platform, $handle]);
        // Log which version of the Terms of Service was accepted, and when
        run_query('INSERT INTO terms_acceptances (user_id, terms_id, rental_id) VALUES (?, ?, NULL)',
                  [$newUserId, current_terms_id()]);
        $pdo->commit();
    } catch (PDOException $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        if (($error->errorInfo[0] ?? '') === '23000') {          // duplicate email or student id
            fail('That email or student ID is already registered.', 409);
        }
        throw $error;
    }

    // No sign-in yet: the student must first prove they own this PUP mailbox with the emailed code
    issue_email_code(['user_id' => $newUserId, 'school_email' => $email, 'full_name' => $fullName]);
    respond(['ok' => true, 'needsVerification' => true, 'email' => $email], 201);
}

if ($action === 'resend_code') {
    require_method('POST');
    $email = strtolower(text_field('email', 'Email', 150));
    $user  = run_query('SELECT user_id, full_name, school_email FROM users WHERE school_email = ? AND email_verified_at IS NULL', [$email])->fetch();
    $sent  = $user ? issue_email_code($user) : true;
    // The answer is the same whether or not the email exists, so nobody can probe which emails are registered
    if (!$sent) {
        fail('Please wait a minute before asking for another code (maximum ' . OTP_MAX_SENDS_HOUR . ' per hour).', 429);
    }
    respond(['ok' => true]);
}

if ($action === 'verify_email') {
    require_method('POST');
    $email = strtolower(text_field('email', 'Email', 150));
    $code  = preg_replace('/\D/', '', (string) (input()['code'] ?? ''));
    $bad   = 'That code is wrong or expired. Check the code or ask for a new one.';
    if (strlen($code) !== OTP_LENGTH) {
        fail('Enter the ' . OTP_LENGTH . '-digit code.');
    }
    $user = run_query('SELECT u.user_id, u.email_verified_at, v.code_hash, v.expires_at, v.attempts
                         FROM users u JOIN email_verifications v ON v.user_id = u.user_id
                        WHERE u.school_email = ?', [$email])->fetch();
    if (!$user || $user['email_verified_at'] !== null) {
        fail($bad, 400);
    }
    if (strtotime($user['expires_at']) < time() || (int) $user['attempts'] >= OTP_MAX_ATTEMPTS) {
        fail($bad, 400);
    }
    // Count the try BEFORE checking, so parallel guesses cannot sneak past the limit
    $counted = run_query('UPDATE email_verifications SET attempts = attempts + 1 WHERE user_id = ? AND attempts < ?',
                         [$user['user_id'], OTP_MAX_ATTEMPTS]);
    if ($counted->rowCount() !== 1 || !hash_equals((string) $user['code_hash'], otp_hash($code))) {
        fail($bad, 400);
    }
    run_query('UPDATE users SET email_verified_at = NOW() WHERE user_id = ?', [$user['user_id']]);
    run_query('DELETE FROM email_verifications WHERE user_id = ?', [$user['user_id']]);
    session_regenerate_id(true);
    $_SESSION['user_id'] = (int) $user['user_id'];
    respond(['ok' => true, 'user' => user_for_browser((int) $user['user_id'])]);
}

fail('Unknown action.', 404);
