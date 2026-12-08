<?php
// Entrega anexos somente a usuários que já podem visualizar o registro correspondente.
require '../config.php';
$u = exigirLogin();
$id = filter_input(INPUT_GET, 'id', FILTER_VALIDATE_INT) ?: 0;
$origem = $_GET['origem'] ?? '';
if (!$id || !in_array($origem, ['rnc', 'melhoria'], true)) {
    http_response_code(400);
    exit('Solicitação inválida.');
}

if ($origem === 'rnc') {
    $st = $pdo->prepare('SELECT a.caminho_arquivo, a.nome_original, a.tipo, r.usuario_id, r.setor_responsavel AS setor FROM rnc_anexos a JOIN rncs r ON r.id = a.rnc_id WHERE a.id = ?');
} else {
    $st = $pdo->prepare('SELECT a.caminho_arquivo, a.nome_original, a.tipo, m.usuario_id, m.setor FROM melhoria_anexos a JOIN melhorias m ON m.id = a.melhoria_id WHERE a.id = ?');
}
$st->execute([$id]);
$anexo = $st->fetch(PDO::FETCH_ASSOC);
if (!$anexo) { http_response_code(404); exit('Anexo não encontrado.'); }
$admin = ($u['perfil'] ?? '') === 'admin';
$dono = (int)$anexo['usuario_id'] === (int)$u['id'];
$doSetor = !empty($u['setor']) && $u['setor'] === $anexo['setor'];
if (!$admin && !$dono && !$doSetor) { http_response_code(403); exit('Acesso negado.'); }

$raizUploads = realpath(dirname(__DIR__) . DIRECTORY_SEPARATOR . 'uploads');
$nomeArquivo = basename(str_replace('\\', '/', (string)$anexo['caminho_arquivo']));
$caminho = $raizUploads ? realpath($raizUploads . DIRECTORY_SEPARATOR . $nomeArquivo) : false;
$prefixo = $raizUploads ? rtrim(strtolower(str_replace('\\', '/', $raizUploads)), '/') . '/' : '';
$normalizado = $caminho ? strtolower(str_replace('\\', '/', $caminho)) : '';
if (!$caminho || !is_file($caminho) || strpos($normalizado, $prefixo) !== 0) {
    http_response_code(404);
    exit('Arquivo indisponível.');
}

$mime = (new finfo(FILEINFO_MIME_TYPE))->file($caminho) ?: 'application/octet-stream';
$tamanho = filesize($caminho);
$ext = strtolower(pathinfo($nomeArquivo, PATHINFO_EXTENSION));
$inline = in_array($anexo['tipo'], ['foto', 'video'], true)
    || ($anexo['tipo'] === 'arquivo' && in_array($ext, ['pdf', 'txt', 'csv'], true));
$nomeSeguro = basename((string)$anexo['nome_original']);
$fallback = preg_replace('/[^A-Za-z0-9._-]/', '_', $nomeSeguro) ?: 'anexo';
header('Content-Type: ' . $mime);
header('Content-Disposition: ' . ($inline ? 'inline' : 'attachment') . '; filename="' . $fallback . '"; filename*=UTF-8\'\'' . rawurlencode($nomeSeguro));
header('X-Content-Type-Options: nosniff');
header('Cache-Control: private, no-store, max-age=0');
header('Accept-Ranges: bytes');
header('X-Frame-Options: SAMEORIGIN');
if ($tamanho === false) { http_response_code(500); exit('Não foi possível ler o arquivo.'); }

$inicio = 0;
$fim = $tamanho - 1;
$range = $_SERVER['HTTP_RANGE'] ?? '';
if ($range !== '') {
    if (!preg_match('/^bytes=(\d*)-(\d*)$/', $range, $m) || ($m[1] === '' && $m[2] === '')) {
        header('Content-Range: bytes */' . $tamanho);
        http_response_code(416);
        exit;
    }
    if ($m[1] === '') {
        $sufixo = min((int)$m[2], $tamanho);
        $inicio = $tamanho - $sufixo;
    } else {
        $inicio = (int)$m[1];
        if ($m[2] !== '') $fim = min((int)$m[2], $fim);
    }
    if ($inicio > $fim || $inicio >= $tamanho) {
        header('Content-Range: bytes */' . $tamanho);
        http_response_code(416);
        exit;
    }
    http_response_code(206);
    header("Content-Range: bytes $inicio-$fim/$tamanho");
}

$comprimento = $fim - $inicio + 1;
header('Content-Length: ' . $comprimento);
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'HEAD') exit;
$fp = fopen($caminho, 'rb');
if (!$fp) { http_response_code(500); exit; }
fseek($fp, $inicio);
while ($comprimento > 0 && !feof($fp)) {
    $bloco = fread($fp, min(8192, $comprimento));
    if ($bloco === false || $bloco === '') break;
    echo $bloco;
    $comprimento -= strlen($bloco);
}
fclose($fp);
