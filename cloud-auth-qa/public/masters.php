<?php
declare(strict_types=1);

if (!function_exists('qaDatabase') || realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/invoices.php';
require_once __DIR__ . '/images.php';

const QA_MASTER_MAX_BYTES = 256 * 1024;
const QA_MASTER_PAGE_SIZE = 100;
const QA_MASTER_ISSUER_FIELDS = [
    'name' => 255, 'type' => 255, 'representative' => 255, 'postalCode' => 32,
    'address' => 1024, 'phone' => 64, 'email' => 254, 'invoiceNumber' => 64,
];
const QA_MASTER_BANK_FIELDS = [
    'name' => 255, 'bankName' => 255, 'bankType' => 32, 'branchName' => 255, 'accountType' => 255,
    'accountNumber' => 64, 'accountHolder' => 255,
];
const QA_MASTER_CUSTOMER_FIELDS = [
    'name' => 255, 'honorific' => 255, 'postalCode' => 32, 'address' => 1024,
    'phone' => 64, 'contactPerson' => 255,
];

final class QaMasterError extends RuntimeException
{
    public function __construct(public readonly int $status, string $message)
    {
        parent::__construct($message);
    }
}

function qaMasterFail(int $status, string $message): never
{
    throw new QaMasterError($status, $message);
}

function qaMasterObject(mixed $value, array $allowed): stdClass
{
    if (!$value instanceof stdClass || array_diff(array_keys(get_object_vars($value)), $allowed)) {
        qaMasterFail(422, '管理データの項目が不正です。');
    }
    return $value;
}

function qaMasterId(mixed $value, string $prefix, int $status = 422): string
{
    if (!is_string($value) || !preg_match('/\A' . $prefix . '_[0-9a-f]{32}\z/', $value)) {
        qaMasterFail($status, '管理IDの形式が不正です。');
    }
    return $value;
}

function qaMasterPrefix(string $resource): string
{
    return $resource === 'issuers' ? 'issuer' : 'customer';
}

function qaMasterTable(string $resource): string
{
    return match ($resource) {
        'issuers' => 'invoice_qa_issuers',
        'customers' => 'invoice_qa_customers',
        'business-settings' => 'invoice_qa_business_settings',
    };
}

function qaMasterText(mixed $value, int $limit): string
{
    if (!is_string($value) || preg_match('/[\x00-\x1f\x7f]/u', $value) !== 0 ||
        preg_match_all('/./us', $value) > $limit) {
        qaMasterFail(422, '管理データの文字列または長さが不正です。');
    }
    return $value;
}

function qaMasterProfile(stdClass $data, array $fields, ?stdClass $previous = null): stdClass
{
    $result = new stdClass();
    foreach ($fields as $key => $limit) {
        $result->$key = qaMasterText(property_exists($data, $key) ? $data->$key : ($previous->$key ?? ''), $limit);
    }
    return $result;
}

function qaMasterPosition(mixed $position): int
{
    if (!is_int($position) || $position < 0 || $position > 4294967295) {
        qaMasterFail(422, '表示順が不正です。');
    }
    return $position;
}

function qaMasterJson(stdClass $value): string
{
    return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
}

function qaMasterDecode(string $json): stdClass
{
    $value = json_decode($json, false, 16, JSON_THROW_ON_ERROR);
    if (!$value instanceof stdClass) throw new RuntimeException('Invalid stored master data');
    return $value;
}

function qaMasterRow(PDO $db, string $resource, string $accountId, ?string $id, bool $lock = false): ?array
{
    $sql = 'SELECT * FROM ' . qaMasterTable($resource) . ' WHERE account_id = CAST(? AS UNSIGNED)';
    $params = [$accountId];
    if ($resource !== 'business-settings') {
        $sql .= ' AND id = ?';
        $params[] = $id;
    }
    $stmt = $db->prepare($sql . ($lock ? ' FOR UPDATE' : ''));
    $stmt->execute($params);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    return $row === false ? null : $row;
}

function qaMasterBanks(PDO $db, string $accountId, string $issuerId): array
{
    $stmt = $db->prepare('SELECT id, details_json FROM invoice_qa_issuer_bank_accounts
        WHERE account_id = CAST(? AS UNSIGNED) AND issuer_id = ? ORDER BY position, id');
    $stmt->execute([$accountId, $issuerId]);
    return array_map(static fn(array $row): array => ['id' => $row['id']] + (array) qaMasterDecode($row['details_json']),
        $stmt->fetchAll(PDO::FETCH_ASSOC));
}

function qaMasterRecord(PDO $db, string $resource, string $accountId, ?array $row): array
{
    if ($row === null) {
        if ($resource === 'business-settings') return ['exists' => false, 'revision' => null, 'settings' => new stdClass()];
        qaMasterFail(404, '管理データが見つかりません。');
    }
    $record = [
        'revision' => (string) $row['revision'],
        'createdAt' => str_replace(' ', 'T', $row['created_at']) . 'Z',
        'updatedAt' => str_replace(' ', 'T', $row['updated_at']) . 'Z',
    ];
    if ($resource === 'business-settings') return ['exists' => true, 'settings' => qaMasterDecode($row['settings_json'])] + $record;
    $record += ['id' => $row['id']] + (array) qaMasterDecode($row['profile_json']);
    if ($resource === 'issuers') {
        $record += [
            'position' => (int) $row['position'],
            'logo' => $row['logo_version_id'] === null ? null : ['versionId' => $row['logo_version_id']],
            'seal' => $row['seal_version_id'] === null ? null : ['versionId' => $row['seal_version_id']],
            'sealDisplayWidth' => (int) $row['seal_width_px'],
            'bankAccounts' => qaMasterBanks($db, $accountId, $row['id']),
        ];
        if ($row['seal_width_mm'] !== null) $record['sealDisplayWidthMm'] = (int) $row['seal_width_mm'];
    }
    return $record;
}

function qaMasterGet(PDO $db, string $resource, string $accountId): array
{
    $id = $_GET['id'] ?? null;
    $cursor = $_GET['cursor'] ?? null;
    if ($resource === 'business-settings') {
        if ($id !== null || $cursor !== null) qaMasterFail(400, '業務設定の指定が不正です。');
        return ['record' => qaMasterRecord($db, $resource, $accountId, qaMasterRow($db, $resource, $accountId, null))];
    }
    $prefix = qaMasterPrefix($resource);
    if ($id !== null) {
        if ($cursor !== null) qaMasterFail(400, '管理データの指定が不正です。');
        return ['record' => qaMasterRecord($db, $resource, $accountId, qaMasterRow($db, $resource, $accountId, qaMasterId($id, $prefix, 400)))];
    }
    $sql = 'SELECT * FROM ' . qaMasterTable($resource) . ' WHERE account_id = CAST(? AS UNSIGNED)';
    $params = [$accountId];
    if ($cursor !== null) {
        if ($resource === 'issuers') {
            if (!is_string($cursor) || !preg_match('/\A(0|[1-9][0-9]{0,9}):(issuer_[0-9a-f]{32})\z/', $cursor, $parts) || (int) $parts[1] > 4294967295) {
                qaMasterFail(400, '一覧の位置が不正です。');
            }
            $sql .= ' AND (position > ? OR (position = ? AND id > ?))';
            array_push($params, $parts[1], $parts[1], $parts[2]);
        } else {
            $sql .= ' AND id > ?';
            $params[] = qaMasterId($cursor, $prefix, 400);
        }
    }
    $stmt = $db->prepare($sql . ($resource === 'issuers' ? ' ORDER BY position, id' : ' ORDER BY id') . ' LIMIT ' . (QA_MASTER_PAGE_SIZE + 1));
    $stmt->execute($params);
    $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
    $next = null;
    if (count($rows) > QA_MASTER_PAGE_SIZE) {
        array_pop($rows);
        $last = $rows[count($rows) - 1];
        $next = $resource === 'issuers' ? $last['position'] . ':' . $last['id'] : $last['id'];
    }
    return ['records' => array_map(static fn(array $row): array => qaMasterRecord($db, $resource, $accountId, $row), $rows), 'nextCursor' => $next];
}

function qaMasterImage(mixed $image, string $kind, PDO $db, string $accountId, ?array $config): array
{
    if ($image === null) return [null, null];
    qaMasterObject($image, ['versionId']);
    if (!is_string($image->versionId ?? null) || !preg_match('/\A[0-9a-f]{32}\z/', $image->versionId)) {
        qaMasterFail(422, '画像の参照情報が不正です。');
    }
    return [$image->versionId, validateQaInvoiceImageReference($image, $kind, $db, $accountId, $config)];
}

function qaMasterBankSave(PDO $db, string $accountId, string $issuerId, mixed $banks): void
{
    if (!is_array($banks) || !array_is_list($banks)) qaMasterFail(422, '振込先は配列で指定してください。');
    $existing = array_column(qaMasterBanks($db, $accountId, $issuerId), null, 'id');
    $seen = [];
    $insert = $db->prepare('INSERT INTO invoice_qa_issuer_bank_accounts (account_id, id, issuer_id, position, details_json) VALUES (CAST(? AS UNSIGNED), ?, ?, ?, ?)');
    $update = $db->prepare('UPDATE invoice_qa_issuer_bank_accounts SET position = ?, details_json = ?, updated_at = UTC_TIMESTAMP(6)
        WHERE account_id = CAST(? AS UNSIGNED) AND issuer_id = ? AND id = ?');
    foreach ($banks as $position => $bank) {
        qaMasterObject($bank, ['id', ...array_keys(QA_MASTER_BANK_FIELDS)]);
        $id = qaMasterId($bank->id ?? null, 'bank');
        if (isset($seen[$id])) qaMasterFail(422, '振込先IDが重複しています。');
        $seen[$id] = true;
        $previous = isset($existing[$id]) ? (object) $existing[$id] : null;
        $fields = QA_MASTER_BANK_FIELDS;
        // Old clients omit bankType. Keep both existing values and legacy absence intact.
        if (!property_exists($bank, 'bankType') && !isset($previous->bankType)) unset($fields['bankType']);
        $profile = qaMasterProfile($bank, $fields, $previous);
        if (isset($profile->bankType) && !in_array($profile->bankType, [
            '銀行', '信用金庫', '信用組合', '農業協同組合（JA）', '労働金庫', '漁業協同組合', 'ゆうちょ銀行', 'その他',
        ], true)) qaMasterFail(422, '金融機関の種類が不正です。');
        $json = qaMasterJson($profile);
        if ($previous !== null) $update->execute([$position, $json, $accountId, $issuerId, $id]);
        else $insert->execute([$accountId, $id, $issuerId, $position, $json]);
    }
    $delete = $db->prepare('DELETE FROM invoice_qa_issuer_bank_accounts WHERE account_id = CAST(? AS UNSIGNED) AND issuer_id = ? AND id = ?');
    foreach (array_diff_key($existing, $seen) as $id => $_) $delete->execute([$accountId, $issuerId, $id]);
}

function qaMasterIssuerSave(PDO $db, string $accountId, string $id, stdClass $data, ?array $row, ?array $config): void
{
    qaMasterObject($data, [...array_keys(QA_MASTER_ISSUER_FIELDS), 'position', 'logo', 'seal', 'sealDisplayWidth', 'sealDisplayWidthMm', 'bankAccounts']);
    $profile = qaMasterProfile($data, QA_MASTER_ISSUER_FIELDS, $row === null ? null : qaMasterDecode($row['profile_json']));
    if (property_exists($data, 'position')) $position = qaMasterPosition($data->position);
    elseif ($row !== null) $position = (int) $row['position'];
    else {
        $stmt = $db->prepare('SELECT COALESCE(MAX(position), -1) FROM invoice_qa_issuers WHERE account_id = CAST(? AS UNSIGNED)');
        $stmt->execute([$accountId]);
        $position = qaMasterPosition((int) $stmt->fetchColumn() + 1);
    }
    $logo = property_exists($data, 'logo') ? $data->logo : (isset($row['logo_version_id']) ? (object) ['versionId' => $row['logo_version_id']] : null);
    $seal = property_exists($data, 'seal') ? $data->seal : (isset($row['seal_version_id']) ? (object) ['versionId' => $row['seal_version_id']] : null);
    [$logoId] = qaMasterImage($logo, 'logo', $db, $accountId, $config);
    [$sealId, $sealSize] = qaMasterImage($seal, 'seal', $db, $accountId, $config);
    $mm = property_exists($data, 'sealDisplayWidthMm') ? $data->sealDisplayWidthMm : (isset($row['seal_width_mm']) ? (int) $row['seal_width_mm'] : null);
    $px = property_exists($data, 'sealDisplayWidth') ? $data->sealDisplayWidth : (int) ($row['seal_width_px'] ?? 32);
    if (!is_int($px) || $px < 16 || $px > 96 || ($mm !== null && (!is_int($mm) || $mm < 5 || $mm > 30))) {
        qaMasterFail(422, '印影の表示幅が不正です。');
    }
    if ($mm !== null) {
        $compatibleWidth = max(16, min(96, (int) round($mm * 96 / 25.4)));
        if (property_exists($data, 'sealDisplayWidth') && $px !== $compatibleWidth) qaMasterFail(422, '印影の互換表示幅が一致しません。');
        $px = $compatibleWidth;
        if ($sealSize !== null && $mm * $sealSize[1] > 30 * $sealSize[0]) qaMasterFail(422, '印影の高さは30mmまでです。');
    }
    $values = [$position, qaMasterJson($profile), $logoId, $sealId, $px, $mm];
    if ($row === null) {
        $stmt = $db->prepare('INSERT INTO invoice_qa_issuers (position, profile_json, logo_version_id, seal_version_id, seal_width_px, seal_width_mm, account_id, id) VALUES (?, ?, ?, ?, ?, ?, CAST(? AS UNSIGNED), ?)');
    } else {
        $stmt = $db->prepare('UPDATE invoice_qa_issuers SET position = ?, profile_json = ?, logo_version_id = ?, seal_version_id = ?, seal_width_px = ?, seal_width_mm = ?, revision = revision + 1, updated_at = UTC_TIMESTAMP(6) WHERE account_id = CAST(? AS UNSIGNED) AND id = ?');
    }
    $stmt->execute([...$values, $accountId, $id]);
    if (property_exists($data, 'bankAccounts')) qaMasterBankSave($db, $accountId, $id, $data->bankAccounts);
}

function qaMasterCustomerSave(PDO $db, string $accountId, string $id, stdClass $data, ?array $row): void
{
    qaMasterObject($data, array_keys(QA_MASTER_CUSTOMER_FIELDS));
    $profile = qaMasterProfile($data, QA_MASTER_CUSTOMER_FIELDS, $row === null ? null : qaMasterDecode($row['profile_json']));
    foreach ($profile as $key => $value) $profile->$key = trim($value);
    if ($profile->name === '') qaMasterFail(422, '顧客名を入力してください。');
    if ($row === null) {
        $stmt = $db->prepare('INSERT INTO invoice_qa_customers (profile_json, account_id, id) VALUES (?, CAST(? AS UNSIGNED), ?)');
    } else {
        $stmt = $db->prepare('UPDATE invoice_qa_customers SET profile_json = ?, revision = revision + 1, updated_at = UTC_TIMESTAMP(6) WHERE account_id = CAST(? AS UNSIGNED) AND id = ?');
    }
    $stmt->execute([qaMasterJson($profile), $accountId, $id]);
}

function qaMasterSettingsSave(PDO $db, string $accountId, stdClass $data, ?array $row): void
{
    qaMasterObject($data, ['settings']);
    $settings = qaMasterObject($data->settings ?? null, ['invoiceMetaPreviewMode']);
    if (property_exists($settings, 'invoiceMetaPreviewMode') &&
        !in_array($settings->invoiceMetaPreviewMode, ['realtime', 'confirmed'], true)) {
        qaMasterFail(422, 'プレビュー反映方法が不正です。');
    }
    $stmt = $db->prepare($row === null
        ? 'INSERT INTO invoice_qa_business_settings (settings_json, account_id) VALUES (?, CAST(? AS UNSIGNED))'
        : 'UPDATE invoice_qa_business_settings SET settings_json = ?, revision = revision + 1, updated_at = UTC_TIMESTAMP(6) WHERE account_id = CAST(? AS UNSIGNED)');
    $stmt->execute([qaMasterJson($settings), $accountId]);
}

function qaMasterDelete(PDO $db, string $resource, string $accountId, string $id): void
{
    if ($resource === 'issuers') {
        $stmt = $db->prepare('DELETE FROM invoice_qa_issuer_bank_accounts WHERE account_id = CAST(? AS UNSIGNED) AND issuer_id = ?');
        $stmt->execute([$accountId, $id]);
    }
    $stmt = $db->prepare('DELETE FROM ' . qaMasterTable($resource) . ' WHERE account_id = CAST(? AS UNSIGNED) AND id = ?');
    $stmt->execute([$accountId, $id]);
}

function qaMasterWrite(PDO $db, string $resource, string $accountId, ?array $config): array
{
    if (isset($_GET['id']) || isset($_GET['cursor'])) qaMasterFail(400, '管理操作の指定が不正です。');
    if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '', 2)[0])) !== 'application/json') qaMasterFail(415, '管理データはJSONで送信してください。');
    $body = file_get_contents('php://input', false, null, 0, QA_MASTER_MAX_BYTES + 1);
    if ($body === false) qaMasterFail(400, '管理データを受信できませんでした。');
    if (strlen($body) > QA_MASTER_MAX_BYTES) qaMasterFail(413, '管理データは256 KiBまでです。');
    $request = qaMasterObject(json_decode($body, false, 16, JSON_THROW_ON_ERROR), ['operations']);
    $operations = $request->operations ?? null;
    if (!is_array($operations) || !$operations || ($resource === 'business-settings' && count($operations) !== 1)) qaMasterFail(422, '管理操作の配列が不正です。');
    $db->beginTransaction();
    try {
        // Serialize master writes, including position allocation, with other writes using the account lock.
        $lock = $db->prepare('SELECT id FROM invoice_qa_registered_accounts WHERE id = CAST(? AS UNSIGNED) FOR UPDATE');
        $lock->execute([$accountId]);
        if ($lock->fetchColumn() === false) qaMasterFail(401, 'ログインしてください。');
        $seen = [];
        $records = [];
        $deleted = [];
        foreach ($operations as $operation) {
            $isSettings = $resource === 'business-settings';
            qaMasterObject($operation, $isSettings ? ['op', 'expectedRevision', 'data'] : ['op', 'id', 'expectedRevision', 'data']);
            $op = $operation->op ?? null;
            if (!in_array($op, ['create', 'update', 'delete'], true)) qaMasterFail(422, '管理操作の指定が不正です。');
            $id = $isSettings ? null : qaMasterId($operation->id ?? null, qaMasterPrefix($resource));
            $key = $id ?? 'settings';
            if (isset($seen[$key])) qaMasterFail(422, '同じ管理データへの操作が重複しています。');
            $seen[$key] = true;
            $row = qaMasterRow($db, $resource, $accountId, $id, true);
            if ($op === 'create') {
                if (property_exists($operation, 'expectedRevision')) qaMasterFail(422, '新規登録に更新番号は指定できません。');
                if ($row !== null) qaMasterFail(409, '管理データが既に登録されています。');
            } else {
                if (!qaInvoiceId($operation->expectedRevision ?? null)) qaMasterFail(422, '更新番号が不正です。');
                if ($row === null) qaMasterFail(404, '管理データが見つかりません。');
                if ((string) $row['revision'] !== $operation->expectedRevision) qaMasterFail(409, '管理データが更新されています。最新の内容を確認してください。');
            }
            if ($op === 'delete') {
                if (property_exists($operation, 'data')) qaMasterFail(422, '削除データの指定が不正です。');
                if ($isSettings) qaMasterSettingsSave($db, $accountId, (object) ['settings' => new stdClass()], $row);
                else {
                    qaMasterDelete($db, $resource, $accountId, $id);
                    $deleted[] = $id;
                    continue;
                }
            } else {
                $data = $operation->data ?? null;
                if (!$data instanceof stdClass) qaMasterFail(422, '管理データを指定してください。');
                match ($resource) {
                    'issuers' => qaMasterIssuerSave($db, $accountId, $id, $data, $row, $config),
                    'customers' => qaMasterCustomerSave($db, $accountId, $id, $data, $row),
                    'business-settings' => qaMasterSettingsSave($db, $accountId, $data, $row),
                };
            }
            $records[] = qaMasterRecord($db, $resource, $accountId, qaMasterRow($db, $resource, $accountId, $id));
        }
        $db->commit();
        return [count($operations) === 1 && $operations[0]->op === 'create' ? 201 : 200,
            ['records' => $records, 'deleted' => $deleted]];
    } catch (Throwable $error) {
        if ($db->inTransaction()) $db->rollBack();
        throw $error;
    }
}

