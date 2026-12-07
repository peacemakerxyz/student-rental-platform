<?php
declare(strict_types=1);
/* =====================================================================
   admin.php - staff tools

     GET  admin.php?action=users
     POST admin.php?action=set_verification   userId, status ('verified'|'pending'|'declined')
     POST admin.php?action=delete_user        userId  (declined students with no listings or rentals only)
     GET  admin.php?action=spots
     POST admin.php?action=toggle_spot        locationId
     GET  admin.php?action=terms_log
   ===================================================================== */
require __DIR__ . '/bootstrap.php';

$action = $_GET['action'] ?? '';
$admin  = require_admin();

// Databases imported before "Decline" existed only allow 'pending'/'verified'.
// Add 'declined' to the column once, so nobody has to re-import iskorent.sql.
function ensure_declined_status(): void
{
    $column = run_query("SHOW COLUMNS FROM users LIKE 'verification_status'")->fetch();
    if ($column && strpos((string) $column['Type'], "'declined'") === false) {
        try {
            db()->exec("ALTER TABLE users MODIFY COLUMN verification_status
                        ENUM('pending','verified','declined') NOT NULL DEFAULT 'pending'");
        } catch (PDOException $error) {
            // The website's database account (iskorent_app) is not allowed to change tables
            fail('Decline needs a one-time database update. In phpMyAdmin, run: ALTER TABLE users MODIFY COLUMN '
               . "verification_status ENUM('pending','verified','declined') NOT NULL DEFAULT 'pending';", 500);
        }
    }
}

if ($action === 'users') {
    require_method('GET');
    respond(['ok' => true, 'users' => run_query(
        "SELECT u.user_id, u.full_name, u.school_email, u.student_id_no, u.campus, u.verification_status, u.role,
                CONCAT(h.platform, ': ', h.handle) AS handle
           FROM users u LEFT JOIN social_handles h ON h.user_id = u.user_id AND h.is_primary = 1
          WHERE u.role = 'student' ORDER BY FIELD(u.verification_status, 'pending', 'declined', 'verified'), u.user_id"
    )->fetchAll()]);
}

if ($action === 'set_verification') {
    require_method('POST');
    $userId = id_field('userId', 'User');
    $status = (string) (input()['status'] ?? '');
    if (!in_array($status, ['verified', 'pending', 'declined'], true)) {
        fail('Status must be verified, pending or declined.');
    }
    if ($status === 'declined') {
        ensure_declined_status();
    }
    $changed = run_query("UPDATE users SET verification_status = ? WHERE user_id = ? AND role = 'student'", [$status, $userId]);
    // rowCount is 0 both for "no such student" and "already had that status"; tell them apart
    if ($changed->rowCount() === 0 && !run_query("SELECT 1 FROM users WHERE user_id = ? AND role = 'student'", [$userId])->fetch()) {
        fail('Student not found.', 404);
    }
    respond(['ok' => true]);
}

// Removing a declined account frees its email and student ID, so the real student can sign up.
// Only accounts that never listed or rented anything can be removed, so no records are lost.
if ($action === 'delete_user') {
    require_method('POST');
    $userId = id_field('userId', 'User');
    $target = run_query("SELECT user_id, school_email, verification_status, role FROM users WHERE user_id = ?", [$userId])->fetch();
    if (!$target || $target['role'] !== 'student') {
        fail('Student not found.', 404);
    }
    if ($target['verification_status'] !== 'declined') {
        fail('Only declined accounts can be removed. Decline it first.', 409);
    }
    $history = (int) run_query(
        'SELECT (SELECT COUNT(*) FROM items WHERE owner_id = ?) + (SELECT COUNT(*) FROM rentals WHERE renter_id = ?)
              + (SELECT COUNT(*) FROM reviews WHERE reviewer_id = ? OR reviewee_id = ?)
              + (SELECT COUNT(*) FROM disputes WHERE filed_by = ?)',
        [$userId, $userId, $userId, $userId, $userId])->fetchColumn();
    if ($history > 0) {
        fail('This student has listings or rentals on record, so the account is kept. It stays declined.', 409);
    }
    $pdo = db();
    $pdo->beginTransaction();
    run_query('DELETE FROM terms_acceptances WHERE user_id = ?', [$userId]);
    run_query('DELETE FROM social_handles WHERE user_id = ?', [$userId]);
    run_query('DELETE FROM users WHERE user_id = ?', [$userId]);
    $pdo->commit();
    respond(['ok' => true]);
}

if ($action === 'spots') {
    require_method('GET');
    respond(['ok' => true, 'spots' => run_query(
        'SELECT location_id, campus, spot_name, is_active FROM campus_locations ORDER BY spot_name')->fetchAll()]);
}

if ($action === 'toggle_spot') {
    require_method('POST');
    $locationId = id_field('locationId', 'Campus spot');
    $changed = run_query('UPDATE campus_locations SET is_active = 1 - is_active WHERE location_id = ?', [$locationId]);
    if ($changed->rowCount() !== 1) {
        fail('Campus spot not found.', 404);
    }
    respond(['ok' => true]);
}

if ($action === 'terms_log') {
    require_method('GET');
    respond(['ok' => true, 'log' => run_query(
        'SELECT a.acceptance_id, u.full_name, t.version_no, a.rental_id, a.accepted_at
           FROM terms_acceptances a
           JOIN users u ON u.user_id = a.user_id
           JOIN terms_versions t ON t.terms_id = a.terms_id
          ORDER BY a.accepted_at DESC, a.acceptance_id DESC')->fetchAll()]);
}

fail('Unknown action.', 404);
