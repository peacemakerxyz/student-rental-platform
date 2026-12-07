<?php
declare(strict_types=1);
/* =====================================================================
   disputes.php - filing and resolving disputes

     POST disputes.php?action=file      rentalId, reason, details, claim          (renter or owner)
     GET  disputes.php?action=list                                                (staff)
     POST disputes.php?action=resolve   disputeId, award, notes                   (staff)
   ===================================================================== */
require __DIR__ . '/bootstrap.php';
require __DIR__ . '/rental_view.php';

$action = $_GET['action'] ?? '';

// The website shows labels such as "Late Return"; the database stores damage / loss / late / no_show
function dispute_reason_from_label(string $label): string
{
    $map = ['damage' => 'damage', 'loss' => 'loss', 'late return' => 'late', 'late' => 'late',
            'no-show' => 'no_show', 'no show' => 'no_show', 'no_show' => 'no_show'];
    $key = strtolower(trim($label));
    if (!isset($map[$key])) {
        fail('Choose Damage, Loss, Late Return or No-Show.');
    }
    return $map[$key];
}

if ($action === 'list') {
    require_method('GET');
    require_admin();
    $rows = run_query(
        'SELECT d.dispute_id, d.rental_id, d.filed_by, filer.full_name AS filed_by_name, d.reason, d.details,
                d.claimed_amount, d.status, d.compensation_awarded, d.resolution_notes,
                i.title AS item_title, i.replacement_value, r.deposit_held,
                renter.full_name AS renter_name, owner.full_name AS owner_name, r.end_at, r.returned_at,
                (d.filed_by = r.renter_id) AS filed_by_renter
           FROM disputes d
           JOIN rentals r    ON r.rental_id = d.rental_id
           JOIN items i      ON i.item_id = r.item_id
           JOIN users filer  ON filer.user_id = d.filed_by
           JOIN users renter ON renter.user_id = r.renter_id
           JOIN users owner  ON owner.user_id = i.owner_id
          ORDER BY (d.status = \'resolved\'), d.dispute_id DESC'
    )->fetchAll();

    // Evidence for each dispute: the handover and return condition reports with their photos
    $reports = rows_grouped_by_rental(
        'SELECT c.rental_id, c.stage, c.condition_rating, c.notes, c.photo_url, c.recorded_at
           FROM condition_reports c WHERE c.rental_id IN ({IDS}) ORDER BY c.report_id',
        array_map('intval', array_column($rows, 'rental_id')));
    foreach ($rows as &$row) {
        foreach (['claimed_amount', 'compensation_awarded', 'replacement_value', 'deposit_held'] as $column) {
            $row[$column] = (float) $row[$column];
        }
        $row['reports'] = $reports[$row['rental_id']] ?? [];
    }
    respond(['ok' => true, 'disputes' => $rows]);
}

require_method('POST');

if ($action === 'file') {
    $user   = require_student();          // a revoked student can still report a problem with their rental
    $rental = load_rental(id_field('rentalId', 'Rental'));
    require_participant($rental, $user);

    $reason  = dispute_reason_from_label(text_field('reason', 'Reason', 20));
    $details = text_field('details', 'What happened', 2000);
    $claim   = money_field('claim', 'Compensation claimed');

    $cap        = (float) $rental['replacement_value'];
    $claimWasCapped = $claim > $cap;                       // a claim can never be more than the replacement value
    $claim      = min($claim, $cap);

    $pdo = db();
    $pdo->beginTransaction();
    $locked = load_rental((int) $rental['rental_id'], true);
    $alreadyFiled = (int) run_query('SELECT COUNT(*) FROM disputes WHERE rental_id = ?', [$locked['rental_id']])->fetchColumn();
    if (!in_array($locked['status'], ['approved', 'meetup_agreed', 'handed_over', 'returned'], true) || $alreadyFiled > 0) {
        $pdo->rollBack();
        fail('A dispute cannot be filed for this rental (wrong stage, or one is already filed).', 409);
    }
    run_query('INSERT INTO disputes (rental_id, filed_by, reason, details, claimed_amount) VALUES (?, ?, ?, ?, ?)',
              [$locked['rental_id'], $user['user_id'], $reason, $details, $claim]);
    run_query("UPDATE rentals SET status = 'disputed' WHERE rental_id = ?", [$locked['rental_id']]);
    $pdo->commit();
    respond(['ok' => true, 'claim_capped' => $claimWasCapped, 'claimed_amount' => $claim,
             'replacement_value' => $cap], 201);
}

if ($action === 'resolve') {
    require_admin();
    $disputeId = id_field('disputeId', 'Dispute');
    $award     = money_field('award', 'Award');
    $notes     = text_field('notes', 'Resolution notes', 2000);

    $dispute = run_query('SELECT d.dispute_id, i.replacement_value
                            FROM disputes d JOIN rentals r ON r.rental_id = d.rental_id
                            JOIN items i ON i.item_id = r.item_id WHERE d.dispute_id = ?', [$disputeId])->fetch();
    if (!$dispute) {
        fail('Dispute not found.', 404);
    }
    $cap          = (float) $dispute['replacement_value'];
    $awardCapped  = $award > $cap;
    $award        = min($award, $cap);

    // The procedure records the decision, uses the deposit first, refunds what is left,
    // and closes the rental, all in one transaction.
    $statement = db()->prepare('CALL resolve_dispute(?, ?, ?)');
    $statement->execute([$disputeId, $award, $notes]);
    $statement->closeCursor();
    respond(['ok' => true, 'award' => $award, 'award_capped' => $awardCapped, 'replacement_value' => $cap]);
}

fail('Unknown action.', 404);
