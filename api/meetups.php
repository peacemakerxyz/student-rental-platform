<?php
declare(strict_types=1);
/* =====================================================================
   meetups.php - proposing, counter-proposing, agreeing, and logging meetups

     POST meetups.php?action=propose   (propose or counter-propose handover spot & time)
     POST meetups.php?action=agree     (agree to the other student's proposed spot & time)
     POST meetups.php?action=log       (upload confirmation photo + condition report)
   ===================================================================== */
require __DIR__ . '/bootstrap.php';

$action = $_GET['action'] ?? '';
require_method('POST');
$user = require_verified_student();
$uid  = (int) $user['user_id'];

function load_rental_party(int $rentalId, int $uid): array
{
    if ($rentalId <= 0) {
        fail('Invalid rental.');
    }
    $rental = run_query(
        'SELECT r.*, i.owner_id, i.title
           FROM rentals r
           JOIN items i ON i.item_id = r.item_id
          WHERE r.rental_id = ?',
        [$rentalId]
    )->fetch();
    if (!$rental) {
        fail('Rental not found.', 404);
    }
    $isOwner  = ((int) $rental['owner_id'] === $uid);
    $isRenter = ((int) $rental['renter_id'] === $uid);
    if (!$isOwner && !$isRenter) {
        fail('You are not part of this rental.', 403);
    }
    $rental['is_owner']  = $isOwner;
    $rental['is_renter'] = $isRenter;
    return $rental;
}

if ($action === 'propose') {
    $data        = input();
    $rentalId    = (int) ($data['rentalId'] ?? 0);
    $locationId  = (int) ($data['locationId'] ?? 0);
    $scheduledAt = trim((string) ($data['scheduledAt'] ?? ''));

    $rental = load_rental_party($rentalId, $uid);
    if ($rental['status'] !== 'approved') {
        fail('Handover spot can only be proposed or counter-proposed while the rental is approved.');
    }
    if ($locationId <= 0 || $scheduledAt === '') {
        fail('Choose an approved campus spot and a date/time.');
    }
    $spot = run_query('SELECT location_id FROM campus_locations WHERE location_id = ? AND is_active = 1', [$locationId])->fetch();
    if (!$spot) {
        fail('Choose an active campus location.');
    }

    $scheduledDt = parse_datetime($scheduledAt, 'Scheduled time');
    if ($scheduledDt < new DateTimeImmutable('now')) {
        fail('Scheduled time cannot be in the past.');
    }
    $dt = $scheduledDt->format('Y-m-d H:i:s');

    $existing = run_query(
        "SELECT meetup_id, status, proposed_by FROM meetups WHERE rental_id = ? AND stage = 'handover'",
        [$rentalId]
    )->fetch();

    if ($existing) {
        if ($existing['status'] !== 'proposed') {
            fail('This handover meetup has already been agreed.');
        }
        if ((int) $existing['proposed_by'] === $uid) {
            fail('Waiting for the other student to agree or counter-propose.');
        }
        // Counter-proposal: update the existing proposed handover row and flip proposed_by
        run_query(
            "UPDATE meetups
                SET location_id = ?, scheduled_at = ?, proposed_by = ?, status = 'proposed'
              WHERE meetup_id = ?",
            [$locationId, $dt, $uid, $existing['meetup_id']]
        );
    } else {
        run_query(
            "INSERT INTO meetups (rental_id, location_id, stage, scheduled_at, status, proposed_by)
             VALUES (?, ?, 'handover', ?, 'proposed', ?)",
            [$rentalId, $locationId, $dt, $uid]
        );
    }

    respond(['ok' => true]);
}

if ($action === 'agree') {
    $rentalId = (int) (input()['rentalId'] ?? 0);
    $rental   = load_rental_party($rentalId, $uid);
    if ($rental['status'] !== 'approved') {
        fail('This rental is not awaiting meetup agreement.');
    }

    $meetup = run_query(
        "SELECT meetup_id, status, proposed_by FROM meetups WHERE rental_id = ? AND stage = 'handover'",
        [$rentalId]
    )->fetch();

    if (!$meetup || $meetup['status'] !== 'proposed') {
        fail('No proposed handover meetup to agree to.');
    }
    if ((int) $meetup['proposed_by'] === $uid) {
        fail('The other student must agree to your proposal.');
    }

    run_query(
        "UPDATE meetups SET status = 'agreed', confirmed_at = NOW() WHERE meetup_id = ?",
        [$meetup['meetup_id']]
    );
    run_query(
        "UPDATE rentals SET status = 'meetup_agreed' WHERE rental_id = ?",
        [$rentalId]
    );

    respond(['ok' => true]);
}

