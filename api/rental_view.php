<?php
declare(strict_types=1);
/* =====================================================================
   rental_view.php - builds the full picture of rentals for the website:
   meetups, payments, condition reports, dispute, reviews, the other
   student's chat handle, and which buttons the viewer may press.
   ===================================================================== */

// Every id in $ids belongs to one "?, ?, ?" list; returns the rows grouped by $groupKey
function rows_grouped_by_rental(string $sql, array $ids, string $groupKey = 'rental_id'): array
{
    if ($ids === []) {
        return [];
    }
    $marks   = implode(',', array_fill(0, count($ids), '?'));
    $grouped = [];
    foreach (run_query(str_replace('{IDS}', $marks, $sql), $ids)->fetchAll() as $row) {
        $grouped[$row[$groupKey]][] = $row;
    }
    return $grouped;
}

// Buttons the viewer may press right now (the same rules the website used to decide in JavaScript)
function allowed_actions(array $rental, array $viewer, array $meetups, array $payments, bool $alreadyReviewed, bool $hasDispute): array
{
    $isRenter = (int) $viewer['user_id'] === (int) $rental['renter_id'];
    $isOwner  = (int) $viewer['user_id'] === (int) $rental['owner_id'];
    $status   = $rental['status'];

    $handover = null;
    foreach ($meetups as $meetup) {
        if ($meetup['stage'] === 'handover') {
            $handover = $meetup;
        }
    }
    return [
        'approve'          => $isOwner && $status === 'requested',
        'decline'          => $isOwner && $status === 'requested',
        'cancel'           => ($isRenter && $status === 'requested') || (($isRenter || $isOwner) && $status === 'approved'),
        'propose_meetup'   => ($isRenter || $isOwner) && $status === 'approved' && $handover === null,
        'agree_meetup'     => ($isRenter || $isOwner) && $status === 'approved' && $handover !== null
                              && $handover['status'] === 'proposed' && (int) $handover['proposed_by'] !== (int) $viewer['user_id'],
        'pay'              => $isRenter && $status === 'meetup_agreed' && $payments === [],
        'log_handover'     => $isOwner && $status === 'meetup_agreed' && $payments !== [],
        'confirm_received' => $isRenter && $status === 'handed_over' && empty($rental['received_confirmed_at']),
        'log_return'       => $isOwner && $status === 'handed_over' && !empty($rental['received_confirmed_at']),
        'settle'           => $isOwner && $status === 'returned',
        'dispute'          => ($isRenter || $isOwner) && !$hasDispute
                              && in_array($status, ['approved', 'meetup_agreed', 'handed_over', 'returned'], true),
        'review'           => ($isRenter || $isOwner) && $status === 'closed' && !$alreadyReviewed,
    ];
}

// $rows come from a query that returns the columns used below (see rentals.php)
function rentals_with_details(array $rows, array $viewer): array
{
    $ids = array_map('intval', array_column($rows, 'rental_id'));

    $meetups = rows_grouped_by_rental(
        'SELECT m.rental_id, m.meetup_id, m.stage, m.scheduled_at, m.status, m.location_id, l.spot_name,
                m.confirmation_photo_url, m.photo_uploaded_by, m.proposed_by, m.confirmed_at
           FROM meetups m JOIN campus_locations l ON l.location_id = m.location_id
          WHERE m.rental_id IN ({IDS}) ORDER BY m.meetup_id', $ids);
    $payments = rows_grouped_by_rental(
        'SELECT rental_id, payment_id, type, amount, status, paid_at FROM payments
          WHERE rental_id IN ({IDS}) ORDER BY payment_id', $ids);
    $reports = rows_grouped_by_rental(
        'SELECT c.rental_id, c.report_id, c.stage, c.condition_rating, c.notes, c.photo_url,
                c.recorded_by, u.full_name AS recorded_by_name, c.recorded_at
           FROM condition_reports c JOIN users u ON u.user_id = c.recorded_by
          WHERE c.rental_id IN ({IDS}) ORDER BY c.report_id', $ids);
    $disputes = rows_grouped_by_rental(
        'SELECT rental_id, dispute_id, filed_by, reason, details, claimed_amount, status,
                compensation_awarded, resolution_notes
           FROM disputes WHERE rental_id IN ({IDS})', $ids);
    $reviews = rows_grouped_by_rental(
        'SELECT v.rental_id, v.review_id, v.reviewer_id, u.full_name AS reviewer_name, v.rating, v.comment
           FROM reviews v JOIN users u ON u.user_id = v.reviewer_id
          WHERE v.rental_id IN ({IDS}) ORDER BY v.review_id', $ids);

    // Chat handles: only the OTHER student's handle, and only once the owner has approved
    $otherIds = [];
    foreach ($rows as $row) {
        $otherIds[] = (int) $viewer['user_id'] === (int) $row['renter_id'] ? (int) $row['owner_id'] : (int) $row['renter_id'];
    }
    $handles = [];
    if ($otherIds !== []) {
        $unique = array_values(array_unique($otherIds));
        $marks  = implode(',', array_fill(0, count($unique), '?'));
        foreach (run_query("SELECT user_id, CONCAT(platform, ': ', handle) AS handle
                              FROM social_handles WHERE is_primary = 1 AND user_id IN ($marks)", $unique)->fetchAll() as $row) {
            $handles[(int) $row['user_id']] = $row['handle'];
        }
    }

    $result = [];
    foreach ($rows as $row) {
        $rentalId   = (int) $row['rental_id'];
        $isRenter   = (int) $viewer['user_id'] === (int) $row['renter_id'];
        $otherId    = $isRenter ? (int) $row['owner_id'] : (int) $row['renter_id'];
        $unlocked   = !in_array($row['status'], ['requested', 'rejected', 'cancelled'], true);
        $myMeetups  = $meetups[$rentalId]  ?? [];
        $myPayments = $payments[$rentalId] ?? [];
        $myReviews  = $reviews[$rentalId]  ?? [];
        $dispute    = ($disputes[$rentalId] ?? [null])[0];

        $alreadyReviewed = false;
        foreach ($myReviews as $review) {
            if ((int) $review['reviewer_id'] === (int) $viewer['user_id']) {
                $alreadyReviewed = true;
            }
        }

        foreach (['rental_fee', 'deposit_held', 'price_per_day', 'replacement_value'] as $moneyColumn) {
            if (isset($row[$moneyColumn])) {
                $row[$moneyColumn] = (float) $row[$moneyColumn];
            }
        }
        foreach ($myPayments as &$payment) {
            $payment['amount'] = (float) $payment['amount'];
        }
        unset($payment);
        if ($dispute) {
            $dispute['claimed_amount']        = (float) $dispute['claimed_amount'];
            $dispute['compensation_awarded']  = (float) $dispute['compensation_awarded'];
        }

        $row['my_role']       = $isRenter ? 'renter' : 'owner';
        $row['other_handle']  = ($unlocked && isset($handles[$otherId])) ? $handles[$otherId] : null;
        $row['meetups']       = $myMeetups;
        $row['payments']      = $myPayments;
        $row['reports']       = $reports[$rentalId] ?? [];
        $row['dispute']       = $dispute;
        $row['reviews']       = $myReviews;
        $row['can']           = allowed_actions($row, $viewer, $myMeetups, $myPayments, $alreadyReviewed, $dispute !== null);
        $result[] = $row;
    }
    return $result;
}
