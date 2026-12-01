/**
 * AutoTrack Pro — bateria E2E completa (API).
 *
 * Sobe um banco temporário (autotrack_pro_e2e) a partir de database/schema.sql,
 * inicia uma instância da API na porta 3999 apontando para esse banco, exercita
 * todos os módulos/perfis/isolamento e, ao final, derruba a API e o banco.
 *
 * Uso: npm run test:e2e
 *
 * O banco real configurado em backend/.env nunca é alterado: o teste cria e
 * derruba um banco próprio (autotrack_pro_e2e) e uma API na porta 3999.
 */
import mysql from 'mysql2/promise';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const { config } = await import('../src/config/env.js');

const TEST_DB = 'autotrack_pro_e2e';
const TEST_PORT = 3999;
const BASE = `http://127.0.0.1:${TEST_PORT}/api`;
const RUN = Date.now().toString().slice(-5);
const PLACA = `QA${RUN}`.slice(0, 7).padEnd(7, '9');
const PLACA_QA2 = `QB${RUN}`.slice(0, 7).padEnd(7, '8');
const EMAIL_QA_CLIENTE = `qa.cliente.${RUN}@example.test`;
const EMAIL_QA_FUNC = `qa.func.${RUN}@example.test`;
const EMAIL_QA_OFICINA = `qa.oficina.${RUN}@example.test`;
const EMAIL_QA_OFICINA2 = `qa.oficina2.${RUN}@example.test`;
const EMAIL_PUBLIC_OFICINA = `qa.publica.${RUN}@example.test`;
const CNPJ_QA = `77.777.${RUN.slice(0, 3)}/0001-${RUN.slice(3)}`;
const CNPJ_PUBLIC = `66.666.${RUN.slice(0, 3)}/0001-${RUN.slice(3)}`;

const results = [];
let currentSection = 'Geral';
const ctx = { tokens: {}, counts: {} };

function section(name) {
  currentSection = name;
  console.log(`\n### ${name}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function eq(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label}: esperado ${JSON.stringify(expected)}, recebido ${JSON.stringify(actual)}`);
  }
}

function num(value) {
  return Number(value);
}

async function test(name, fn) {
  try {
    await fn();
    results.push({ section: currentSection, name, ok: true });
    console.log(`  [OK] ${name}`);
  } catch (error) {
    results.push({ section: currentSection, name, ok: false, error: error.message });
    console.log(`  [FALHOU] ${name} -> ${error.message}`);
  }
}

