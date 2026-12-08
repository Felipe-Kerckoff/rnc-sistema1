<?php
require '../config.php';
exigirAdmin();
bloquearRncsVencidas($pdo);

function dashDate($value): ?string {
    $value = trim((string)$value);
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) return null;
    [$year, $month, $day] = array_map('intval', explode('-', $value));
    return checkdate($month, $day, $year) ? $value : null;
}
function dashRows(PDO $pdo, string $sql, array $params = []): array {
    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    return $stmt->fetchAll(PDO::FETCH_ASSOC);
}
function dashPairs(PDO $pdo, string $sql, array $params = []): array {
    $result = [];
    foreach (dashRows($pdo, $sql, $params) as $row) {
        $values = array_values($row);
        $result[(string)$values[0]] = (int)$values[1];
    }
    return $result;
}

$periodo = (string)($_GET['periodo'] ?? '365');
if (!in_array($periodo, ['30','90','180','365','all','custom'], true)) $periodo = '365';
$today = date('Y-m-d');
$dataInicio = null;
$dataFim = null;
if ($periodo === 'custom') {
    $dataInicio = dashDate($_GET['data_inicio'] ?? '');
    $dataFim = dashDate($_GET['data_fim'] ?? '');
    if ($dataInicio && $dataFim && $dataInicio > $dataFim) [$dataInicio, $dataFim] = [$dataFim, $dataInicio];
} elseif ($periodo !== 'all') {
    $dataInicio = (new DateTimeImmutable($today))->modify('-' . ((int)$periodo - 1) . ' days')->format('Y-m-d');
    $dataFim = $today;
}

$where = [];
$params = [];
if ($dataInicio) { $where[] = 'data_abertura >= ?'; $params[] = $dataInicio . ' 00:00:00'; }
if ($dataFim) { $where[] = 'data_abertura < DATE_ADD(?, INTERVAL 1 DAY)'; $params[] = $dataFim; }
$exactFilters = [
    'maquina_fabricada' => 'maquina_fabricada',
    'setor_origem' => 'setor_origem',
    'setor_responsavel' => 'setor_responsavel',
    'categoria' => 'categoria',
    'severidade' => 'severidade',
    'origem' => 'origem',
    'responsavel_tratamento' => 'responsavel_tratamento',
];
$emptyMarkers = [
    'maquina_fabricada' => '__sem_maquina__',
    'setor_responsavel' => '__nao_definido__',
    'categoria' => '__nao_classificada__',
    'severidade' => '__nao_informada__',
];
$filters = [];
foreach ($exactFilters as $key => $column) {
    $value = trim((string)($_GET[$key] ?? ''));
    $filters[$key] = $value;
    if ($value === '') continue;
    if (isset($emptyMarkers[$key]) && $value === $emptyMarkers[$key]) $where[] = "($column IS NULL OR TRIM($column) = '')";
    else { $where[] = "$column = ?"; $params[] = $value; }
}
$status = trim((string)($_GET['status'] ?? ''));
if (in_array($status, ['aberta','classificada','aguardando_verificacao','concluida','bloqueada'], true)) {
    if ($status === 'classificada') $where[] = "status IN ('classificada','em_tratamento')";
    else { $where[] = 'status = ?'; $params[] = $status; }
} else $status = '';
$filters['status'] = $status;
$reincidente = (string)($_GET['reincidente'] ?? '');
if (!in_array($reincidente, ['', '0', '1'], true)) $reincidente = '';
if ($reincidente !== '') { $where[] = 'reincidente = ?'; $params[] = (int)$reincidente; }
$filters['reincidente'] = $reincidente;
$reaberta = (string)($_GET['reaberta'] ?? '');
if (!in_array($reaberta, ['', '0', '1'], true)) $reaberta = '';
if ($reaberta !== '') $where[] = $reaberta === '1' ? 'reaberturas > 0' : 'reaberturas = 0';
$filters['reaberta'] = $reaberta;
$soAtrasadas = (string)($_GET['atrasadas'] ?? '') === '1';
if ($soAtrasadas) $where[] = "prazo_tratamento IS NOT NULL AND prazo_tratamento < CURDATE() AND status NOT IN ('concluida','bloqueada')";
$filters['atrasadas'] = $soAtrasadas ? '1' : '';
$whereSql = $where ? 'WHERE ' . implode(' AND ', $where) : '';

