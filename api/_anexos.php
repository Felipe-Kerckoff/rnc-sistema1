<?php
// Funções compartilhadas de upload de evidências (fotos, vídeos e arquivos) da RNC.
const EXT_FOTO    = ['jpg', 'jpeg', 'png', 'gif', 'webp'];
const EXT_VIDEO   = ['mp4', 'mov', 'avi', 'webm'];
const EXT_ARQUIVO = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'txt', 'ppt', 'pptx', 'odt', 'ods'];

function validarUploadEvidencia($nomeOriginal, $tmpName, $tipo) {
    $permitidas = $tipo === 'foto' ? EXT_FOTO : ($tipo === 'video' ? EXT_VIDEO : EXT_ARQUIVO);
    $limites = ['foto' => 35, 'video' => 35, 'arquivo' => 20];
    $ext = strtolower(pathinfo((string)$nomeOriginal, PATHINFO_EXTENSION));
    if (!isset($limites[$tipo]) || !in_array($ext, $permitidas, true)
        || !is_uploaded_file($tmpName) || !is_file($tmpName)) return false;
    $tamanho = filesize($tmpName);
    if ($tamanho === false || $tamanho <= 0 || $tamanho > $limites[$tipo] * 1024 * 1024) return false;

    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($tmpName);
    $mimes = [
        'foto' => ['jpg'=>'image/jpeg','jpeg'=>'image/jpeg','png'=>'image/png','gif'=>'image/gif','webp'=>'image/webp'],
        'video' => ['mp4'=>['video/mp4','application/mp4'],'mov'=>['video/quicktime','video/mp4'],'avi'=>['video/x-msvideo','video/avi'],'webm'=>['video/webm']],
    ];
    if (isset($mimes[$tipo])) {
        $esperado = $mimes[$tipo][$ext] ?? [];
        if (!is_array($esperado)) $esperado = [$esperado];
        if (!in_array($mime, $esperado, true)) return false;
    }
    return true;
}

function salvarAnexoRnc($nomeOriginal, $tmpName, $rncId, $tipo, $pdo, $uploadDir) {
    $permitidas = $tipo === 'foto' ? EXT_FOTO : ($tipo === 'video' ? EXT_VIDEO : EXT_ARQUIVO);
    $ext = strtolower(pathinfo($nomeOriginal, PATHINFO_EXTENSION));
    if (!in_array($ext, $permitidas, true) || !validarUploadEvidencia($nomeOriginal, $tmpName, $tipo)) return false;
    $nomeArquivo = $tipo . '_' . bin2hex(random_bytes(16)) . '.' . $ext;
    if (move_uploaded_file($tmpName, $uploadDir . $nomeArquivo)) {
        $pdo->prepare("INSERT INTO rnc_anexos (rnc_id, tipo, caminho_arquivo, nome_original) VALUES (?, ?, ?, ?)")
            ->execute([$rncId, $tipo, 'uploads/' . $nomeArquivo, $nomeOriginal]);
        return true;
    }
    return false;
}

// Processa $_FILES['fotos'], $_FILES['video'] (ou 'videos') e $_FILES['arquivos']. Retorna quantos anexos foram salvos.
function processarUploadsRnc($pdo, $rncId, &$contagem = null) {
    $uploadDir = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'uploads' . DIRECTORY_SEPARATOR;
    if (!is_dir($uploadDir)) {
        mkdir($uploadDir, 0750, true);
    }
    $salvos = 0;
    $contagem = ['foto' => 0, 'video' => 0, 'arquivo' => 0];
    $mapa = ['fotos' => 'foto', 'videos' => 'video', 'arquivos' => 'arquivo'];
    foreach ($mapa as $campo => $tipo) {
        if (empty($_FILES[$campo]) || !is_array($_FILES[$campo]['name'])) continue;
        foreach ($_FILES[$campo]['name'] as $i => $nome) {
            if ($_FILES[$campo]['error'][$i] === UPLOAD_ERR_OK
                && salvarAnexoRnc($nome, $_FILES[$campo]['tmp_name'][$i], $rncId, $tipo, $pdo, $uploadDir)) {
                $salvos++;
                $contagem[$tipo]++;
            }
        }
    }
    // Campo único "video" (usado na abertura da RNC)
    if (!empty($_FILES['video']) && !is_array($_FILES['video']['name']) && $_FILES['video']['error'] === UPLOAD_ERR_OK) {
        if (salvarAnexoRnc($_FILES['video']['name'], $_FILES['video']['tmp_name'], $rncId, 'video', $pdo, $uploadDir)) {
            $salvos++;
            $contagem['video']++;
        }
    }
    return $salvos;
}
