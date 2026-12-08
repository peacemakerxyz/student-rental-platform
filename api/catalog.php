<?php
declare(strict_types=1);
/* =====================================================================
   catalog.php - what guests can browse, and listing new items

     GET  catalog.php?action=meta                       categories, active campus spots, current terms
     GET  catalog.php?action=items&search=&category=&availability=
     POST catalog.php?action=create_item                (verified students only)
     POST catalog.php?action=remove_item                (item owner only; cancels pending requests if any)
   ===================================================================== */
require __DIR__ . '/bootstrap.php';

$action = $_GET['action'] ?? '';

if ($action === 'meta') {
    require_method('GET');
    respond([
        'ok'         => true,
        'categories' => run_query('SELECT category_id, name FROM categories ORDER BY name')->fetchAll(),
        'campuses'   => CAMPUSES,
        'spots'      => run_query('SELECT location_id, campus, spot_name FROM campus_locations WHERE is_active = 1 ORDER BY spot_name')->fetchAll(),
        'terms'      => run_query('SELECT terms_id, version_no, content, effective_date FROM terms_versions
                                    ORDER BY effective_date DESC, terms_id DESC LIMIT 1')->fetch(),
    ]);
}

if ($action === 'items') {
    require_method('GET');
    require_login();        // the catalog is for signed-in PUP students only; visitors see nothing
    // owner_campus is shown on each card as the item's location
    $sql    = 'SELECT v.*, i.description, i.condition_notes, u.campus AS owner_campus, u.avatar_url AS owner_avatar
                 FROM v_items_catalog v
                 JOIN items i ON i.item_id = v.item_id
                 JOIN users u ON u.user_id = v.owner_id
                WHERE u.verification_status = \'verified\'';
    $values = [];

    $search = trim((string) ($_GET['search'] ?? ''));
    if ($search !== '') {
        // Escape % and _ so they are searched literally instead of acting as wildcards
        $pattern = '%' . addcslashes($search, '%_\\') . '%';
        $sql    .= ' AND (v.title LIKE ? OR i.description LIKE ?)';
        array_push($values, $pattern, $pattern);
    }
    $category = trim((string) ($_GET['category'] ?? ''));
    if ($category !== '') {
        $sql     .= ' AND v.category = ?';
        $values[] = $category;
    }
    $availability = strtolower(trim((string) ($_GET['availability'] ?? '')));
    if (in_array($availability, ['available', 'rented'], true)) {
        $sql     .= ' AND v.status = ?';
        $values[] = $availability;
    }

    $items = run_query($sql . ' ORDER BY v.item_id', $values)->fetchAll();
    // Use PHP's clock (Asia/Manila), the same clock that wrote start_at/end_at
    $now = date('Y-m-d H:i:s');
    // Every upcoming booking that blocks new requests (same statuses as the overlap trigger)
    $slotsStmt = db()->prepare(
        "SELECT start_at, end_at, billing_unit
           FROM rentals
          WHERE item_id = ?
            AND status IN ('approved','meetup_agreed','handed_over','returned','disputed')
            AND end_at >= ?
          ORDER BY start_at ASC
          LIMIT 100"
    );
    // Is the item out right now? Either a renter has it (handed over, even if overdue),
    // or today falls inside an approved booking that is about to be handed over.
    $outStmt = db()->prepare(
        "SELECT end_at, billing_unit
           FROM rentals
          WHERE item_id = ?
            AND (status = 'handed_over'
                 OR (status IN ('approved','meetup_agreed') AND start_at <= ? AND end_at > ?))
          ORDER BY end_at DESC
          LIMIT 1"
    );
    foreach ($items as &$item) {
        $item['price_per_day']     = (float) $item['price_per_day'];
        $item['price_per_hour']    = $item['price_per_hour'] === null ? null : (float) $item['price_per_hour'];
        $item['deposit_amount']    = (float) $item['deposit_amount'];
        $item['replacement_value'] = (float) $item['replacement_value'];
        $item['allow_hourly']      = (bool) $item['allow_hourly'];
        $item['owner_rating']      = $item['owner_rating'] === null ? null : (float) $item['owner_rating'];

        $itemId = (int) $item['item_id'];
        $slotsStmt->execute([$itemId, $now]);
        $item['booked_slots'] = $slotsStmt->fetchAll();

        $outStmt->execute([$itemId, $now, $now]);
        $out = $outStmt->fetch();
        $item['out_now']     = (bool) $out;
        $item['out_until']   = $out ? $out['end_at'] : null;
        $item['out_unit']    = $out ? $out['billing_unit'] : null;
        $item['out_overdue'] = $out ? $out['end_at'] < $now : false;

        // Next booking that has not started yet
        $item['next_booked'] = null;
        foreach ($item['booked_slots'] as $slot) {
            if ($slot['start_at'] > $now) {
                $item['next_booked'] = $slot;
                break;
            }
        }
    }
    unset($item);
    respond(['ok' => true, 'items' => $items]);
}

function save_optional_item_photo(): ?string
{
    $file = $_FILES['photo'] ?? null;
    if (!$file || $file['error'] === UPLOAD_ERR_NO_FILE) {
        return null;
    }
    if ($file['error'] !== UPLOAD_ERR_OK) {
        fail('Could not upload the item photo.');
    }
    if ($file['size'] > MAX_PHOTO_BYTES) {
        fail('The item photo must be 5 MB or smaller.');
    }
    $allowedTypes = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'];
    $mimeType = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
    if (!isset($allowedTypes[$mimeType])) {
        fail('The item photo must be a JPG, PNG, WEBP or GIF image.');
    }
    $folder = dirname(__DIR__) . '/uploads';
    if (!is_dir($folder)) {
        mkdir($folder, 0755, true);
    }
    $fileName = bin2hex(random_bytes(16)) . '.' . $allowedTypes[$mimeType];
    if (!move_uploaded_file($file['tmp_name'], $folder . '/' . $fileName)) {
        fail('The item photo could not be saved.', 500);
    }
    return 'uploads/' . $fileName;
}

if ($action === 'create_item') {
    require_method('POST');
    $user = require_verified_student();

    $title       = text_field('title', 'Title', 120);
    $description = text_field('description', 'Description', 2000);
    $condition   = text_field('conditionNotes', 'Condition notes', 255);
    $pricePerDay = money_field('pricePerDay', 'Price per day');
    $deposit     = money_field('depositAmount', 'Deposit');
    $replacement = money_field('replacementValue', 'Replacement value');
    $rawHourly   = input()['allowHourly'] ?? false;
    $allowHourly = ($rawHourly === true || $rawHourly === 1 || $rawHourly === '1' || $rawHourly === 'true');
    $pricePerHour = money_field('pricePerHour', 'Price per hour', $allowHourly);

    if (!$allowHourly && $pricePerDay <= 0) {
        fail('Price per day must be more than 0.');
    }
    if ($replacement < $deposit) {
        fail('Replacement value must be at least the deposit.');
    }
    if ($allowHourly && ($pricePerHour === null || $pricePerHour <= 0)) {
        fail('Hourly items need a price per hour.');
    }

    $rawCat = trim((string) (input()['category'] ?? ''));
    $catName = $rawCat !== '' ? $rawCat : 'General';
    $category = run_query('SELECT category_id FROM categories WHERE name = ?', [$catName])->fetch();
    if (!$category) {
        run_query('INSERT IGNORE INTO categories (name) VALUES (?)', ['General']);
        $category = run_query('SELECT category_id FROM categories WHERE name = ?', ['General'])->fetch();
    }

    $rawTags = trim((string) (input()['tags'] ?? ''));
    if ($rawTags !== '') {
        if (mb_strlen($rawTags) > 120) {
            fail('Tags must be 120 characters or fewer.');
        }
        $description = rtrim($description) . "\nTags: " . $rawTags;
    }

    $photoPath = save_optional_item_photo();
    try {
        run_query(
            'INSERT INTO items (owner_id, category_id, title, description, condition_notes,
                                price_per_day, allow_hourly, price_per_hour, deposit_amount, replacement_value, photo_url)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$user['user_id'], $category['category_id'], $title, $description, $condition,
             $pricePerDay, $allowHourly ? 1 : 0, $allowHourly ? $pricePerHour : null, $deposit, $replacement, $photoPath]
        );
    } catch (Throwable $error) {
        if ($photoPath !== null) {
            @unlink(dirname(__DIR__) . '/' . $photoPath);
        }
        throw $error;
    }
    respond(['ok' => true, 'item_id' => (int) db()->lastInsertId()], 201);
}


