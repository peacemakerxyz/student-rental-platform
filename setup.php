<?php
declare(strict_types=1);
/* =====================================================================
   setup.php - run ONCE after importing renthub.sql.

   The sample users in renthub.sql have placeholder password hashes, so nobody can
   sign in yet. This script gives the four demo accounts a real bcrypt hash of the
   demo password (see DEMO_PASSWORD in api/config.php).

   Run it in the browser (http://localhost/iskorent/setup.php) or from a terminal
   (php setup.php). It only works from your own computer, it only touches accounts
   that still have a placeholder hash, and running it twice does nothing.
   Delete this file when you are done.
   ===================================================================== */
require __DIR__ . '/api/bootstrap.php';
header('Content-Type: text/plain; charset=utf-8');

$isLocal = PHP_SAPI === 'cli' || in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true);
if (!$isLocal) {
    http_response_code(403);
    exit("setup.php only runs on the local computer.\n");
}

$placeholders = run_query("SELECT user_id, school_email FROM users WHERE password_hash LIKE '\$2y\$10\$REPLACE_WITH_REAL%'")->fetchAll();
if ($placeholders === []) {
    exit("Nothing to do: every account already has a real password hash.\n");
}
foreach ($placeholders as $user) {
    run_query('UPDATE users SET password_hash = ? WHERE user_id = ?',
              [password_hash(DEMO_PASSWORD, PASSWORD_BCRYPT), $user['user_id']]);
    echo 'Password set for ' . $user['school_email'] . "\n";
}
echo "\nDone. Sign in with any sample email and the password '" . DEMO_PASSWORD . "'.\nNow delete setup.php.\n";
