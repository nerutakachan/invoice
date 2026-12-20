<?php
declare(strict_types=1);

header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");

function denyQaAccess(): never
{
    http_response_code(404);
    exit;
}

function hostedQaConfig(string $filename): ?array
{
    $raw = @file_get_contents($filename, false, null, 0, 16385);
    if ($raw === false || strlen($raw) > 16384) {
        return null;
    }
    try {
        $config = json_decode($raw, true, 8, JSON_THROW_ON_ERROR);
    } catch (JsonException) {
        return null;
    }
    if (($config['enabled'] ?? null) !== true ||
        ($config['host'] ?? null) !== 'localhost' ||
        !is_string($config['database'] ?? null) ||
        !preg_match('/\A[A-Za-z0-9_]{1,64}\z/', $config['database']) ||
        !is_string($config['username'] ?? null) || trim($config['username']) === '' ||
        !is_string($config['password'] ?? null) || $config['password'] === '' ||
        str_contains($config['username'], "\0") || str_contains($config['password'], "\0")) {
        return null;
    }
    return $config;
}

$parent = dirname(__DIR__);
$isHostedQa = basename(__DIR__) === 'invoice-cloud-auth-qa' && basename($parent) === 'public_html';
$isPublicAuth = basename(__DIR__) === 'auth' && basename($parent) === 'invoice' &&
    basename(dirname($parent)) === 'public_html';
$deployment = match (true) {
    $isHostedQa => [dirname($parent) . '/invoice-cloud-auth-qa-config.json', 'invoice_cloud_auth_qa', '/invoice-cloud-auth-qa/'],
    $isPublicAuth => [dirname($parent, 2) . '/invoice-auth-config.json', 'invoice_cloud_auth', '/invoice/auth/'],
    default => null,
};
$https = in_array(strtolower($_SERVER['HTTPS'] ?? ''), ['on', '1'], true);
$hostedConfig = null;
$sessionName = 'invoice_cloud_auth_qa';
$sessionPath = '/';
if ($deployment !== null) {
    if (!$https) {
        denyQaAccess();
    }
    [$configPath, $sessionName, $sessionPath] = $deployment;
    $hostedConfig = hostedQaConfig($configPath);
    if ($hostedConfig === null) {
        denyQaAccess();
    }
} elseif (PHP_SAPI !== 'cli-server' || getenv('INVOICE_CLOUD_QA_ENABLED') !== '1' ||
    ($_SERVER['REMOTE_ADDR'] ?? '') !== '127.0.0.1' ||
    !preg_match('/\A(?:127\.0\.0\.1|localhost)(?::[0-9]{1,5})?\z/i', $_SERVER['HTTP_HOST'] ?? '')) {
    denyQaAccess();
}

$jsonMode = ($_GET['mode'] ?? null) === 'session';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET' && $method !== 'POST') {
    header('Allow: GET, POST');
    http_response_code(405);
    exit;
}

$cookie = ['path' => $sessionPath,
           'httponly' => true, 'samesite' => 'Strict', 'secure' => $https];
session_name($sessionName);
session_set_cookie_params($cookie);
if (!session_start(['use_strict_mode' => 1, 'use_only_cookies' => 1])) {
    http_response_code(503);
    exit('セッションを開始できませんでした。');
}
// PHP may store both deployments' sessions in the same directory.
if ($_SESSION !== [] && ($_SESSION['deployment'] ?? 'invoice_cloud_auth_qa') !== $sessionName) {
    session_abort();
    setcookie($sessionName, '', $cookie + ['expires' => time() - 3600]);
    http_response_code(403);
    exit;
}
$_SESSION['deployment'] = $sessionName;
$_SESSION['csrf'] ??= bin2hex(random_bytes(32));

function field(string $name): string
{
    $value = $_POST[$name] ?? null;
    return is_string($value) ? $value : '';
}

