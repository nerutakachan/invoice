<?php
declare(strict_types=1);

if (realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    http_response_code(404);
    exit;
}

const QA_IMAGE_MAX_BYTES = 16 * 1024 * 1024;
const QA_IMAGE_MAX_PIXELS = 16_000_000;
const QA_IMAGE_MEMORY_BUDGET = 192 * 1024 * 1024;
const QA_IMAGE_MEMORY_RESERVE = 16 * 1024 * 1024;

final class QaImageError extends RuntimeException
{
    public function __construct(public readonly int $status, string $message)
    {
        parent::__construct($message);
    }
}

function qaImageFail(int $status, string $message): never
{
    throw new QaImageError($status, $message);
}

function qaImageResponse(int $status, array $body): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=UTF-8');
    echo json_encode($body, JSON_THROW_ON_ERROR);
    exit;
}

function qaImageId(mixed $value): string
{
    if (!is_string($value) || !preg_match('/\A[0-9a-f]{32}\z/', $value)) {
        qaImageFail(400, '画像IDの形式が不正です。');
    }
    return $value;
}

function qaImagePathKey(string $path): string
{
    return PHP_OS_FAMILY === 'Windows' ? strtolower(rtrim(str_replace('\\', '/', $path), '/')) : rtrim($path, '/');
}

function qaImagePathInside(string $path, string $parent): bool
{
    $path = qaImagePathKey($path);
    $parent = qaImagePathKey($parent);
    return $path === $parent || str_starts_with($path, $parent . '/');
}

function qaImageDirectory(mixed $configured, ?string $hostedPublic): string
{
    if (!is_string($configured) || $configured === '' || str_contains($configured, "\0") ||
        !(str_starts_with($configured, '/') || (PHP_OS_FAMILY === 'Windows' && preg_match('~\A[A-Za-z]:[/\\\\]~', $configured)))) {
        qaImageFail(503, '画像の保存先を利用できません。');
    }
    clearstatcache(true);
    $root = realpath($configured);
    if ($root === false || qaImagePathKey($root) !== qaImagePathKey($configured) ||
        is_link($configured) || !is_dir($root) || !is_writable($root)) {
        qaImageFail(503, '画像の保存先を利用できません。');
    }
    if (PHP_OS_FAMILY !== 'Windows' && (($permissions = @fileperms($root)) === false || ($permissions & 0022) !== 0)) {
        qaImageFail(503, '画像の保存先を利用できません。');
    }
    $publicRoots = [$_SERVER['DOCUMENT_ROOT'] ?? '', __DIR__];
    if ($hostedPublic !== null) $publicRoots[] = $hostedPublic;
    foreach ($publicRoots as $public) {
        $resolved = $public === '' ? false : realpath($public);
        if ($resolved === false || qaImagePathInside($root, $resolved) || qaImagePathInside($resolved, $root)) {
            qaImageFail(503, '画像の保存先を利用できません。');
        }
    }
    return $root;
}

function qaImageAccountDirectory(string $root, string $accountId, bool $create): string
{
    $directory = $root . DIRECTORY_SEPARATOR . 'account-' . $accountId;
    if ($create && !is_dir($directory)) {
        @mkdir($directory, 0700);
    }
    clearstatcache(true);
    $resolved = realpath($directory);
    if ($resolved === false || is_link($directory) || !is_dir($directory) ||
        qaImagePathKey($resolved) !== qaImagePathKey($directory)) {
        qaImageFail(503, '画像の保存先を利用できません。');
    }
    if (PHP_OS_FAMILY !== 'Windows' && (($permissions = @fileperms($directory)) === false || ($permissions & 0077) !== 0)) {
        qaImageFail(503, '画像の保存先を利用できません。');
    }
    return $directory;
}

function qaImageIniBytes(string $name): ?int
{
    $value = trim((string) ini_get($name));
    if ($value === '-1') return null;
    if (!preg_match('/\A([0-9]+)\s*([KMG]?)\z/i', $value, $match)) {
        qaImageFail(503, '画像の検査環境を利用できません。');
    }
    $factor = match (strtoupper($match[2])) { 'K' => 1024, 'M' => 1048576, 'G' => 1073741824, default => 1 };
    if ((float) $match[1] > intdiv(PHP_INT_MAX, $factor)) return PHP_INT_MAX;
    $bytes = (int) $match[1] * $factor;
    return $bytes === 0 && $name === 'post_max_size' ? null : $bytes;
}

