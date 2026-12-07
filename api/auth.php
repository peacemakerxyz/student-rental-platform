<?php
declare(strict_types=1);
/* =====================================================================
   auth.php - sign up, sign in, sign out, who am I

     POST auth.php?action=signup   fullName, email, studentId, campus, platform, handle, password, acceptTerms
     POST auth.php?action=signin   email, password
     POST auth.php?action=signout
     GET  auth.php?action=me
   ===================================================================== */
require __DIR__ . '/bootstrap.php';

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
        $byEmail = (int) run_query('SELECT COUNT(*) FROM login_attempts WHERE email = ? AND attempted_at > ?', [$email, $since])->fetchColumn();
        $byIp    = (int) run_query('SELECT COUNT(*) FROM login_attempts WHERE ip = ? AND attempted_at > ?', [$ip, $since])->fetchColumn();
    } catch (PDOException $error) {
        $limitsOn = false;            // the login_attempts table is not there yet (database update not run)
        $byEmail = $byIp = 0;
    }
    if ($byEmail >= LOGIN_MAX_TRIES_PER_EMAIL || $byIp >= LOGIN_MAX_TRIES_PER_IP) {
        fail('Too many wrong passwords. Try again in ' . LOGIN_LOCK_MINUTES . ' minutes, or ask an admin to reset it.', 429);
    }

    $user = run_query('SELECT user_id, password_hash FROM users WHERE school_email = ?', [$email])->fetch();

    // Same message for "no such email" and "wrong password" so nobody can probe which emails exist
    if (!$user || !password_verify($password, $user['password_hash'])) {
        if ($limitsOn) {
            run_query('INSERT INTO login_attempts (email, ip, attempted_at) VALUES (?, ?, ?)', [$email, $ip, date('Y-m-d H:i:s')]);
        }
        fail('Wrong email or password.', 401);
    }
    if ($limitsOn) {
        run_query('DELETE FROM login_attempts WHERE email = ?', [$email]);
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

    session_regenerate_id(true);
    $_SESSION['user_id'] = $newUserId;
    respond(['ok' => true, 'user' => user_for_browser($newUserId)], 201);
}

fail('Unknown action.', 404);
