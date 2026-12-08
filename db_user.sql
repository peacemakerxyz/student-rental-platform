-- Least-privilege account used by the website (api/config.local.php must use the same password).
-- Run once after iskorent.sql:  mysql -u root -p < db_user.sql
-- The app account can read and change rows and run the stored procedures, but it can NOT create,
-- alter or drop tables (no DDL). Change the password if the site is ever used outside localhost.
CREATE USER IF NOT EXISTS 'iskorent_app'@'localhost' IDENTIFIED BY 'GROUP3';
GRANT SELECT, INSERT, UPDATE, DELETE, EXECUTE ON pup_iskorent.* TO 'iskorent_app'@'localhost';
FLUSH PRIVILEGES;
