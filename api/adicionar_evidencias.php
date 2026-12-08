<?php
// Qualidade: adiciona fotos, vídeos e arquivos a uma RNC já aberta.
require '../config.php';
require_once '_anexos.php';
$admin = exigirAdmin();

$rncId = (int) ($_POST['rnc_id'] ?? 0);
$stmt = $pdo->prepare("SELECT id FROM rncs WHERE id = ?");
$stmt->execute([$rncId]);
if (!$stmt->fetch()) {
    http_response_code(404);
    die(json_encode(['erro' => 'RNC não encontrada.']));
}

$salvos = processarUploadsRnc($pdo, $rncId);
if ($salvos === 0) {
    http_response_code(400);
    die(json_encode(['erro' => 'Nenhum arquivo válido foi enviado. Confira o formato e o tamanho (limite do servidor).']));
}

$pdo->prepare("INSERT INTO rnc_historico (rnc_id, autor, acao) VALUES (?, ?, ?)")
    ->execute([$rncId, $admin['nome'], "Evidências adicionadas pela Qualidade ({$salvos} arquivo(s))"]);

echo json_encode(['sucesso' => true, 'salvos' => $salvos]);
