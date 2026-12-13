<?php
header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');

echo json_encode([
    'status' => 'ok',
    'php' => PHP_MAJOR_VERSION . '.' . PHP_MINOR_VERSION,
    'pdo_mysql' => extension_loaded('pdo_mysql'),
]);
