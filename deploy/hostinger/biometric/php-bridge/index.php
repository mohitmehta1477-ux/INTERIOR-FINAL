<?php

declare(strict_types=1);

// Device-only front controller for bio.interiorhomeexpert.com.
// It never executes or forwards the original path into the CRM application.
const BIOMETRIC_NODE_ENDPOINT = 'https://crm.interiorhomeexpert.com/api/public/biometric/bridge';
const BIOMETRIC_MAX_BODY = 65536;
const BIOMETRIC_MAX_URI = 1900;
const BIOMETRIC_RATE_MAX = 120;
const BIOMETRIC_RATE_WINDOW = 60;

function biometricReply(int $status, string $message): void
{
    http_response_code($status);
    header_remove('X-Powered-By');
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    header('X-Robots-Tag: noindex');
    header('Content-Length: ' . strlen($message));
    echo $message;
    exit;
}

function biometricLog(string $category): void
{
    // Deliberately exclude URLs, query strings, bodies, headers, IPs and secrets.
    error_log('biometric bridge: ' . $category);
}

function biometricCidrMatch(string $ip, string $cidr): bool
{
    $parts = explode('/', $cidr, 2);
    if (count($parts) !== 2 || filter_var($parts[0], FILTER_VALIDATE_IP) === false) {
        return false;
    }
    $ipBinary = inet_pton($ip);
    $subnetBinary = inet_pton($parts[0]);
    if ($ipBinary === false || $subnetBinary === false || strlen($ipBinary) !== strlen($subnetBinary)) {
        return false;
    }
    $maximum = strlen($ipBinary) * 8;
    if (!ctype_digit($parts[1])) {
        return false;
    }
    $prefix = (int) $parts[1];
    if ($prefix < 0 || $prefix > $maximum) {
        return false;
    }
    $wholeBytes = intdiv($prefix, 8);
    $remainingBits = $prefix % 8;
    if ($wholeBytes > 0 && substr($ipBinary, 0, $wholeBytes) !== substr($subnetBinary, 0, $wholeBytes)) {
        return false;
    }
    if ($remainingBits === 0) {
        return true;
    }
    $mask = 0xFF << (8 - $remainingBits);
    return (ord($ipBinary[$wholeBytes]) & $mask) === (ord($subnetBinary[$wholeBytes]) & $mask);
}

function biometricIpAllowed(string $ip, array $rules): bool
{
    // An empty list permits initial protocol discovery; add the fixed office IP afterward.
    if (count($rules) === 0) {
        return true;
    }
    foreach ($rules as $rule) {
        if (!is_string($rule)) {
            continue;
        }
        if ($rule === $ip || (str_contains($rule, '/') && biometricCidrMatch($ip, $rule))) {
            return true;
        }
    }
    return false;
}

function biometricRateLimit(string $ip, string $privateDirectory): bool
{
    $directory = $privateDirectory . '/bio-bridge-rate';
    if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) {
        return false;
    }
    $handle = fopen($directory . '/' . hash('sha256', $ip) . '.json', 'c+');
    if ($handle === false || !flock($handle, LOCK_EX)) {
        if (is_resource($handle)) {
            fclose($handle);
        }
        return false;
    }

    $now = time();
    $raw = stream_get_contents($handle);
    $state = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
    if (!is_array($state) || !isset($state['start'], $state['count']) || $now - (int) $state['start'] >= BIOMETRIC_RATE_WINDOW) {
        $state = ['start' => $now, 'count' => 0];
    }
    $state['count'] = (int) $state['count'] + 1;
    $allowed = $state['count'] <= BIOMETRIC_RATE_MAX;
    rewind($handle);
    ftruncate($handle, 0);
    $encoded = json_encode($state);
    $written = is_string($encoded) && fwrite($handle, $encoded) === strlen($encoded);
    fflush($handle);
    flock($handle, LOCK_UN);
    fclose($handle);
    return $written && $allowed;
}

$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? ''));
if (!in_array($method, ['GET', 'POST', 'PUT'], true)) {
    biometricReply(405, 'Method Not Allowed');
}

$remoteIp = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
if (filter_var($remoteIp, FILTER_VALIDATE_IP) === false) {
    biometricReply(400, 'Bad Request');
}

$documentRoot = realpath((string) ($_SERVER['DOCUMENT_ROOT'] ?? __DIR__));
if ($documentRoot === false) {
    biometricLog('document-root-invalid');
    biometricReply(503, 'Service Unavailable');
}
$environmentConfig = getenv('BIOMETRIC_BRIDGE_CONFIG');
$configPath = is_string($environmentConfig) && $environmentConfig !== ''
    ? $environmentConfig
    : dirname($documentRoot, 2) . '/private/bio-bridge-config.php';
