<?php
declare(strict_types=1);
/* =====================================================================
   setup.php - run ONCE after importing renthub.sql.

   The sample users in renthub.sql have placeholder password hashes, so nobody can
   sign in yet. This script gives the four demo accounts a real bcrypt hash of the
   demo password (see DEMO_PASSWORD in api/config.php).

   Passwords: sample students get DEMO_PASSWORD (demo1234); the admin account gets
   DEMO_ADMIN_PASSWORD (admin1234). Both are for the localhost demo only.

   Run it in the browser (http://localhost/iskorent/setup.php) or from a terminal
   (php setup.php). It only works from your own computer, it only touches accounts
   that still have a placeholder hash, and once it has run it locks itself
   (storage/setup.done) so running it again does nothing.
   Delete this file when you are done.
   ===================================================================== */
require __DIR__ . '/api/bootstrap.php';
header('Content-Type: text/plain; charset=utf-8');

$isLocal = PHP_SAPI === 'cli' || in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true);
if (!$isLocal) {
    http_response_code(403);
    exit("setup.php only runs on the local computer.\n");
}

$lock = __DIR__ . '/storage/setup.done';
if (is_file($lock)) {
    http_response_code(403);
    exit("setup.php already ran and is locked. Delete storage/setup.done only if you really need to run it again.\n");
}

$placeholders = run_query("SELECT user_id, school_email, role FROM users WHERE password_hash LIKE '\$2y\$10\$REPLACE_WITH_REAL%'")->fetchAll();
if ($placeholders === []) {
    exit("Nothing to do: every account already has a real password hash.\n");
}
foreach ($placeholders as $user) {
    $password = $user['role'] === 'admin' ? DEMO_ADMIN_PASSWORD : DEMO_PASSWORD;
    run_query('UPDATE users SET password_hash = ? WHERE user_id = ?',
              [password_hash($password, PASSWORD_BCRYPT), $user['user_id']]);
    echo 'Password set for ' . $user['school_email'] . "\n";
}
if (!is_dir(dirname($lock))) {
    mkdir(dirname($lock), 0755, true);
}
file_put_contents($lock, date('c'));
echo "\nDone. Students: password '" . DEMO_PASSWORD . "'. Admin (adviser@pup.edu.ph): password '" . DEMO_ADMIN_PASSWORD . "'.\nsetup.php is now locked. You can delete it.\n";