function qaImageByteLimit(): int
{
    return min(QA_IMAGE_MAX_BYTES, qaImageIniBytes('post_max_size') ?? QA_IMAGE_MAX_BYTES);
}

function qaImagePixelLimit(int $bytes): int
{
    // Reserve working memory, allow two compressed copies and two RGBA buffers.
    $budget = min(QA_IMAGE_MEMORY_BUDGET, qaImageIniBytes('memory_limit') ?? QA_IMAGE_MEMORY_BUDGET);
    $available = $budget - memory_get_usage(true) - QA_IMAGE_MEMORY_RESERVE - 2 * $bytes;
    return min(QA_IMAGE_MAX_PIXELS, max(0, intdiv($available, 8)));
}

function qaImageInspect(string $file, string $mime, int $bytes, ?string $kind): array
{
    $formats = [
        'image/png' => [IMAGETYPE_PNG, 'imagecreatefrompng'],
        'image/jpeg' => [IMAGETYPE_JPEG, 'imagecreatefromjpeg'],
        'image/webp' => [IMAGETYPE_WEBP, 'imagecreatefromwebp'],
        'image/gif' => [IMAGETYPE_GIF, 'imagecreatefromgif'],
        'image/bmp' => [IMAGETYPE_BMP, 'imagecreatefrombmp'],
    ];
    if (!isset($formats[$mime]) || ($kind !== null && $mime !== 'image/png')) {
        qaImageFail(415, '対応する画像形式を指定してください。');
    }
    [$type, $decoder] = $formats[$mime];
    $size = @getimagesize($file);
    if ($size === false || $size[2] !== $type || $size[0] < 1 || $size[1] < 1) {
        qaImageFail(422, '画像の形式または内容を確認できません。');
    }
    [$width, $height] = $size;
    $pixels = qaImagePixelLimit($bytes);
    if ($height > intdiv($pixels, $width)) {
        qaImageFail(413, '画像の画素数が現在の検査上限を超えています。');
    }
    if ($kind !== null && ($width > ($kind === 'logo' ? 750 : 709) || $height > ($kind === 'logo' ? 350 : 709))) {
        qaImageFail(422, '加工済み画像の寸法が上限を超えています。');
    }
    if (!function_exists($decoder)) qaImageFail(503, '画像のデコード環境を利用できません。');
    // GD can return a partially decoded image after a warning. Reject it.
    $warning = false;
    set_error_handler(static function () use (&$warning): bool { $warning = true; return true; });
    try {
        $image = $decoder($file);
    } finally {
        restore_error_handler();
    }
    if ($warning || $image === false || imagesx($image) !== $width || imagesy($image) !== $height) {
        qaImageFail(422, '画像を正常に読み込めませんでした。');
    }
    unset($image);
    $hash = @hash_file('sha256', $file);
    if ($hash === false) qaImageFail(503, '画像を検査できませんでした。');
    return ['sha256' => $hash, 'mime' => $mime, 'byteLength' => $bytes, 'width' => $width, 'height' => $height];
}

function qaImageReceive(string $directory, ?string $kind): array
{
    $limit = qaImageByteLimit();
    $length = (string) ($_SERVER['CONTENT_LENGTH'] ?? '');
    if ($length !== '' && (!ctype_digit($length) || (float) $length > $limit)) {
        qaImageFail(413, '画像の容量が現在の上限を超えています。');
    }
    $mime = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '', 2)[0]));
    $temporary = $directory . DIRECTORY_SEPARATOR . '.upload-' . bin2hex(random_bytes(16));
    $output = @fopen($temporary, 'x+b');
    if ($output === false) qaImageFail(503, '画像を書き込めませんでした。');
    try {
        if (!@chmod($temporary, 0600)) qaImageFail(503, '画像を書き込めませんでした。');
        $input = @fopen('php://input', 'rb');
        if ($input === false) qaImageFail(400, '画像を受信できませんでした。');
        try {
            $bytes = @stream_copy_to_stream($input, $output, $limit + 1);
        } finally {
            fclose($input);
        }
        if ($bytes === false || !@fflush($output) || !@fsync($output)) qaImageFail(503, '画像を書き込めませんでした。');
        if ($bytes > $limit) qaImageFail(413, '画像の容量が現在の上限を超えています。');
        if ($bytes === 0 || ($length !== '' && $bytes !== (int) $length)) qaImageFail(400, '画像を受信できませんでした。');
        fclose($output);
        $output = null;
        return [$temporary, qaImageInspect($temporary, $mime, $bytes, $kind)];
    } catch (Throwable $error) {
        if (is_resource($output)) fclose($output);
        @unlink($temporary);
        throw $error;
    }
}

