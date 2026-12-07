<?php
declare(strict_types=1);
/* =====================================================================
   rentals.php - the rental workflow

     GET  rentals.php?action=mine
     POST rentals.php?action=request   itemId, startAt, endAt, billingUnit ('day' or 'hour'), acceptTerms
     POST rentals.php?action=approve   rentalId        (owner)
     POST rentals.php?action=decline   rentalId        (owner)
     POST rentals.php?action=cancel    rentalId        (renter)
     POST rentals.php?action=pay       rentalId        (renter)  records fee + deposit as held
     POST rentals.php?action=settle    rentalId        (owner)   calls the settle_rental procedure
   ===================================================================== */
require __DIR__ . '/bootstrap.php';
require __DIR__ . '/rental_view.php';

$action = $_GET['action'] ?? '';

if ($action === 'mine') {
    require_method('GET');
    $user = require_login();
    if ($user['role'] === 'admin') {
        respond(['ok' => true, 'rentals' => []]);       // staff do not rent; they work from the disputes list
    }
    $rows = run_query(
        'SELECT r.rental_id, r.item_id, i.title AS item_title, i.owner_id, i.price_per_day, i.replacement_value,
                r.renter_id, renter.full_name AS renter_name, owner.full_name AS owner_name,
                r.start_at, r.end_at, r.billing_unit, r.rental_fee, r.deposit_held, r.status, r.returned_at
           FROM rentals r
           JOIN items i      ON i.item_id = r.item_id
           JOIN users renter ON renter.user_id = r.renter_id
           JOIN users owner  ON owner.user_id  = i.owner_id
          WHERE r.renter_id = ? OR i.owner_id = ?
          ORDER BY r.rental_id DESC',
        [$user['user_id'], $user['user_id']]
    )->fetchAll();
    respond(['ok' => true, 'rentals' => rentals_with_details($rows, $user)]);
}

// Everything below changes data
require_method('POST');

if ($action === 'request') {
    $user   = require_verified_student();
    $itemId = id_field('itemId', 'Item');
    $unit   = (string) (input()['billingUnit'] ?? 'day');
    if (!in_array($unit, ['day', 'hour'], true)) {
        fail('Billing unit must be day or hour.');
    }
    if (empty(input()['acceptTerms'])) {
        fail('You must accept the Terms of Service for this rental.');
    }

    $startAt = parse_datetime(input()['startAt'] ?? null, 'Start');
    $endAt   = parse_datetime(input()['endAt'] ?? null, 'End');
    if ($unit === 'day') {
        // The website asks for a start DATE and an end DATE that both count as rental days,
        // so the rental runs from the start of the first day to the end of the last day.
        $startAt = $startAt->setTime(0, 0);
        $endAt   = $endAt->setTime(0, 0)->modify('+1 day');
        if ($startAt < new DateTimeImmutable('today')) {
            fail('The start date cannot be in the past.');
        }
    } elseif ($startAt < new DateTimeImmutable('now')) {
        fail('The start time cannot be in the past.');
    }
    if ($endAt <= $startAt) {
        fail('The end must be after the start.');
    }

    if (!run_query("SELECT 1 FROM items WHERE item_id = ? AND status <> 'removed'", [$itemId])->fetch()) {
        fail('That item is not available.', 404);
    }

    $pdo = db();
    $pdo->beginTransaction();
    try {
        // The trigger checks: not your own item, verified renter, hourly rules, no overlap,
        // and it works out rental_fee and deposit_held from the item's prices.
        run_query('INSERT INTO rentals (item_id, renter_id, start_at, end_at, billing_unit) VALUES (?, ?, ?, ?, ?)',
                  [$itemId, $user['user_id'], $startAt->format('Y-m-d H:i:s'), $endAt->format('Y-m-d H:i:s'), $unit]);
        $rentalId = (int) $pdo->lastInsertId();
        // Rental-specific acceptance of the current Terms of Service
        run_query('INSERT INTO terms_acceptances (user_id, terms_id, rental_id) VALUES (?, ?, ?)',
                  [$user['user_id'], current_terms_id(), $rentalId]);
        $pdo->commit();
    } catch (Throwable $error) {
        $pdo->rollBack();
        throw $error;
    }
    $fee = run_query('SELECT rental_fee, deposit_held FROM rentals WHERE rental_id = ?', [$rentalId])->fetch();
    respond(['ok' => true, 'rental_id' => $rentalId, 'rental_fee' => (float) $fee['rental_fee'],
             'deposit_held' => (float) $fee['deposit_held']], 201);
}

// All remaining actions are about one existing rental
$user   = require_verified_student();
$rental = load_rental(id_field('rentalId', 'Rental'));

// Change the status only if it is still the status we checked a moment ago
function move_rental(int $rentalId, string $from, string $to): void
{
    $changed = run_query('UPDATE rentals SET status = ? WHERE rental_id = ? AND status = ?', [$to, $rentalId, $from]);
    if ($changed->rowCount() !== 1) {
        fail('This rental has already changed. Refresh the page.', 409);
    }
}

if ($action === 'approve' || $action === 'decline') {
    if ((int) $rental['owner_id'] !== (int) $user['user_id']) {
        fail('Only the item owner can do this.', 403);
    }
    // Approval makes the trigger re-check that the time slot is still free
    move_rental((int) $rental['rental_id'], 'requested', $action === 'approve' ? 'approved' : 'rejected');
    respond(['ok' => true]);
}

if ($action === 'cancel') {
    if ((int) $rental['renter_id'] !== (int) $user['user_id']) {
        fail('Only the renter can cancel a request.', 403);
    }
    move_rental((int) $rental['rental_id'], 'requested', 'cancelled');
    respond(['ok' => true]);
}

if ($action === 'pay') {
    if ((int) $rental['renter_id'] !== (int) $user['user_id']) {
        fail('Only the renter pays.', 403);
    }
    $pdo = db();
    $pdo->beginTransaction();
    $locked = load_rental((int) $rental['rental_id'], true);       // lock the row so a double click cannot pay twice
    $already = (int) run_query('SELECT COUNT(*) FROM payments WHERE rental_id = ?', [$locked['rental_id']])->fetchColumn();
    if ($locked['status'] !== 'meetup_agreed' || $already > 0) {
        $pdo->rollBack();
        fail('Payment is only possible once, after the meetup is agreed.', 409);
    }
    run_query("INSERT INTO payments (rental_id, type, amount, status, paid_at) VALUES (?, 'fee', ?, 'held', NOW())",
              [$locked['rental_id'], $locked['rental_fee']]);
    run_query("INSERT INTO payments (rental_id, type, amount, status, paid_at) VALUES (?, 'deposit', ?, 'held', NOW())",
              [$locked['rental_id'], $locked['deposit_held']]);
    $pdo->commit();
    respond(['ok' => true]);
}

if ($action === 'settle') {
    if ((int) $rental['owner_id'] !== (int) $user['user_id']) {
        fail('Only the item owner can settle.', 403);
    }
    // The procedure completes the fee, refunds the deposit and closes the rental in one transaction
    $statement = db()->prepare('CALL settle_rental(?)');
    $statement->execute([$rental['rental_id']]);
    $statement->closeCursor();
    respond(['ok' => true]);
}

fail('Unknown action.', 404);