function save_meetup_photo(): string
{
    $file = $_FILES['photo'] ?? null;
    if (!$file || $file['error'] !== UPLOAD_ERR_OK) {
        fail('Attach a confirmation photo.');
    }
    if ($file['size'] > MAX_PHOTO_BYTES) {
        fail('The confirmation photo must be 5 MB or smaller.');
    }
    $allowedTypes = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'];
    $mimeType = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
    if (!isset($allowedTypes[$mimeType])) {
        fail('The photo must be a JPG, PNG, WEBP or GIF image.');
    }
    $folder = dirname(__DIR__) . '/uploads';
    if (!is_dir($folder)) {
        mkdir($folder, 0755, true);
    }
    $fileName = bin2hex(random_bytes(16)) . '.' . $allowedTypes[$mimeType];
    if (!move_uploaded_file($file['tmp_name'], $folder . '/' . $fileName)) {
        fail('The confirmation photo could not be saved.', 500);
    }
    return 'uploads/' . $fileName;
}

if ($action === 'log') {
    $rentalId  = (int) ($_POST['rentalId'] ?? 0);
    $stage     = trim((string) ($_POST['stage'] ?? ''));
    $condition = strtolower(trim((string) ($_POST['condition'] ?? '')));
    $notes     = trim((string) ($_POST['notes'] ?? ''));

    $rental = load_rental_party($rentalId, $uid);
    if (!in_array($stage, ['handover', 'return'], true)) {
        fail('Invalid meetup stage.');
    }
    if (!in_array($condition, ['excellent', 'good', 'fair', 'damaged'], true)) {
        fail('Choose a valid item condition.');
    }

    $photoPath = save_meetup_photo();

    try {
        if ($stage === 'handover') {
            if ($rental['status'] !== 'meetup_agreed') {
                fail('Handover can only be logged after the meetup is agreed.');
            }
            $paid = run_query(
                "SELECT COUNT(*) AS cnt FROM payments WHERE rental_id = ? AND status IN ('held','completed')",
                [$rentalId]
            )->fetch();
            if ((int) ($paid['cnt'] ?? 0) === 0) {
                fail('The renter must pay the fee and deposit before logging handover.');
            }

            $meetup = run_query(
                "SELECT meetup_id FROM meetups WHERE rental_id = ? AND stage = 'handover'",
                [$rentalId]
            )->fetch();
            if (!$meetup) {
                fail('Handover meetup record not found.');
            }

            run_query(
                "UPDATE meetups
                    SET status = 'done', confirmation_photo_url = ?, photo_uploaded_by = ?, confirmed_at = COALESCE(confirmed_at, NOW())
                  WHERE meetup_id = ?",
                [$photoPath, $uid, $meetup['meetup_id']]
            );
            run_query(
                "INSERT INTO condition_reports (rental_id, meetup_id, stage, condition_rating, notes, photo_url, recorded_by)
                 VALUES (?, ?, 'handover', ?, ?, ?, ?)",
                [$rentalId, $meetup['meetup_id'], $condition, $notes !== '' ? $notes : null, $photoPath, $uid]
            );
            run_query(
                "UPDATE rentals SET status = 'handed_over' WHERE rental_id = ?",
                [$rentalId]
            );
        } else {
            // Return stage: owner inspects and logs the return
            if (!$rental['is_owner']) {
                fail('Only the item owner can inspect and log the return.', 403);
            }
            if ($rental['status'] !== 'handed_over') {
                fail('Return can only be logged while the item is handed over.');
            }

            $locationId  = (int) ($_POST['locationId'] ?? 0);
            $scheduledAt = trim((string) ($_POST['scheduledAt'] ?? ''));
            if ($locationId <= 0 || $scheduledAt === '') {
                fail('Choose an approved campus spot and return date/time.');
            }
            $spot = run_query('SELECT location_id FROM campus_locations WHERE location_id = ? AND is_active = 1', [$locationId])->fetch();
            if (!$spot) {
                fail('Choose an active campus location.');
            }

            $scheduledDt = parse_datetime($scheduledAt, 'Return date/time');
            $dt = $scheduledDt->format('Y-m-d H:i:s');

            run_query(
                "INSERT INTO meetups (rental_id, location_id, stage, scheduled_at, status, confirmation_photo_url, photo_uploaded_by, proposed_by, confirmed_at)
                 VALUES (?, ?, 'return', ?, 'done', ?, ?, ?, NOW())",
                [$rentalId, $locationId, $dt, $photoPath, $uid, $uid]
            );
            $returnMeetupId = (int) db()->lastInsertId();

            run_query(
                "INSERT INTO condition_reports (rental_id, meetup_id, stage, condition_rating, notes, photo_url, recorded_by)
                 VALUES (?, ?, 'return', ?, ?, ?, ?)",
                [$rentalId, $returnMeetupId, $condition, $notes !== '' ? $notes : null, $photoPath, $uid]
            );
            run_query(
                "UPDATE rentals SET status = 'returned', returned_at = NOW() WHERE rental_id = ?",
                [$rentalId]
            );
        }
    } catch (Throwable $error) {
        @unlink(dirname(__DIR__) . '/' . $photoPath);
        throw $error;
    }

    respond(['ok' => true]);
}

fail('Unknown action.', 404);
