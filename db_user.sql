-- =====================================================================
-- IskoRENT: the website's own database account
-- Run once as root in phpMyAdmin (SQL tab), AFTER importing iskorent.sql.
-- The password here must match DB_PASS in api/config.local.php.
-- Safe to run more than once.
-- =====================================================================
CREATE USER IF NOT EXISTS 'iskorent_app'@'localhost' IDENTIFIED BY 'GROUP3';
ALTER USER 'iskorent_app'@'localhost' IDENTIFIED BY 'GROUP3';
GRANT SELECT, INSERT, UPDATE, DELETE, EXECUTE ON pup_iskorent.* TO 'iskorent_app'@'localhost';
FLUSH PRIVILEGES;
