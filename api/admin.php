<?php
declare(strict_types=1);
/* =====================================================================
   admin.php - staff tools

     GET  admin.php?action=users
     POST admin.php?action=set_verification   userId, status ('verified'|'pending')
     GET  admin.php?action=spots
     POST admin.php?action=toggle_spot        locationId
     GET  admin.php?action=terms_log
   ===================================================================== */
require __DIR__ . '/bootstrap.php';

$action = $_GET['action'] ?? '';
$admin  = require_admin();

if ($action === 'users') {
    require_method('GET');
    respond(['ok' => true, 'users' => run_query(
        "SELECT u.user_id, u.full_name, u.school_email, u.student_id_no, u.campus, u.verification_status, u.role,
                CONCAT(h.platform, ': ', h.handle) AS handle
           FROM users u LEFT JOIN social_handles h ON h.user_id = u.user_id AND h.is_primary = 1
          WHERE u.role = 'student' ORDER BY u.verification_status = 'verified', u.user_id"
    )->fetchAll()]);
}

if ($action === 'set_verification') {
    require_method('POST');
    $userId = id_field('userId', 'User');
    $status = (string) (input()['status'] ?? '');
    if (!in_array($status, ['verified', 'pending'], true)) {
        fail('Status must be verified or pending.');
    }
    $changed = run_query("UPDATE users SET verification_status = ? WHERE user_id = ? AND role = 'student'", [$status, $userId]);
    // rowCount is 0 both for "no such student" and "already had that status"; tell them apart
    if ($changed->rowCount() === 0 && !run_query("SELECT 1 FROM users WHERE user_id = ? AND role = 'student'", [$userId])->fetch()) {
        fail('Student not found.', 404);
    }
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
