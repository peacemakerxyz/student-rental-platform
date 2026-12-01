<?php
declare(strict_types=1);
/* =====================================================================
   catalog.php - what guests can browse, and listing new items

     GET  catalog.php?action=meta                       categories, active campus spots, current terms
     GET  catalog.php?action=items&search=&category=&availability=
     POST catalog.php?action=create_item                (verified students only)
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
    $sql    = 'SELECT v.*, i.description, i.condition_notes
                 FROM v_items_catalog v JOIN items i ON i.item_id = v.item_id
                WHERE 1 = 1';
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
    foreach ($items as &$item) {
        $item['price_per_day']     = (float) $item['price_per_day'];
        $item['price_per_hour']    = $item['price_per_hour'] === null ? null : (float) $item['price_per_hour'];
        $item['deposit_amount']    = (float) $item['deposit_amount'];
        $item['replacement_value'] = (float) $item['replacement_value'];
        $item['allow_hourly']      = (bool) $item['allow_hourly'];
        $item['owner_rating']      = $item['owner_rating'] === null ? null : (float) $item['owner_rating'];
    }
    respond(['ok' => true, 'items' => $items]);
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
    $allowHourly = !empty(input()['allowHourly']);
    $pricePerHour = money_field('pricePerHour', 'Price per hour', $allowHourly);

    if ($pricePerDay <= 0) {
        fail('Price per day must be more than 0.');
    }
    if ($replacement < $deposit) {
        fail('Replacement value must be at least the deposit.');
    }
    if ($allowHourly && ($pricePerHour === null || $pricePerHour <= 0)) {
        fail('Hourly items need a price per hour.');
    }

    $category = run_query('SELECT category_id FROM categories WHERE name = ?', [text_field('category', 'Category', 60)])->fetch();
    if (!$category) {
        fail('Choose one of the listed categories.');
    }

    run_query(
        'INSERT INTO items (owner_id, category_id, title, description, condition_notes,
                            price_per_day, allow_hourly, price_per_hour, deposit_amount, replacement_value)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [$user['user_id'], $category['category_id'], $title, $description, $condition,
         $pricePerDay, $allowHourly ? 1 : 0, $allowHourly ? $pricePerHour : null, $deposit, $replacement]
    );
    respond(['ok' => true, 'item_id' => (int) db()->lastInsertId()], 201);
}

fail('Unknown action.', 404);