$options = [
    'maquinas' => $pdo->query("SELECT DISTINCT COALESCE(NULLIF(TRIM(maquina_fabricada), ''), '__sem_maquina__') FROM rncs ORDER BY 1")->fetchAll(PDO::FETCH_COLUMN),
    'setores_origem' => $pdo->query("SELECT DISTINCT NULLIF(TRIM(setor_origem), '') FROM rncs WHERE NULLIF(TRIM(setor_origem), '') IS NOT NULL ORDER BY 1")->fetchAll(PDO::FETCH_COLUMN),
    'setores_responsaveis' => $pdo->query("SELECT DISTINCT COALESCE(NULLIF(TRIM(setor_responsavel), ''), '__nao_definido__') FROM rncs ORDER BY 1")->fetchAll(PDO::FETCH_COLUMN),
    'categorias' => $pdo->query("SELECT DISTINCT COALESCE(NULLIF(TRIM(categoria), ''), '__nao_classificada__') FROM rncs ORDER BY 1")->fetchAll(PDO::FETCH_COLUMN),
    'severidades' => $pdo->query("SELECT DISTINCT COALESCE(NULLIF(TRIM(severidade), ''), '__nao_informada__') FROM rncs ORDER BY 1")->fetchAll(PDO::FETCH_COLUMN),
    'responsaveis' => $pdo->query("SELECT DISTINCT NULLIF(TRIM(responsavel_tratamento), '') FROM rncs WHERE NULLIF(TRIM(responsavel_tratamento), '') IS NOT NULL ORDER BY 1")->fetchAll(PDO::FETCH_COLUMN),
];

$porStatus = dashPairs($pdo, "SELECT status, COUNT(*) total FROM rncs $whereSql GROUP BY status", $params);
$porStatus['classificada'] = (int)($porStatus['classificada'] ?? 0) + (int)($porStatus['em_tratamento'] ?? 0);
unset($porStatus['em_tratamento']);
$porSetor = dashPairs($pdo, "SELECT COALESCE(NULLIF(TRIM(setor_origem), ''), 'Não informado') setor, COUNT(*) total FROM rncs $whereSql GROUP BY setor ORDER BY total DESC", $params);
$porSetorResponsavel = dashPairs($pdo, "SELECT COALESCE(NULLIF(TRIM(setor_responsavel), ''), 'Não definido') setor, COUNT(*) total FROM rncs $whereSql GROUP BY setor ORDER BY total DESC", $params);
$porCategoria = dashPairs($pdo, "SELECT COALESCE(NULLIF(TRIM(categoria), ''), 'Não classificada') categoria, COUNT(*) total FROM rncs $whereSql GROUP BY 1 ORDER BY total DESC", $params);
$porSeveridade = dashPairs($pdo, "SELECT COALESCE(NULLIF(TRIM(severidade), ''), 'Não informada') severidade, COUNT(*) total FROM rncs $whereSql GROUP BY 1 ORDER BY total DESC", $params);
$porOrigem = dashPairs($pdo, "SELECT COALESCE(NULLIF(TRIM(origem), ''), 'Não informada') origem, COUNT(*) total FROM rncs $whereSql GROUP BY 1 ORDER BY total DESC", $params);
$porMes = dashPairs($pdo, "SELECT DATE_FORMAT(data_abertura, '%Y-%m') mes, COUNT(*) total FROM rncs $whereSql GROUP BY mes ORDER BY mes ASC", $params);
$diasSemana = dashRows($pdo, "SELECT DAYOFWEEK(data_abertura) dia_num, COUNT(*) total FROM rncs $whereSql GROUP BY dia_num ORDER BY dia_num ASC", $params);
$diaLabels = [1 => 'Domingo', 2 => 'Segunda', 3 => 'Terça', 4 => 'Quarta', 5 => 'Quinta', 6 => 'Sexta', 7 => 'Sábado'];
$porDiaSemana = [];
foreach ($diasSemana as $row) $porDiaSemana[$diaLabels[(int)$row['dia_num']] ?? 'Outro'] = (int)$row['total'];