async function call(method, endpoint, { token, body, raw } = {}) {
  const headers = {};
  if (body !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${BASE}${endpoint}`, {
    method,
    headers,
    body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: response.status, body: json };
}

async function expectStatus(response, expected, label) {
  if (response.status !== expected) {
    throw new Error(`${label}: HTTP ${response.status} (esperado ${expected}) — ${JSON.stringify(response.body).slice(0, 400)}`);
  }
  return response.body;
}

async function expectOk(response, label = 'requisição') {
  const body = await expectStatus(response, 200, label);
  assert(body.success === true, `${label}: success deveria ser true`);
  return body.data;
}

async function expectCreated(response, label = 'criação') {
  const body = await expectStatus(response, 201, label);
  assert(body.success === true, `${label}: success deveria ser true`);
  assert(typeof body.message === 'string' && body.message.length > 0, `${label}: mensagem de confirmação ausente`);
  return body.data;
}

async function expectFail(response, expected, label) {
  const body = await expectStatus(response, expected, label);
  assert(body.success === false, `${label}: success deveria ser false`);
  assert(typeof body.message === 'string' && body.message.length > 0, `${label}: mensagem de erro ausente`);
  return body;
}

async function login(email, senha) {
  const response = await call('POST', '/auth/login', { body: { email, senha } });
  const data = await expectOk(response, `login ${email}`);
  assert(typeof data.token === 'string', `login ${email}: token ausente`);
  return { ...data, response };
}

/* ------------------------------------------------------------------ */
/* Infra: banco de teste + API isolada                                */
/* ------------------------------------------------------------------ */
/** Divide o dump respeitando o comando DELIMITER (necessário para os triggers). */
function splitSqlStatements(sql) {
  const statements = [];
  let delimiter = ';';
  let buffer = '';
  for (const line of sql.split(/\r?\n/)) {
    const delimiterMatch = line.match(/^\s*DELIMITER\s+(\S+)\s*$/i);
    if (delimiterMatch) {
      delimiter = delimiterMatch[1];
      continue;
    }
    buffer += `${line}\n`;
    if (line.trimEnd().endsWith(delimiter)) {
      const statement = buffer.trimEnd().slice(0, -delimiter.length).trim();
      if (statement) statements.push(statement);
      buffer = '';
    }
  }
  const rest = buffer.trim();
  if (rest) statements.push(rest);
  return statements;
}

async function setupDatabase() {
  const connection = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
  });
  await connection.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);

  const schema = fs.readFileSync(path.join(ROOT, '..', 'database', 'schema.sql'), 'utf8')
    .replaceAll('autotrack_pro', TEST_DB);
  for (const statement of splitSqlStatements(schema)) {
    await connection.query(statement);
  }
  await connection.end();
}

async function dropDatabase() {
  const connection = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
  });
  await connection.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``);
  await connection.end();
}

let serverLog = '';
let serverProcess = null;

async function startServer() {
  serverProcess = spawn(process.execPath, ['src/server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      DB_NAME: TEST_DB,
      NODE_ENV: 'test',
      CORS_ORIGIN: '*',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  serverProcess.stdout.on('data', (chunk) => { serverLog += chunk.toString(); });
  serverProcess.stderr.on('data', (chunk) => { serverLog += chunk.toString(); });

  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (serverProcess.exitCode !== null) {
      throw new Error(`API encerrou ao iniciar (exit ${serverProcess.exitCode}). Log:\n${serverLog}`);
    }
    try {
      const response = await fetch(`${BASE}/health`);
      if (response.ok) return;
    } catch { /* aguardando subir */ }
    await delay(500);
  }
  throw new Error(`API não respondeu em ${TEST_PORT}. Log:\n${serverLog}`);
}

async function stopServer() {
  if (!serverProcess || serverProcess.exitCode !== null) return;
  serverProcess.kill();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (serverProcess.exitCode !== null) return;
    await delay(250);
  }
  serverProcess.kill('SIGKILL');
}

/* ------------------------------------------------------------------ */
/* Execução                                                           */
/* ------------------------------------------------------------------ */
async function run() {
  section('1. Infraestrutura e autenticação');

  await test('GET /health responde com serviço ativo', async () => {
    const body = await expectStatus(await call('GET', '/health'), 200, 'health');
    assert(body.success === true, 'health.success deveria ser true');
    assert(String(body.service).includes('AutoTrack'), 'nome do serviço inesperado');
  });

  const creds = [
    ['admin', 'admin@autotrackpro.com', 'Admin@123', 'admin_geral'],
    ['of1', 'oficina1@autotrackpro.com', 'Oficina@123', 'admin_oficina'],
    ['of2', 'oficina2@autotrackpro.com', 'Oficina@123', 'admin_oficina'],
    ['func1', 'func1@autotrackpro.com', 'Func@123', 'funcionario'],
    ['func2', 'func2@autotrackpro.com', 'Func@123', 'funcionario'],
    ['cli1', 'cliente1@autotrackpro.com', 'Cliente@123', 'cliente'],
    ['cli2', 'cliente2@autotrackpro.com', 'Cliente@123', 'cliente'],
  ];

  for (const [key, email, senha, perfil] of creds) {
    await test(`Login ${perfil} (${email})`, async () => {
      const session = await login(email, senha);
      eq(session.user.perfil, perfil, 'perfil');
      ctx.tokens[key] = session.token;
      ctx[key] = session.user;
    });
  }

  await test('Login com senha incorreta retorna 401', async () => {
    const response = await call('POST', '/auth/login', { body: { email: 'admin@autotrackpro.com', senha: 'errada' } });
    await expectFail(response, 401, 'login inválido');
  });

  await test('Login sem e-mail/senha retorna 400', async () => {
    await expectFail(await call('POST', '/auth/login', { body: {} }), 400, 'login vazio');
  });

  await test('/auth/me devolve o perfil correto de cada sessão', async () => {
    const expected = { admin: 'admin_geral', of1: 'admin_oficina', of2: 'admin_oficina', func1: 'funcionario', func2: 'funcionario', cli1: 'cliente', cli2: 'cliente' };
    for (const [key, perfil] of Object.entries(expected)) {
      const me = await expectOk(await call('GET', '/auth/me', { token: ctx.tokens[key] }), `me ${key}`);
      eq(me.perfil, perfil, `me ${key}`);
    }
    const meCli = await expectOk(await call('GET', '/auth/me', { token: ctx.tokens.cli1 }));
    assert(meCli.cliente && meCli.cliente.id, 'me cliente deveria trazer dados do cliente');
    const meOf = await expectOk(await call('GET', '/auth/me', { token: ctx.tokens.of1 }));
    assert(meOf.oficina && meOf.oficina.id === 1, 'me admin_oficina deveria trazer a oficina');
  });

  await test('/auth/me sem token e com token inválido retorna 401', async () => {
    await expectFail(await call('GET', '/auth/me'), 401, 'sem token');
    await expectFail(await call('GET', '/auth/me', { token: 'token.invalido.aqui' }), 401, 'token inválido');
  });

  section('2. RBAC e bloqueios de rota');

  const rbacCases = [
    ['GET', '/usuarios', 'cli1', 403, 'cliente não lista usuários'],
    ['GET', '/usuarios', 'of1', 403, 'oficina não lista usuários'],
    ['GET', '/clientes', 'of1', 403, 'oficina não lista todos os clientes'],
    ['GET', '/clientes', 'cli1', 403, 'cliente não lista todos os clientes'],
    ['GET', '/estoque', 'cli1', 403, 'cliente não acessa estoque'],
    ['GET', '/estoque', 'admin', 403, 'admin geral não acessa estoque operacional'],
    ['GET', '/funcionarios', 'cli1', 403, 'cliente não lista funcionários'],
    ['GET', '/funcionarios', 'admin', 403, 'admin geral não lista funcionários operacionais'],
    ['POST', '/funcionarios', 'func1', 403, 'funcionário não cria funcionário'],
    ['POST', '/oficinas', 'of1', 403, 'admin de oficina não cria oficina'],
    ['POST', '/oficinas', 'func1', 403, 'funcionário não cria oficina'],
    ['GET', '/dashboard/oficina', 'cli1', 403, 'cliente não vê dashboard de oficina'],
    ['GET', '/dashboard/cliente', 'of1', 403, 'oficina não vê dashboard de cliente'],
    ['GET', '/dashboard/global', 'of1', 403, 'oficina não vê dashboard global'],
    ['POST', '/os', 'cli1', 403, 'cliente não abre OS'],
    ['POST', '/contatos', 'cli1', 201, null], // sanidade: contato é público (não deve ser bloqueado)
  ];

  for (const [method, endpoint, key, expected, label] of rbacCases) {
    if (!label) continue;
    await test(label, async () => {
      const body = ['POST', 'PATCH', 'PUT'].includes(method) ? {} : undefined;
      const response = await call(method, endpoint, { token: ctx.tokens[key], body });
      if (expected === 403) await expectFail(response, 403, label);
    });
  }

  await test('Rotas protegidas sem token retornam 401', async () => {
    for (const endpoint of ['/veiculos', '/os', '/orcamentos', '/agendamentos', '/dashboard/global', '/historico/me']) {
      await expectFail(await call('GET', endpoint), 401, `sem token ${endpoint}`);
    }
  });

  section('3. Cadastro público (cliente e oficina)');

  await test('Cadastro de cliente valida e-mail, senha e campos obrigatórios', async () => {
    await expectFail(await call('POST', '/auth/cadastro/cliente', {
      body: { nome: 'QA', email: 'email-invalido', senha: '123456', telefone: '11999999999' },
    }), 400, 'e-mail inválido');
    await expectFail(await call('POST', '/auth/cadastro/cliente', {
      body: { nome: 'QA', email: `qa.${RUN}@example.test`, senha: '123', telefone: '11999999999' },
    }), 400, 'senha curta');
    await expectFail(await call('POST', '/auth/cadastro/cliente', {
      body: { nome: 'QA', email: `qa.${RUN}@example.test`, senha: '123456' },
    }), 400, 'telefone ausente');
  });

  await test('Cadastro público de cliente cria usuário+cliente e devolve sessão', async () => {
    const response = await call('POST', '/auth/cadastro/cliente', {
      body: {
        nome: 'QA Cliente E2E',
        email: EMAIL_QA_CLIENTE,
        senha: 'Senha@123',
        telefone: '(11) 90000-0000',
        cpf: '000.000.000-00',
        endereco: 'Rua QA, 100',
      },
    });
    const data = await expectCreated(response, 'cadastro cliente');
    assert(data.token, 'token ausente');
    eq(data.user.perfil, 'cliente', 'perfil do cadastro');
    assert(data.user.clienteId > 0, 'clienteId ausente');
    ctx.qaCliente = { email: EMAIL_QA_CLIENTE, senha: 'Senha@123', token: data.token, userId: data.user.id, clienteId: data.user.clienteId };
  });

  await test('E-mail duplicado no cadastro de cliente retorna 409', async () => {
    await expectFail(await call('POST', '/auth/cadastro/cliente', {
      body: { nome: 'QA Dup', email: EMAIL_QA_CLIENTE, senha: 'Senha@123', telefone: '(11) 90000-0000' },
    }), 409, 'cliente duplicado');
  });

  await test('Cliente recém-cadastrado consegue logar', async () => {
    const session = await login(EMAIL_QA_CLIENTE, 'Senha@123');
    eq(session.user.perfil, 'cliente', 'perfil');
  });

  await test('Cadastro público de oficina valida dados e duplicidades', async () => {
    await expectFail(await call('POST', '/auth/cadastro/oficina', {
      body: { nomeOficina: 'QA Oficina', cnpj: CNPJ_PUBLIC, emailResponsavel: 'invalido', senha: '123456' },
    }), 400, 'e-mail responsável inválido');
    await expectFail(await call('POST', '/auth/cadastro/oficina', {
      body: { nomeOficina: 'QA Oficina', cnpj: '12.345.678/0001-90', emailResponsavel: EMAIL_PUBLIC_OFICINA, senha: '123456' },
    }), 409, 'CNPJ duplicado');
  });

  await test('Cadastro público de oficina cria oficina + admin e devolve sessão', async () => {
    const response = await call('POST', '/auth/cadastro/oficina', {
      body: {
        nomeOficina: 'QA Oficina Pública',
        cnpj: CNPJ_PUBLIC,
        responsavelNome: 'QA Responsável Público',
        emailResponsavel: EMAIL_PUBLIC_OFICINA,
        senha: 'Oficina@123',
        telefoneOficina: '(11) 3000-0000',
        emailOficina: `contato.${RUN}@example.test`,
        endereco: 'Av. QA, 200',
      },
    });
    const data = await expectCreated(response, 'cadastro oficina');
    eq(data.user.perfil, 'admin_oficina', 'perfil do admin criado');
    assert(data.user.oficinaId > 0, 'oficinaId ausente');
    ctx.oficinaPublica = { id: data.user.oficinaId, email: EMAIL_PUBLIC_OFICINA, senha: 'Oficina@123', token: data.token };
    const session = await login(EMAIL_PUBLIC_OFICINA, 'Oficina@123');
    eq(session.user.oficinaId, ctx.oficinaPublica.id, 'oficinaId do login');
  });

  section('4. Cliente: perfil, garagem e vínculos');

  await test('GET /clientes/perfil devolve o próprio cliente', async () => {
    const perfil = await expectOk(await call('GET', '/clientes/perfil', { token: ctx.tokens.cli1 }), 'perfil cliente');
    eq(perfil.id, 1, 'id do cliente');
    assert(perfil.email === 'cliente1@autotrackpro.com', 'e-mail do perfil');
  });

  await test('PATCH /clientes/perfil atualiza dados e restaura', async () => {
    const original = await expectOk(await call('GET', '/clientes/perfil', { token: ctx.tokens.cli1 }));
    await expectFail(await call('PATCH', '/clientes/perfil', {
      token: ctx.tokens.cli1,
      body: { telefone: '(11) 91111-2222' },
    }), 400, 'atualizar perfil sem confirmar senha');
    const updated = await expectOk(await call('PATCH', '/clientes/perfil', {
      token: ctx.tokens.cli1,
      body: { telefone: '(11) 91111-2222', endereco: 'Rua QA Perfil, 1', senhaAtual: 'Cliente@123' },
    }), 'atualizar perfil');
    eq(updated.telefone, '(11) 91111-2222', 'telefone atualizado');
    await expectOk(await call('PATCH', '/clientes/perfil', {
      token: ctx.tokens.cli1,
      body: { telefone: original.telefone, endereco: original.endereco, senhaAtual: 'Cliente@123' },
    }), 'restaurar perfil');
  });

  await test('Cliente lista somente os próprios veículos', async () => {
    const veiculos = await expectOk(await call('GET', '/veiculos', { token: ctx.tokens.cli1 }));
    eq(veiculos.length, 2, 'quantidade de veículos do cliente 1');
    assert(veiculos.every((v) => v.cliente_id === 1), 'veículo de outro cliente na lista');
  });

  await test('Cliente não acessa veículo de outro cliente', async () => {
    await expectFail(await call('GET', '/veiculos/3', { token: ctx.tokens.cli1 }), 403, 'veículo alheio');
    await expectFail(await call('GET', '/historico/veiculo/3', { token: ctx.tokens.cli1 }), 403, 'histórico de veículo alheio');
  });

  await test('Criação de veículo valida campos e placa duplicada', async () => {
    await expectFail(await call('POST', '/veiculos', {
      token: ctx.tokens.cli1, body: { marca: 'QA', modelo: 'Sem placa', ano: 2024 },
    }), 400, 'sem placa');
    await expectFail(await call('POST', '/veiculos', {
      token: ctx.tokens.cli1, body: { marca: 'QA', modelo: 'Placa curta', ano: 2024, placa: 'ABC' },
    }), 400, 'placa curta');
    await expectFail(await call('POST', '/veiculos', {
      token: ctx.tokens.cli1, body: { marca: 'QA', modelo: 'Dup', ano: 2024, placa: 'ABC1D23' },
    }), 409, 'placa duplicada');
  });

  await test('Cliente cadastra veículo na garagem', async () => {
    const vehicle = await expectCreated(await call('POST', '/veiculos', {
      token: ctx.tokens.cli1,
      body: {
        marca: 'QA', modelo: 'Carro de Teste', ano: 2024, placa: PLACA,
        cor: 'Cinza', quilometragem: 1000, combustivel: 'Flex', chassi: '9BRQA000000000001',
      },
    }), 'criar veículo');
    assert(vehicle.id > 0, 'id do veículo');
    eq(vehicle.placa, PLACA, 'placa normalizada');
    ctx.vehicleId = vehicle.id;
  });

  await test('Outro cliente não acessa o veículo recém-criado', async () => {
    await expectFail(await call('GET', `/veiculos/${ctx.vehicleId}`, { token: ctx.tokens.cli2 }), 403, 'veículo de QA');
    await expectFail(await call('GET', `/veiculos/${ctx.vehicleId}/vinculos`, { token: ctx.tokens.cli2 }), 403, 'vínculos de QA');
    await expectFail(await call('PUT', `/veiculos/${ctx.vehicleId}`, { token: ctx.tokens.cli2, body: { cor: 'X' } }), 403, 'editar veículo QA');
  });

  await test('Atualização de veículo persiste e valida placa duplicada', async () => {
    const updated = await expectOk(await call('PUT', `/veiculos/${ctx.vehicleId}`, {
      token: ctx.tokens.cli1, body: { cor: 'Azul', quilometragem: 1500 },
    }), 'atualizar veículo');
    eq(updated.cor, 'Azul', 'cor');
    eq(num(updated.quilometragem), 1500, 'quilometragem');
    await expectFail(await call('PUT', `/veiculos/${ctx.vehicleId}`, {
      token: ctx.tokens.cli1, body: { placa: 'ABC1D23' },
    }), 409, 'placa duplicada na edição');
  });

  await test('Oficina não acessa veículo antes da autorização e acessa depois', async () => {
    await expectFail(await call('GET', `/veiculos/${ctx.vehicleId}`, { token: ctx.tokens.of1 }), 403, 'veículo sem vínculo');
    const vinculos = await expectOk(await call('PUT', `/veiculos/${ctx.vehicleId}/vinculos/1`, {
      token: ctx.tokens.cli1, body: { status: 'autorizado' },
    }), 'autorizar oficina 1');
    assert(vinculos.some((v) => v.oficina_id === 1 && v.status === 'autorizado'), 'vínculo autorizado não apareceu');
    const vehicle = await expectOk(await call('GET', `/veiculos/${ctx.vehicleId}`, { token: ctx.tokens.of1 }), 'veículo autorizado');
    eq(vehicle.id, ctx.vehicleId, 'id do veículo autorizado');
  });

  await test('Revogação de vínculo bloqueia novamente a oficina', async () => {
    await expectOk(await call('PUT', `/veiculos/${ctx.vehicleId}/vinculos/2`, {
      token: ctx.tokens.cli1, body: { status: 'revogado' },
    }), 'revogar oficina 2');
    await expectFail(await call('GET', `/veiculos/${ctx.vehicleId}`, { token: ctx.tokens.of2 }), 403, 'oficina 2 sem vínculo');
    const listaOf2 = await expectOk(await call('GET', '/veiculos/oficina', { token: ctx.tokens.of2 }));
    assert(!listaOf2.some((v) => v.id === ctx.vehicleId), 'veículo revogado apareceu para oficina 2');
    const listaOf1 = await expectOk(await call('GET', '/veiculos/oficina', { token: ctx.tokens.of1 }));
    assert(listaOf1.some((v) => v.id === ctx.vehicleId), 'veículo autorizado ausente para oficina 1');
  });

  await test('Vínculo com oficina inexistente retorna 400', async () => {
    await expectFail(await call('PUT', `/veiculos/${ctx.vehicleId}/vinculos/9999`, {
      token: ctx.tokens.cli1, body: { status: 'autorizado' },
    }), 400, 'oficina inexistente');
  });

  await test('Cliente lista oficinas disponíveis; oficina não pode listar', async () => {
    const oficinas = await expectOk(await call('GET', '/veiculos/oficinas-disponiveis', { token: ctx.tokens.cli1 }));
    assert(oficinas.length >= 2, 'deveria haver ao menos 2 oficinas ativas');
    assert(oficinas.every((o) => o.ativa === 1), 'oficina inativa listada');
    await expectFail(await call('GET', '/veiculos/oficinas-disponiveis', { token: ctx.tokens.of1 }), 403, 'oficina listando disponíveis');
  });

  section('5. Estoque (multi-tenant)');

  await test('Oficina 1 lista apenas o próprio estoque e filtros funcionam', async () => {
    const pecas = await expectOk(await call('GET', '/estoque', { token: ctx.tokens.of1 }));
    eq(pecas.length, 6, 'peças da oficina 1');
    assert(pecas.every((p) => p.oficina_id === 1), 'peça de outra oficina na lista');
    const busca = await expectOk(await call('GET', '/estoque?search=OLEO', { token: ctx.tokens.of1 }));
    assert(busca.length >= 1 && busca.every((p) => /OLEO/i.test(p.codigo) || /OLEO/i.test(p.nome)), 'busca de estoque');
    const baixos = await expectOk(await call('GET', '/estoque?lowOnly=true', { token: ctx.tokens.of1 }));
    assert(baixos.length >= 2 && baixos.every((p) => p.quantidade <= p.estoque_minimo), 'filtro de estoque baixo');
  });

  await test('Oficina 1 não acessa peça da oficina 2', async () => {
    await expectFail(await call('GET', '/estoque/7', { token: ctx.tokens.of1 }), 404, 'peça de outra oficina');
    const peca = await expectOk(await call('GET', '/estoque/7', { token: ctx.tokens.of2 }), 'peça da própria oficina');
    eq(peca.oficina_id, 2, 'oficina da peça');
  });

  await test('Cadastro de peça valida campos e código duplicado', async () => {
    await expectFail(await call('POST', '/estoque', {
      token: ctx.tokens.func1, body: { nome: 'QA sem código' },
    }), 400, 'peça sem código');
    await expectFail(await call('POST', '/estoque', {
      token: ctx.tokens.func1, body: { nome: 'QA dup', codigo: 'OLEO-5W30', quantidade: 1, precoUnitario: 1 },
    }), 409, 'código duplicado');
  });

  await test('Funcionário cria peças no estoque', async () => {
    const pecaA = await expectCreated(await call('POST', '/estoque', {
      token: ctx.tokens.func1,
      body: { nome: 'QA Peça CRUD', codigo: `QA-CRUD-${RUN}`, quantidade: 10, precoUnitario: 25, estoqueMinimo: 2 },
    }), 'criar peça A');
    ctx.pecaCrudId = pecaA.id;
    const pecaB = await expectCreated(await call('POST', '/estoque', {
      token: ctx.tokens.func1,
      body: { nome: 'QA Peça OS', codigo: `QA-OS-${RUN}`, quantidade: 10, precoUnitario: 50, estoqueMinimo: 2 },
    }), 'criar peça B');
    ctx.pecaOsId = pecaB.id;
    eq(num(pecaB.quantidade), 10, 'quantidade inicial da peça B');
  });

  await test('Ajuste manual e entrada geram movimentações auditáveis', async () => {
    const ajustada = await expectOk(await call('PUT', `/estoque/${ctx.pecaCrudId}`, {
      token: ctx.tokens.of1, body: { quantidade: 7, precoUnitario: 30, estoqueMinimo: 3 },
    }), 'ajustar peça');
    eq(num(ajustada.quantidade), 7, 'quantidade após ajuste');
    eq(num(ajustada.preco_unitario), 30, 'preço após ajuste');
    const entrada = await expectOk(await call('POST', `/estoque/${ctx.pecaCrudId}/entrada`, {
      token: ctx.tokens.func1, body: { quantidade: 5, motivo: 'QA entrada' },
    }), 'entrada de estoque');
    eq(num(entrada.quantidade), 12, 'quantidade após entrada');
    await expectFail(await call('POST', `/estoque/${ctx.pecaCrudId}/entrada`, {
      token: ctx.tokens.func1, body: { quantidade: 0 },
    }), 400, 'entrada inválida');
    const movs = await expectOk(await call('GET', '/estoque/movimentacoes', { token: ctx.tokens.of1 }));
    assert(movs.some((m) => m.peca_id === ctx.pecaCrudId && m.tipo === 'entrada' && num(m.quantidade) === 5), 'movimentação de entrada ausente');
    assert(movs.some((m) => m.peca_id === ctx.pecaCrudId && m.tipo === 'saida' && num(m.quantidade) === 3), 'movimentação de saída (ajuste) ausente');
  });

  await test('Remoção de peça do estoque', async () => {
    await expectOk(await call('DELETE', `/estoque/${ctx.pecaCrudId}`, { token: ctx.tokens.of1 }), 'remover peça');
    await expectFail(await call('GET', `/estoque/${ctx.pecaCrudId}`, { token: ctx.tokens.of1 }), 404, 'peça removida');
  });

  section('6. Funcionários e acessos');

  await test('Oficina lista apenas seus funcionários', async () => {
    const funcionarios = await expectOk(await call('GET', '/funcionarios', { token: ctx.tokens.of1 }));
    eq(funcionarios.length, 2, 'funcionários da oficina 1');
    assert(funcionarios.every((f) => f.oficina_id === 1), 'funcionário de outra oficina');
    await expectFail(await call('GET', '/funcionarios/2', { token: ctx.tokens.of1 }), 404, 'funcionário da oficina 2');
  });

  await test('Criação de funcionário valida e-mail, senha e duplicidade', async () => {
    const base = { nome: 'QA Func', contato: '(11) 90000-1111', funcao: 'Mecânico' };
    await expectFail(await call('POST', '/funcionarios', {
      token: ctx.tokens.of1, body: { ...base, email: EMAIL_QA_FUNC },
    }), 400, 'sem senha');
    await expectFail(await call('POST', '/funcionarios', {
      token: ctx.tokens.of1, body: { ...base, email: 'invalido', senha: '123456' },
    }), 400, 'e-mail inválido');
    await expectFail(await call('POST', '/funcionarios', {
      token: ctx.tokens.of1, body: { ...base, email: EMAIL_QA_FUNC, senha: '123' },
    }), 400, 'senha curta');
    await expectFail(await call('POST', '/funcionarios', {
      token: ctx.tokens.of1, body: { ...base, email: 'func1@autotrackpro.com', senha: '123456' },
    }), 409, 'e-mail duplicado');
  });

  await test('Criação de funcionário cria login funcional na mesma transação', async () => {
    const funcionario = await expectCreated(await call('POST', '/funcionarios', {
      token: ctx.tokens.of1,
      body: { nome: 'QA Funcionário E2E', contato: '(11) 90000-1111', funcao: 'Mecânico', email: EMAIL_QA_FUNC, senha: 'Func@123' },
    }), 'criar funcionário');
    ctx.funcQa = { id: funcionario.id, usuarioId: funcionario.usuario_id, email: EMAIL_QA_FUNC, senha: 'Func@123' };
    const session = await login(EMAIL_QA_FUNC, 'Func@123');
    eq(session.user.perfil, 'funcionario', 'perfil do novo funcionário');
    eq(session.user.oficinaId, 1, 'oficina do novo funcionário');
    ctx.funcQa.token = session.token;
  });

  await test('Funcionário acessa equipe mas não gerencia funcionários', async () => {
    await expectOk(await call('GET', '/funcionarios', { token: ctx.funcQa.token }), 'funcionário listando equipe');
    await expectFail(await call('POST', '/funcionarios', {
      token: ctx.funcQa.token,
      body: { nome: 'QA X', contato: '1', funcao: 'X', email: `x.${RUN}@example.test`, senha: '123456' },
    }), 403, 'funcionário criando funcionário');
  });

  await test('Atualização de funcionário valida e persiste', async () => {
    const atualizado = await expectOk(await call('PUT', `/funcionarios/${ctx.funcQa.id}`, {
      token: ctx.tokens.of1, body: { funcao: 'Mecânico QA', contato: '(11) 90000-2222' },
    }), 'atualizar funcionário');
    eq(atualizado.funcao, 'Mecânico QA', 'função');
    await expectFail(await call('PUT', `/funcionarios/${ctx.funcQa.id}`, {
      token: ctx.tokens.of1, body: { email: 'func1@autotrackpro.com' },
    }), 409, 'e-mail duplicado na edição');
    await expectFail(await call('PUT', `/funcionarios/${ctx.funcQa.id}`, {
      token: ctx.tokens.of1, body: { senha: '123' },
    }), 400, 'senha curta na edição');
  });

  await test('Remoção de funcionário desativa o login', async () => {
    await expectOk(await call('DELETE', `/funcionarios/${ctx.funcQa.id}`, { token: ctx.tokens.of1 }), 'remover funcionário');
    const lista = await expectOk(await call('GET', '/funcionarios', { token: ctx.tokens.of1 }));
    assert(!lista.some((f) => f.id === ctx.funcQa.id), 'funcionário removido ainda listado');
    await expectFail(await call('POST', '/auth/login', {
      body: { email: ctx.funcQa.email, senha: ctx.funcQa.senha },
    }), 401, 'login do funcionário removido');
  });

  await test('Proteções de remoção de funcionário', async () => {
    await expectFail(await call('DELETE', '/funcionarios/3', { token: ctx.tokens.of1 }), 400, 'remover o próprio admin');
    await expectFail(await call('DELETE', '/funcionarios/2', { token: ctx.tokens.of1 }), 404, 'remover funcionário de outra oficina');
  });

  section('7. Orçamentos');

  await test('Oficina cria orçamento com serviço e peça, calculando valores', async () => {
    const orcamento = await expectCreated(await call('POST', '/orcamentos', {
      token: ctx.tokens.func1,
      body: {
        veiculoId: ctx.vehicleId,
        descricaoServicos: 'QA revisão completa',
        itens: [
          { tipo: 'servico', descricao: 'QA mão de obra', quantidade: 1, valorUnitario: 100 },
          { tipo: 'peca', pecaId: ctx.pecaOsId, quantidade: 2 },
        ],
      },
    }), 'criar orçamento');
    ctx.orcamentoId = orcamento.id;
    eq(orcamento.status, 'pendente', 'status inicial');
    eq(orcamento.itens.length, 2, 'itens do orçamento');
    eq(num(orcamento.valor_mao_obra), 100, 'mão de obra');
    eq(num(orcamento.valor_pecas), 100, 'peças');
    eq(num(orcamento.valor_total), 200, 'total');
  });

  await test('Orçamento valida veículo autorizado, descrição e peça da oficina', async () => {
    await expectFail(await call('POST', '/orcamentos', {
      token: ctx.tokens.of1, body: { veiculoId: 3, descricaoServicos: 'QA' },
    }), 400, 'veículo de outra oficina');
    await expectFail(await call('POST', '/orcamentos', {
      token: ctx.tokens.of1, body: { veiculoId: ctx.vehicleId },
    }), 400, 'sem descrição');
    await expectFail(await call('POST', '/orcamentos', {
      token: ctx.tokens.of1,
      body: { veiculoId: ctx.vehicleId, descricaoServicos: 'QA', itens: [{ tipo: 'servico', quantidade: 1, valorUnitario: 10 }] },
    }), 400, 'item sem descrição');
    await expectFail(await call('POST', '/orcamentos', {
      token: ctx.tokens.of1,
      body: { veiculoId: ctx.vehicleId, descricaoServicos: 'QA', itens: [{ tipo: 'peca', pecaId: 7, quantidade: 1 }] },
    }), 400, 'peça de outra oficina');
  });

  await test('Isolamento de orçamentos por oficina e cliente', async () => {
    await expectFail(await call('GET', `/orcamentos/${ctx.orcamentoId}`, { token: ctx.tokens.of2 }), 403, 'oficina 2 vendo orçamento 1');
    await expectFail(await call('GET', `/orcamentos/${ctx.orcamentoId}`, { token: ctx.tokens.cli2 }), 403, 'cliente 2 vendo orçamento 1');
    await expectOk(await call('GET', `/orcamentos/${ctx.orcamentoId}`, { token: ctx.tokens.cli1 }), 'cliente dono');
    await expectOk(await call('GET', `/orcamentos/${ctx.orcamentoId}`, { token: ctx.tokens.admin }), 'admin geral');

    const listaCli2 = await expectOk(await call('GET', '/orcamentos', { token: ctx.tokens.cli2 }));
    assert(!listaCli2.some((o) => o.id === ctx.orcamentoId), 'orçamento de outro cliente na lista');
    const listaOf1 = await expectOk(await call('GET', '/orcamentos', { token: ctx.tokens.of1 }));
    assert(listaOf1.every((o) => o.oficina_id === 1), 'orçamento de outra oficina na lista');
    const listaOf2 = await expectOk(await call('GET', '/orcamentos', { token: ctx.tokens.of2 }));
    assert(listaOf2.every((o) => o.oficina_id === 2), 'orçamento de outra oficina na lista');
    const listaAdmin = await expectOk(await call('GET', '/orcamentos', { token: ctx.tokens.admin }));
    assert(listaAdmin.some((o) => o.id === ctx.orcamentoId), 'admin deveria ver todos');
  });

  await test('Somente o cliente dono aprova/recusa o orçamento', async () => {
    await expectFail(await call('POST', `/orcamentos/${ctx.orcamentoId}/aprovar`, { token: ctx.tokens.of1 }), 403, 'oficina aprovando');
    await expectFail(await call('POST', `/orcamentos/${ctx.orcamentoId}/aprovar`, { token: ctx.tokens.cli2 }), 403, 'cliente 2 aprovando');
    const aprovado = await expectOk(await call('POST', `/orcamentos/${ctx.orcamentoId}/aprovar`, { token: ctx.tokens.cli1 }), 'aprovar orçamento');
    eq(aprovado.status, 'aprovado', 'status aprovado');
    await expectFail(await call('POST', `/orcamentos/${ctx.orcamentoId}/aprovar`, { token: ctx.tokens.cli1 }), 409, 'aprovar duas vezes');
  });

  await test('Orçamento pendente não pode ser convertido; aprovado gera OS', async () => {
    const pendente = await expectCreated(await call('POST', '/orcamentos', {
      token: ctx.tokens.of1,
      body: { veiculoId: ctx.vehicleId, descricaoServicos: 'QA pendente', itens: [{ tipo: 'servico', descricao: 'QA', quantidade: 1, valorUnitario: 10 }] },
    }), 'criar orçamento pendente');
    await expectFail(await call('POST', `/orcamentos/${pendente.id}/converter`, { token: ctx.tokens.of1, body: {} }), 409, 'converter pendente');

    const os = await expectCreated(await call('POST', `/orcamentos/${ctx.orcamentoId}/converter`, {
      token: ctx.tokens.func1, body: {},
    }), 'converter aprovado');
    ctx.osId = os.id;
    eq(os.orcamento_id, ctx.orcamentoId, 'orcamento_id da OS');
    eq(os.veiculo_id, ctx.vehicleId, 'veículo da OS');
    eq(os.cliente_id, 1, 'cliente da OS');
    eq(os.oficina_id, 1, 'oficina da OS');
    eq(os.status, 'em_andamento', 'status da OS');
    await expectFail(await call('POST', `/orcamentos/${ctx.orcamentoId}/converter`, { token: ctx.tokens.of1, body: {} }), 409, 'converter duas vezes');
  });

  await test('Cliente recusa orçamento', async () => {
    const orcamento = await expectCreated(await call('POST', '/orcamentos', {
      token: ctx.tokens.of1,
      body: { veiculoId: ctx.vehicleId, descricaoServicos: 'QA recusa', itens: [{ tipo: 'servico', descricao: 'QA', quantidade: 1, valorUnitario: 20 }] },
    }), 'criar orçamento para recusa');
    const recusado = await expectOk(await call('POST', `/orcamentos/${orcamento.id}/recusar`, { token: ctx.tokens.cli1 }), 'recusar orçamento');
    eq(recusado.status, 'recusado', 'status recusado');
    await expectFail(await call('POST', `/orcamentos/${orcamento.id}/recusar`, { token: ctx.tokens.cli1 }), 409, 'recusar duas vezes');
  });

  section('8. Ordens de serviço e conclusão transacional');

  await test('Listagem de OS respeita oficina/cliente/admin', async () => {
    const listaOf1 = await expectOk(await call('GET', '/os', { token: ctx.tokens.of1 }));
    assert(listaOf1.length >= 3 && listaOf1.every((o) => o.oficina_id === 1), 'OS da oficina 1');
    const listaOf2 = await expectOk(await call('GET', '/os', { token: ctx.tokens.of2 }));
    assert(listaOf2.every((o) => o.oficina_id === 2), 'OS da oficina 2');
    const listaCli1 = await expectOk(await call('GET', '/os', { token: ctx.tokens.cli1 }));
    assert(listaCli1.every((o) => o.cliente_id === 1), 'OS do cliente 1');
    const listaAdmin = await expectOk(await call('GET', '/os', { token: ctx.tokens.admin }));
    assert(listaAdmin.length > listaOf1.length, 'admin deveria ver OS de todas as oficinas');
  });

  await test('Isolamento de OS por cliente e oficina', async () => {
    await expectOk(await call('GET', `/os/${ctx.osId}`, { token: ctx.tokens.cli1 }), 'cliente dono da OS');
    await expectFail(await call('GET', `/os/${ctx.osId}`, { token: ctx.tokens.cli2 }), 403, 'cliente 2 na OS');
    await expectFail(await call('GET', `/os/${ctx.osId}`, { token: ctx.tokens.of2 }), 403, 'oficina 2 na OS');
    await expectOk(await call('GET', `/os/${ctx.osId}`, { token: ctx.tokens.admin }), 'admin geral na OS');
  });

  await test('Oficina atualiza diagnóstico/status da OS e valida status', async () => {
    const atualizada = await expectOk(await call('PUT', `/os/${ctx.osId}`, {
      token: ctx.tokens.func1,
      body: { problemaRelatado: 'QA problema relatado', diagnostico: 'QA diagnóstico', status: 'em_andamento' },
    }), 'atualizar OS');
    eq(atualizada.diagnostico, 'QA diagnóstico', 'diagnóstico');
    await expectFail(await call('PUT', `/os/${ctx.osId}`, {
      token: ctx.tokens.func1, body: { status: 'status_invalido' },
    }), 400, 'status inválido');
  });

  await test('Adicionar peça à OS atualiza o valor total', async () => {
    const os = await expectOk(await call('POST', `/os/${ctx.osId}/pecas`, {
      token: ctx.tokens.func1, body: { pecaId: ctx.pecaOsId, quantidade: 1 },
    }), 'adicionar peça à OS');
    eq(os.pecas.length, 2, 'linhas de peça na OS (1 do orçamento + 1 adicionada)');
    eq(num(os.valor_total), 250, 'valor total após peça');
    await expectFail(await call('POST', `/os/${ctx.osId}/pecas`, {
      token: ctx.tokens.func1, body: { pecaId: 7, quantidade: 1 },
    }), 400, 'peça de outra oficina na OS');
    await expectFail(await call('POST', `/os/${ctx.osId}/pecas`, {
      token: ctx.tokens.func1, body: { pecaId: ctx.pecaOsId, quantidade: 0 },
    }), 400, 'quantidade zero');
  });

  await test('Conclusão da OS baixa estoque, atualiza km e grava histórico', async () => {
    const antes = await expectOk(await call('GET', `/estoque/${ctx.pecaOsId}`, { token: ctx.tokens.of1 }));
    eq(num(antes.quantidade), 10, 'estoque antes da conclusão');

    const conclusao = await expectOk(await call('POST', `/os/${ctx.osId}/concluir`, {
      token: ctx.tokens.func1,
      body: {
        quilometragem: 12345,
        diagnostico: 'QA diagnóstico final',
        servicosRealizados: 'QA serviços realizados',
        valorTotal: 250,
      },
    }), 'concluir OS');
    assert(conclusao.historicoId > 0, 'historicoId ausente');
    eq(conclusao.os.status, 'concluida', 'status final da OS');
    assert(conclusao.os.concluida_em, 'concluida_em ausente');

    const depois = await expectOk(await call('GET', `/estoque/${ctx.pecaOsId}`, { token: ctx.tokens.of1 }));
    eq(num(depois.quantidade), 7, 'estoque após baixa de 3 unidades');

    const veiculo = await expectOk(await call('GET', `/veiculos/${ctx.vehicleId}`, { token: ctx.tokens.cli1 }));
    eq(num(veiculo.quilometragem), 12345, 'km do veículo atualizado');

    const movs = await expectOk(await call('GET', '/estoque/movimentacoes', { token: ctx.tokens.of1 }));
    const baixaTotal = movs
      .filter((m) => m.os_id === ctx.osId && m.peca_id === ctx.pecaOsId && m.tipo === 'saida')
      .reduce((total, m) => total + num(m.quantidade), 0);
    eq(baixaTotal, 3, 'movimentações de saída da OS (2 do orçamento + 1 adicionada)');

    const historico = await expectOk(await call('GET', `/historico/veiculo/${ctx.vehicleId}`, { token: ctx.tokens.cli1 }));
    eq(historico.registros.length, 1, 'registros de histórico do veículo');
    eq(num(historico.registros[0].quilometragem), 12345, 'km no histórico');
    eq(num(historico.registros[0].valor_total), 250, 'valor no histórico');
    eq(historico.registros[0].os_id, ctx.osId, 'OS do histórico');

    const historicoMe = await expectOk(await call('GET', '/historico/me', { token: ctx.tokens.cli1 }));
    assert(historicoMe.some((v) => v.veiculo_id === ctx.vehicleId && v.registros.length === 1), 'histórico do cliente');
  });

  await test('OS concluída é imutável (editar, concluir, peça e cancelar bloqueados)', async () => {
    await expectFail(await call('POST', `/os/${ctx.osId}/concluir`, { token: ctx.tokens.of1, body: {} }), 409, 'concluir novamente');
    await expectFail(await call('PUT', `/os/${ctx.osId}`, { token: ctx.tokens.of1, body: { diagnostico: 'x' } }), 409, 'editar concluída');
    await expectFail(await call('POST', `/os/${ctx.osId}/pecas`, { token: ctx.tokens.of1, body: { pecaId: ctx.pecaOsId, quantidade: 1 } }), 409, 'peça em concluída');
    await expectFail(await call('POST', `/os/${ctx.osId}/cancelar`, { token: ctx.tokens.of1 }), 409, 'cancelar concluída');
  });

  await test('Falha de estoque desfaz toda a conclusão da OS (rollback)', async () => {
    const os3 = await expectCreated(await call('POST', '/os', {
      token: ctx.tokens.of1,
      body: {
        veiculoId: ctx.vehicleId,
        problemaRelatado: 'QA rollback de estoque',
        pecas: [{ pecaId: ctx.pecaOsId, quantidade: 999 }],
        valorTotal: 10,
      },
    }), 'criar OS com estoque insuficiente');
    await expectFail(await call('POST', `/os/${os3.id}/concluir`, {
      token: ctx.tokens.of1, body: { quilometragem: 99999 },
    }), 409, 'concluir sem estoque');

    const depois = await expectOk(await call('GET', `/estoque/${ctx.pecaOsId}`, { token: ctx.tokens.of1 }));
    eq(num(depois.quantidade), 7, 'estoque intacto após rollback');
    const osApos = await expectOk(await call('GET', `/os/${os3.id}`, { token: ctx.tokens.of1 }));
    eq(osApos.status, 'em_andamento', 'OS não deve concluir no rollback');
    const historico = await expectOk(await call('GET', `/historico/veiculo/${ctx.vehicleId}`, { token: ctx.tokens.cli1 }));
    eq(historico.registros.length, 1, 'histórico não deve ganhar registro no rollback');

    const cancelada = await expectOk(await call('POST', `/os/${os3.id}/cancelar`, { token: ctx.tokens.of1 }), 'cancelar OS de teste');
    eq(cancelada.status, 'cancelada', 'status cancelada');
  });

  await test('Criação de OS valida vínculo, campos e funcionário da oficina', async () => {
    await expectFail(await call('POST', '/os', { token: ctx.tokens.of1, body: {} }), 400, 'sem veículo');
    await expectFail(await call('POST', '/os', { token: ctx.tokens.of1, body: { veiculoId: 3 } }), 400, 'veículo de outra oficina');
    await expectFail(await call('POST', '/os', {
      token: ctx.tokens.of1, body: { veiculoId: ctx.vehicleId, funcionarioId: 2 },
    }), 400, 'funcionário de outra oficina');
    await expectFail(await call('POST', '/os', {
      token: ctx.tokens.of1, body: { veiculoId: ctx.vehicleId, pecas: [{ pecaId: 7, quantidade: 1 }] },
    }), 400, 'peça de outra oficina');
  });

  section('9. Agendamentos');

  await test('Agendamentos respeitam cliente, oficina e admin', async () => {
    const cli = await expectOk(await call('GET', '/agendamentos', { token: ctx.tokens.cli1 }));
    assert(cli.length >= 2 && cli.every((a) => a.cliente_id === 1), 'agendamentos do cliente 1');
    const of1 = await expectOk(await call('GET', '/agendamentos', { token: ctx.tokens.of1 }));
    assert(of1.length >= 2 && of1.every((a) => a.oficina_id === 1), 'agendamentos da oficina 1');
    const admin = await expectOk(await call('GET', '/agendamentos', { token: ctx.tokens.admin }));
    assert(admin.length >= of1.length, 'admin deveria ver todos');
  });

  await test('Cliente cria agendamento e recebe link de WhatsApp', async () => {
    const agendamento = await expectCreated(await call('POST', '/agendamentos', {
      token: ctx.tokens.cli1,
      body: { veiculoId: ctx.vehicleId, dataAgendamento: '2027-01-15', horario: '09:30', observacoes: 'QA agendamento' },
    }), 'criar agendamento');
    ctx.agendamentoId = agendamento.id;
    eq(agendamento.oficina_id, 1, 'oficina inferida');
    eq(agendamento.cliente_id, 1, 'cliente do agendamento');
    eq(agendamento.status, 'pendente', 'status inicial');
    assert(typeof agendamento.whatsappLink === 'string' && agendamento.whatsappLink.length > 10, 'link de WhatsApp ausente');
  });

  await test('Agendamento valida dados, oficina autorizada e propriedade do veículo', async () => {
    await expectFail(await call('POST', '/agendamentos', { token: ctx.tokens.cli1, body: { veiculoId: ctx.vehicleId } }), 400, 'sem data/horário');
    await expectFail(await call('POST', '/agendamentos', {
      token: ctx.tokens.cli1, body: { veiculoId: ctx.vehicleId, oficinaId: 2, dataAgendamento: '2027-01-16', horario: '10:00' },
    }), 400, 'oficina não autorizada');
    await expectFail(await call('POST', '/agendamentos', {
      token: ctx.tokens.cli1, body: { veiculoId: 3, dataAgendamento: '2027-01-16', horario: '10:00' },
    }), 403, 'veículo de outro cliente');
    await expectFail(await call('POST', '/agendamentos', {
      token: ctx.tokens.cli2, body: { veiculoId: 4, dataAgendamento: '2027-01-16', horario: '10:00' },
    }), 400, 'veículo sem oficina autorizada');
  });

  await test('Isolamento e permissões de atualização de agendamento', async () => {
    await expectOk(await call('GET', `/agendamentos/${ctx.agendamentoId}`, { token: ctx.tokens.cli1 }), 'cliente dono');
    await expectFail(await call('GET', `/agendamentos/${ctx.agendamentoId}`, { token: ctx.tokens.cli2 }), 403, 'cliente 2');
    await expectFail(await call('GET', `/agendamentos/${ctx.agendamentoId}`, { token: ctx.tokens.of2 }), 403, 'oficina 2');
    await expectOk(await call('GET', `/agendamentos/${ctx.agendamentoId}`, { token: ctx.tokens.admin }), 'admin geral');

    const remarcado = await expectOk(await call('PUT', `/agendamentos/${ctx.agendamentoId}`, {
      token: ctx.tokens.cli1, body: { dataAgendamento: '2027-01-20', horario: '11:00' },
    }), 'remarcar');
    eq(remarcado.horario.slice(0, 5), '11:00', 'horário remarcado');

    await expectFail(await call('PUT', `/agendamentos/${ctx.agendamentoId}`, {
      token: ctx.tokens.cli1, body: { status: 'confirmado' },
    }), 403, 'cliente confirmando');

    const confirmado = await expectOk(await call('PUT', `/agendamentos/${ctx.agendamentoId}`, {
      token: ctx.tokens.of1, body: { status: 'confirmado' },
    }), 'oficina confirma');
    eq(confirmado.status, 'confirmado', 'status confirmado');

    await expectFail(await call('PUT', `/agendamentos/${ctx.agendamentoId}`, {
      token: ctx.tokens.cli1, body: { dataAgendamento: '2027-02-01' },
    }), 400, 'cliente remarcando confirmado');

    await expectFail(await call('DELETE', `/agendamentos/${ctx.agendamentoId}`, { token: ctx.tokens.of2 }), 403, 'oficina 2 removendo');
    await expectOk(await call('DELETE', `/agendamentos/${ctx.agendamentoId}`, { token: ctx.tokens.of1 }), 'remover agendamento');
    await expectFail(await call('GET', `/agendamentos/${ctx.agendamentoId}`, { token: ctx.tokens.of1 }), 404, 'agendamento removido');
  });

  await test('Cliente pode cancelar o próprio agendamento', async () => {
    const agendamento = await expectCreated(await call('POST', '/agendamentos', {
      token: ctx.tokens.cli1,
      body: { veiculoId: ctx.vehicleId, dataAgendamento: '2027-03-10', horario: '08:00' },
    }), 'criar agendamento para cancelar');
    const cancelado = await expectOk(await call('PUT', `/agendamentos/${agendamento.id}`, {
      token: ctx.tokens.cli1, body: { status: 'cancelado' },
    }), 'cancelar agendamento');
    eq(cancelado.status, 'cancelado', 'status cancelado');
    await expectOk(await call('DELETE', `/agendamentos/${agendamento.id}`, { token: ctx.tokens.cli1 }), 'remover agendamento cancelado');
  });

  section('10. Histórico digital');

  await test('Histórico por veículo respeita vínculo (cliente, oficina, admin)', async () => {
    await expectOk(await call('GET', '/historico/veiculo/1', { token: ctx.tokens.cli1 }), 'cliente dono');
    await expectFail(await call('GET', '/historico/veiculo/1', { token: ctx.tokens.cli2 }), 403, 'outro cliente');
    await expectOk(await call('GET', '/historico/veiculo/1', { token: ctx.tokens.of1 }), 'oficina autorizada');
    await expectFail(await call('GET', '/historico/veiculo/1', { token: ctx.tokens.of2 }), 403, 'oficina não autorizada');
    await expectOk(await call('GET', '/historico/veiculo/1', { token: ctx.tokens.admin }), 'admin geral');
    await expectFail(await call('GET', '/historico/veiculo/99999', { token: ctx.tokens.admin }), 404, 'veículo inexistente');
  });

  await test('Histórico do cliente (/historico/me) é exclusivo do cliente', async () => {
    const lista = await expectOk(await call('GET', '/historico/me', { token: ctx.tokens.cli2 }));
    assert(Array.isArray(lista) && lista.every((v) => v.registros), 'formato do histórico do cliente');
    await expectFail(await call('GET', '/historico/me', { token: ctx.tokens.of1 }), 403, 'oficina no histórico do cliente');
  });

  section('11. Dashboards');

  await test('Dashboard da oficina devolve KPIs e séries consistentes', async () => {
    const dash = await expectOk(await call('GET', '/dashboard/oficina', { token: ctx.tokens.of1 }));
    for (const key of ['kpis', 'osPorMes', 'statusSeries', 'atendimentosRecentes', 'veiculosAtendidos', 'proximosAgendamentos', 'orcamentosPendentes']) {
      assert(key in dash, `chave ${key} ausente no dashboard da oficina`);
    }
    const os = await expectOk(await call('GET', '/os', { token: ctx.tokens.of1 }));
    const emAndamento = os.filter((o) => ['aguardando_aprovacao', 'em_andamento', 'aguardando_pecas'].includes(o.status)).length;
    eq(num(dash.kpis.servicos_andamento), emAndamento, 'KPI serviços em andamento');
    const pendentes = await expectOk(await call('GET', '/orcamentos?status=pendente', { token: ctx.tokens.of1 }));
    eq(num(dash.kpis.orcamentos_pendentes), pendentes.length, 'KPI orçamentos pendentes');
    const baixos = await expectOk(await call('GET', '/estoque?lowOnly=true', { token: ctx.tokens.of1 }));
    eq(num(dash.kpis.estoque_baixo), baixos.length, 'KPI estoque baixo');
    assert(Array.isArray(dash.osPorMes) && Array.isArray(dash.statusSeries), 'séries do dashboard');
  });

  await test('Funcionário vê o dashboard da própria oficina', async () => {
    const dash = await expectOk(await call('GET', '/dashboard/oficina', { token: ctx.tokens.func1 }));
    assert(dash.kpis && typeof dash.kpis.servicos_andamento !== 'undefined', 'KPIs ausentes');
  });

  await test('Dashboard do cliente é consistente com os dados dele', async () => {
    const dash = await expectOk(await call('GET', '/dashboard/cliente', { token: ctx.tokens.cli1 }));
    for (const key of ['kpis', 'veiculos', 'servicos', 'orcamentos', 'agendamentos']) {
      assert(key in dash, `chave ${key} ausente no dashboard do cliente`);
    }
    const veiculos = await expectOk(await call('GET', '/veiculos', { token: ctx.tokens.cli1 }));
    eq(num(dash.kpis.veiculos), veiculos.length, 'KPI veículos');
    eq(dash.veiculos.length, veiculos.length, 'lista de veículos');
    assert(num(dash.kpis.total_manutencoes) >= 1, 'KPI total de manutenções');
    assert(Array.isArray(dash.servicos) && Array.isArray(dash.orcamentos) && Array.isArray(dash.agendamentos), 'listas do dashboard do cliente');
  });

  await test('Dashboard global reflete as contagens reais do sistema', async () => {
    const dash = await expectOk(await call('GET', '/dashboard/global', { token: ctx.tokens.admin }));
    for (const key of ['kpis', 'oficinas', 'atividadeRecente']) {
      assert(key in dash, `chave ${key} ausente no dashboard global`);
    }
    const oficinas = await expectOk(await call('GET', '/oficinas', { token: ctx.tokens.admin }));
    const clientes = await expectOk(await call('GET', '/clientes', { token: ctx.tokens.admin }));
    const usuarios = await expectOk(await call('GET', '/usuarios', { token: ctx.tokens.admin }));
    const veiculos = await expectOk(await call('GET', '/veiculos', { token: ctx.tokens.admin }));
    const os = await expectOk(await call('GET', '/os', { token: ctx.tokens.admin }));
    eq(num(dash.kpis.total_oficinas), oficinas.length, 'KPI total de oficinas');
    eq(num(dash.kpis.total_clientes), clientes.length, 'KPI total de clientes');
    eq(num(dash.kpis.total_usuarios), usuarios.length, 'KPI total de usuários');
    eq(num(dash.kpis.total_veiculos), veiculos.length, 'KPI total de veículos');
    eq(num(dash.kpis.total_os), os.length, 'KPI total de OS');
    assert(Array.isArray(dash.oficinas) && Array.isArray(dash.atividadeRecente), 'listas do dashboard global');
  });

  section('12. Administração global');

  await test('Admin gerencia usuários, status e valida perfil', async () => {
    const usuarios = await expectOk(await call('GET', '/usuarios', { token: ctx.tokens.admin }));
    assert(usuarios.some((u) => u.id === 1), 'admin geral ausente na lista de usuários');
    const usuario = await expectOk(await call('GET', `/usuarios/${ctx.qaCliente.userId}`, { token: ctx.tokens.admin }));
    eq(usuario.email, EMAIL_QA_CLIENTE, 'e-mail do usuário');
    await expectFail(await call('GET', '/usuarios/999999', { token: ctx.tokens.admin }), 404, 'usuário inexistente');
    await expectFail(await call('PATCH', `/usuarios/${ctx.qaCliente.userId}`, {
      token: ctx.tokens.admin, body: { perfil: 'superadmin' },
    }), 400, 'perfil inválido');
    const atualizado = await expectOk(await call('PATCH', `/usuarios/${ctx.qaCliente.userId}`, {
      token: ctx.tokens.admin, body: { nome: 'QA Cliente Renomeado' },
    }), 'atualizar usuário');
    eq(atualizado.nome, 'QA Cliente Renomeado', 'nome atualizado');
  });

  await test('Desativar/reativar usuário bloqueia e libera o login', async () => {
    await expectOk(await call('PATCH', `/usuarios/${ctx.qaCliente.userId}/status`, {
      token: ctx.tokens.admin, body: { ativo: false },
    }), 'desativar usuário');
    await expectFail(await call('POST', '/auth/login', {
      body: { email: ctx.qaCliente.email, senha: ctx.qaCliente.senha },
    }), 401, 'login desativado');
    await expectFail(await call('GET', '/auth/me', { token: ctx.qaCliente.token }), 401, 'token de usuário desativado');
    await expectOk(await call('PATCH', `/usuarios/${ctx.qaCliente.userId}/status`, {
      token: ctx.tokens.admin, body: { ativo: true },
    }), 'reativar usuário');
    const session = await login(ctx.qaCliente.email, ctx.qaCliente.senha);
    eq(session.user.perfil, 'cliente', 'login reativado');
  });

  await test('Admin lista clientes; oficina e cliente não', async () => {
    const clientes = await expectOk(await call('GET', '/clientes', { token: ctx.tokens.admin }));
    assert(clientes.some((c) => c.id === 1) && clientes.some((c) => c.id === ctx.qaCliente.clienteId), 'clientes na lista admin');
  });

  await test('Contato público valida, salva e admin lista', async () => {
    await expectFail(await call('POST', '/contatos', { body: { nome: 'QA' } }), 400, 'contato incompleto');
    await expectFail(await call('POST', '/contatos', {
      body: { nome: 'QA', email: 'invalido', mensagem: 'Oi' },
    }), 400, 'contato e-mail inválido');
    const contato = await expectCreated(await call('POST', '/contatos', {
      body: { nome: 'QA Contato', email: `contato.qa.${RUN}@example.test`, telefone: '(11) 90000-3333', mensagem: 'Mensagem E2E' },
    }), 'criar contato');
    assert(contato.id > 0, 'id do contato');
    const lista = await expectOk(await call('GET', '/contatos', { token: ctx.tokens.admin }), 'listar contatos');
    assert(lista.some((c) => c.id === contato.id), 'contato criado ausente na lista');
    await expectFail(await call('GET', '/contatos', { token: ctx.tokens.of1 }), 403, 'oficina listando contatos');
    await expectFail(await call('GET', '/contatos'), 401, 'contatos sem token');
  });

  await test('Admin geral lista todas as oficinas e vê dados de acesso', async () => {
    const oficinas = await expectOk(await call('GET', '/oficinas', { token: ctx.tokens.admin }));
    assert(oficinas.length >= 3, 'deveria haver ao menos 3 oficinas');
    assert(oficinas.every((o) => 'email_responsavel' in o), 'email_responsavel ausente');
    const oficina1 = await expectOk(await call('GET', '/oficinas/1', { token: ctx.tokens.admin }));
    eq(oficina1.id, 1, 'oficina 1');
    const listaOf1 = await expectOk(await call('GET', '/oficinas', { token: ctx.tokens.of1 }));
    eq(listaOf1.length, 1, 'admin de oficina vê apenas a própria');
    eq(listaOf1[0].id, 1, 'oficina do admin 1');
    await expectFail(await call('GET', '/oficinas/2', { token: ctx.tokens.of1 }), 403, 'oficina 2 vista pela oficina 1');
  });

  await test('Criação de oficina valida credenciais, CNPJ e e-mail', async () => {
    const base = {
      nome: 'QA Oficina Admin', cnpj: CNPJ_QA, email: `contato.of.${RUN}@example.test`,
      responsavel_nome: 'QA Admin Oficina', emailResponsavel: EMAIL_QA_OFICINA, senha: 'Oficina@123',
      telefone: '(11) 3000-1111', endereco: 'Rua QA Oficina, 1',
    };
    await expectFail(await call('POST', '/oficinas', {
      token: ctx.tokens.admin, body: { ...base, emailResponsavel: '', senha: '' },
    }), 400, 'sem credenciais do admin');
    await expectFail(await call('POST', '/oficinas', {
      token: ctx.tokens.admin, body: { ...base, cnpj: '12.345.678/0001-90' },
    }), 409, 'CNPJ duplicado');
    await expectFail(await call('POST', '/oficinas', {
      token: ctx.tokens.admin, body: { ...base, emailResponsavel: 'oficina1@autotrackpro.com' },
    }), 409, 'e-mail duplicado');
    await expectFail(await call('POST', '/oficinas', {
      token: ctx.tokens.admin, body: { ...base, emailResponsavel: 'email-invalido' },
    }), 400, 'e-mail inválido');
    await expectFail(await call('POST', '/oficinas', {
      token: ctx.tokens.admin, body: { ...base, senha: '123' },
    }), 400, 'senha curta');
  });

  await test('Admin geral cria oficina com login de admin funcional', async () => {
    const oficina = await expectCreated(await call('POST', '/oficinas', {
      token: ctx.tokens.admin,
      body: {
        nome: 'QA Oficina Admin', cnpj: CNPJ_QA, email: `contato.of.${RUN}@example.test`,
        responsavel_nome: 'QA Admin Oficina', emailResponsavel: EMAIL_QA_OFICINA, senha: 'Oficina@123',
        telefone: '(11) 3000-1111', endereco: 'Rua QA Oficina, 1',
      },
    }), 'criar oficina');
    ctx.oficinaQa = { id: oficina.id, email: EMAIL_QA_OFICINA, senha: 'Oficina@123' };
    eq(oficina.email_responsavel, EMAIL_QA_OFICINA, 'email_responsavel');
    const session = await login(EMAIL_QA_OFICINA, 'Oficina@123');
    eq(session.user.perfil, 'admin_oficina', 'perfil do admin da nova oficina');
    eq(session.user.oficinaId, oficina.id, 'oficina do novo admin');
    ctx.oficinaQa.token = session.token;
  });

  await test('Nova oficina fica isolada (lista, acesso e estoque vazio)', async () => {
    const lista = await expectOk(await call('GET', '/oficinas', { token: ctx.oficinaQa.token }));
    eq(lista.length, 1, 'admin da nova oficina vê apenas a própria');
    eq(lista[0].id, ctx.oficinaQa.id, 'id da própria oficina');
    await expectFail(await call('GET', '/oficinas/1', { token: ctx.oficinaQa.token }), 403, 'acesso à oficina 1');
    const estoque = await expectOk(await call('GET', '/estoque', { token: ctx.oficinaQa.token }));
    eq(estoque.length, 0, 'estoque inicial da nova oficina');
  });

  await test('Admin edita oficina, valida CNPJ/e-mail e troca credenciais', async () => {
    const atualizada = await expectOk(await call('PATCH', `/oficinas/${ctx.oficinaQa.id}`, {
      token: ctx.tokens.admin, body: { telefone: '(11) 3000-2222', endereco: 'Rua QA Oficina, 2' },
    }), 'editar oficina');
    eq(atualizada.telefone, '(11) 3000-2222', 'telefone da oficina');
    await expectFail(await call('PATCH', `/oficinas/${ctx.oficinaQa.id}`, {
      token: ctx.tokens.admin, body: { cnpj: '12.345.678/0001-90' },
    }), 409, 'CNPJ duplicado na edição');
    await expectFail(await call('PATCH', `/oficinas/${ctx.oficinaQa.id}`, {
      token: ctx.tokens.admin, body: { emailResponsavel: 'oficina1@autotrackpro.com' },
    }), 409, 'e-mail duplicado na edição');

    const trocada = await expectOk(await call('PATCH', `/oficinas/${ctx.oficinaQa.id}`, {
      token: ctx.tokens.admin, body: { emailResponsavel: EMAIL_QA_OFICINA2, senha: 'NovaSenha@123' },
    }), 'trocar credenciais da oficina');
    eq(trocada.email_responsavel, EMAIL_QA_OFICINA2, 'novo e-mail do admin');
    await expectFail(await call('POST', '/auth/login', {
      body: { email: EMAIL_QA_OFICINA, senha: 'Oficina@123' },
    }), 401, 'login com e-mail antigo');
    const session = await login(EMAIL_QA_OFICINA2, 'NovaSenha@123');
    eq(session.user.oficinaId, ctx.oficinaQa.id, 'login com novas credenciais');
    ctx.oficinaQa.token = session.token;
  });

  await test('Desativar oficina remove das disponíveis e bloqueia agendamento', async () => {
    const desativada = await expectOk(await call('PATCH', `/oficinas/${ctx.oficinaQa.id}/status`, {
      token: ctx.tokens.admin, body: { ativa: false },
    }), 'desativar oficina');
    eq(Number(desativada.ativa), 0, 'oficina inativa');
    const disponiveis = await expectOk(await call('GET', '/veiculos/oficinas-disponiveis', { token: ctx.tokens.cli1 }));
    assert(!disponiveis.some((o) => o.id === ctx.oficinaQa.id), 'oficina inativa ainda disponível');

    await expectOk(await call('PUT', `/veiculos/${ctx.vehicleId}/vinculos/${ctx.oficinaQa.id}`, {
      token: ctx.tokens.cli1, body: { status: 'autorizado' },
    }), 'autorizar veículo na oficina QA');
    await expectFail(await call('POST', '/agendamentos', {
      token: ctx.tokens.cli1,
      body: { veiculoId: ctx.vehicleId, oficinaId: ctx.oficinaQa.id, dataAgendamento: '2027-04-01', horario: '09:00' },
    }), 400, 'agendamento em oficina inativa');

    const reativada = await expectOk(await call('PATCH', `/oficinas/${ctx.oficinaQa.id}/status`, {
      token: ctx.tokens.admin, body: { ativa: true },
    }), 'reativar oficina');
    eq(Number(reativada.ativa), 1, 'oficina reativada');
    const disponiveis2 = await expectOk(await call('GET', '/veiculos/oficinas-disponiveis', { token: ctx.tokens.cli1 }));
    assert(disponiveis2.some((o) => o.id === ctx.oficinaQa.id), 'oficina reativada ausente');
  });

  await test('Oficina não altera status de oficina', async () => {
    await expectFail(await call('PATCH', `/oficinas/${ctx.oficinaQa.id}/status`, {
      token: ctx.oficinaQa.token, body: { ativa: false },
    }), 403, 'admin de oficina alterando status');
  });

  section('13. Segurança e tratamento de erros');

  await test('Busca parametrizada não sofre injeção SQL', async () => {
    const injecao = "' OR 1=1 --";
    const veiculos = await expectOk(await call('GET', `/veiculos/oficina?search=${encodeURIComponent(injecao)}`, { token: ctx.tokens.of1 }));
    eq(veiculos.length, 0, 'busca de veículos com injeção');
    const os = await expectOk(await call('GET', `/os?search=${encodeURIComponent(injecao)}`, { token: ctx.tokens.of1 }));
    eq(os.length, 0, 'busca de OS com injeção');
  });

  await test('Rota inexistente retorna 404 padronizado', async () => {
    const response = await call('GET', '/rota-que-nao-existe');
    const body = await expectFail(response, 404, 'rota inexistente');
    assert(body.message.includes('Rota não encontrada'), 'mensagem de rota inexistente');
  });

  await test('JSON malformado retorna erro 400 (não 500)', async () => {
    const response = await call('POST', '/auth/login', { raw: '{"email": "x", ' });
    await expectFail(response, 400, 'JSON malformado');
  });

  await test('Todas as respostas de erro mantêm o envelope { success:false, message }', async () => {
    const amostras = [
      await call('GET', '/auth/me'),
      await call('GET', '/usuarios', { token: ctx.tokens.cli1 }),
      await call('POST', '/oficinas', { token: ctx.tokens.of1, body: {} }),
      await call('GET', '/rota-inexistente'),
    ];
    for (const response of amostras) {
      assert(response.body.success === false, 'success deveria ser false');
      assert(typeof response.body.message === 'string' && response.body.message.length > 0, 'message ausente');
    }
  });
}

/* ------------------------------------------------------------------ */
/* Orquestração                                                       */
/* ------------------------------------------------------------------ */
let fatal = null;
try {
  console.log('Preparando banco de teste isolado...');
  await setupDatabase();
  console.log('Iniciando API de teste...');
  await startServer();
  console.log(`API de teste no ar em ${BASE}`);
  await run();
} catch (error) {
  fatal = error;
  console.error('\n[ERRO FATAL]', error);
} finally {
  await stopServer();
  try {
    await dropDatabase();
  } catch (error) {
    console.error('[limpeza] falha ao remover banco de teste:', error.message);
  }
}

const failed = results.filter((r) => !r.ok);
const total = results.length;
const passed = total - failed.length;

console.log('\n' + '='.repeat(70));
console.log(`RESULTADO: ${passed}/${total} testes passaram (${failed.length} falhas)`);
if (failed.length) {
  console.log('\nFalhas:');
  for (const item of failed) console.log(`- [${item.section}] ${item.name}\n  ${item.error}`);
}
if (fatal) console.log(`\nErro fatal: ${fatal.message}`);
if (serverLog && (failed.length || fatal)) {
  console.log('\nÚltimas linhas do log da API:');
  console.log(serverLog.split(/\r?\n/).slice(-40).join('\n'));
}
console.log('='.repeat(70));

process.exit(failed.length || fatal ? 1 : 0);