if ($action === 'update_item') {
    require_method('POST');
    $user   = require_verified_student();
    $itemId = (int) (input()['itemId'] ?? 0);
    if ($itemId <= 0) {
        fail('Invalid item.');
    }

    $existing = run_query(
        'SELECT item_id, owner_id, status, photo_url, price_per_day, allow_hourly, price_per_hour,
                deposit_amount, replacement_value FROM items WHERE item_id = ?',
        [$itemId]
    )->fetch();

    if (!$existing || (int) $existing['owner_id'] !== (int) $user['user_id']) {
        fail('You can only edit your own listings.', 403);
    }
    if ($existing['status'] === 'removed') {
        fail('Removed listings cannot be edited.');
    }

    $activeRental = run_query(
        "SELECT rental_id FROM rentals
          WHERE item_id = ?
            AND status IN ('approved','meetup_agreed','handed_over','returned','disputed')
          LIMIT 1",
        [$itemId]
    )->fetch();

    $title       = text_field('title', 'Title', 120);
    $description = text_field('description', 'Description', 2000);
    $condition   = text_field('conditionNotes', 'Condition notes', 255);
    $pricePerDay = money_field('pricePerDay', 'Price per day');
    $deposit     = money_field('depositAmount', 'Deposit');
    $replacement = money_field('replacementValue', 'Replacement value');
    $rawHourly   = input()['allowHourly'] ?? false;
    $allowHourly = ($rawHourly === true || $rawHourly === 1 || $rawHourly === '1' || $rawHourly === 'true');
    $pricePerHour = money_field('pricePerHour', 'Price per hour', $allowHourly);

    if (!$allowHourly && $pricePerDay <= 0) {
        fail('Price per day must be more than 0.');
    }
    if ($replacement < $deposit) {
        fail('Replacement value must be at least the deposit.');
    }
    if ($allowHourly && ($pricePerHour === null || $pricePerHour <= 0)) {
        fail('Hourly items need a price per hour.');
    }
    // With bookings on the calendar, the title, description, tags and photo can still be fixed,
    // but the money terms the renters agreed to (and the dispute cap) must stay the same.
    if ($activeRental) {
        $moneyChanged = (float) $existing['price_per_day'] !== $pricePerDay
            || (bool) $existing['allow_hourly'] !== $allowHourly
            || ($allowHourly && (float) $existing['price_per_hour'] !== $pricePerHour)
            || (float) $existing['deposit_amount'] !== $deposit
            || (float) $existing['replacement_value'] !== $replacement;
        if ($moneyChanged) {
            fail('This item has approved bookings, so its prices, deposit and replacement value cannot change until they finish. You can still edit the title, description, condition, tags and photo.', 409);
        }
    }

    $rawTags = trim((string) (input()['tags'] ?? ''));
    if ($rawTags !== '') {
        if (mb_strlen($rawTags) > 120) {
            fail('Tags must be 120 characters or fewer.');
        }
        $description = rtrim($description) . "\nTags: " . $rawTags;
    }

    $newPhoto = save_optional_item_photo();
    $photoToSave = $newPhoto !== null ? $newPhoto : $existing['photo_url'];

    try {
        run_query(
            'UPDATE items
                SET title = ?, description = ?, condition_notes = ?,
                    price_per_day = ?, allow_hourly = ?, price_per_hour = ?,
                    deposit_amount = ?, replacement_value = ?, photo_url = ?
              WHERE item_id = ?',
            [$title, $description, $condition,
             $pricePerDay, $allowHourly ? 1 : 0, $allowHourly ? $pricePerHour : null,
             $deposit, $replacement, $photoToSave, $itemId]
        );
        if ($newPhoto !== null && !empty($existing['photo_url'])) {
            @unlink(dirname(__DIR__) . '/' . $existing['photo_url']);
        }
    } catch (Throwable $error) {
        if ($newPhoto !== null) {
            @unlink(dirname(__DIR__) . '/' . $newPhoto);
        }
        throw $error;
    }

    respond(['ok' => true]);
}

