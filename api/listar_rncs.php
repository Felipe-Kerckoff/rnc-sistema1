<?php
require '../config.php';
$u = exigirLogin();

// ---- Filtros (todos opcionais) ----
$busca      = trim($_GET['busca'] ?? '');
$setor      = trim($_GET['setor'] ?? '');
$categoria  = trim($_GET['categoria'] ?? '');
$severidade = trim($_GET['severidade'] ?? '');
$status     = trim($_GET['status'] ?? '');
$origem     = trim($_GET['origem'] ?? '');
$dataIni    = trim($_GET['data_inicio'] ?? '');
$dataFim    = trim($_GET['data_fim'] ?? '');
$atrasadas  = isset($_GET['atrasadas']) && $_GET['atrasadas'] === '1';
$pagina     = max(1, (int) ($_GET['pagina'] ?? 1));
$porPagina  = 20;

$where = [];
$params = [];

if ($u['perfil'] !== 'admin') {
    // Usuário comum vê as próprias RNCs e também as RNCs encaminhadas ao seu setor.
    $where[] = '(r.usuario_id = ? OR r.setor_responsavel = ?)';
    $params[] = $u['id'];
    $params[] = $u['setor'];
}
if ($busca !== '') {
    $where[] = '(r.titulo LIKE ? OR r.descricao LIKE ?)';
    $params[] = "%$busca%";
    $params[] = "%$busca%";
}
if ($setor !== '') { $where[] = 'r.setor_origem = ?'; $params[] = $setor; }
if ($categoria !== '') { $where[] = 'r.categoria = ?'; $params[] = $categoria; }
if ($severidade !== '') { $where[] = 'r.severidade = ?'; $params[] = $severidade; }
if ($status === 'classificada') { $where[] = "r.status IN ('classificada','em_tratamento')"; }
elseif ($status !== '') { $where[] = 'r.status = ?'; $params[] = $status; }
if ($origem !== '') { $where[] = 'r.origem = ?'; $params[] = $origem; }
if ($dataIni !== '') { $where[] = 'DATE(r.data_abertura) >= ?'; $params[] = $dataIni; }
if ($dataFim !== '') { $where[] = 'DATE(r.data_abertura) <= ?'; $params[] = $dataFim; }
if ($atrasadas) {
    $where[] = "r.prazo_tratamento IS NOT NULL AND r.prazo_tratamento < CURDATE() AND r.status != 'concluida'";
}

$whereSql = count($where) ? ('WHERE ' . implode(' AND ', $where)) : '';

// total para paginação
$stmtTotal = $pdo->prepare("SELECT COUNT(*) FROM rncs r $whereSql");
$stmtTotal->execute($params);
$total = (int) $stmtTotal->fetchColumn();

$offset = ($pagina - 1) * $porPagina;
$sql = "SELECT r.*, ua.nome AS autor_nome,
        CONCAT(YEAR(r.data_abertura), '-', LPAD(r.id, 3, '0')) AS numero_rnc
        FROM rncs r JOIN usuarios ua ON ua.id = r.usuario_id
        $whereSql
        ORDER BY r.data_abertura DESC
        LIMIT $porPagina OFFSET $offset";
$stmt = $pdo->prepare($sql);
$stmt->execute($params);
$rncs = $stmt->fetchAll(PDO::FETCH_ASSOC);

$hoje = date('Y-m-d');
$ids = array_map('intval', array_column($rncs, 'id'));
$anexosPorRnc = $historicoPorRnc = $devolutivasPorRnc = [];
foreach ($rncs as &$rnc) {
    if ($rnc['status'] === 'em_tratamento') { $rnc['status'] = 'classificada'; } // legado: mesma etapa (Tratamento)
    $rnc['anexos'] = [];
    $rnc['historico'] = [];
    $rnc['devolutivas'] = [];

    $rnc['atrasada'] = $rnc['prazo_tratamento'] && $rnc['prazo_tratamento'] < $hoje && !in_array($rnc['status'], ['concluida', 'bloqueada'], true);
    $rnc['devolutiva_atrasada'] = $rnc['prazo_devolutiva'] && !$rnc['devolutiva_em'] && $rnc['prazo_devolutiva'] < $hoje;
}
unset($rnc);

if ($ids) {
    $in = implode(',', array_fill(0, count($ids), '?'));
    $stAnexos = $pdo->prepare("SELECT id, rnc_id, tipo, nome_original FROM rnc_anexos WHERE rnc_id IN ($in) ORDER BY id");
    $stAnexos->execute($ids);
    foreach ($stAnexos->fetchAll(PDO::FETCH_ASSOC) as $a) {
        $a['caminho_arquivo'] = 'api/anexo.php?origem=rnc&id=' . (int)$a['id'];
        $anexosPorRnc[$a['rnc_id']][] = $a;
    }
    $stHist = $pdo->prepare("SELECT rnc_id, autor, acao, comentario, data FROM rnc_historico WHERE rnc_id IN ($in) ORDER BY data ASC, id ASC");
    $stHist->execute($ids);
    foreach ($stHist->fetchAll(PDO::FETCH_ASSOC) as $h) $historicoPorRnc[$h['rnc_id']][] = $h;
    $stDev = $pdo->prepare("SELECT rnc_id, autor_nome, mensagem, data FROM rnc_devolutivas WHERE rnc_id IN ($in) ORDER BY data ASC, id ASC");
    $stDev->execute($ids);
    foreach ($stDev->fetchAll(PDO::FETCH_ASSOC) as $d) $devolutivasPorRnc[$d['rnc_id']][] = $d;
}
foreach ($rncs as &$rnc) {
    $rnc['anexos'] = $anexosPorRnc[$rnc['id']] ?? [];
    $rnc['historico'] = $historicoPorRnc[$rnc['id']] ?? [];
    $rnc['devolutivas'] = $devolutivasPorRnc[$rnc['id']] ?? [];
}
unset($rnc);

echo json_encode([
    'rncs' => $rncs,
    'total' => $total,
    'pagina' => $pagina,
    'por_pagina' => $porPagina,
    'total_paginas' => max(1, (int) ceil($total / $porPagina)),
]);
