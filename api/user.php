<?php
declare(strict_types=1);
/* =====================================================================
   user.php - view another student's profile

     GET user.php?id=<user_id>

   Signed-in users only. Shows public info (name, picture, campus,
   verification, rating, reviews received, active listings).
   Email and student ID are included for admins only.
   Chat handles are NOT included here: they unlock per rental.
   ===================================================================== */
require __DIR__ . '/bootstrap.php';

require_method('GET');
$viewer = require_login();
if ($viewer['role'] === 'student' && $viewer['verification_status'] !== 'verified') {
    fail('Profiles are visible once an admin has verified your account.', 403);
}

$id = (int) ($_GET['id'] ?? 0);
if ($id < 1) {
    fail('Choose a profile to view.');
}

$profile = run_query(
    'SELECT user_id, full_name, school_email, student_id_no, campus, avatar_url,
            verification_status, role, created_at
       FROM users WHERE user_id = ?',
    [$id]
)->fetch();
if (!$profile) {
    fail('Profile not found.', 404);
}

$isAdminProfile = $profile['role'] === 'admin';
$result = [
    'ok'         => true,
    'user_id'    => (int) $profile['user_id'],
    'full_name'  => $profile['full_name'],
    'campus'     => $profile['campus'],
    'avatar_url' => $profile['avatar_url'],
    'status'     => $profile['verification_status'],
    'role'       => $profile['role'],
    'joined'     => $profile['created_at'],
    'rating'     => null,
    'review_count' => 0,
    'closed_as_owner'  => 0,
    'closed_as_renter' => 0,
    'listings'   => [],
    'reviews'    => [],
];

// Contact details are for staff only
if ($viewer['role'] === 'admin') {
    $result['email']      = $profile['school_email'];
    $result['student_id'] = $profile['student_id_no'];
}

if (!$isAdminProfile) {
    $summary = run_query(
        'SELECT ROUND(AVG(rating), 1) AS avg_rating, COUNT(*) AS total FROM reviews WHERE reviewee_id = ?',
        [$id]
    )->fetch();
    $result['rating']       = $summary['avg_rating'] === null ? null : (float) $summary['avg_rating'];
    $result['review_count'] = (int) $summary['total'];

    $result['closed_as_owner'] = (int) run_query(
        "SELECT COUNT(*) FROM rentals r JOIN items i ON i.item_id = r.item_id
          WHERE i.owner_id = ? AND r.status = 'closed'",
        [$id]
    )->fetchColumn();
    $result['closed_as_renter'] = (int) run_query(
        "SELECT COUNT(*) FROM rentals WHERE renter_id = ? AND status = 'closed'",
        [$id]
    )->fetchColumn();

    $listings = run_query(
        "SELECT item_id, title, price_per_day, allow_hourly, price_per_hour, photo_url, status
           FROM items WHERE owner_id = ? AND status <> 'removed' ORDER BY item_id DESC LIMIT 20",
        [$id]
    )->fetchAll();
    foreach ($listings as &$listing) {
        $listing['item_id']        = (int) $listing['item_id'];
        $listing['price_per_day']  = (float) $listing['price_per_day'];
        $listing['allow_hourly']   = (bool) $listing['allow_hourly'];
        $listing['price_per_hour'] = $listing['price_per_hour'] === null ? null : (float) $listing['price_per_hour'];
    }
    unset($listing);
    $result['listings'] = $listings;

    $reviews = run_query(
        'SELECT v.reviewer_id, u.full_name AS reviewer_name, u.avatar_url AS reviewer_avatar,
                v.rating, v.comment, i.title AS item_title
           FROM reviews v
           JOIN users   u ON u.user_id   = v.reviewer_id
           JOIN rentals r ON r.rental_id = v.rental_id
           JOIN items   i ON i.item_id   = r.item_id
          WHERE v.reviewee_id = ?
          ORDER BY v.review_id DESC LIMIT 20',
        [$id]
    )->fetchAll();
    foreach ($reviews as &$review) {
        $review['reviewer_id'] = (int) $review['reviewer_id'];
        $review['rating']      = (int) $review['rating'];
    }
    unset($review);
    $result['reviews'] = $reviews;
}

respond($result);
