<?php
declare(strict_types=1);

header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");

function respond(int $code, array $result): never
{
    http_response_code($code);
    header('Content-Type: application/json; charset=UTF-8');
    echo json_encode($result, JSON_UNESCAPED_UNICODE);
    exit;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET' && $method !== 'POST') {
    header('Allow: GET, POST');
    respond(405, ['status' => 'method_not_allowed']);
}

if ($method === 'GET' && ($_GET['check'] ?? '') !== '1') {
    header('Content-Type: text/html; charset=UTF-8');
    echo <<<'HTML'
<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>請求書アプリのMySQL動作確認</title>
<h1>請求書アプリのMySQL動作確認</h1>
<p>架空のデータをテスト用データベースに1件保存します。</p>
<form method="post" action="invoice-db-check.php">
  <label>確認コード <input name="run_token" type="password" required autocomplete="off"></label>
  <button type="submit">テストデータを保存</button>
</form>
<p><a href="?check=1">保存結果を読み戻す</a></p>
</html>
HTML;
    exit;
}

// This directory is outside the domain's public_html.
$configPath = dirname(__DIR__, 2) . '/invoice-db-check-config.json';
try {
    $raw = @file_get_contents($configPath);
    if ($raw === false) {
        respond(503, ['status' => 'configuration_required']);
    }
    if (str_starts_with($raw, "\xEF\xBB\xBF")) {
        $raw = substr($raw, 3);
    }
    $config = json_decode($raw, true, 8, JSON_THROW_ON_ERROR);
} catch (JsonException) {
    respond(503, ['status' => 'configuration_invalid', 'field' => 'json']);
}

$checks = [
    'database' => ($config['database'] ?? null) === 'ss809640_invoice',
    'username' => is_string($config['username'] ?? null) && $config['username'] !== '',
    'password' => is_string($config['password'] ?? null) && $config['password'] !== '',
    'run_token' => is_string($config['run_token'] ?? null) &&
        preg_match('/^[A-Za-z0-9_-]{20,128}$/D', $config['run_token']) === 1,
];
foreach ($checks as $field => $valid) {
    if (!$valid) {
        respond(503, ['status' => 'configuration_invalid', 'field' => $field]);
    }
}

if ($method === 'POST') {
    $token = $_POST['run_token'] ?? null;
    if (!is_string($token) || !hash_equals($config['run_token'], $token)) {
        respond(403, ['status' => 'confirmation_code_invalid']);
    }
}

try {
    $db = new PDO(
        'mysql:host=localhost;dbname=' . $config['database'] . ';charset=utf8mb4',
        $config['username'],
        $config['password'],
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false]
    );
} catch (PDOException $error) {
    $nativeCode = $error->errorInfo[1] ?? $error->getCode();
    $code = is_int($nativeCode) ? $nativeCode : null;
    respond(503, ['status' => 'mysql_connection_failed', 'mysql_error' => $code]);
}

$sample = '架空の請求書 QA-001';
try {
    if ($method === 'POST') {
        $db->exec('CREATE TABLE IF NOT EXISTS invoice_qa_probe (
            id INT NOT NULL PRIMARY KEY,
            sample_value VARCHAR(100) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
        $statement = $db->prepare(
            'INSERT INTO invoice_qa_probe (id, sample_value) VALUES (1, ?)
            ON DUPLICATE KEY UPDATE sample_value = ?'
        );
        $statement->execute([$sample, $sample]);
    }

    $value = $db->query('SELECT sample_value FROM invoice_qa_probe WHERE id = 1')->fetchColumn();
    respond(200, [
        'status' => $value === $sample ? 'ok' : 'not_saved',
        'mysql_connected' => true,
        'operation' => $method === 'POST' ? 'save_and_read' : 'read',
        'sample_matches' => $value === $sample,
    ]);
} catch (PDOException $error) {
    if ($method === 'GET' && (int) ($error->errorInfo[1] ?? 0) === 1146) {
        respond(200, ['status' => 'not_saved', 'mysql_connected' => true]);
    }
    respond(503, ['status' => 'mysql_operation_failed', 'mysql_connected' => true]);
}