function qaDatabase(?array $hostedConfig): PDO
{
    if ($hostedConfig !== null) {
        $dsn = 'mysql:host=localhost;dbname=' . $hostedConfig['database'] . ';charset=utf8mb4';
        $user = $hostedConfig['username'];
        $password = $hostedConfig['password'];
    } else {
        $port = filter_var(getenv('INVOICE_CLOUD_QA_DB_PORT') ?: '3306', FILTER_VALIDATE_INT,
            ['options' => ['min_range' => 1, 'max_range' => 65535]]);
        $user = getenv('INVOICE_CLOUD_QA_DB_USER');
        $password = getenv('INVOICE_CLOUD_QA_DB_PASSWORD');
        if (!$port || !$user || $password === false || $password === '') {
            throw new RuntimeException('Missing QA database configuration.');
        }
        $dsn = "mysql:host=127.0.0.1;port={$port};dbname=invoice_cloud_auth_qa;charset=utf8mb4";
    }
    return new PDO($dsn, $user, $password, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_EMULATE_PREPARES => false]);
}

if (($_GET['mode'] ?? null) === 'invoices') {
    if (($deployment !== null && !$isHostedQa) ||
        parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH) !== '/invoice-cloud-auth-qa/index.php') {
        denyQaAccess();
    }
    require __DIR__ . '/invoices.php';
    handleQaInvoices($method, $hostedConfig);
}

if (($_GET['mode'] ?? null) === 'images') {
    if (($deployment !== null && !$isHostedQa) ||
        parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH) !== '/invoice-cloud-auth-qa/index.php') {
        denyQaAccess();
    }
    require __DIR__ . '/images.php';
    handleQaImages($method, $hostedConfig, $isHostedQa ? $parent : null);
}

if (($_GET['mode'] ?? null) === 'masters') {
    if (($deployment !== null && !$isHostedQa) ||
        parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH) !== '/invoice-cloud-auth-qa/index.php') {
        denyQaAccess();
    }
    require __DIR__ . '/masters.php';
    handleQaMasters($method, $hostedConfig);
}

function redirectToForm(): never
{
    header('Location: ./', true, 303);
    exit;
}