function qaImageFile(string $directory, string $hash): string
{
    if (!preg_match('/\A[0-9a-f]{64}\z/', $hash)) qaImageFail(503, '画像の管理情報が不正です。');
    return $directory . DIRECTORY_SEPARATOR . $hash . '.bin';
}

/** Open and verify the same file handle that will be served. */
function qaImageOpen(string $directory, array $asset)
{
    $file = qaImageFile($directory, $asset['sha256']);
    if (is_link($file) || !is_file($file)) qaImageFail(503, '保存済み画像を確認できません。');
    $handle = @fopen($file, 'rb');
    if ($handle === false) qaImageFail(503, '保存済み画像を確認できません。');
    try {
        $stat = fstat($handle);
        if ($stat === false || ($stat['mode'] & 0170000) !== 0100000 ||
            $stat['size'] !== (int) $asset['byteLength']) {
            qaImageFail(503, '保存済み画像を確認できません。');
        }
        $hash = hash_init('sha256');
        if (hash_update_stream($hash, $handle, (int) $asset['byteLength'] + 1) !== (int) $asset['byteLength'] ||
            !hash_equals($asset['sha256'], hash_final($hash)) || !rewind($handle)) {
            qaImageFail(503, '保存済み画像を確認できません。');
        }
        return $handle;
    } catch (Throwable $error) {
        fclose($handle);
        throw $error;
    }
}

function qaImageCheckFile(string $directory, array $asset): void
{
    fclose(qaImageOpen($directory, $asset));
}

function qaImagePublish(string $directory, string $temporary, array $asset): void
{
    $file = qaImageFile($directory, $asset['sha256']);
    // Hard link publishes a fully written file atomically without overwriting.
    if (!file_exists($file) && !is_link($file) && !@link($temporary, $file)) {
        if (!file_exists($file) && !is_link($file)) qaImageFail(503, '画像を書き込めませんでした。');
    }
    qaImageCheckFile($directory, $asset);
}

