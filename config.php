<?php
// Configuração de conexão com o MySQL do XAMPP + controle de sessão/login.
ini_set('session.use_strict_mode', '1');
ini_set('session.use_only_cookies', '1');
$https = (!empty($_SERVER['HTTPS']) && strtolower((string)$_SERVER['HTTPS']) !== 'off')
    || strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'secure' => $https,
    'httponly' => true,
    'samesite' => 'Lax',
]);
session_start();
if (empty($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    if (!empty($_SESSION['usuario'])) session_regenerate_id(true);
}

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private, max-age=0');

// Este sistema usa a mesma origem para a interface e para a API; não habilite CORS amplo.
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($token) || !hash_equals($_SESSION['csrf_token'], $token)) {
        http_response_code(403);
        die(json_encode(['erro' => 'Verificação de segurança expirada. Atualize a página e tente novamente.']));
    }
}

$host   = 'localhost';
$dbname = 'rnc_sistema';
$user   = 'root';
$pass   = '';

try {
    $pdo = new PDO("mysql:host=$host;dbname=$dbname;charset=utf8mb4", $user, $pass);
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
} catch (PDOException $e) {
    http_response_code(500);
    error_log('[RNC banco] ' . $e->getMessage());
    die(json_encode(['erro' => 'Não foi possível conectar ao banco de dados.']));
}

// Retorna o usuário logado (ou null)
function usuarioLogado() {
    return $_SESSION['usuario'] ?? null;
}

// Bloqueia o acesso se não houver login ativo
function exigirLogin() {
    $u = usuarioLogado();
    if (!$u) {
        http_response_code(401);
        die(json_encode(['erro' => 'Sessão expirada. Faça login novamente.']));
    }
    return $u;
}

// Bloqueia o acesso se o usuário logado não for administrador
function exigirAdmin() {
    $u = exigirLogin();
    if ($u['perfil'] !== 'admin') {
        http_response_code(403);
        die(json_encode(['erro' => 'Ação restrita ao administrador da qualidade.']));
    }
    return $u;
}

// Bloqueio automático: RNC no setor (Etapa 3 — Tratamento) cujo prazo venceu sem o tratamento ser enviado.
function bloquearRncsVencidas($pdo) {
    $ids = $pdo->query(
        "SELECT id FROM rncs WHERE status IN ('classificada','em_tratamento')
         AND prazo_devolutiva IS NOT NULL AND prazo_devolutiva < CURDATE() AND devolutiva_em IS NULL"
    )->fetchAll(PDO::FETCH_COLUMN);
    if (!$ids) return;
    $upd  = $pdo->prepare("UPDATE rncs SET status = 'bloqueada', bloqueada_em = NOW() WHERE id = ? AND status IN ('classificada','em_tratamento')");
    $hist = $pdo->prepare("INSERT INTO rnc_historico (rnc_id, autor, acao) VALUES (?, 'Sistema', 'RNC bloqueada automaticamente — o prazo para o tratamento expirou')");
    foreach ($ids as $id) {
        $upd->execute([$id]);
        if ($upd->rowCount()) $hist->execute([$id]);
    }
}
