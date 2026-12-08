<?php
declare(strict_types=1);
/* =====================================================================
   meetups.php - proposing, counter-proposing, agreeing, and logging meetups

     POST meetups.php?action=propose   (propose or counter-propose handover spot & time)
     POST meetups.php?action=agree     (agree to the other student's proposed spot & time)
     POST meetups.php?action=log       (upload confirmation photo + condition report; the OWNER logs the handover and the return)
     POST meetups.php?action=confirm_received   (the RENTER confirms the item was received)
   ===================================================================== */
require __DIR__ . '/bootstrap.php';

$action = $_GET['action'] ?? '';
require_method('POST');
// Participants can finish a rental even if an admin later revoked one of them
$user = require_student();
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
    // The handover has to happen before the rental is over
    if ($scheduledDt >= new DateTimeImmutable((string) $rental['end_at'])) {
        fail('The handover must be scheduled before the rental ends.');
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

    $pdo = db();
    $pdo->beginTransaction();
    run_query(
        "UPDATE meetups SET status = 'agreed', confirmed_at = NOW() WHERE meetup_id = ? AND status = 'proposed'",
        [$meetup['meetup_id']]
    );
    $moved = run_query(
        "UPDATE rentals SET status = 'meetup_agreed' WHERE rental_id = ? AND status = 'approved'",
        [$rentalId]
    );
    if ($moved->rowCount() !== 1) {
        $pdo->rollBack();
        fail('This rental has already changed. Refresh the page.', 409);
    }
    $pdo->commit();

    respond(['ok' => true]);
}

if ($action === 'confirm_received') {
    $rental = load_rental_party((int) (input()['rentalId'] ?? 0), $uid);
    if (!$rental['is_renter']) {
        fail('Only the renter can confirm receiving the item.', 403);
    }
    if ($rental['status'] !== 'handed_over') {
        fail('There is no handover waiting for your confirmation.', 409);
    }
    $done = run_query('UPDATE rentals SET received_confirmed_at = NOW() WHERE rental_id = ? AND status = \'handed_over\' AND received_confirmed_at IS NULL',
                      [$rental['rental_id']]);
    if ($done->rowCount() !== 1) {
        fail('You already confirmed receiving this item.', 409);
    }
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

    // Every check runs BEFORE the photo is saved, so a refused log leaves no stray file
    $handoverMeetupId = 0;
    $returnSpotId = 0;
    $returnAt = '';
    if ($stage === 'handover') {
        if (!$rental['is_owner']) {
            fail('Only the item owner logs the handover. The renter then confirms receiving the item.', 403);
        }
        if ($rental['status'] !== 'meetup_agreed') {
            fail('Handover can only be logged after the meetup is agreed.');
        }
        $paid = (int) run_query(
            "SELECT COUNT(*) FROM payments WHERE rental_id = ? AND status IN ('held','completed')", [$rentalId]
        )->fetchColumn();
        if ($paid === 0) {
            fail('The renter must pay the fee and deposit before logging handover.');
        }
        $handoverMeetupId = (int) run_query(
            "SELECT meetup_id FROM meetups WHERE rental_id = ? AND stage = 'handover'", [$rentalId]
        )->fetchColumn();
        if (!$handoverMeetupId) {
            fail('Handover meetup record not found.');
        }
    } else {
        if (!$rental['is_owner']) {
            fail('Only the item owner can inspect and log the return.', 403);
        }
        if ($rental['status'] !== 'handed_over') {
            fail('Return can only be logged while the item is handed over.');
        }
        if ($rental['received_confirmed_at'] === null) {
            fail('The renter has not confirmed receiving the item yet. If there is a problem, file a dispute.', 409);
        }
        $returnSpotId = (int) ($_POST['locationId'] ?? 0);
        $scheduledAt  = trim((string) ($_POST['scheduledAt'] ?? ''));
        if ($returnSpotId <= 0 || $scheduledAt === '') {
            fail('Choose an approved campus spot and return date/time.');
        }
        if (!run_query('SELECT 1 FROM campus_locations WHERE location_id = ? AND is_active = 1', [$returnSpotId])->fetch()) {
            fail('Choose an active campus location.');
        }
        $returnDt = parse_datetime($scheduledAt, 'Return date/time');
        // The return is logged when it happens: not in the future, and not before the handover
        if ($returnDt > new DateTimeImmutable('+1 hour')) {
            fail('The return time cannot be in the future. Log the return when you get the item back.');
        }
        $handedAt = run_query(
            "SELECT recorded_at FROM condition_reports WHERE rental_id = ? AND stage = 'handover'", [$rentalId]
        )->fetchColumn();
        if ($handedAt && $returnDt < (new DateTimeImmutable((string) $handedAt))->setTime(0, 0)) {
            fail('The return time cannot be before the handover.');
        }
        $returnAt = $returnDt->format('Y-m-d H:i:s');
    }

    $photoPath = save_meetup_photo();
    $pdo = db();
    $pdo->beginTransaction();
    try {
        if ($stage === 'handover') {
            // Only move on if the rental is still where we checked it, so a double click cannot log twice
            $moved = run_query("UPDATE rentals SET status = 'handed_over' WHERE rental_id = ? AND status = 'meetup_agreed'", [$rentalId]);
            if ($moved->rowCount() !== 1) {
                throw new RuntimeException('already-changed');
            }
            run_query(
                "UPDATE meetups
                    SET status = 'done', confirmation_photo_url = ?, photo_uploaded_by = ?, confirmed_at = COALESCE(confirmed_at, NOW())
                  WHERE meetup_id = ?",
                [$photoPath, $uid, $handoverMeetupId]
            );
            run_query(
                "INSERT INTO condition_reports (rental_id, meetup_id, stage, condition_rating, notes, photo_url, recorded_by)
                 VALUES (?, ?, 'handover', ?, ?, ?, ?)",
                [$rentalId, $handoverMeetupId, $condition, $notes !== '' ? $notes : null, $photoPath, $uid]
            );
        } else {
            $moved = run_query("UPDATE rentals SET status = 'returned', returned_at = NOW() WHERE rental_id = ? AND status = 'handed_over'", [$rentalId]);
            if ($moved->rowCount() !== 1) {
                throw new RuntimeException('already-changed');
            }
            run_query(
                "INSERT INTO meetups (rental_id, location_id, stage, scheduled_at, status, confirmation_photo_url, photo_uploaded_by, proposed_by, confirmed_at)
                 VALUES (?, ?, 'return', ?, 'done', ?, ?, ?, NOW())",
                [$rentalId, $returnSpotId, $returnAt, $photoPath, $uid, $uid]
            );
            $returnMeetupId = (int) $pdo->lastInsertId();
            run_query(
                "INSERT INTO condition_reports (rental_id, meetup_id, stage, condition_rating, notes, photo_url, recorded_by)
                 VALUES (?, ?, 'return', ?, ?, ?, ?)",
                [$rentalId, $returnMeetupId, $condition, $notes !== '' ? $notes : null, $photoPath, $uid]
            );
        }
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        @unlink(dirname(__DIR__) . '/' . $photoPath);
        if ($error instanceof RuntimeException && $error->getMessage() === 'already-changed') {
            fail('This rental has already changed. Refresh the page.', 409);
        }
        throw $error;
    }

    respond(['ok' => true]);
}

fail('Unknown action.', 404);
