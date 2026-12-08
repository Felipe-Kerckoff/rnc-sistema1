<?php
// Qualidade: edita os dados do Registro (informações da ocorrência) de uma RNC.
require '../config.php';
$admin = exigirAdmin();
$d = json_decode(file_get_contents('php://input'), true);

$id = (int) ($d['id'] ?? 0);
$stmt = $pdo->prepare("SELECT * FROM rncs WHERE id = ?");
$stmt->execute([$id]);
$atual = $stmt->fetch(PDO::FETCH_ASSOC);
if (!$atual) {
    http_response_code(404);
    die(json_encode(['erro' => 'RNC não encontrada.']));
}
if ($atual['status'] === 'concluida') {
    http_response_code(409);
    die(json_encode(['erro' => 'RNC concluída não pode mais ser editada.']));
}

$novo = [
    'titulo'                  => trim($d['titulo'] ?? ''),
    'descricao'               => trim($d['descricao'] ?? ''),
    'origem'                  => $d['origem'] ?? 'interna',
    'nome_fornecedor_cliente' => trim($d['nome_fornecedor_cliente'] ?? '') ?: null,
    'setor_origem'            => trim($d['setor_origem'] ?? ''),
    'local_ocorrencia'        => trim($d['local'] ?? ''),
    'codigo_produto'          => trim($d['codigo_produto'] ?? '') ?: null,
    'maquina_fabricada'       => trim($d['maquina_fabricada'] ?? '') ?: null,
    'descricao_produto'       => trim($d['descricao_produto'] ?? '') ?: null,
    'op_lote'                 => trim($d['op_lote'] ?? '') ?: null,
    'reincidente'             => !empty($d['reincidente']) ? 1 : 0,
    'rnc_anterior'            => trim($d['rnc_anterior'] ?? '') ?: null,
    'severidade'              => $d['severidade'] ?? 'media',
    'acao_imediata'           => trim($d['acao_imediata'] ?? '') ?: null,
];

if (!$novo['titulo'] || !$novo['descricao'] || !$novo['local_ocorrencia']) {
    http_response_code(400);
    die(json_encode(['erro' => 'Preencha título, descrição e local da ocorrência.']));
}
if (!in_array($novo['origem'], ['interna', 'fornecedor', 'cliente'], true)) $novo['origem'] = 'interna';
if (!in_array($novo['severidade'], ['baixa', 'media', 'alta'], true)) $novo['severidade'] = 'media';
$maquinasFabricadas = [
    'Batedeira de Manteiga', 'Central CIP', 'Cheesematic', 'Cutter Mixer',
    'Dreno Prensa Parcial', 'Dreno Prensa Total', 'Elevador e Alimentador',
    'Extrusora', 'Filadeira', 'Filtro Estático', 'Formadora de Blocos',
    'Fracionador', 'Hidrovia Aberta', 'Hidrovia Fechada', 'Lavadora de Caixas',
    'Seladora', 'Tanque de Encolhimento', 'Tanque de Fermentação', 'Triblender',
    'Túnel de Secagem',
];
if ($novo['maquina_fabricada'] !== null && !in_array($novo['maquina_fabricada'], $maquinasFabricadas, true)) {
    http_response_code(400);
    die(json_encode(['erro' => 'Selecione uma máquina válida do catálogo.']));
}
if ($novo['origem'] === 'interna') $novo['nome_fornecedor_cliente'] = null;
if (!$novo['reincidente']) $novo['rnc_anterior'] = null;

$rotulos = [
    'titulo' => 'título', 'descricao' => 'descrição', 'origem' => 'origem',
    'nome_fornecedor_cliente' => 'fornecedor/cliente', 'setor_origem' => 'setor de origem',
    'local_ocorrencia' => 'local', 'codigo_produto' => 'código do produto',
    'maquina_fabricada' => 'máquina fabricada relacionada',
    'descricao_produto' => 'descrição do produto', 'op_lote' => 'OP/lote',
    'reincidente' => 'reincidência', 'rnc_anterior' => 'RNC anterior',
    'severidade' => 'severidade', 'acao_imediata' => 'ação imediata',
];
$alterados = [];
foreach ($novo as $campo => $valor) {
    if ((string) ($atual[$campo] ?? '') !== (string) ($valor ?? '')) $alterados[] = $rotulos[$campo];
}
if (!$alterados) {
    echo json_encode(['sucesso' => true, 'alterados' => 0]);
    exit;
}

$sets = implode(', ', array_map(function ($c) { return "$c = ?"; }, array_keys($novo)));
$pdo->prepare("UPDATE rncs SET $sets WHERE id = ?")->execute(array_merge(array_values($novo), [$id]));

$pdo->prepare("INSERT INTO rnc_historico (rnc_id, autor, acao) VALUES (?, ?, ?)")
    ->execute([$id, $admin['nome'], 'Registro editado pela Qualidade — campos: ' . implode(', ', $alterados)]);

echo json_encode(['sucesso' => true, 'alterados' => count($alterados)]);
