<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');

function result(int $code, array $body): never
{
    http_response_code($code);
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}

// Only synthetic users and records are used by this temporary probe.
const TEST_ACCOUNTS = [
    'qa-a' => ['id' => 1, 'token_hash' => '26b107f9b3aa619bad5bd6793b6729d33e9a23a927d47ea55a6824dbfe37250f'],
    'qa-b' => ['id' => 2, 'token_hash' => '0eba3f2052536d76e3746170709e8861cdeb93eababedb3f56e887011b597bd2'],
];

session_name('invoice_account_qa');
session_set_cookie_params([
    'path' => '/invoice-qa/',
    'secure' => true,
    'httponly' => true,
    'samesite' => 'Strict',
]);
if (!session_start(['use_strict_mode' => 1, 'use_only_cookies' => 1])) {
    result(503, ['status' => 'session_unavailable']);
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? 'status';
if ($method === 'GET' && $action === 'status') {
    $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
    result(200, ['status' => 'ready', 'signed_in' => isset($_SESSION['owner_id']), 'csrf' => $_SESSION['csrf']]);
}

if ($method === 'POST') {
    $csrf = $_POST['csrf'] ?? null;
    if (!is_string($csrf) || !isset($_SESSION['csrf']) || !hash_equals($_SESSION['csrf'], $csrf)) {
        result(403, ['status' => 'request_rejected']);
    }
}

if ($method === 'POST' && $action === 'login') {
    $name = $_POST['username'] ?? null;
    $token = $_POST['token'] ?? null;
    $account = is_string($name) ? (TEST_ACCOUNTS[$name] ?? null) : null;
    if (!$account || !is_string($token) || strlen($token) > 128 ||
        !hash_equals($account['token_hash'], hash('sha256', $token))) {
        result(401, ['status' => 'login_failed']);
    }
    if (!session_regenerate_id(true)) {
        result(503, ['status' => 'session_unavailable']);
    }
    $_SESSION = ['owner_id' => $account['id'], 'csrf' => bin2hex(random_bytes(32))];
    result(200, ['status' => 'signed_in', 'csrf' => $_SESSION['csrf']]);
}

if ($method === 'POST' && $action === 'logout') {
    $_SESSION = [];
    session_destroy();
    setcookie(session_name(), '', ['expires' => time() - 3600, 'path' => '/invoice-qa/', 'secure' => true, 'httponly' => true, 'samesite' => 'Strict']);
    result(200, ['status' => 'signed_out']);
}

if (
    !($method === 'POST' && $action === 'save') &&
    !($method === 'GET' && $action === 'invoice')
) {
    result(404, ['status' => 'not_found']);
}

$owner = $_SESSION['owner_id'] ?? null;
if (!in_array($owner, [1, 2], true)) {
    result(401, ['status' => 'login_required']);
}

try {
    $raw = @file_get_contents(dirname(__DIR__, 2) . '/invoice-db-check-config.json');
    if ($raw === false) {
        result(503, ['status' => 'configuration_required']);
    }
    if (str_starts_with($raw, "\xEF\xBB\xBF")) {
        $raw = substr($raw, 3);
    }
    $config = json_decode($raw, true, 8, JSON_THROW_ON_ERROR);
    if (($config['database'] ?? null) !== 'ss809640_invoice' ||
        !is_string($config['username'] ?? null) || !is_string($config['password'] ?? null)) {
        result(503, ['status' => 'configuration_invalid']);
    }
    $db = new PDO(
        'mysql:host=localhost;dbname=' . $config['database'] . ';charset=utf8mb4',
        $config['username'],
        $config['password'],
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false]
    );

    if ($action === 'save') {
        $db->exec('CREATE TABLE IF NOT EXISTS invoice_qa_account_probe (
            invoice_id INT NOT NULL PRIMARY KEY,
            owner_id INT NOT NULL,
            subject VARCHAR(100) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
        $id = 1000 + $owner;
        $subject = $owner === 1 ? '合成請求書 A' : '合成請求書 B';
        $stmt = $db->prepare('INSERT IGNORE INTO invoice_qa_account_probe
            (invoice_id, owner_id, subject) VALUES (?, ?, ?)');
        $stmt->execute([$id, $owner, $subject]);
        $status = 201;
    } else {
        $id = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT);
        if (!in_array($id, [1001, 1002], true)) {
            result(404, ['status' => 'not_found']);
        }
        $status = 200;
    }

    $stmt = $db->prepare('SELECT subject FROM invoice_qa_account_probe WHERE invoice_id = ? AND owner_id = ?');
    $stmt->execute([$id, $owner]);
    $value = $stmt->fetchColumn();
    if ($value === false) {
        result(404, ['status' => 'not_found']);
    }
    result($status, ['status' => $action === 'save' ? 'saved' : 'ok', 'invoice_id' => $id, 'subject' => $value]);
} catch (JsonException) {
    result(503, ['status' => 'configuration_invalid']);
} catch (PDOException) {
    result(503, ['status' => 'database_error']);
}
