<?php
declare(strict_types=1);

function qaInvoiceResponse(int $status, array $body): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=UTF-8');
    echo json_encode($body, JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function qaInvoiceId(mixed $id): bool
{
    return is_string($id) && preg_match('/\A[1-9][0-9]{0,19}\z/', $id) === 1
        && (strlen($id) < 20 || strcmp($id, '18446744073709551615') <= 0);
}

function qaInvoiceEntryIds(array $entries): array
{
    $ids = [];
    foreach ($entries as $entry) {
        if (!$entry instanceof stdClass || !is_int($entry->id ?? null) ||
            $entry->id < 1 || $entry->id >= 9007199254740991 || isset($ids[$entry->id])) {
            throw new InvalidArgumentException('明細またはセット項目のIDが不正です。');
        }
        $ids[$entry->id] = true;
    }
    return $ids;
}

function qaInvoiceScalarFields(stdClass $record): bool
{
    foreach (get_object_vars($record) as $value) {
        if ($value !== null && !is_scalar($value)) {
            return false;
        }
    }
    return true;
}

function validateQaInvoiceImage(mixed $image): ?array
{
    if ($image === null || $image === '') {
        return null;
    }
    $prefix = 'data:image/png;base64,';
    if (!$image instanceof stdClass || count(get_object_vars($image)) !== 1 ||
        !is_string($image->dataUrl ?? null) || !str_starts_with($image->dataUrl, $prefix)) {
        throw new InvalidArgumentException('ロゴと印影は表示用のPNG画像で送信してください。');
    }
    $encoded = substr($image->dataUrl, strlen($prefix));
    $maxBytes = 64 * 1024;
    if (strlen($encoded) > 4 * intdiv($maxBytes + 2, 3)) {
        throw new InvalidArgumentException('ロゴ・印影は1画像につき64 KiBまでです。');
    }
    $bytes = base64_decode($encoded, true);
    if ($bytes === false || base64_encode($bytes) !== $encoded) {
        throw new InvalidArgumentException('画像データの形式が不正です。');
    }
    if (strlen($bytes) > $maxBytes) {
        throw new InvalidArgumentException('ロゴ・印影は1画像につき64 KiBまでです。');
    }
    $size = @getimagesizefromstring($bytes);
    if ($size === false || $size[2] !== IMAGETYPE_PNG) {
        throw new InvalidArgumentException('有効なPNG画像を指定してください。');
    }
    if (min($size[0], $size[1]) < 1 || max($size[0], $size[1]) > 1024) {
        throw new InvalidArgumentException('ロゴ・印影は縦横それぞれ1,024pxまでです。');
    }
    if (!function_exists('imagecreatefromstring')) {
        qaInvoiceResponse(503, ['error' => '検証用の画像保存先を利用できません。']);
    }
    if (@imagecreatefromstring($bytes) === false) {
        throw new InvalidArgumentException('PNG画像を読み込めませんでした。');
    }
    return $size;
}

function validateQaInvoiceImageReference(mixed $image, string $kind, PDO $db, string $accountId, ?array $hostedConfig): ?array
{
    if (!$image instanceof stdClass || !property_exists($image, 'versionId')) {
        return validateQaInvoiceImage($image);
    }
    if (count(get_object_vars($image)) !== 1 || !is_string($image->versionId) ||
        !preg_match('/\A[0-9a-f]{32}\z/', $image->versionId)) {
        throw new InvalidArgumentException('画像の参照情報が不正です。');
    }
    require_once __DIR__ . '/images.php';
    $root = qaImageDirectory($hostedConfig === null ? getenv('INVOICE_CLOUD_QA_IMAGE_DIRECTORY') :
        ($hostedConfig['image_storage_directory'] ?? null), $hostedConfig === null ? null : dirname(__DIR__));
    $version = qaImageVersion($db, $accountId, $root, $image->versionId);
    if ($version['kind'] !== $kind) {
        throw new InvalidArgumentException('画像の用途が一致しません。');
    }
    return [$version['processed']['width'], $version['processed']['height']];
}

function validateQaInvoiceState(mixed $state, PDO $db, string $accountId, ?array $hostedConfig): void
{
    if (!($state instanceof stdClass) || !(($state->meta ?? null) instanceof stdClass) ||
        !is_array($state->items ?? null) || !is_array($state->bundles ?? null)) {
        throw new InvalidArgumentException('請求書データの形式が不正です。');
    }
    $meta = clone $state->meta;
    validateQaInvoiceImageReference($meta->issuerLogo ?? null, 'logo', $db, $accountId, $hostedConfig);
    $sealSize = validateQaInvoiceImageReference($meta->issuerSeal ?? null, 'seal', $db, $accountId, $hostedConfig);
    if (property_exists($meta, 'issuerSealDisplayWidthMm')) {
        $widthMm = $meta->issuerSealDisplayWidthMm;
        if (!is_int($widthMm) || $widthMm < 5 || $widthMm > 30) {
            throw new InvalidArgumentException('印影の表示幅は5〜30mmの整数で指定してください。');
        }
        if ($sealSize !== null && $widthMm * $sealSize[1] > 30 * $sealSize[0]) {
            throw new InvalidArgumentException('印影の高さは30mmまでです。表示幅または切り抜き範囲を調整してください。');
        }
    }
    if (($meta->issuerSeal ?? null) instanceof stdClass) {
        $width = $meta->issuerSealDisplayWidth ?? null;
        if (!is_int($width) || $width < 16 || $width > 96) {
            throw new InvalidArgumentException('印影の表示幅は16〜96pxで指定してください。');
        }
    }
    unset($meta->issuerLogo, $meta->issuerSeal);
    $options = clone $state;
    unset($options->meta, $options->items, $options->bundles);
    if (!qaInvoiceScalarFields($options) || !qaInvoiceScalarFields($meta)) {
        throw new InvalidArgumentException('請求書データの形式が不正です。');
    }
    qaInvoiceEntryIds($state->items);
    $bundleIds = qaInvoiceEntryIds($state->bundles);
    foreach ($state->items as $entry) {
        $bundleId = $entry->bundleId ?? null;
        if (!qaInvoiceScalarFields($entry) || ($bundleId !== null && (!is_int($bundleId) || !isset($bundleIds[$bundleId])))) {
            throw new InvalidArgumentException('明細の形式またはセット項目への参照が不正です。');
        }
    }
    foreach ($state->bundles as $entry) {
        if (!qaInvoiceScalarFields($entry)) {
            throw new InvalidArgumentException('セット項目の形式が不正です。');
        }
    }
}

function findQaInvoice(PDO $db, string $accountId, string $id): string
{
    $stmt = $db->prepare(
        'SELECT app_state FROM invoice_qa_invoices WHERE account_id = CAST(? AS UNSIGNED) AND id = CAST(? AS UNSIGNED)'
    );
    $stmt->execute([$accountId, $id]);
    $state = $stmt->fetchColumn();
    if ($state === false) {
        qaInvoiceResponse(404, ['error' => '請求書が見つかりません。']);
    }
    return $state;
}

function handleQaInvoices(string $method, ?array $hostedConfig): never
{
    $accountId = (string) ($_SESSION['account']['id'] ?? '');
    if (!qaInvoiceId($accountId)) {
        qaInvoiceResponse(401, ['error' => 'ログインしてください。']);
    }
    $csrf = $_SERVER['HTTP_X_INVOICE_CSRF'] ?? '';
    if (!hash_equals($_SESSION['csrf'], $csrf)) {
        qaInvoiceResponse(403, ['error' => 'ログイン状態を確認できません。画面を再読み込みしてください。']);
    }

    $id = $_GET['id'] ?? null;
    if ($id !== null && !qaInvoiceId($id)) {
        qaInvoiceResponse(400, ['error' => '請求書IDの形式が不正です。']);
    }

    try {
        $action = $_GET['action'] ?? null;
        if ($action !== null && ($action !== 'delete' || $method !== 'POST' || $id === null)) {
            qaInvoiceResponse(400, ['error' => '請求書の操作が不正です。']);
        }
        $db = qaDatabase($hostedConfig);
        $db->exec("SET time_zone = '+00:00'");
        if ($action === 'delete') {
            $stmt = $db->prepare('DELETE FROM invoice_qa_invoices WHERE account_id = CAST(? AS UNSIGNED) AND id = CAST(? AS UNSIGNED)');
            $stmt->execute([$accountId, $id]);
            if ($stmt->rowCount() !== 1) qaInvoiceResponse(404, ['error' => '請求書が見つかりません。']);
            qaInvoiceResponse(200, ['id' => $id]);
        }
        if ($method === 'POST') {
            if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '', 2)[0])) !== 'application/json') {
                qaInvoiceResponse(415, ['error' => '請求書データはJSONで送信してください。']);
            }
            $maxBytes = 256 * 1024;
            $body = file_get_contents('php://input', false, null, 0, $maxBytes + 1);
            if ($body === false) {
                qaInvoiceResponse(400, ['error' => '請求書データを受信できませんでした。']);
            }
            if (strlen($body) > $maxBytes) {
                qaInvoiceResponse(413, ['error' => '請求書データが保存できるサイズを超えています。']);
            }
            if ($id !== null) findQaInvoice($db, $accountId, $id);
            validateQaInvoiceState(json_decode($body, false, 16, JSON_THROW_ON_ERROR), $db, $accountId, $hostedConfig);
            if ($id !== null) {
                $stmt = $db->prepare(
                    'UPDATE invoice_qa_invoices SET app_state = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE account_id = CAST(? AS UNSIGNED) AND id = CAST(? AS UNSIGNED)'
                );
                $stmt->execute([$body, $accountId, $id]);
                if ($stmt->rowCount() === 0) {
                    // An unchanged snapshot can also report zero affected rows.
                    findQaInvoice($db, $accountId, $id);
                }
                qaInvoiceResponse(200, ['id' => $id]);
            }
            $stmt = $db->prepare('INSERT INTO invoice_qa_invoices (account_id, app_state, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP(6))');
            $stmt->execute([$accountId, $body]);
            qaInvoiceResponse(201, ['id' => $db->lastInsertId()]);
        }

        if ($id !== null) {
            $state = findQaInvoice($db, $accountId, $id);
            qaInvoiceResponse(200, ['appState' => json_decode($state, false, 16, JSON_THROW_ON_ERROR)]);
        }

        $before = $_GET['before'] ?? null;
        if ($before !== null) {
            if (!is_string($before) || !preg_match('/\A(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6})\|([1-9][0-9]{0,19})\z/', $before, $cursor) || !qaInvoiceId($cursor[2])) {
                qaInvoiceResponse(400, ['error' => '一覧の位置が不正です。']);
            }
            $date = DateTimeImmutable::createFromFormat('!Y-m-d H:i:s.u', $cursor[1]);
            if (!$date || $date->format('Y-m-d H:i:s.u') !== $cursor[1]) qaInvoiceResponse(400, ['error' => '一覧の位置が不正です。']);
        }
        $db->exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $db->beginTransaction();
        $count = $db->prepare('SELECT COUNT(*) FROM invoice_qa_invoices WHERE account_id = CAST(? AS UNSIGNED)');
        $count->execute([$accountId]);
        $total = (int) $count->fetchColumn();
        $sql = "SELECT CAST(id AS CHAR) AS id,
                    DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%sZ') AS createdAt,
                    DATE_FORMAT(updated_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS updatedAt,
                    DATE_FORMAT(sort_at, '%Y-%m-%d %H:%i:%s.%f') AS sortAt,
                    JSON_UNQUOTE(JSON_EXTRACT(app_state, '$.meta.invoiceNo')) AS invoiceNo,
                    JSON_UNQUOTE(JSON_EXTRACT(app_state, '$.meta.clientName')) AS clientName,
                    JSON_UNQUOTE(JSON_EXTRACT(app_state, '$.meta.subject')) AS subject,
                    JSON_UNQUOTE(JSON_EXTRACT(app_state, '$.meta.issueDate')) AS issueDate
                FROM invoice_qa_invoices WHERE account_id = CAST(? AS UNSIGNED)";
        $stmt = $db->prepare($sql . ($before === null ? '' : ' AND (sort_at < ? OR (sort_at = ? AND id < CAST(? AS UNSIGNED)))') .
            ' ORDER BY sort_at DESC, invoice_qa_invoices.id DESC LIMIT 51');
        $stmt->execute($before === null ? [$accountId] : [$accountId, $cursor[1], $cursor[1], $cursor[2]]);
        $invoices = $stmt->fetchAll(PDO::FETCH_ASSOC);
        $db->commit();
        $nextBefore = null;
        if (count($invoices) > 50) {
            array_pop($invoices);
            $nextBefore = $invoices[49]['sortAt'] . '|' . $invoices[49]['id'];
        }
        foreach ($invoices as &$invoice) unset($invoice['sortAt']);
        unset($invoice);
        qaInvoiceResponse(200, ['invoices' => $invoices, 'nextBefore' => $nextBefore, 'total' => $total]);
    } catch (InvalidArgumentException $exception) {
        qaInvoiceResponse(422, ['error' => $exception->getMessage()]);
    } catch (JsonException) {
        qaInvoiceResponse(422, ['error' => '請求書データのJSONが不正です。']);
    } catch (QaImageError $exception) {
        qaInvoiceResponse($exception->status, ['error' => $exception->getMessage()]);
    } catch (PDOException) {
        qaInvoiceResponse(503, ['error' => '検証用の請求書保存先を利用できません。']);
    }
}
