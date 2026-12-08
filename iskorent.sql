-- =====================================================================
-- PUP IskoRENT - MySQL database (based on the ORIGINAL 13-table ERD)
-- Requires MySQL 8.0.16+ (or MariaDB 10.5+) so CHECK constraints are enforced.
-- Run:  mysql -u root -p < renthub.sql
--
-- Changes from the original ERD (everything else is unchanged):
--   items   : + allow_hourly, price_per_hour      (hourly rental for specific items)
--   rentals : start_date/end_date -> start_at/end_at (DATETIME, by the hour)
--             + billing_unit ('day' or 'hour')
--   status columns use ENUMs; rentals.status also has 'rejected' and 'cancelled'
--   users             : + role ('student' or 'admin'), + avatar_url
--   meetups           : + proposed_by (who suggested the spot and time)
--   condition_reports : + condition_rating, recorded_by
--   disputes          : + claimed_amount, details
-- =====================================================================

-- WARNING: uncomment the next line only if you want to wipe and rebuild everything.
DROP DATABASE IF EXISTS pup_iskorent;
CREATE DATABASE IF NOT EXISTS pup_iskorent CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE pup_iskorent;

-- ---------------------------------------------------------------------
-- 1. TABLES
-- ---------------------------------------------------------------------
CREATE TABLE users (
  user_id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name           VARCHAR(100) NOT NULL,
  school_email        VARCHAR(150) NOT NULL,
  password_hash       VARCHAR(255) NOT NULL,              -- store a bcrypt hash, never the password
  student_id_no       VARCHAR(30)  NOT NULL,
  campus              VARCHAR(60)  NOT NULL,
  avatar_url          VARCHAR(255) NULL,                  -- optional custom profile picture
  verification_status ENUM('pending','verified','declined') NOT NULL DEFAULT 'pending',
  role                ENUM('student','admin') NOT NULL DEFAULT 'student',   -- NEW
  email_verified_at   DATETIME NULL,                      -- set when the student enters the 6-digit code sent to their PUP email
  status_changed_by   INT UNSIGNED NULL,                  -- admin who last verified / declined this student (audit)
  status_changed_at   DATETIME NULL,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_users_email   UNIQUE (school_email),
  CONSTRAINT uq_users_student UNIQUE (student_id_no),
  CONSTRAINT ck_users_email   CHECK (school_email LIKE '%pup.edu.ph'),
  CONSTRAINT fk_users_changed_by FOREIGN KEY (status_changed_by) REFERENCES users(user_id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE social_handles (
  handle_id  INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id    INT UNSIGNED NOT NULL,
  platform   ENUM('Messenger','Instagram','Telegram') NOT NULL,
  handle     VARCHAR(120) NOT NULL,
  is_primary TINYINT(1) NOT NULL DEFAULT 0,
  CONSTRAINT fk_handles_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE categories (
  category_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(60) NOT NULL,
  CONSTRAINT uq_categories_name UNIQUE (name)
) ENGINE=InnoDB;

CREATE TABLE items (
  item_id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  owner_id          INT UNSIGNED NOT NULL,
  category_id       INT UNSIGNED NOT NULL,
  title             VARCHAR(120) NOT NULL,
  description       TEXT NOT NULL,
  condition_notes   VARCHAR(255) NOT NULL,
  price_per_day     DECIMAL(10,2) NOT NULL,
  allow_hourly      TINYINT(1) NOT NULL DEFAULT 0,        -- NEW: 1 = can also be rented by the hour
  price_per_hour    DECIMAL(10,2) NULL,                   -- NEW: required when allow_hourly = 1
  deposit_amount    DECIMAL(10,2) NOT NULL DEFAULT 0,
  replacement_value DECIMAL(10,2) NOT NULL,               -- cap for compensation
  photo_url         VARCHAR(255) NULL,                    -- optional item photo uploaded by owner
  status            ENUM('available','rented','removed') NOT NULL DEFAULT 'available',
  CONSTRAINT fk_items_owner    FOREIGN KEY (owner_id)    REFERENCES users(user_id),
  CONSTRAINT fk_items_category FOREIGN KEY (category_id) REFERENCES categories(category_id),
  CONSTRAINT ck_items_price    CHECK (price_per_day > 0 OR (allow_hourly = 1 AND price_per_day >= 0)),
  CONSTRAINT ck_items_deposit  CHECK (deposit_amount >= 0),
  CONSTRAINT ck_items_replace  CHECK (replacement_value >= deposit_amount),
  CONSTRAINT ck_items_hourly   CHECK (allow_hourly = 0 OR (price_per_hour IS NOT NULL AND price_per_hour > 0))
) ENGINE=InnoDB;

CREATE TABLE rentals (
  rental_id    INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  item_id      INT UNSIGNED NOT NULL,
  renter_id    INT UNSIGNED NOT NULL,
  start_at     DATETIME NOT NULL,                         -- CHANGED: was start_date
  end_at       DATETIME NOT NULL,                         -- CHANGED: was end_date
  billing_unit ENUM('day','hour') NOT NULL DEFAULT 'day',-- NEW: 'hour' only for allow_hourly items
  rental_fee   DECIMAL(10,2) NOT NULL DEFAULT 0,          -- computed by trigger, saved as a snapshot
  deposit_held DECIMAL(10,2) NOT NULL DEFAULT 0,          -- agreed deposit, copied from the item
  status       ENUM('requested','approved','meetup_agreed','handed_over','returned',
                    'closed','disputed','rejected','cancelled') NOT NULL DEFAULT 'requested',
  returned_at  DATETIME NULL,
  received_confirmed_at DATETIME NULL,                      -- the renter confirmed receiving the item at handover
  CONSTRAINT fk_rentals_item   FOREIGN KEY (item_id)   REFERENCES items(item_id),
  CONSTRAINT fk_rentals_renter FOREIGN KEY (renter_id) REFERENCES users(user_id),
  CONSTRAINT ck_rentals_period CHECK (end_at > start_at),
  INDEX idx_rentals_slot (item_id, status, start_at, end_at),
  INDEX idx_rentals_renter (renter_id)
) ENGINE=InnoDB;

CREATE TABLE campus_locations (
  location_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  campus      VARCHAR(60) NOT NULL,
  spot_name   VARCHAR(100) NOT NULL,
  is_active   TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB;

CREATE TABLE meetups (
  meetup_id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  rental_id              INT UNSIGNED NOT NULL,
  location_id            INT UNSIGNED NOT NULL,
  stage                  ENUM('handover','return') NOT NULL,
  scheduled_at           DATETIME NOT NULL,
  status                 ENUM('proposed','agreed','done','no_show') NOT NULL DEFAULT 'proposed',
  confirmation_photo_url VARCHAR(255) NULL,
  photo_uploaded_by      INT UNSIGNED NULL,
  proposed_by            INT UNSIGNED NULL,               -- NEW: the student who proposed this meetup
  confirmed_at           DATETIME NULL,
  CONSTRAINT fk_meetups_rental   FOREIGN KEY (rental_id)   REFERENCES rentals(rental_id),
  CONSTRAINT fk_meetups_location FOREIGN KEY (location_id) REFERENCES campus_locations(location_id),
  CONSTRAINT fk_meetups_uploader FOREIGN KEY (photo_uploaded_by) REFERENCES users(user_id),
  CONSTRAINT fk_meetups_proposer FOREIGN KEY (proposed_by) REFERENCES users(user_id),
  CONSTRAINT uq_meetups_stage    UNIQUE (rental_id, stage)   -- one handover and one return per rental
) ENGINE=InnoDB;

CREATE TABLE condition_reports (
  report_id   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  rental_id   INT UNSIGNED NOT NULL,
  meetup_id   INT UNSIGNED NOT NULL,
  stage       ENUM('handover','return') NOT NULL,
  condition_rating ENUM('excellent','good','fair','damaged') NOT NULL,   -- NEW: lets handover vs return be compared
  notes       TEXT NULL,
  photo_url   VARCHAR(255) NULL,
  recorded_by INT UNSIGNED NOT NULL,                      -- NEW: who wrote the report
  recorded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_reports_rental FOREIGN KEY (rental_id) REFERENCES rentals(rental_id),
  CONSTRAINT fk_reports_meetup FOREIGN KEY (meetup_id) REFERENCES meetups(meetup_id),
  CONSTRAINT fk_reports_author FOREIGN KEY (recorded_by) REFERENCES users(user_id),
  CONSTRAINT uq_reports_meetup UNIQUE (meetup_id)
) ENGINE=InnoDB;

CREATE TABLE terms_versions (
  terms_id       INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  version_no     VARCHAR(20) NOT NULL,
  content        TEXT NOT NULL,
  effective_date DATE NOT NULL,
  CONSTRAINT uq_terms_version UNIQUE (version_no)
) ENGINE=InnoDB;

CREATE TABLE terms_acceptances (
  acceptance_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id       INT UNSIGNED NOT NULL,
  terms_id      INT UNSIGNED NOT NULL,
  rental_id     INT UNSIGNED NULL,                        -- NULL = accepted at sign-up
  accepted_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_accept_user   FOREIGN KEY (user_id)   REFERENCES users(user_id),
  CONSTRAINT fk_accept_terms  FOREIGN KEY (terms_id)  REFERENCES terms_versions(terms_id),
  CONSTRAINT fk_accept_rental FOREIGN KEY (rental_id) REFERENCES rentals(rental_id),
  CONSTRAINT uq_accept UNIQUE (user_id, terms_id, rental_id)
) ENGINE=InnoDB;

CREATE TABLE payments (
  payment_id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  rental_id  INT UNSIGNED NOT NULL,
  type       ENUM('fee','deposit','refund','compensation') NOT NULL,
  amount     DECIMAL(10,2) NOT NULL,
  status     ENUM('pending','held','completed','refunded','applied_to_claim') NOT NULL DEFAULT 'pending',
  paid_at    DATETIME NULL,
  CONSTRAINT fk_payments_rental FOREIGN KEY (rental_id) REFERENCES rentals(rental_id),
  CONSTRAINT ck_payments_amount CHECK (amount >= 0)
) ENGINE=InnoDB;

CREATE TABLE disputes (
  dispute_id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  rental_id            INT UNSIGNED NOT NULL,
  filed_by             INT UNSIGNED NOT NULL,
  reason               ENUM('damage','loss','late','no_show') NOT NULL,
  details              TEXT NULL,                          -- NEW: what happened
  claimed_amount       DECIMAL(10,2) NOT NULL DEFAULT 0,   -- NEW: amount the student asks for
  status               ENUM('open','under_review','resolved') NOT NULL DEFAULT 'open',
  compensation_awarded DECIMAL(10,2) NOT NULL DEFAULT 0,
  resolution_notes     TEXT NULL,
  CONSTRAINT fk_disputes_rental FOREIGN KEY (rental_id) REFERENCES rentals(rental_id),
  CONSTRAINT fk_disputes_filer  FOREIGN KEY (filed_by)  REFERENCES users(user_id),
  CONSTRAINT ck_disputes_award  CHECK (compensation_awarded >= 0),
  CONSTRAINT ck_disputes_claim  CHECK (claimed_amount >= 0)
) ENGINE=InnoDB;

CREATE TABLE reviews (
  review_id   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  rental_id   INT UNSIGNED NOT NULL,
  reviewer_id INT UNSIGNED NOT NULL,
  reviewee_id INT UNSIGNED NOT NULL,
  rating      TINYINT UNSIGNED NOT NULL,
  comment     TEXT NULL,
  CONSTRAINT fk_reviews_rental   FOREIGN KEY (rental_id)   REFERENCES rentals(rental_id),
  CONSTRAINT fk_reviews_reviewer FOREIGN KEY (reviewer_id) REFERENCES users(user_id),
  CONSTRAINT fk_reviews_reviewee FOREIGN KEY (reviewee_id) REFERENCES users(user_id),
  CONSTRAINT ck_reviews_rating   CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT ck_reviews_people   CHECK (reviewer_id <> reviewee_id),
  CONSTRAINT uq_reviews_once     UNIQUE (rental_id, reviewer_id)
) ENGINE=InnoDB;

-- Wrong-password log used to slow down password guessing (rows are removed after a successful sign-in)
CREATE TABLE login_attempts (
  attempt_id   INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email        VARCHAR(150) NOT NULL,
  ip           VARCHAR(45)  NOT NULL,
  attempted_at DATETIME     NOT NULL,
  INDEX idx_attempts_email (email, attempted_at),
  INDEX idx_attempts_ip (ip, attempted_at)
) ENGINE=InnoDB;

-- One pending 6-digit email code per student (only a keyed hash of the code is stored)
CREATE TABLE email_verifications (
  user_id           INT UNSIGNED PRIMARY KEY,
  code_hash         CHAR(64)     NOT NULL,
  expires_at        DATETIME     NOT NULL,
  attempts          TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_sent_at      DATETIME     NOT NULL,
  window_started_at DATETIME     NOT NULL,
  sends_in_window   TINYINT UNSIGNED NOT NULL DEFAULT 1,
  CONSTRAINT fk_emailver_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- 2. TRIGGERS (business rules the diagram cannot show)
-- ---------------------------------------------------------------------
DELIMITER $$

-- A new rental request: validates the renter and the time slot, then
-- calculates rental_fee (per day or per hour) and copies the deposit.
CREATE TRIGGER trg_rentals_bi BEFORE INSERT ON rentals
FOR EACH ROW
BEGIN
  DECLARE v_owner INT UNSIGNED;
  DECLARE v_status VARCHAR(20);
  DECLARE v_hourly TINYINT;
  DECLARE v_day DECIMAL(10,2);
  DECLARE v_hour DECIMAL(10,2);
  DECLARE v_dep DECIMAL(10,2);
  DECLARE v_secs BIGINT;

  SELECT owner_id, status, allow_hourly, price_per_day, price_per_hour, deposit_amount
    INTO v_owner, v_status, v_hourly, v_day, v_hour, v_dep
    FROM items WHERE item_id = NEW.item_id;

  IF v_owner IS NULL OR v_status = 'removed' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'This item has been removed and cannot be rented.';
  END IF;
  IF NEW.renter_id = v_owner THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'You cannot rent your own item.';
  END IF;
  IF (SELECT verification_status FROM users WHERE user_id = NEW.renter_id) <> 'verified' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only verified students can request rentals.';
  END IF;
  IF (SELECT role FROM users WHERE user_id = NEW.renter_id) = 'admin' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Admin accounts cannot rent items.';
  END IF;

  IF NEW.billing_unit = 'hour' THEN
    IF v_hourly = 0 THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'This item can only be rented by the day.';
    END IF;
    IF MINUTE(NEW.start_at) <> 0 OR SECOND(NEW.start_at) <> 0
       OR MINUTE(NEW.end_at) <> 0 OR SECOND(NEW.end_at) <> 0 THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Hourly rentals must start and end exactly on the hour.';
    END IF;
  ELSE
    IF v_day <= 0 THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'This item can only be rented by the hour.';
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM rentals r
              WHERE r.item_id = NEW.item_id
                AND r.status IN ('approved','meetup_agreed','handed_over','returned','disputed')
                AND NEW.start_at < r.end_at AND NEW.end_at > r.start_at) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'That time slot overlaps another approved rental.';
  END IF;

  SET v_secs = TIMESTAMPDIFF(SECOND, NEW.start_at, NEW.end_at);
  IF NEW.billing_unit = 'hour' THEN
    SET NEW.rental_fee = CEIL(v_secs / 3600) * v_hour;
  ELSE
    SET NEW.rental_fee = CEIL(v_secs / 86400) * v_day;
  END IF;
  SET NEW.deposit_held = v_dep;
END$$

-- Status changes: final states are locked, and an approval cannot overlap another approved slot.
CREATE TRIGGER trg_rentals_bu BEFORE UPDATE ON rentals
FOR EACH ROW
BEGIN
  IF OLD.status IN ('closed','rejected','cancelled') AND NEW.status <> OLD.status THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'This rental is finished and its status cannot change.';
  END IF;
  IF NEW.status = 'approved' AND OLD.status <> 'approved' THEN
    IF EXISTS (SELECT 1 FROM rentals r
                WHERE r.item_id = NEW.item_id AND r.rental_id <> NEW.rental_id
                  AND r.status IN ('approved','meetup_agreed','handed_over','returned','disputed')
                  AND NEW.start_at < r.end_at AND NEW.end_at > r.start_at) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Cannot approve: the time slot overlaps another approved rental.';
    END IF;
  END IF;
END$$

-- Keeps items.status in sync for DAILY-only items. Hourly items stay 'available'
-- because availability for them depends on the time slot (checked by the overlap rules).
CREATE TRIGGER trg_rentals_au AFTER UPDATE ON rentals
FOR EACH ROW
BEGIN
  IF NEW.status <> OLD.status
     AND (SELECT allow_hourly FROM items WHERE item_id = NEW.item_id) = 0 THEN
    IF NEW.status = 'approved' THEN
      UPDATE items SET status = 'rented' WHERE item_id = NEW.item_id;
    ELSEIF NEW.status IN ('closed','rejected','cancelled') THEN
      UPDATE items SET status = 'available'
       WHERE item_id = NEW.item_id
         AND NOT EXISTS (SELECT 1 FROM rentals r
                          WHERE r.item_id = NEW.item_id AND r.rental_id <> NEW.rental_id
                            AND r.status IN ('approved','meetup_agreed','handed_over','returned','disputed'));
    END IF;
  END IF;
END$$

-- Meetups can only happen at active, admin-approved campus spots.
CREATE TRIGGER trg_meetups_bi BEFORE INSERT ON meetups
FOR EACH ROW
BEGIN
  IF (SELECT is_active FROM campus_locations WHERE location_id = NEW.location_id) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'That meetup spot is not an active campus location.';
  END IF;
END$$

-- A condition report must match its meetup (same rental, same stage).
CREATE TRIGGER trg_reports_bi BEFORE INSERT ON condition_reports
FOR EACH ROW
BEGIN
  IF NOT EXISTS (SELECT 1 FROM meetups
                  WHERE meetup_id = NEW.meetup_id AND rental_id = NEW.rental_id AND stage = NEW.stage) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Condition report must match its meetup (rental and stage).';
  END IF;
END$$

-- A claim or compensation can never exceed the item's replacement value.
CREATE TRIGGER trg_disputes_bi BEFORE INSERT ON disputes
FOR EACH ROW
BEGIN
  IF GREATEST(NEW.compensation_awarded, NEW.claimed_amount) > (SELECT i.replacement_value FROM rentals r JOIN items i ON i.item_id = r.item_id
                                  WHERE r.rental_id = NEW.rental_id) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Claims and compensation cannot exceed the item replacement value.';
  END IF;
END$$

CREATE TRIGGER trg_disputes_bu BEFORE UPDATE ON disputes
FOR EACH ROW
BEGIN
  IF GREATEST(NEW.compensation_awarded, NEW.claimed_amount) > (SELECT i.replacement_value FROM rentals r JOIN items i ON i.item_id = r.item_id
                                  WHERE r.rental_id = NEW.rental_id) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Claims and compensation cannot exceed the item replacement value.';
  END IF;
END$$

-- Reviews: only after the rental is closed, and only between its two students.
CREATE TRIGGER trg_reviews_bi BEFORE INSERT ON reviews
FOR EACH ROW
BEGIN
  DECLARE v_renter INT UNSIGNED;
  DECLARE v_owner INT UNSIGNED;
  DECLARE v_status VARCHAR(20);
  SELECT r.renter_id, i.owner_id, r.status INTO v_renter, v_owner, v_status
    FROM rentals r JOIN items i ON i.item_id = r.item_id WHERE r.rental_id = NEW.rental_id;
  IF v_status <> 'closed' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Reviews are allowed only after the rental is closed.';
  END IF;
  IF NOT (NEW.reviewer_id IN (v_renter, v_owner) AND NEW.reviewee_id IN (v_renter, v_owner)) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Reviewer and reviewee must be the renter and the owner of this rental.';
  END IF;
END$$

-- ---------------------------------------------------------------------
-- 3. STORED PROCEDURE: settle a returned rental in one transaction
-- ---------------------------------------------------------------------
CREATE PROCEDURE settle_rental(IN p_rental_id INT UNSIGNED)
BEGIN
  DECLARE v_status VARCHAR(20);
  DECLARE v_deposit DECIMAL(10,2);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;
  SELECT status INTO v_status FROM rentals WHERE rental_id = p_rental_id FOR UPDATE;
  IF v_status <> 'returned' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Only a returned rental can be settled.';
  END IF;

  UPDATE payments SET status = 'completed', paid_at = NOW()
   WHERE rental_id = p_rental_id AND type = 'fee';

  SELECT COALESCE(SUM(amount), 0) INTO v_deposit
    FROM payments WHERE rental_id = p_rental_id AND type = 'deposit';
  UPDATE payments SET status = 'refunded'
   WHERE rental_id = p_rental_id AND type = 'deposit';
  IF v_deposit > 0 THEN
    INSERT INTO payments (rental_id, type, amount, status, paid_at)
    VALUES (p_rental_id, 'refund', v_deposit, 'completed', NOW());
  END IF;

  UPDATE rentals SET status = 'closed' WHERE rental_id = p_rental_id;
  COMMIT;
END$$

-- ---------------------------------------------------------------------
-- 3b. STORED PROCEDURE: admin resolves a dispute in one transaction
--     The award always goes to the student who FILED the dispute.
--     * Owner filed (damage, loss, late...): the renter's deposit covers the
--       award first, unused deposit is refunded, any shortfall is owed by the renter.
--     * Renter filed (owner no-show, unfair claim...): the renter's deposit is
--       refunded in full and the award is owed by the owner.
--     * If the item was never handed over, the rental fee is refunded too.
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- 4. VIEWS (handy for the website)
-- ---------------------------------------------------------------------
CREATE VIEW v_items_catalog AS
SELECT i.item_id, i.title, c.name AS category, u.full_name AS owner_name, u.user_id AS owner_id,
       i.price_per_day, i.allow_hourly, i.price_per_hour, i.deposit_amount, i.replacement_value, i.photo_url, i.status,
       (SELECT ROUND(AVG(rv.rating), 1) FROM reviews rv WHERE rv.reviewee_id = u.user_id) AS owner_rating
  FROM items i
  JOIN categories c ON c.category_id = i.category_id
  JOIN users u ON u.user_id = i.owner_id
 WHERE i.status <> 'removed';

CREATE VIEW v_overdue_rentals AS
SELECT r.rental_id, i.title, r.renter_id, r.end_at,
       TIMESTAMPDIFF(HOUR, r.end_at, NOW()) AS hours_late
  FROM rentals r JOIN items i ON i.item_id = r.item_id
 WHERE r.status = 'handed_over' AND r.end_at < NOW();

-- ---------------------------------------------------------------------
-- 5. SAMPLE DATA
-- (password_hash values are placeholders: the backend must store real bcrypt hashes)
-- ---------------------------------------------------------------------
INSERT INTO users (full_name, school_email, password_hash, student_id_no, campus, verification_status, role, email_verified_at) VALUES
 ('Ivan Avelino',       'ivanavelino@pup.edu.ph',   '$2y$10$REPLACE_WITH_REAL_BCRYPT_HASH_FROM_BACKEND_00001', '2023-01234-MN-0', 'PUP Manila - Main',  'verified', 'student', NOW()),
 ('Ederlyn Caparas',      'ederlyncaparas@pup.edu.ph',  '$2y$10$REPLACE_WITH_REAL_BCRYPT_HASH_FROM_BACKEND_00002', '2022-05678-MN-0', 'PUP Manila - COC',   'verified', 'student', NOW()),
 ('Prof. Dela Cruz', 'adviser@pup.edu.ph',    '$2y$10$REPLACE_WITH_REAL_BCRYPT_HASH_FROM_BACKEND_00003', 'STAFF-001',      'PUP Manila - CEA',  'verified', 'admin',   NOW()),
 ('Miguel Garcia',       'miguelgarcia@pup.edu.ph',   '$2y$10$REPLACE_WITH_REAL_BCRYPT_HASH_FROM_BACKEND_00004', '2024-02222-MN-0', 'PUP Manila - ITECH', 'pending',  'student', NOW());

INSERT INTO social_handles (user_id, platform, handle, is_primary) VALUES
 (1, 'Messenger', 'm.me/ivanavelino', 1),
 (2, 'Messenger', 'm.me/ederlyncaparas', 1),
 (4, 'Instagram', '@nicebluecarnation', 1);

INSERT INTO categories (name) VALUES ('Calculators'), ('Lab Gowns'), ('Books'), ('Drafting/Engineering Tools'), ('General');

-- Calculators can be rented by the hour (exam use); the others are daily only.
INSERT INTO items (owner_id, category_id, title, description, condition_notes,
                   price_per_day, allow_hourly, price_per_hour, deposit_amount, replacement_value) VALUES
 (2, 1, 'Casio fx-991EX Calculator', 'Scientific calculator, 552 functions.', 'Slight scratch on the cover', 25, 1, 5, 200, 1100),
 (2, 1, 'Casio fx-570ES Plus', 'Reliable scientific calculator.', 'Like new', 20, 1, 4, 150, 900),
 (1, 1, 'Casio fx-991ES Plus', 'Allowed in most exams, solar powered.', 'Good, keys work well', 20, 1, 4, 150, 850),
 (1, 1, 'Casio fx-115ES Plus', 'Scientific calculator with 280 functions.', 'Like new', 22, 1, 4, 150, 950),
 (2, 2, 'White Lab Gown (Medium)', 'Cotton lab gown for labs.', 'Washed, no stains', 15, 0, NULL, 100, 450),
 (1, 2, 'Lab Gown (Large)', 'Full-length lab gown with PUP patch.', 'Minor fading on sleeves', 15, 0, NULL, 100, 450),
 (1, 2, 'Lab Gown (Small)', 'White lab gown, long sleeves.', 'Clean, one small button replaced', 15, 0, NULL, 100, 450),
 (2, 2, 'Safety Goggles', 'Clear lab goggles with elastic strap.', 'Good, lenses clear', 8, 0, NULL, 60, 250),
 (2, 3, 'Engineering Mechanics: Statics', 'Hibbeler 14th edition.', 'Good, soft cover edges worn', 12, 0, NULL, 150, 900),
 (2, 3, 'Calculus: Early Transcendentals', 'Stewart textbook.', 'Good', 10, 0, NULL, 150, 1200),
 (1, 3, 'Physics for Scientists and Engineers', 'Serway and Jewett, 10th edition.', 'Some highlighting in ch. 1-4', 12, 0, NULL, 150, 1100),
 (1, 3, 'Database System Concepts', 'Silberschatz, 7th edition.', 'Like new', 12, 0, NULL, 150, 1000),
 (2, 3, 'Fundamentals of Electric Circuits', 'Alexander and Sadiku.', 'Good, spine intact', 12, 0, NULL, 150, 1000),
 (2, 4, 'T-Square & Drafting Set', 'T-square, triangles, compass, French curve.', 'Complete set', 30, 0, NULL, 250, 1500),
 (1, 4, 'Architect Scale Ruler', 'Triangular scale ruler, 12 inch.', 'Good', 10, 0, NULL, 50, 200),
 (1, 4, 'Drawing Board A3', 'Light drawing board with clips.', 'Small scratch on the edge', 20, 0, NULL, 150, 700),
 (2, 4, 'Mechanical Pencil Set 0.5/0.7', 'Drafting pencils with spare leads.', 'Like new', 8, 0, NULL, 50, 300),
 (1, 5, 'Scientific Calculator Cover and Pouch', 'Hard case that fits most Casio models.', 'Good', 5, 0, NULL, 30, 150),
 (2, 5, 'Extension Cord (3 outlets)', 'For laptops during long study sessions.', 'Works fine', 8, 1, 2, 80, 350),
 (1, 5, 'Portable Laptop Stand', 'Foldable aluminum stand.', 'Like new', 12, 1, 3, 100, 500);

INSERT INTO campus_locations (campus, spot_name, is_active) VALUES
 ('PUP Manila', 'Main Library Lobby', 1),
 ('PUP Manila', 'CEA Guard House', 1),
 ('PUP Manila', 'Lagoon Entrance', 1),
 ('PUP Manila', 'Charlie del Rosario Bldg', 1),
 ('PUP Manila', 'Old Canteen (closed)', 0);

INSERT INTO terms_versions (version_no, content, effective_date) VALUES
 ('v1.0', 'Renters must return items at an approved campus spot in the agreed condition. A refundable deposit is held during the rental. If an item is damaged, lost, returned late or not collected, staff may award compensation from the deposit, capped at the item replacement value. Condition reports and confirmation photos are used as evidence.', '2026-08-01');

INSERT INTO terms_acceptances (user_id, terms_id, rental_id) VALUES (1, 1, NULL), (2, 1, NULL);

-- ---------------------------------------------------------------------
-- 6. The website's database account is created by db_user.sql (kept separate so no password lives in this file)
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- 7. NOTES
--  * Sample accounts: user 1 Ana and user 2 Ben (verified students), user 3 Prof. Dela Cruz
--    (admin), user 4 Carla (pending). Their password hashes are placeholders; the PHP setup
--    step writes real bcrypt hashes for the demo password.
--  * The PHP backend should cap a dispute claim at the item's replacement value BEFORE the
--    insert (the database also rejects anything higher).
-- ---------------------------------------------------------------------
