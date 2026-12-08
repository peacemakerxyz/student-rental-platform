-- Run ONCE on a database that was imported from the OLD iskorent.sql (skip this if you re-import the new one).
-- Run as root in phpMyAdmin or:  mysql -u root -p pup_iskorent < migration_security_update.sql
USE pup_iskorent;

ALTER TABLE users
  MODIFY COLUMN verification_status ENUM('pending','verified','declined') NOT NULL DEFAULT 'pending',
  ADD COLUMN email_verified_at DATETIME NULL AFTER role,
  ADD COLUMN status_changed_by INT UNSIGNED NULL AFTER email_verified_at,
  ADD COLUMN status_changed_at DATETIME NULL AFTER status_changed_by,
  ADD CONSTRAINT fk_users_changed_by FOREIGN KEY (status_changed_by) REFERENCES users(user_id) ON DELETE SET NULL;

ALTER TABLE rentals ADD COLUMN received_confirmed_at DATETIME NULL AFTER returned_at;

CREATE TABLE IF NOT EXISTS email_verifications (
  user_id           INT UNSIGNED PRIMARY KEY,
  code_hash         CHAR(64)     NOT NULL,
  expires_at        DATETIME     NOT NULL,
  attempts          TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_sent_at      DATETIME     NOT NULL,
  window_started_at DATETIME     NOT NULL,
  sends_in_window   TINYINT UNSIGNED NOT NULL DEFAULT 1,
  CONSTRAINT fk_emailver_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Accounts that already exist were created before email codes existed: treat them as email-verified
-- so nobody is locked out. (Delete any account you do not recognise before running this.)
UPDATE users SET email_verified_at = created_at WHERE email_verified_at IS NULL;

-- Rentals already handed over before this update: count the renter's confirmation as given
UPDATE rentals SET received_confirmed_at = NOW() WHERE status IN ('handed_over','returned','closed','disputed') AND received_confirmed_at IS NULL;