$maquinas = dashRows($pdo, "SELECT
    COALESCE(NULLIF(TRIM(maquina_fabricada), ''), 'Não informada') maquina,
    COUNT(*) total,
    SUM(status = 'aberta') abertas,
    SUM(status IN ('classificada','em_tratamento')) em_tratamento,
    SUM(status = 'aguardando_verificacao') em_verificacao,
    SUM(status = 'concluida') concluidas,
    SUM(status = 'bloqueada') bloqueadas,
    SUM(prazo_tratamento IS NOT NULL AND prazo_tratamento < CURDATE() AND status NOT IN ('concluida','bloqueada')) atrasadas,
    SUM(reincidente = 1) reincidentes,
    SUM(reaberturas > 0) reabertas,
    ROUND(AVG(CASE WHEN concluida_em IS NOT NULL THEN TIMESTAMPDIFF(HOUR, data_abertura, concluida_em) / 24 END), 1) tempo_medio_dias,
    SUM(verificacao_eficaz = 1) verificacoes_eficazes,
    SUM(verificacao_eficaz IS NOT NULL) verificacoes_realizadas,
    SUM(status = 'concluida' AND prazo_tratamento IS NOT NULL AND concluida_em IS NOT NULL) conclusoes_com_prazo,
    SUM(status = 'concluida' AND prazo_tratamento IS NOT NULL AND concluida_em IS NOT NULL AND DATE(concluida_em) <= prazo_tratamento) concluidas_no_prazo
    FROM rncs $whereSql GROUP BY maquina ORDER BY total DESC, maquina ASC", $params);
$porMaquina = [];
$topMaquinas = [];
foreach ($maquinas as $index => $row) {
    $porMaquina[$row['maquina']] = (int)$row['total'];
    if ($index < 5 && $row['maquina'] !== 'Não informada') $topMaquinas[] = $row['maquina'];
}
$severityRows = dashRows($pdo, "SELECT COALESCE(NULLIF(TRIM(maquina_fabricada), ''), 'Não informada') maquina, COALESCE(NULLIF(TRIM(severidade), ''), 'Não informada') severidade, COUNT(*) total FROM rncs $whereSql GROUP BY 1, 2", $params);
$maquinasPorSeveridade = [];
foreach ($severityRows as $row) $maquinasPorSeveridade[$row['maquina']][$row['severidade']] = (int)$row['total'];
$serieMaquinaMes = [];
if ($topMaquinas) {
    $in = implode(',', array_fill(0, count($topMaquinas), '?'));
    $seriesParams = array_merge($params, $topMaquinas);
    $seriesWhere = $where ? $whereSql . ' AND ' : 'WHERE ';
    $seriesRows = dashRows($pdo, "SELECT maquina_fabricada maquina, DATE_FORMAT(data_abertura, '%Y-%m') mes, COUNT(*) total FROM rncs $seriesWhere maquina_fabricada IN ($in) GROUP BY maquina, mes ORDER BY mes ASC", $seriesParams);
    foreach ($seriesRows as $row) $serieMaquinaMes[$row['maquina']][$row['mes']] = (int)$row['total'];
}

$resumoRows = dashRows($pdo, "SELECT
    COUNT(*) total,
    SUM(status = 'aberta') abertas,
    SUM(status IN ('classificada','em_tratamento')) em_tratamento,
    SUM(status = 'aguardando_verificacao') em_verificacao,
    SUM(status = 'concluida') concluidas,
    SUM(status = 'bloqueada') bloqueadas,
    SUM(prazo_tratamento IS NOT NULL AND prazo_tratamento < CURDATE() AND status NOT IN ('concluida','bloqueada')) atrasadas,
    SUM(reaberturas > 0) reaberturas,
    SUM(reincidente = 1) reincidentes,
    SUM(maquina_fabricada IS NULL OR TRIM(maquina_fabricada) = '') sem_maquina,
    SUM(devolutiva_em IS NOT NULL) devolutivas_recebidas,
    SUM(devolutiva_em IS NOT NULL AND prazo_devolutiva IS NOT NULL AND DATE(devolutiva_em) <= prazo_devolutiva) devolutivas_no_prazo,
    SUM(verificacao_eficaz IS NOT NULL) verificacoes_realizadas,
    SUM(verificacao_eficaz = 1) verificacoes_eficazes,
    SUM(status = 'concluida' AND prazo_tratamento IS NOT NULL AND concluida_em IS NOT NULL) conclusoes_com_prazo,
    SUM(status = 'concluida' AND prazo_tratamento IS NOT NULL AND concluida_em IS NOT NULL AND DATE(concluida_em) <= prazo_tratamento) conclusoes_no_prazo,
    ROUND(AVG(CASE WHEN concluida_em IS NOT NULL THEN TIMESTAMPDIFF(HOUR, data_abertura, concluida_em) / 24 END), 1) tempo_medio_dias,
    ROUND(AVG(CASE WHEN devolutiva_em IS NOT NULL THEN TIMESTAMPDIFF(HOUR, data_abertura, devolutiva_em) / 24 END), 1) tempo_medio_devolutiva_dias,
    ROUND(AVG(CASE WHEN status NOT IN ('concluida','bloqueada') THEN TIMESTAMPDIFF(HOUR, data_abertura, NOW()) / 24 END), 1) idade_media_abertas_dias
    FROM rncs $whereSql", $params);
$r = $resumoRows[0] ?? [];
$total = (int)($r['total'] ?? 0);
$devolutivas = (int)($r['devolutivas_recebidas'] ?? 0);
$verificacoes = (int)($r['verificacoes_realizadas'] ?? 0);
$conclusoesComPrazo = (int)($r['conclusoes_com_prazo'] ?? 0);
$concluidas = (int)($r['concluidas'] ?? 0);
$pct = static function ($part, $whole): float { return $whole ? round(((float)$part / (float)$whole) * 100, 1) : 0.0; };

echo json_encode([
    'periodo' => ['tipo' => $periodo, 'data_inicio' => $dataInicio, 'data_fim' => $dataFim],
    'filtros' => $filters, 'opcoes_filtros' => $options,
    'por_status' => $porStatus, 'por_setor' => $porSetor, 'por_setor_responsavel' => $porSetorResponsavel,
    'por_categoria' => $porCategoria, 'por_severidade' => $porSeveridade, 'por_origem' => $porOrigem,
    'por_mes' => $porMes, 'por_dia_semana' => $porDiaSemana, 'por_maquina' => $porMaquina,
    'maquinas' => $maquinas, 'maquinas_por_severidade' => $maquinasPorSeveridade, 'serie_maquina_mes' => $serieMaquinaMes,
    'total_geral' => $total, 'abertas' => (int)($r['abertas'] ?? 0), 'em_tratamento' => (int)($r['em_tratamento'] ?? 0),
    'em_verificacao' => (int)($r['em_verificacao'] ?? 0), 'concluidas' => $concluidas, 'bloqueadas' => (int)($r['bloqueadas'] ?? 0),
    'atrasadas' => (int)($r['atrasadas'] ?? 0), 'reaberturas' => (int)($r['reaberturas'] ?? 0), 'reincidentes' => (int)($r['reincidentes'] ?? 0), 'sem_maquina' => (int)($r['sem_maquina'] ?? 0),
    'devolutivas_recebidas' => $devolutivas, 'taxa_devolutiva_no_prazo' => $pct($r['devolutivas_no_prazo'] ?? 0, $devolutivas),
    'tempo_medio_devolutiva_dias' => isset($r['tempo_medio_devolutiva_dias']) ? (float)$r['tempo_medio_devolutiva_dias'] : 0,
    'tempo_medio_dias' => isset($r['tempo_medio_dias']) ? (float)$r['tempo_medio_dias'] : 0,
    'idade_media_abertas_dias' => isset($r['idade_media_abertas_dias']) ? (float)$r['idade_media_abertas_dias'] : 0,
    'taxa_conclusao' => $pct($concluidas, $total), 'taxa_atraso' => $pct($r['atrasadas'] ?? 0, $total),
    'taxa_verificacao_eficaz' => $pct($r['verificacoes_eficazes'] ?? 0, $verificacoes),
    'taxa_conclusao_no_prazo' => $pct($r['conclusoes_no_prazo'] ?? 0, $conclusoesComPrazo),
], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