if ($action === 'remove_item') {
    require_method('POST');
    $user   = require_verified_student();
    $itemId = (int) (input()['itemId'] ?? 0);
    if ($itemId <= 0) {
        fail('Invalid item.');
    }

    $item = run_query(
        'SELECT item_id, owner_id, status, photo_url FROM items WHERE item_id = ?',
        [$itemId]
    )->fetch();

    if (!$item || (int) $item['owner_id'] !== (int) $user['user_id']) {
        fail('You can only remove your own listings.', 403);
    }
    if ($item['status'] === 'removed') {
        fail('This listing was already removed.');
    }

    // Block removal if there is an active or disputed rental on this item
    $activeRental = run_query(
        "SELECT rental_id FROM rentals
          WHERE item_id = ?
            AND status IN ('approved','meetup_agreed','handed_over','returned','disputed')
          LIMIT 1",
        [$itemId]
    )->fetch();

    if ($activeRental) {
        fail('You cannot remove a listing while it has an active or disputed rental.');
    }

    // Cancel any unapproved pending requests for this item and mark it removed
    run_query(
        "UPDATE rentals SET status = 'cancelled' WHERE item_id = ? AND status = 'requested'",
        [$itemId]
    );
    run_query(
        "UPDATE items SET status = 'removed' WHERE item_id = ?",
        [$itemId]
    );

    if (!empty($item['photo_url'])) {
        @unlink(dirname(__DIR__) . '/' . $item['photo_url']);
    }

    respond(['ok' => true]);
}

fail('Unknown action.', 404);
