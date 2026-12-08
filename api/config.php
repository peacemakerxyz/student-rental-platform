<?php
// Shared settings (safe to commit). Secrets live in api/config.local.php, which is NOT committed
// (see .gitignore). Copy api/config.local.example.php to api/config.local.php and fill it in.
if (is_file(__DIR__ . '/config.local.php')) {
    require __DIR__ . '/config.local.php';
}

// Database connection (override any of these in config.local.php)
defined('DB_HOST') || define('DB_HOST', '127.0.0.1');
defined('DB_NAME') || define('DB_NAME', 'pup_iskorent');
defined('DB_USER') || define('DB_USER', 'iskorent_app');
defined('DB_PASS') || define('DB_PASS', '');

// Demo passwords given to the sample accounts by setup.php (local demo only)
defined('DEMO_PASSWORD')       || define('DEMO_PASSWORD', 'demo1234');
defined('DEMO_ADMIN_PASSWORD') || define('DEMO_ADMIN_PASSWORD', 'admin1234');

// Email verification (6-digit code sent to the student's PUP email at sign-up)
//   MAIL_MODE 'log'  : the code is written to storage/mail.log (for localhost testing, no email is sent)
//   MAIL_MODE 'smtp' : the code is emailed through PHPMailer (see config.local.example.php)
defined('MAIL_MODE')    || define('MAIL_MODE', 'log');
defined('OTP_SECRET')   || define('OTP_SECRET', '');          // long random string; REQUIRED in config.local.php
const OTP_LENGTH          = 6;
const OTP_TTL_MINUTES     = 10;     // a code stops working after this long
const OTP_MAX_ATTEMPTS    = 5;      // wrong guesses allowed per code
const OTP_RESEND_SECONDS  = 60;     // wait between two codes
const OTP_MAX_SENDS_HOUR  = 5;      // codes per account per hour

// Campuses a student may pick at sign-up (must match the values stored in users.campus)
const CAMPUSES = ['PUP Manila - CEA', 'PUP Manila - COC', 'PUP Manila - ITECH', 'PUP Manila - Main'];

// Photo uploads: allowed types and maximum size (bytes)
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

// Sign-in protection: wrong passwords allowed within LOGIN_LOCK_MINUTES before sign-in is refused
// (counted per email + computer, so a stranger cannot lock somebody else out; plus a limit per computer)
const LOGIN_MAX_TRIES_PER_EMAIL = 5;
const LOGIN_MAX_TRIES_PER_IP    = 20;
const LOGIN_LOCK_MINUTES        = 15;

// Longest rental allowed in one request
const MAX_RENTAL_DAYS  = 30;
const MAX_RENTAL_HOURS = 12;