function handleQaMasters(string $method, ?array $hostedConfig): never
{
    try {
        $accountId = (string) ($_SESSION['account']['id'] ?? '');
        if (!qaInvoiceId($accountId)) qaMasterFail(401, 'ログインしてください。');
        $csrf = $_SERVER['HTTP_X_INVOICE_CSRF'] ?? '';
        if (!is_string($csrf) || !is_string($_SESSION['csrf'] ?? null) || !hash_equals($_SESSION['csrf'], $csrf)) qaMasterFail(403, 'ログイン状態を確認できません。');
        $resource = $_GET['resource'] ?? null;
        if (!in_array($resource, ['issuers', 'customers', 'business-settings'], true) || array_diff(array_keys($_GET), ['mode', 'resource', 'id', 'cursor'])) {
            qaMasterFail(400, '管理データの指定が不正です。');
        }
        if (!in_array($method, ['GET', 'POST'], true)) qaMasterFail(405, 'この操作は実行できません。');
        $db = qaDatabase($hostedConfig);
        $db->exec("SET time_zone = '+00:00'");
        if ($method === 'GET') {
            $db->beginTransaction();
            try {
                $result = qaMasterGet($db, $resource, $accountId);
                $db->commit();
            } catch (Throwable $error) {
                if ($db->inTransaction()) $db->rollBack();
                throw $error;
            }
            qaInvoiceResponse(200, $result);
        }
        [$status, $result] = qaMasterWrite($db, $resource, $accountId, $hostedConfig);
        qaInvoiceResponse($status, $result);
    } catch (QaMasterError|QaImageError $error) {
        qaInvoiceResponse($error->status, ['error' => $error->getMessage()]);
    } catch (InvalidArgumentException|JsonException $error) {
        qaInvoiceResponse(422, ['error' => '管理データまたは画像参照が不正です。']);
    } catch (PDOException $error) {
        if ((int) ($error->errorInfo[1] ?? 0) === 1062) qaInvoiceResponse(409, ['error' => '管理IDが重複しています。']);
        qaInvoiceResponse(503, ['error' => '検証用の管理データ保存先を利用できません。']);
    } catch (Throwable) {
        qaInvoiceResponse(503, ['error' => '検証用の管理データ保存先を利用できません。']);
    }
}
