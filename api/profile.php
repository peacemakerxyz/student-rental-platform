<?php
declare(strict_types=1);
/* =====================================================================
   profile.php - user avatar, student social handle & admin spot creation

     POST profile.php?action=update_avatar   (upload/replace profile picture)
     POST profile.php?action=remove_avatar   (remove current profile picture)
     POST profile.php?action=update_handle   (student updates primary chat handle)
     POST profile.php?action=add_spot        (admin adds a new approved campus spot)
   ===================================================================== */
require __DIR__ . '/bootstrap.php';

$action = $_GET['action'] ?? '';
require_method('POST');

if ($action === 'update_avatar') {
    $user = require_verified_student();       // only verified students may upload files
    $uid  = (int) $user['user_id'];

    if (empty($_FILES['avatar']) || $_FILES['avatar']['error'] !== UPLOAD_ERR_OK) {
        fail('Please choose a valid image file.');
    }

    $file = $_FILES['avatar'];
    if ($file['size'] > 5 * 1024 * 1024) {
        fail('Profile picture must be 5 MB or smaller.');
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime  = $finfo->file($file['tmp_name']);
    $allowed = [
        'image/jpeg' => 'jpg',
        'image/png'  => 'png',
        'image/webp' => 'webp',
        'image/gif'  => 'gif',
    ];
    if (!isset($allowed[$mime])) {
        fail('Only JPG, PNG, WEBP, or GIF images are allowed.');
    }

    // Store in /uploads/avatars/ (one level above /api/)
    $uploadDir = dirname(__DIR__) . '/uploads/avatars';
    if (!is_dir($uploadDir) && !mkdir($uploadDir, 0755, true)) {
        fail('Could not create upload directory on server.', 500);
    }

    $filename = 'avatar_' . $uid . '_' . bin2hex(random_bytes(8)) . '.' . $allowed[$mime];
    $destPath = $uploadDir . '/' . $filename;
    if (!move_uploaded_file($file['tmp_name'], $destPath)) {
        fail('Failed to save uploaded profile picture.', 500);
    }

    // Clean up previous avatar file if it was stored locally
    if (!empty($user['avatar_url']) && str_starts_with($user['avatar_url'], 'uploads/avatars/')) {
        $oldPath = dirname(__DIR__) . '/' . $user['avatar_url'];
        if (is_file($oldPath)) {
            @unlink($oldPath);
        }
    }

    $relativeUrl = 'uploads/avatars/' . $filename;
    run_query('UPDATE users SET avatar_url = ? WHERE user_id = ?', [$relativeUrl, $uid]);

    respond(['ok' => true, 'avatar_url' => $relativeUrl]);
}

if ($action === 'remove_avatar') {
    $user = require_login();
    $uid  = (int) $user['user_id'];

    if (!empty($user['avatar_url']) && str_starts_with($user['avatar_url'], 'uploads/avatars/')) {
        $oldPath = dirname(__DIR__) . '/' . $user['avatar_url'];
        if (is_file($oldPath)) {
            @unlink($oldPath);
        }
    }

    run_query('UPDATE users SET avatar_url = NULL WHERE user_id = ?', [$uid]);
    respond(['ok' => true]);
}

if ($action === 'update_handle') {
    if (empty($_SESSION['user_id'])) {
        fail('Please sign in first.', 401);
    }
    $uid      = (int) $_SESSION['user_id'];
    $platform = trim((string) (input()['platform'] ?? 'Messenger'));
    $handle   = trim((string) (input()['handle'] ?? ''));

    if (!in_array($platform, ['Messenger', 'Instagram', 'Telegram'], true)) {
        fail('Choose Messenger, Instagram, or Telegram.');
    }
    if ($handle === '' || mb_strlen($handle) > 120) {
        fail('Enter a valid handle (up to 120 characters).');
    }

    $existing = run_query(
        'SELECT handle_id FROM social_handles WHERE user_id = ? ORDER BY is_primary DESC, handle_id ASC LIMIT 1',
        [$uid]
    )->fetch();

    if ($existing) {
        run_query(
            'UPDATE social_handles SET platform = ?, handle = ?, is_primary = 1 WHERE handle_id = ?',
            [$platform, $handle, $existing['handle_id']]
        );
    } else {
        run_query(
            'INSERT INTO social_handles (user_id, platform, handle, is_primary) VALUES (?, ?, ?, 1)',
            [$uid, $platform, $handle]
        );
    }

    respond(['ok' => true]);
}

if ($action === 'add_spot') {
    require_admin();

    $spotName = trim((string) (input()['spotName'] ?? ''));
    $campus   = trim((string) (input()['campus'] ?? ''));
    if ($spotName === '' || mb_strlen($spotName) > 100) {
        fail('Enter a spot name (up to 100 characters).');
    }
    if (!in_array($campus, CAMPUSES, true)) {
        fail('Choose a valid PUP campus.');
    }

    $dup = run_query(
        'SELECT location_id FROM campus_locations WHERE LOWER(spot_name) = LOWER(?) AND LOWER(campus) = LOWER(?)',
        [$spotName, $campus]
    )->fetch();
    if ($dup) {
        fail('That meetup spot already exists.');
    }

    run_query(
        'INSERT INTO campus_locations (campus, spot_name, is_active) VALUES (?, ?, 1)',
        [$campus, $spotName]
    );

    respond(['ok' => true, 'location_id' => (int) db()->lastInsertId()], 201);
}

fail('Unknown action.', 404);