function sendSessionState(string $error = ''): never
{
    header('Content-Type: application/json; charset=UTF-8');
    echo json_encode([
        'displayName' => $_SESSION['account']['display_name'] ?? null,
        'accountId' => isset($_SESSION['account']['id']) ? (string) $_SESSION['account']['id'] : null,
        'csrf' => $_SESSION['csrf'] ?? null,
        'error' => $error,
    ], JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function finishSessionAction(bool $jsonMode): never
{
    if ($jsonMode) {
        sendSessionState();
    }
    redirectToForm();
}

function escaped(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

$error = '';
if ($method === 'POST') {
    $action = field('action');
    $signedIn = isset($_SESSION['account']);
    if (!hash_equals($_SESSION['csrf'], field('csrf'))) {
        http_response_code(403);
        $error = '操作を確認できません。画面を開き直してください。';
    } elseif ($jsonMode && !in_array($action, ['login', 'logout'], true)) {
        http_response_code(400);
        $error = 'この操作は実行できません。';
    } elseif ($action === 'logout' && $signedIn) {
        $_SESSION = [];
        if (!session_destroy()) {
            http_response_code(503);
            $error = 'ログアウトを完了できませんでした。';
            if ($jsonMode) {
                sendSessionState($error);
            }
            exit($error);
        }
        setcookie(session_name(), '', $cookie + ['expires' => time() - 3600]);
        finishSessionAction($jsonMode);
    } elseif (!$signedIn && ($action === 'register' || $action === 'login')) {
        $name = trim(field('display_name'));
        $email = strtolower(trim(field('email')));
        $password = field('password');
        $validEmail = strlen($email) <= 254 && filter_var($email, FILTER_VALIDATE_EMAIL) !== false;
        $validPassword = strlen($password) >= 8 && strlen($password) <= 72 && !str_contains($password, "\0");
        try {
            if ($action === 'register') {
                if (!$validEmail || !$validPassword || preg_match('/\A[^\p{C}]{1,80}\z/u', $name) !== 1) {
                    http_response_code(422);
                    $error = '表示名、メールアドレス、パスワードを確認してください。';
                } else {
                    qaDatabase($hostedConfig)->prepare(
                        'INSERT INTO invoice_qa_registered_accounts (display_name, email, password_hash) VALUES (?, ?, ?)'
                    )->execute([$name, $email, password_hash($password, PASSWORD_BCRYPT)]);
                    $_SESSION['notice'] = '登録しました。メールアドレスとパスワードでログインしてください。';
                    redirectToForm();
                }
            } else {
                $account = false;
                if ($validEmail && $validPassword) {
                    $stmt = qaDatabase($hostedConfig)->prepare(
                        'SELECT id, display_name, password_hash FROM invoice_qa_registered_accounts WHERE email = ?'
                    );
                    $stmt->execute([$email]);
                    $account = $stmt->fetch(PDO::FETCH_ASSOC);
                }
                if (!$account || !password_verify($password, $account['password_hash'])) {
                    http_response_code(401);
                    $error = 'メールアドレスまたはパスワードが正しくありません。';
                } else {
                    if (!session_regenerate_id(true)) {
                        throw new RuntimeException('Session rotation failed.');
                    }
                    $_SESSION = [
                        'deployment' => $sessionName,
                        'account' => ['id' => $account['id'], 'display_name' => $account['display_name']],
                        'csrf' => bin2hex(random_bytes(32)),
                    ];
                    finishSessionAction($jsonMode);
                }
            }
        } catch (RuntimeException $exception) {
            if ($action === 'register' && $exception instanceof PDOException &&
                (int) ($exception->errorInfo[1] ?? 0) === 1062) {
                http_response_code(409);
                $error = 'このメールアドレスは登録済みです。';
            } else {
                http_response_code(503);
                $error = '検証環境を利用できません。設定を確認してください。';
            }
        }
    } else {
        http_response_code(400);
        $error = '現在の状態でこの操作は実行できません。';
    }
}

if ($jsonMode) {
    sendSessionState($error);
}

$notice = $_SESSION['notice'] ?? '';
unset($_SESSION['notice']);
$account = $_SESSION['account'] ?? null;
$csrf = escaped($_SESSION['csrf']);
?>
<!doctype html>
<html lang="ja">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>クラウド版 アカウント検証</title>
    <link rel="stylesheet" href="style.css">
</head>
<body>
<main>
    <h1>クラウド版 アカウント検証</h1>
    <p>検証には架空の表示名・メールアドレス・パスワードを使用してください。</p>
    <?php if ($error !== ''): ?><p role="alert"><?= escaped($error) ?></p><?php endif; ?>
    <?php if ($notice !== ''): ?><p role="status"><?= escaped($notice) ?></p><?php endif; ?>
    <?php if ($account !== null): ?>
        <section>
            <h2>ログイン済み</h2>
            <p id="signed-in-name"><?= escaped($account['display_name']) ?></p>
            <form method="post">
                <input type="hidden" name="csrf" value="<?= $csrf ?>">
                <button name="action" value="logout">ログアウト</button>
            </form>
        </section>
    <?php else: ?>
        <div class="forms">
            <section>
                <h2 id="registration">アカウント登録</h2>
                <form method="post">
                    <input type="hidden" name="csrf" value="<?= $csrf ?>">
                    <label>表示名 <input name="display_name" autocomplete="name" maxlength="80" required></label>
                    <label>メールアドレス <input name="email" type="email" autocomplete="email" maxlength="254" required></label>
                    <label>パスワード <input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="72" required></label>
                    <small>パスワードは8〜72バイトです。</small>
                    <button name="action" value="register">登録する</button>
                </form>
            </section>
            <section>
                <h2>ログイン</h2>
                <form method="post">
                    <input type="hidden" name="csrf" value="<?= $csrf ?>">
                    <label>メールアドレス <input name="email" type="email" autocomplete="username" maxlength="254" required></label>
                    <label>パスワード <input name="password" type="password" autocomplete="current-password" required></label>
                    <button name="action" value="login">ログイン</button>
                </form>
            </section>
        </div>
    <?php endif; ?>
</main>
</body>
</html>