$realConfigPath = realpath($configPath);
if ($realConfigPath === false || !is_file($realConfigPath)) {
    biometricLog('config-missing');
    biometricReply(503, 'Service Unavailable');
}
$publicRoot = dirname($documentRoot);
if ($realConfigPath === $publicRoot || str_starts_with($realConfigPath, $publicRoot . DIRECTORY_SEPARATOR)) {
    biometricLog('config-inside-public-root');
    biometricReply(503, 'Service Unavailable');
}

try {
    $config = require $realConfigPath;
} catch (Throwable $error) {
    biometricLog('config-invalid');
    biometricReply(503, 'Service Unavailable');
}
if (!is_array($config)) {
    biometricLog('config-invalid');
    biometricReply(503, 'Service Unavailable');
}
$secret = $config['shared_secret'] ?? '';
$allowedIps = $config['allowed_ips'] ?? [];
if (!is_string($secret) || strlen($secret) < 32 || !is_array($allowedIps)) {
    biometricLog('config-invalid');
    biometricReply(503, 'Service Unavailable');
}
if (!biometricIpAllowed($remoteIp, $allowedIps)) {
    biometricReply(403, 'Forbidden');
}
if (!biometricRateLimit($remoteIp, dirname($realConfigPath))) {
    biometricReply(429, 'Too Many Requests');
}

$requestUri = (string) ($_SERVER['REQUEST_URI'] ?? '/');
if (strlen($requestUri) > BIOMETRIC_MAX_URI || preg_match('/[\x00-\x1F\x7F]/', $requestUri) === 1) {
    biometricReply(414, 'URI Too Long');
}
$uriParts = explode('?', $requestUri, 2);
$originalPath = $uriParts[0];
$query = $uriParts[1] ?? '';
if (!str_starts_with($originalPath, '/')) {
    biometricReply(400, 'Bad Request');
}

$contentLength = $_SERVER['CONTENT_LENGTH'] ?? null;
if ($contentLength !== null && (!ctype_digit((string) $contentLength) || (int) $contentLength > BIOMETRIC_MAX_BODY)) {
    biometricReply(413, 'Payload Too Large');
}
$body = file_get_contents('php://input', false, null, 0, BIOMETRIC_MAX_BODY + 1);
if (!is_string($body)) {
    biometricLog('body-read-failed');
    biometricReply(400, 'Bad Request');
}
if (strlen($body) > BIOMETRIC_MAX_BODY) {
    biometricReply(413, 'Payload Too Large');
}

$timestamp = (string) time();
$bodyHash = hash('sha256', $body);
$message = implode("\n", [$timestamp, $method, $originalPath, $query, $remoteIp, $bodyHash]);
$signature = hash_hmac('sha256', $message, $secret);
$headers = [
    'Expect:',
    'X-Biometric-Timestamp: ' . $timestamp,
    'X-Biometric-Signature: ' . $signature,
    'X-Biometric-Original-Path: ' . $originalPath,
    'X-Biometric-Device-IP: ' . $remoteIp,
];
foreach (['CONTENT_TYPE' => 'Content-Type', 'HTTP_ACCEPT' => 'Accept', 'HTTP_USER_AGENT' => 'User-Agent'] as $serverKey => $headerName) {
    $value = $_SERVER[$serverKey] ?? null;
    if (is_string($value) && $value !== '' && strlen($value) <= 1000 && preg_match('/[\r\n]/', $value) !== 1) {
        $headers[] = $headerName . ': ' . $value;
    }
}

if (!function_exists('curl_init')) {
    biometricLog('curl-unavailable');
    biometricReply(503, 'Service Unavailable');
}
$curl = curl_init(BIOMETRIC_NODE_ENDPOINT . ($query !== '' ? '?' . $query : ''));
if ($curl === false) {
    biometricLog('curl-init-failed');
    biometricReply(503, 'Service Unavailable');
}
curl_setopt_array($curl, [
    CURLOPT_POSTFIELDS => $body,
    CURLOPT_CUSTOMREQUEST => $method,
    CURLOPT_HTTPHEADER => $headers,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 15,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_SSL_VERIFYPEER => true,
    CURLOPT_SSL_VERIFYHOST => 2,
    CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
    CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS,
    CURLOPT_ENCODING => '',
]);
$upstreamBody = curl_exec($curl);
$upstreamStatus = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
$upstreamFailed = $upstreamBody === false;
curl_close($curl);

// Only the receiver's neutral OK is exposed; never proxy arbitrary CRM content or headers.
if (!$upstreamFailed && $upstreamStatus === 403) {
    biometricReply(403, 'Forbidden');
}
if (!$upstreamFailed && $upstreamStatus === 429) {
    biometricReply(429, 'Too Many Requests');
}
if ($upstreamFailed || $upstreamStatus !== 200 || trim((string) $upstreamBody) !== 'OK') {
    biometricLog($upstreamFailed ? 'upstream-unavailable' : 'upstream-rejected');
    biometricReply(502, 'Bad Gateway');
}
biometricReply(200, 'OK');
