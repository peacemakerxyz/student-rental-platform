-- =====================================================================
-- IskoRENT database update: security update (email codes, handover confirmation, audit)
-- For a database you want to KEEP. If you'd rather start fresh, re-import iskorent.sql
-- and then run db_user.sql instead of this file.
--
-- How: phpMyAdmin as root -> click pup_iskorent -> SQL tab -> paste all of this -> Go.
-- Safe to run more than once. Also includes the earlier December updates, in case they were missed.
-- =====================================================================
USE pup_iskorent;

-- Earlier update: admins can decline students
ALTER TABLE users
  MODIFY COLUMN verification_status ENUM('pending','verified','declined') NOT NULL DEFAULT 'pending';

-- Earlier update: wrong-password log for the sign-in lock
CREATE TABLE IF NOT EXISTS login_attempts (
  attempt_id   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email        VARCHAR(150) NOT NULL,
  ip           VARCHAR(45)  NOT NULL,
  attempted_at DATETIME     NOT NULL,
  INDEX idx_attempts_email (email, attempted_at),
  INDEX idx_attempts_ip (ip, attempted_at)
) ENGINE=InnoDB;

-- New: email confirmation and the admin audit trail
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email_verified_at DATETIME NULL AFTER role,
  ADD COLUMN IF NOT EXISTS status_changed_by INT UNSIGNED NULL AFTER email_verified_at,
  ADD COLUMN IF NOT EXISTS status_changed_at DATETIME NULL AFTER status_changed_by;

-- Accounts that already exist were made before email codes, so count them as confirmed
-- (otherwise nobody could sign in or appear on the admin page)
UPDATE users SET email_verified_at = COALESCE(created_at, NOW()) WHERE email_verified_at IS NULL;

-- New: the renter confirms receiving the item before the owner can log the return
ALTER TABLE rentals
  ADD COLUMN IF NOT EXISTS received_confirmed_at DATETIME NULL;

-- Rentals already handed over under the old rules count as received
UPDATE rentals r
   SET r.received_confirmed_at = (SELECT MIN(cr.recorded_at) FROM condition_reports cr
                                   WHERE cr.rental_id = r.rental_id AND cr.stage = 'handover')
 WHERE r.received_confirmed_at IS NULL
   AND r.status IN ('handed_over','returned','closed','disputed')
   AND EXISTS (SELECT 1 FROM condition_reports cr2 WHERE cr2.rental_id = r.rental_id AND cr2.stage = 'handover');

-- New: one pending 6-digit email code per student (only a keyed hash of the code is stored)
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

-- Earlier update: dispute payouts go to whoever filed
DELIMITER $$
DROP PROCEDURE IF EXISTS resolve_dispute$$
CREATE PROCEDURE resolve_dispute(
  IN p_dispute_id INT UNSIGNED,
  IN p_awarded    DECIMAL(10,2),
  IN p_notes      TEXT
)
BEGIN
  DECLARE v_rental_id     INT UNSIGNED;
  DECLARE v_filed_by      INT UNSIGNED;
  DECLARE v_renter_id     INT UNSIGNED;
  DECLARE v_dispute_state VARCHAR(20);
  DECLARE v_rental_state  VARCHAR(20);
  DECLARE v_deposit       DECIMAL(10,2);
  DECLARE v_fee           DECIMAL(10,2);
  DECLARE v_from_deposit  DECIMAL(10,2);
  DECLARE v_handed_over   INT;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  SELECT rental_id, status, filed_by INTO v_rental_id, v_dispute_state, v_filed_by
    FROM disputes WHERE dispute_id = p_dispute_id FOR UPDATE;
  IF v_rental_id IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Dispute not found.';
  END IF;
  IF v_dispute_state = 'resolved' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'This dispute is already resolved.';
  END IF;
  IF p_awarded < 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'The awarded amount cannot be negative.';
  END IF;

  SELECT status, renter_id INTO v_rental_state, v_renter_id FROM rentals WHERE rental_id = v_rental_id FOR UPDATE;
  IF v_rental_state <> 'disputed' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only a disputed rental can be resolved.';
  END IF;

  -- Record the decision. The disputes trigger rejects awards above the replacement value.
  UPDATE disputes
     SET compensation_awarded = p_awarded,
         resolution_notes     = p_notes,
         status               = 'resolved'
   WHERE dispute_id = p_dispute_id;

  SELECT COALESCE(SUM(amount), 0) INTO v_deposit
    FROM payments WHERE rental_id = v_rental_id AND type = 'deposit';
  SELECT COALESCE(SUM(amount), 0) INTO v_fee
    FROM payments WHERE rental_id = v_rental_id AND type = 'fee';
  SELECT COUNT(*) INTO v_handed_over
    FROM condition_reports WHERE rental_id = v_rental_id AND stage = 'handover';

  -- The fee is earned only if the renter actually got the item
  IF v_handed_over > 0 THEN
    UPDATE payments SET status = 'completed', paid_at = NOW()
     WHERE rental_id = v_rental_id AND type = 'fee';
  ELSE
    UPDATE payments SET status = 'refunded'
     WHERE rental_id = v_rental_id AND type = 'fee';
    IF v_fee > 0 THEN
      INSERT INTO payments (rental_id, type, amount, status, paid_at)
      VALUES (v_rental_id, 'refund', v_fee, 'completed', NOW());
    END IF;
  END IF;

  IF v_filed_by = v_renter_id THEN
    -- The renter's claim against the owner: full deposit back, the owner owes the award
    UPDATE payments SET status = 'refunded'
     WHERE rental_id = v_rental_id AND type = 'deposit';
    IF v_deposit > 0 THEN
      INSERT INTO payments (rental_id, type, amount, status, paid_at)
      VALUES (v_rental_id, 'refund', v_deposit, 'completed', NOW());
    END IF;
    IF p_awarded > 0 THEN
      INSERT INTO payments (rental_id, type, amount, status, paid_at)
      VALUES (v_rental_id, 'compensation', p_awarded, 'pending', NULL);
    END IF;
  ELSE
    -- The owner's claim against the renter: the deposit covers it first
    SET v_from_deposit = LEAST(p_awarded, v_deposit);
    UPDATE payments
       SET status = IF(v_from_deposit > 0, 'applied_to_claim', 'refunded')
     WHERE rental_id = v_rental_id AND type = 'deposit';
    IF v_from_deposit > 0 THEN
      INSERT INTO payments (rental_id, type, amount, status, paid_at)
      VALUES (v_rental_id, 'compensation', v_from_deposit, 'completed', NOW());
    END IF;
    IF p_awarded > v_from_deposit THEN
      INSERT INTO payments (rental_id, type, amount, status, paid_at)
      VALUES (v_rental_id, 'compensation', p_awarded - v_from_deposit, 'pending', NULL);
    END IF;
    IF v_deposit > v_from_deposit THEN
      INSERT INTO payments (rental_id, type, amount, status, paid_at)
      VALUES (v_rental_id, 'refund', v_deposit - v_from_deposit, 'completed', NOW());
    END IF;
  END IF;

  UPDATE rentals SET status = 'closed' WHERE rental_id = v_rental_id;
  COMMIT;
END$$
DELIMITER ;
