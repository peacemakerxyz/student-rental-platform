<?php
declare(strict_types=1);
/* =====================================================================
   check.php - tells you exactly why the backend cannot reach the database.
   Open http://localhost/iskorent/check.php  (works only on your own computer).
   Delete this file when everything is working.
   ===================================================================== */
header('Content-Type: text/plain; charset=utf-8');

if (!in_array($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1', ['127.0.0.1', '::1'], true)) {
    http_response_code(403);
    exit("check.php only runs on the local computer.\n");
}
require __DIR__ . '/api/config.php';

function line(bool $ok, string $text): void { echo ($ok ? '[ OK ] ' : '[FAIL] ') . $text . "\n"; }

echo "IskoRENT backend check\n======================\n\n";
echo 'PHP version: ' . PHP_VERSION . "\n";
line(extension_loaded('pdo_mysql'), 'PHP extension pdo_mysql');
line(extension_loaded('fileinfo'),  'PHP extension fileinfo (needed for photo uploads)');
echo "\nSettings in api/config.php: host=" . DB_HOST . '  database=' . DB_NAME . '  user=' . DB_USER . "\n\n";

// Step 1: can we log in with the app account?
try {
    $pdo = new PDO('mysql:host=' . DB_HOST . ';charset=utf8mb4', DB_USER, DB_PASS, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    line(true, 'Logged in to MySQL as ' . DB_USER);
} catch (PDOException $error) {
    line(false, 'Could not log in to MySQL: ' . $error->getMessage());
    $code = (int) ($error->errorInfo[1] ?? 0);
    if ($code === 2002) {
        echo "\n-> MySQL is not running. Start MySQL in the XAMPP Control Panel.\n";
    } elseif ($code === 1045) {
        echo "\n-> The user '" . DB_USER . "' does not exist yet, or the password is different.\n"
           . "   1. Import the SQL file (phpMyAdmin > Import). It creates the user at the bottom.\n"
           . "   2. The password in api/config.php (DB_PASS) must be the same one written in the SQL file\n"
           . "      on the line CREATE USER ... IDENTIFIED BY '...'.\n"
           . "   If the user already exists with another password, run this in phpMyAdmin > SQL:\n"
           . "      ALTER USER '" . DB_USER . "'@'localhost' IDENTIFIED BY 'the-password-in-config.php';\n";
    }
    exit;
}

// Step 2: does the database exist and can this user use it?
try {
    $pdo->exec('USE `' . DB_NAME . '`');
    line(true, 'Database ' . DB_NAME . ' exists');
} catch (PDOException $error) {
    line(false, 'Cannot use database ' . DB_NAME . ': ' . $error->getMessage());
    echo "\n-> The database name in api/config.php (DB_NAME) must match the name in the SQL file\n"
       . "   (CREATE DATABASE ...). If you renamed one, rename the other, then import the SQL again.\n";
    exit;
}

// Step 3: is it filled in?
$tables = (int) $pdo->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = '" . DB_NAME . "' AND table_type = 'BASE TABLE'")->fetchColumn();
line($tables === 13, "Tables found: $tables (expected 13)");
foreach (['settle_rental', 'resolve_dispute'] as $procedure) {
    $found = (int) $pdo->query("SELECT COUNT(*) FROM information_schema.routines WHERE routine_schema = '" . DB_NAME . "' AND routine_name = '$procedure'")->fetchColumn();
    line($found === 1, "Procedure $procedure");
}
$users = (int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
line($users > 0, "Users in the database: $users");
$placeholders = (int) $pdo->query("SELECT COUNT(*) FROM users WHERE password_hash LIKE '\$2y\$10\$REPLACE_WITH_REAL%'")->fetchColumn();
line($placeholders === 0, $placeholders === 0 ? 'Sample accounts have real passwords' : "$placeholders accounts still have placeholder passwords -> open setup.php once");

echo "\nIf every line says OK, open api/catalog.php?action=items again.\n";