function qaImageSelectAsset(PDO $db, string $accountId, string $field, string $value): ?array
{
    if (!in_array($field, ['id', 'sha256'], true)) throw new LogicException('Invalid image lookup');
    $stmt = $db->prepare('SELECT id, sha256, mime, byte_length AS byteLength, width, height, is_original AS isOriginal
        FROM invoice_qa_image_assets WHERE account_id = CAST(? AS UNSIGNED) AND ' . $field . ' = ?');
    $stmt->execute([$accountId, $value]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if ($row === false) return null;
    foreach (['byteLength', 'width', 'height'] as $key) $row[$key] = (int) $row[$key];
    $row['isOriginal'] = (bool) $row['isOriginal'];
    return $row;
}

function qaImageAsset(PDO $db, string $accountId, string $id): array
{
    $asset = qaImageSelectAsset($db, $accountId, 'id', $id);
    if ($asset === null) qaImageFail(404, '画像が見つかりません。');
    return $asset;
}

function qaImageVersion(PDO $db, string $accountId, string $root, string $id): array
{
    $stmt = $db->prepare('SELECT id, kind, original_id, processed_id FROM invoice_qa_image_versions
        WHERE account_id = CAST(? AS UNSIGNED) AND id = ?');
    $stmt->execute([$accountId, $id]);
    $version = $stmt->fetch(PDO::FETCH_ASSOC);
    if ($version === false) qaImageFail(404, '画像が見つかりません。');
    $original = qaImageAsset($db, $accountId, $version['original_id']);
    $processed = qaImageAsset($db, $accountId, $version['processed_id']);
    $directory = qaImageAccountDirectory($root, $accountId, false);
    qaImageCheckFile($directory, $original);
    qaImageCheckFile($directory, $processed);
    return ['id' => $id, 'kind' => $version['kind'], 'original' => $original, 'processed' => $processed];
}

function qaImageRegisterAsset(PDO $db, string $accountId, string $directory, string $temporary, array $metadata, bool $original): array
{
    $existing = qaImageSelectAsset($db, $accountId, 'sha256', $metadata['sha256']);
    if ($existing !== null) {
        foreach ($metadata as $key => $value) {
            if ($existing[$key] !== $value) qaImageFail(503, '保存済み画像の管理情報が一致しません。');
        }
        qaImageCheckFile($directory, $existing);
        if ($original && !$existing['isOriginal']) {
            $db->prepare('UPDATE invoice_qa_image_assets SET is_original = 1 WHERE account_id = CAST(? AS UNSIGNED) AND id = ?')
                ->execute([$accountId, $existing['id']]);
            $existing['isOriginal'] = true;
        }
        return $existing;
    }
    qaImagePublish($directory, $temporary, $metadata);
    $id = bin2hex(random_bytes(16));
    $db->prepare('INSERT INTO invoice_qa_image_assets (id, account_id, sha256, mime, byte_length, width, height, is_original)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        ->execute([$id, $accountId, $metadata['sha256'], $metadata['mime'], $metadata['byteLength'],
            $metadata['width'], $metadata['height'], $original ? 1 : 0]);
    return ['id' => $id] + $metadata + ['isOriginal' => $original];
}

function qaImageRegister(PDO $db, string $accountId, string $directory, ?string $originalId, ?string $kind): array
{
    if ($originalId !== null) {
        $original = qaImageAsset($db, $accountId, $originalId);
        if (!$original['isOriginal']) qaImageFail(404, '原画像が見つかりません。');
        qaImageCheckFile($directory, $original);
    }
    [$temporary, $metadata] = qaImageReceive($directory, $kind);
    try {
        $db->beginTransaction();
        // Serialize registrations within an account, including dedup and file publishing.
        $lock = $db->prepare('SELECT id FROM invoice_qa_registered_accounts WHERE id = CAST(? AS UNSIGNED) FOR UPDATE');
        $lock->execute([$accountId]);
        if ($lock->fetchColumn() === false) qaImageFail(401, 'ログインしてください。');
        if ($originalId !== null) {
            $original = qaImageAsset($db, $accountId, $originalId);
            if (!$original['isOriginal']) qaImageFail(404, '原画像が見つかりません。');
            qaImageCheckFile($directory, $original);
            // Allow EXIF-oriented JPEG dimensions, never enlarge the selected raster.
            $fits = $metadata['width'] <= $original['width'] && $metadata['height'] <= $original['height'];
            $rotated = $original['mime'] === 'image/jpeg' &&
                $metadata['width'] <= $original['height'] && $metadata['height'] <= $original['width'];
            if (!$fits && !$rotated) qaImageFail(422, '加工済み画像が原画像の寸法を超えています。');
        }
        $asset = qaImageRegisterAsset($db, $accountId, $directory, $temporary, $metadata, $originalId === null);
        if ($originalId === null) {
            $result = ['asset' => $asset];
        } else {
            $stmt = $db->prepare('SELECT id FROM invoice_qa_image_versions
                WHERE account_id = CAST(? AS UNSIGNED) AND original_id = ? AND processed_id = ? AND kind = ?');
            $stmt->execute([$accountId, $originalId, $asset['id'], $kind]);
            $id = $stmt->fetchColumn();
            if ($id === false) {
                $id = bin2hex(random_bytes(16));
                $db->prepare('INSERT INTO invoice_qa_image_versions (id, account_id, original_id, processed_id, kind)
                    VALUES (?, ?, ?, ?, ?)')->execute([$id, $accountId, $originalId, $asset['id'], $kind]);
            }
            $result = ['version' => ['id' => $id, 'kind' => $kind, 'original' => $original, 'processed' => $asset]];
        }
        $db->commit();
        return $result;
    } catch (Throwable $error) {
        if ($db->inTransaction()) $db->rollBack();
        // A fully published unreferenced file may remain; never delete a shared
        // file or expose it without a committed database row. Retry can reuse it.
        throw $error;
    } finally {
        @unlink($temporary);
    }
}

function handleQaImages(string $method, ?array $hostedConfig, ?string $hostedPublic): never
{
    try {
        $accountId = (string) ($_SESSION['account']['id'] ?? '');
        if (!preg_match('/\A[1-9][0-9]{0,19}\z/', $accountId)) qaImageFail(401, 'ログインしてください。');
        $csrf = $_SERVER['HTTP_X_INVOICE_CSRF'] ?? '';
        if (!is_string($csrf) || !is_string($_SESSION['csrf'] ?? null) || !hash_equals($_SESSION['csrf'], $csrf)) {
            qaImageFail(403, 'ログイン状態を確認できません。');
        }
        $action = $_GET['action'] ?? null;
        if ($method === 'POST' && !in_array($action, ['original', 'processed'], true) ||
            $method === 'GET' && !in_array($action, ['asset', 'content', 'version', 'hash'], true)) {
            qaImageFail(400, '画像操作の指定が不正です。');
        }
        $id = $method === 'GET' && $action !== 'hash' ? qaImageId($_GET['id'] ?? null) : null;
        $hash = $action === 'hash' ? ($_GET['sha256'] ?? null) : null;
        if ($action === 'hash' && (!is_string($hash) || !preg_match('/\A[0-9a-f]{64}\z/', $hash))) {
            qaImageFail(400, '画像ハッシュの形式が不正です。');
        }
        $originalId = $action === 'processed' ? qaImageId($_GET['originalId'] ?? null) : null;
        $kind = $action === 'processed' ? ($_GET['kind'] ?? null) : null;
        if ($action === 'processed' && !in_array($kind, ['logo', 'seal'], true)) qaImageFail(400, '画像用途の指定が不正です。');

        $root = qaImageDirectory($hostedConfig === null ? getenv('INVOICE_CLOUD_QA_IMAGE_DIRECTORY') :
            ($hostedConfig['image_storage_directory'] ?? null), $hostedPublic);
        $db = qaDatabase($hostedConfig);
        if ($method === 'POST') {
            // Check the original owner before creating a directory or accepting bytes.
            if ($originalId !== null) {
                $original = qaImageAsset($db, $accountId, $originalId);
                if (!$original['isOriginal']) qaImageFail(404, '原画像が見つかりません。');
            }
            $directory = qaImageAccountDirectory($root, $accountId, true);
            qaImageResponse(200, qaImageRegister($db, $accountId, $directory, $originalId, $kind));
        }
        if ($action === 'version') {
            qaImageResponse(200, ['version' => qaImageVersion($db, $accountId, $root, $id)]);
        }
        $asset = $action === 'hash' ? qaImageSelectAsset($db, $accountId, 'sha256', $hash) : qaImageAsset($db, $accountId, $id);
        if ($asset === null) qaImageFail(404, '画像が見つかりません。');
        $directory = qaImageAccountDirectory($root, $accountId, false);
        if ($action === 'asset' || $action === 'hash') {
            qaImageCheckFile($directory, $asset);
            qaImageResponse(200, ['asset' => $asset]);
        }
        if (!in_array($asset['mime'], ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'], true)) {
            qaImageFail(503, '画像の管理情報が不正です。');
        }
        $handle = qaImageOpen($directory, $asset);
        header('Content-Type: ' . $asset['mime']);
        header('Content-Length: ' . $asset['byteLength']);
        header('Content-Disposition: attachment');
        fpassthru($handle);
        fclose($handle);
        exit;
    } catch (QaImageError $error) {
        qaImageResponse($error->status, ['error' => $error->getMessage()]);
    } catch (Throwable) {
        qaImageResponse(503, ['error' => '検証用の画像保存先を利用できません。']);
    }
}
