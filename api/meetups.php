<?php
declare(strict_types=1);
/* =====================================================================
   meetups.php - campus meetups, handover and return logs

     POST meetups.php?action=propose   rentalId, locationId, scheduledAt       (handover meetup)
     POST meetups.php?action=agree     rentalId                                (the other student)
     POST meetups.php?action=log       rentalId, stage ('handover'|'return'), condition, notes,
                                       photo (file), and for a return also locationId + scheduledAt
                                       (send as multipart/form-data because of the photo)
   ===================================================================== */
require __DIR__ . '/bootstrap.php';

require_method('POST');
$action = $_GET['action'] ?? '';
$user   = require_verified_student();
$rental = load_rental(id_field('rentalId', 'Rental'));
require_participant($rental, $user);

// Save the confirmation photo with a random name. The file type is checked by reading the
// file itself, not by trusting the name the browser sent.
function save_confirmation_photo(): string
{
    $file = $_FILES['photo'] ?? null;
    if (!$file || $file['error'] !== UPLOAD_ERR_OK) {
        fail('Attach a confirmation photo.');
    }
    if ($file['size'] > MAX_PHOTO_BYTES) {
        fail('The photo must be 5 MB or smaller.');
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
        fail('The photo could not be saved.', 500);
    }
    return 'uploads/' . $fileName;
}

if ($action === 'propose') {
    $locationId  = id_field('locationId', 'Campus spot');
    $scheduledAt = parse_datetime(input()['scheduledAt'] ?? null, 'Date and time');
    if ($rental['status'] !== 'approved') {
        fail('A meetup can be proposed only after the owner approves the request.', 409);
    }
    try {
        // The trigger rejects spots that are not active; the unique key allows one handover per rental
        run_query("INSERT INTO meetups (rental_id, location_id, stage, scheduled_at, status, proposed_by)
                   VALUES (?, ?, 'handover', ?, 'proposed', ?)",
                  [$rental['rental_id'], $locationId, $scheduledAt->format('Y-m-d H:i:s'), $user['user_id']]);
    } catch (PDOException $error) {
        $code = $error->errorInfo[1] ?? 0;
        if ($code === 1062) {
            fail('A handover meetup was already proposed for this rental.', 409);
        }
        if ($code === 1452) {
            fail('That campus spot does not exist.', 404);
        }
        throw $error;
    }
    respond(['ok' => true], 201);
}

if ($action === 'agree') {
    $pdo = db();
    $pdo->beginTransaction();
    $locked = load_rental((int) $rental['rental_id'], true);
    $meetup = run_query("SELECT meetup_id, proposed_by, status FROM meetups
                          WHERE rental_id = ? AND stage = 'handover' FOR UPDATE", [$locked['rental_id']])->fetch();
    if ($locked['status'] !== 'approved' || !$meetup || $meetup['status'] !== 'proposed') {
        $pdo->rollBack();
        fail('There is no proposed meetup to agree to.', 409);
    }
    if ((int) $meetup['proposed_by'] === (int) $user['user_id']) {
        $pdo->rollBack();
        fail('The other student has to agree to your proposal.', 403);
    }
    run_query("UPDATE meetups SET status = 'agreed' WHERE meetup_id = ?", [$meetup['meetup_id']]);
    run_query("UPDATE rentals SET status = 'meetup_agreed' WHERE rental_id = ?", [$locked['rental_id']]);
    $pdo->commit();
    respond(['ok' => true]);
}

if ($action === 'log') {
    $stage = (string) (input()['stage'] ?? '');
    if (!in_array($stage, ['handover', 'return'], true)) {
        fail('Stage must be handover or return.');
    }
    $rating = strtolower(text_field('condition', 'Item condition', 20));
    if (!in_array($rating, ['excellent', 'good', 'fair', 'damaged'], true)) {
        fail('Condition must be Excellent, Good, Fair or Damaged.');
    }
    $notes = trim((string) (input()['notes'] ?? ''));
    if (text_length($notes) > 2000) {
        fail('Notes are too long.');
    }

    $pdo = db();
    $pdo->beginTransaction();
    $locked = load_rental((int) $rental['rental_id'], true);
    $photoPath = null;

    try {
        if ($stage === 'handover') {
            $hasPayments = (int) run_query('SELECT COUNT(*) FROM payments WHERE rental_id = ?', [$locked['rental_id']])->fetchColumn() > 0;
            $meetup = run_query("SELECT meetup_id, status FROM meetups WHERE rental_id = ? AND stage = 'handover' FOR UPDATE",
                                [$locked['rental_id']])->fetch();
            if ($locked['status'] !== 'meetup_agreed' || !$hasPayments || !$meetup || $meetup['status'] !== 'agreed') {
                fail('The handover can be logged after the meetup is agreed and the renter has paid.', 409);
            }
            $photoPath = save_confirmation_photo();
            run_query("UPDATE meetups SET status = 'done', confirmation_photo_url = ?, photo_uploaded_by = ?, confirmed_at = NOW()
                        WHERE meetup_id = ?", [$photoPath, $user['user_id'], $meetup['meetup_id']]);
            $meetupId  = (int) $meetup['meetup_id'];
            $newStatus = 'handed_over';
            $returnedAt = null;
        } else {
            if ($locked['status'] !== 'handed_over') {
                fail('A return can be logged only while the item is with the renter.', 409);
            }
            $locationId  = id_field('locationId', 'Campus spot');
            $returnTime  = parse_datetime(input()['scheduledAt'] ?? null, 'Return date and time');
            if ($returnTime > new DateTimeImmutable('+5 minutes')) {
                fail('The return time cannot be in the future.');
            }
            $photoPath = save_confirmation_photo();
            // The trigger rejects inactive campus spots
            run_query("INSERT INTO meetups (rental_id, location_id, stage, scheduled_at, status,
                                            confirmation_photo_url, photo_uploaded_by, proposed_by, confirmed_at)
                       VALUES (?, ?, 'return', ?, 'done', ?, ?, ?, NOW())",
                      [$locked['rental_id'], $locationId, $returnTime->format('Y-m-d H:i:s'), $photoPath,
                       $user['user_id'], $user['user_id']]);
            $meetupId   = (int) $pdo->lastInsertId();
            $newStatus  = 'returned';
            $returnedAt = $returnTime->format('Y-m-d H:i:s');
        }

        // The condition report is the evidence if a dispute is filed later
        run_query('INSERT INTO condition_reports (rental_id, meetup_id, stage, condition_rating, notes, photo_url, recorded_by)
                   VALUES (?, ?, ?, ?, ?, ?, ?)',
                  [$locked['rental_id'], $meetupId, $stage, $rating, $notes === '' ? null : $notes, $photoPath, $user['user_id']]);
        run_query('UPDATE rentals SET status = ?, returned_at = COALESCE(?, returned_at) WHERE rental_id = ?',
                  [$newStatus, $returnedAt, $locked['rental_id']]);
        $pdo->commit();
    } catch (Throwable $error) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        if ($photoPath !== null) {
            @unlink(dirname(__DIR__) . '/' . $photoPath);     // do not keep a photo whose log failed
        }
        throw $error;
    }
    respond(['ok' => true, 'photo_url' => $photoPath], 201);
}

fail('Unknown action.', 404);
