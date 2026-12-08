<?php
// LOCAL SETTINGS - never commit or share this file (it is in .gitignore).
// Each groupmate keeps their own copy. DB_PASS must match the password in db_user.sql.
define('DB_PASS', 'GROUP3');
define('OTP_SECRET', '1ad691fc04ac1d382fb3c16a968b4310bf6c49afc1176070edbb1577cc86f793');
define('MAIL_MODE', 'log');   // 'log' = sign-up codes are written to storage/mail.log instead of emailed

// Only used when MAIL_MODE is 'smtp' (see config.local.example.php)
// define('SMTP_HOST', 'smtp.gmail.com');
// define('SMTP_PORT', 587);
// define('SMTP_USER', 'your.group.account@gmail.com');
// define('SMTP_PASS', 'xxxx xxxx xxxx xxxx');
// define('MAIL_FROM', 'your.group.account@gmail.com');
// define('MAIL_FROM_NAME', 'PUP IskoRENT');
