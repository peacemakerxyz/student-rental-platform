<?php
declare(strict_types=1);
/* =====================================================================
   reviews.php - one rating and comment per student, after the rental is closed

     POST reviews.php   rentalId, rating (1-5), comment
   ===================================================================== */
require __DIR__ . '/bootstrap.php';

require_method('POST');
$user   = require_verified_student();
$rental = load_rental(id_field('rentalId', 'Rental'));
require_participant($rental, $user);

$rating  = (int) (input()['rating'] ?? 0);
if ($rating < 1 || $rating > 5) {
    fail('Choose a rating from 1 to 5 stars.');
}
$comment = text_field('comment', 'Comment', 2000);

// You review the OTHER student in the rental
$revieweeId = (int) $user['user_id'] === (int) $rental['renter_id'] ? (int) $rental['owner_id'] : (int) $rental['renter_id'];

try {
    // The trigger allows reviews only on closed rentals; the unique key allows one review per student
    run_query('INSERT INTO reviews (rental_id, reviewer_id, reviewee_id, rating, comment) VALUES (?, ?, ?, ?, ?)',
              [$rental['rental_id'], $user['user_id'], $revieweeId, $rating, $comment]);
} catch (PDOException $error) {
    if (($error->errorInfo[1] ?? 0) === 1062) {
        fail('You already reviewed this rental.', 409);
    }
    throw $error;
}
respond(['ok' => true], 201);
