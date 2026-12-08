<?php
declare(strict_types=1);

$probe = null;
foreach ($argv as $argument) {
    if (str_starts_with($argument, '--probe=')) {
        $probe = substr($argument, strlen('--probe='));
        break;
    }
}

if ($probe !== null) {
    $_SERVER['CONTENT_TYPE'] = 'application/x-www-form-urlencoded';
    $_POST = [];
    require __DIR__ . '/../api/bootstrap.php';

    if ($probe === 'invalid-id') {
        $_POST['id'] = '0';
        id_field('id', 'Item');
    } elseif ($probe === 'invalid-money') {
        $_POST['amount'] = '-1';
        money_field('amount', 'Amount');
    } elseif ($probe === 'invalid-date') {
        parse_datetime('2026-02-30', 'Date');
    }
    exit(2);
}

require __DIR__ . '/../api/bootstrap.php';

$passed = 0;
$failed = 0;

function check(string $name, bool $condition, string $detail = ''): void
{
    global $passed, $failed;
    if ($condition) {
        $passed++;
        echo "PASS  $name\n";
        return;
    }
    $failed++;
    echo "FAIL  $name" . ($detail === '' ? '' : " - $detail") . "\n";
}

function failure_response(string $probe): string
{
    $command = '"' . PHP_BINARY . '" "' . __FILE__ . '" --probe=' . $probe;
    exec($command, $output, $status);
    return implode("\n", $output);
}

$_SERVER['CONTENT_TYPE'] = 'application/x-www-form-urlencoded';
$_POST = [
    'name' => '  Drafting set  ',
    'id' => '12',
    'amount' => '12.345',
    'optional_amount' => '',
];

check('text_length counts ASCII characters', text_length('IskoRENT') === 8);
check('text_field trims surrounding whitespace', text_field('name', 'Name') === 'Drafting set');
check('id_field accepts a positive integer', id_field('id', 'Item') === 12);
check('money_field rounds to two decimal places', money_field('amount', 'Amount') === 12.35);
check('optional money field accepts an empty value', money_field('optional_amount', 'Amount', false) === null);

$date = parse_datetime('2026-12-08T14:30', 'Date');
check('parse_datetime accepts a local datetime', $date->format('Y-m-d H:i') === '2026-12-08 14:30');

$rental = ['renter_id' => 10, 'owner_id' => 20];
check('is_participant accepts the renter', is_participant($rental, ['user_id' => 10]));
check('is_participant accepts the owner', is_participant($rental, ['user_id' => 20]));
check('is_participant rejects an unrelated user', !is_participant($rental, ['user_id' => 30]));

check('id_field rejects zero', str_contains(failure_response('invalid-id'), '"error":"Item is required."'));
check('money_field rejects negative amounts', str_contains(failure_response('invalid-money'), '"error":"Amount must be a number of 0 or more."'));
check('parse_datetime rejects an impossible date', str_contains(failure_response('invalid-date'), '"error":"Date is not a valid date."'));

echo "\n$passed/" . ($passed + $failed) . " unit checks passed\n";
exit($failed === 0 ? 0 : 1);
