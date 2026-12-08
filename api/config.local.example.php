<?php
// LOCAL SETTINGS - never commit this file (it is in .gitignore).
define('DB_PASS', 'your-db-password');             // must match the password in db_user.sql
define('OTP_SECRET', 'PUT-A-LONG-RANDOM-STRING-HERE');
define('MAIL_MODE', 'log');              // change to 'smtp' to send real emails (fill in the values below)

// Only used when MAIL_MODE is 'smtp'. Gmail: turn on 2-Step Verification, then create an "App password".
define('SMTP_HOST', 'smtp.gmail.com');
define('SMTP_PORT', 587);
define('SMTP_USER', 'your.group.account@gmail.com');
define('SMTP_PASS', 'xxxx xxxx xxxx xxxx');
define('MAIL_FROM', 'your.group.account@gmail.com');
define('MAIL_FROM_NAME', 'PUP IskoRENT');
