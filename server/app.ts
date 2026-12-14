import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import nodemailer from 'nodemailer';
import mysql, { type ResultSetHeader, type RowDataPacket } from 'mysql2';
import type { PoolConnection } from 'mysql2/promise';
import { pool } from './db.js';
import { BANCO_PADRAO, bancoAtual, bancoDoLogin, comBanco, noBancoPadrao } from './banco.js';
import { abrirLembrete, cifrarLembrete, emitirToken, lerToken } from './sessao.js';
import { carregarPfx } from './certificado.js';
import { CATALOGOS, COLUNAS_BLOQUEADAS, FORMATOS, MODOS, aplicarModelo, catalogoDoGrupo, executarLeitura, modeloSql, validarSqlProprio } from './pesquisaCatalogo.js';
import { cnpjValido, limparCnpj } from '../src/utils/cnpj.js';
import { FINALIDADES_SMTP, PAF_UFS, TIPOS_ATUACAO, UFS } from '../src/utils/listas.js';

type Linha = RowDataPacket & Record<string, unknown>;

type Nivel = 'super' | 'admin' | 'user';
const NIVEIS: Nivel[] = ['super', 'admin', 'user'];

interface UsuarioSessao {
  id: number;
  nome: string;
  email: string;
  /** sys_usuarios.nivel */
  role: Nivel;
  perfil_id: number;
  grupo_id: number;
}

/** Erro com status HTTP: a mensagem vai para o usuário como { erro } */
class ErroApi extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

/** Envolve a rota: erro vira { erro } com o status certo (500 sem detalhe de banco para o usuário) */
const rota = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
  try {
    const r = await fn(req, res);
    if (!res.headersSent) res.json(r ?? { ok: true });
  } catch (err) {
    if (err instanceof ErroApi) return res.status(err.status).json({ erro: err.message });
    const codigo = (err as { code?: string }).code;
    if (codigo === 'ER_DUP_ENTRY') return res.status(400).json({ erro: 'Já existe um registro com esse valor.' });
    if (codigo === 'ER_ROW_IS_REFERENCED_2') return res.status(400).json({ erro: 'O registro está em uso e não pode ser excluído.' });
    console.error(`${req.method} ${req.path}:`, err);
    res.status(500).json({ erro: 'Erro interno do servidor. Tente novamente.' });
  }
};

const texto = (v: unknown, rotulo: string, max: number, obrigatorio = false): string => {
  const t = String(v ?? '').trim();
  if (obrigatorio && !t) throw new ErroApi(400, `${rotulo} é obrigatório.`);
  if (t.length > max) throw new ErroApi(400, `${rotulo}: no máximo ${max} caracteres.`);
  return t;
};
/** Classificações do PAF-NFC-e (Ato DIAT 54/2026, Requisito VI, I, c/d); mesma lista em src/components/Desenvolvedor.tsx */
const ARQ_BD = ['Banco de dados local', 'Banco de dados interno', 'Banco de dados corporativo', 'Banco de dados na nuvem'];
const ARQ_SIST = ['PAF-NFC-e Local', 'PAF-NFC-e Interno', 'PAF-NFC-e Corporativo', 'PAF-NFC-e Nuvem'];
/** Uma das classificações; na nuvem, seguida de " - <empresa contratada>" (§ 5º) */
const arquitetura = (v: unknown, rotulo: string, lista: string[]): string => {
  const t = texto(v, rotulo, 120, true);
  const c = lista.find((x) => t === x || t.startsWith(`${x} - `));
  if (!c) throw new ErroApi(400, `${rotulo}: escolha uma das classificações (${lista.join(', ')}).`);
  if (/nuvem$/i.test(c) && !t.slice(c.length + 3).trim()) throw new ErroApi(400, `${rotulo}: na nuvem, informe a empresa contratada.`);
  return t;
};
/** Código de registro: aceita 0 (no ERP, a empresa 0 é a de demonstração) */
const id = (v: unknown, rotulo = 'Código'): number => {
  const n = Number(v);
  if (v === '' || v == null || !Number.isInteger(n) || n < 0) throw new ErroApi(400, `${rotulo} inválido.`);
  return n;
};
const flag = (v: unknown) => (v === true || v === 1 || v === '1' ? 1 : 0);
const opcional = (v: unknown, rotulo: string, max: number) => texto(v, rotulo, max) || null;
const digitos = (v: unknown, max: number) => String(v ?? '').replace(/\D/g, '').slice(0, max);

/**
 * sys_usuarios.nivel: super = todos os grupos e empresas; admin = os cadastros, só do próprio grupo;
 * user = só os módulos. Valor desconhecido vale como user.
 */
const usuarioErp = (u: Linha): UsuarioSessao => ({
  id: Number(u.id),
  nome: String(u.nome || u.login),
  email: String(u.login),
  role: NIVEIS.includes(u.nivel as Nivel) ? (u.nivel as Nivel) : 'user',
  perfil_id: 0,
  grupo_id: Number(u.grupo_id),
});
const COLUNAS_SESSAO = 'id, login, nome, nivel, grupo_id';
/** Edição do grupo (g) em sys_grupos.config: 'lite' = usa o BM-ERP Lite (erp-all-in-one) e não entra no Master nem nos módulos (menos o PDV, que é opcional no Lite) */
const EDICAO = "JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(g.config), g.config, '{}'), '$.edicao'))";

const ehBcrypt = (hash: string) => /^\$2[aby]\$/.test(hash);

/** Senha do ERP: bcrypt, ou legado em texto puro, md5, sha256 ou sha1 (hex) */
async function senhaConfere(digitada: string, gravada: string): Promise<boolean> {
  if (ehBcrypt(gravada)) return bcrypt.compare(digitada, gravada).catch(() => false);
  if (digitada === gravada) return true;
  return ['md5', 'sha256', 'sha1'].some((alg) => crypto.createHash(alg).update(digitada).digest('hex') === gravada.toLowerCase());
}

const usuarioAtual = (res: Response) => res.locals.usuario as UsuarioSessao;

/** Cadastros: só admin/super. O user só usa os módulos */
function exigirAdmin(res: Response) {
  const { role } = usuarioAtual(res);
  if (role !== 'admin' && role !== 'super') throw new ErroApi(403, 'Acesso restrito a administradores.');
}
function exigirSuper(res: Response) {
  if (usuarioAtual(res).role !== 'super') throw new ErroApi(403, 'Só o usuário super pode fazer isso.');
}

/** Filtro do grupo: o super vê tudo ('1=1'); o admin só o próprio grupo (coluna = grupo dele) */
function doGrupo(res: Response, coluna: string): { sql: string; params: number[] } {
  const eu = usuarioAtual(res);
  return eu.role === 'super' ? { sql: '1=1', params: [] } : { sql: `${coluna} = ?`, params: [eu.grupo_id] };
}

/** Grupo de um registro gravado pelo admin: só o dele */
function grupoPermitido(res: Response, grupoId: number) {
  const eu = usuarioAtual(res);
  if (eu.role !== 'super' && grupoId !== eu.grupo_id) throw new ErroApi(403, 'Você só pode cadastrar no seu grupo.');
  return grupoId;
}

/** Módulos liberados ao usuário (sys_usuarios_modulos); sem a tabela (script extras/2026-11-29_usuarios_modulos.sql), nenhum */
async function liberados(usuarioId: number): Promise<number[]> {
  try {
    const [l] = await pool.query<Linha[]>('SELECT modulo_id FROM sys_usuarios_modulos WHERE usuario_id = ?', [usuarioId]);
    return l.map((x) => Number(x.modulo_id));
  } catch (err) {
    if ((err as { code?: string }).code === 'ER_NO_SUCH_TABLE') return [];
    throw err;
  }
}

/** Módulos liberados de cada empresa do usuário (sys_empresas_modulos); empresa sem nenhum = todos. Sem a tabela (script extras/2026-12-08_empresas_modulos.sql), todos */
async function liberadosEmpresas(usuarioId: number): Promise<number[][]> {
  try {
    // Empresas do usuário: as liberadas; sem nenhuma, a principal (como no login dos módulos)
    const [l] = await pool.query<Linha[]>(
      `SELECT e.id, GROUP_CONCAT(em.modulo_id) AS modulos
         FROM sys_usuarios u
         JOIN sys_empresas e ON e.ativo = 1 AND (EXISTS (SELECT 1 FROM sys_usuarios_empresas ue WHERE ue.usuario_id = u.id AND ue.empresa_id = e.id)
              OR (e.id = u.empresa_id AND NOT EXISTS (SELECT 1 FROM sys_usuarios_empresas ue WHERE ue.usuario_id = u.id)))
         LEFT JOIN sys_empresas_modulos em ON em.empresa_id = e.id
        WHERE u.id = ? GROUP BY e.id`,
      [usuarioId],
    );
    return l.map((x) => (x.modulos ? String(x.modulos).split(',').map(Number) : []));
  } catch (err) {
    if ((err as { code?: string }).code === 'ER_NO_SUCH_TABLE') return [];
    throw err;
  }
}

/**
 * Acessos do perfil do operador (nível user; admin e super veem tudo): { <modulo_id>: '*' | [opções do menu] }.
 * null = sem restrição (sem perfil, ou perfil ainda sem acessos marcados). Módulo fora do objeto = bloqueado.
 * Os módulos leem a mesma coluna (server/moduloLiberado.ts e o menu de cada um): mudou a regra, mude lá também.
 */
async function acessosDoPerfil(usuarioId: number): Promise<Record<string, '*' | string[]> | null> {
  const [[p]] = await pool.query<Linha[]>(
    "SELECT p.acessos FROM sys_usuarios u JOIN sys_perfis p ON p.id = u.perfil_id WHERE u.id = ? AND u.nivel = 'user'",
    [usuarioId],
  );
  const a = typeof p?.acessos === 'string' ? JSON.parse(p.acessos) : p?.acessos;
  return a && typeof a === 'object' ? a : null;
}

/** Login marcado com debug em bmsoft.login_banco (desenvolvedor): os módulos abrem pelo sys_modulos.url_debug */
async function loginEmDebug(res: Response): Promise<boolean> {
  const login = String(res.locals.credencial ?? '').split(':')[0].trim().toLowerCase();
  try {
    const [[l]] = await pool.query<Linha[]>('SELECT debug FROM bmsoft.login_banco WHERE login = ?', [login]);
    return !!Number(l?.debug);
  } catch {
    return false; // antes do script: sem a coluna debug
  }
}

/**
 * Módulos do lançador. Super: todos. Admin: os liberados para alguma das empresas dele. Operador (user): desses, os
 * liberados no cadastro dele. Liberar um módulo traz os filhos dele e os pais (para chegar até eles); lista vazia =
 * todos. Só esconde: quem recusa o acesso pelo endereço é cada módulo (server/moduloLiberado.ts), com a mesma regra.
 */
async function modulosDoUsuario(res: Response): Promise<Linha[]> {
  // SELECT *: url_debug e ativo podem ainda não existir no banco (script não rodado); ativo = 0 não aparece
  const [linhas] = await pool.query<Linha[]>('SELECT * FROM sys_modulos ORDER BY pai_id, id');
  const debug = linhas.some((m) => m.url_debug) && (await loginEmDebug(res));
  const todos = linhas
    .filter((m) => Number(m.ativo ?? 1) !== 0)
    .map(({ id, empresa_id, pai_id, sigla, descricao, descricao_detalhada, url, url_debug, obs }) => ({
      id, empresa_id, pai_id, sigla, descricao, descricao_detalhada, obs,
      url: debug && url_debug ? url_debug : url,
    })) as Linha[];
  const eu = usuarioAtual(res);
  if (eu.role === 'super') return todos;
  const pai = new Map(todos.map((m) => [Number(m.id), Number(m.pai_id)]));
  // Corrente do módulo até a raiz (limite contra ciclo no cadastro)
  const corrente = (id: number) => {
    const c: number[] = [];
    for (let i = id; i && c.length < 20; i = pai.get(i) ?? 0) c.push(i);
    return c;
  };
  const filtrar = (lista: Linha[], lib: number[]) => {
    if (!lib.length) return lista;
    const visiveis = new Set<number>();
    for (const m of lista) {
      const c = corrente(Number(m.id));
      if (c.some((x) => lib.includes(x))) c.forEach((x) => visiveis.add(x));
    }
    return lista.filter((m) => visiveis.has(Number(m.id)));
  };
  const empresas = await liberadosEmpresas(eu.id);
  // Uma empresa sem restrição já libera todos
  const daEmpresa = filtrar(todos, empresas.some((l) => !l.length) ? [] : empresas.flat());
  if (eu.role !== 'user') return daEmpresa;
  // Operador: o perfil define os módulos; a lista do próprio usuário só tira
  const doUsuario = filtrar(daEmpresa, await liberados(eu.id));
  const perfil = await acessosDoPerfil(eu.id);
  if (!perfil) return doUsuario;
  const doPerfil = Object.keys(perfil).map(Number);
  return doPerfil.length ? filtrar(doUsuario, doPerfil) : [];
}

/** Módulos que já abrem o banco do usuário (server/banco.ts deles). Os outros só conhecem o padrão: não abrem para quem é de outro banco */
const COM_BANCO_POR_LOGIN = ['VEN', 'EST', 'COM', 'FIN', 'PCP', 'PDVA', 'PDV', 'CRM', 'B2B', 'REL', 'NFE', 'NFS', 'BAN'];

const FALTA_EMPRESAS_MODULOS = 'Falta criar a tabela dos módulos por empresa: rode o script extras/2026-12-08_empresas_modulos.sql.';

/** Confere e limpa o desenho do organograma que veio da tela (mesma regra para o padrão do grupo e os extras) */
function limparOrganograma(b: any) {
  const coord = (v: unknown) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 0 || n > 20000) throw new ErroApi(400, 'Posição inválida no organograma.');
    return n;
  };
  const nomes: Record<string, string> = {};
  for (const [k, v] of Object.entries((b.nomes ?? {}) as Record<string, any>)) {
    const nome = String(v ?? '').trim().slice(0, 60);
    if (!/^-\d+$/.test(k) || !nome) throw new ErroApi(400, 'Card inválido no organograma.');
    nomes[k] = nome;
  }
  // Card de tela: abre o módulo direto numa tela do menu dele (ir validado de novo no link e no módulo)
  const atalhos: Record<string, { modulo: number; ir: string }> = {};
  for (const [k, v] of Object.entries((b.atalhos ?? {}) as Record<string, any>)) {
    const ir = String(v?.ir ?? '');
    if (!nomes[k] || !/^\/[a-z0-9_-]{1,40}$/.test(ir)) throw new ErroApi(400, 'Card de tela inválido no organograma.');
    atalhos[k] = { modulo: id(v?.modulo, 'Módulo'), ir };
  }
  const nos: Record<string, { x: number; y: number }> = {};
  for (const [k, v] of Object.entries((b.nos ?? {}) as Record<string, any>)) {
    if (!/^\d+$/.test(k) && !nomes[k]) throw new ErroApi(400, 'Módulo inválido no organograma.');
    nos[k] = { x: coord(v?.x), y: coord(v?.y) };
  }
  if (Object.keys(nos).length > 500) throw new ErroApi(400, 'Módulos demais no organograma.');
  const pontos: Record<string, { em: [number, number]; t: number }> = {};
  for (const [k, v] of Object.entries((b.pontos ?? {}) as Record<string, any>)) {
    const em = Array.isArray(v?.em) ? [Number(v.em[0]), Number(v.em[1])] : [];
    const t = Number(v?.t);
    if (!/^-\d+$/.test(k) || nomes[k] || em.length !== 2 || !em.every(Number.isInteger) || !(t >= 0 && t <= 1))
      throw new ErroApi(400, 'Ponto de ligação inválido no organograma.');
    pontos[k] = { em: em as [number, number], t };
  }
  if (Object.keys(pontos).length > 500) throw new ErroApi(400, 'Pontos de ligação demais no organograma.');
  // Grupos: retângulo com nome e cor por trás dos cards (departamentos, por exemplo)
  const CORES_AREA = ['azul', 'verde', 'ambar', 'rosa', 'violeta', 'ciano', 'laranja', 'cinza'];
  const areas: Record<string, { x: number; y: number; w: number; h: number; nome: string; cor: string }> = {};
  for (const [k, v] of Object.entries((b.areas ?? {}) as Record<string, any>)) {
    const w = Math.round(Number(v?.w)),
      h = Math.round(Number(v?.h));
    if (!/^-\d+$/.test(k) || nomes[k] || pontos[k] || !CORES_AREA.includes(v?.cor) || !(w >= 40 && w <= 20000) || !(h >= 40 && h <= 20000))
      throw new ErroApi(400, 'Grupo inválido no organograma.');
    areas[k] = { x: coord(v?.x), y: coord(v?.y), w, h, nome: String(v?.nome ?? '').trim().slice(0, 60), cor: v.cor };
  }
  if (Object.keys(areas).length > 200) throw new ErroApi(400, 'Grupos demais no organograma.');
  // Textos soltos: tamanho da fonte (8 a 96 px), fonte da lista e cor #rrggbb
  const FONTES_TEXTO = ['padrao', 'serifada', 'mono', 'manuscrita'];
  const textos: Record<string, { x: number; y: number; texto: string; tamanho: number; fonte: string; cor: string }> = {};
  for (const [k, v] of Object.entries((b.textos ?? {}) as Record<string, any>)) {
    const texto = String(v?.texto ?? '').trim().slice(0, 500);
    const tamanho = Math.round(Number(v?.tamanho));
    if (
      !/^-\d+$/.test(k) || nomes[k] || pontos[k] || areas[k] || !texto || !(tamanho >= 8 && tamanho <= 96) ||
      !FONTES_TEXTO.includes(v?.fonte) || !/^#[0-9a-fA-F]{6}$/.test(String(v?.cor))
    )
      throw new ErroApi(400, 'Texto inválido no organograma.');
    textos[k] = { x: coord(v?.x), y: coord(v?.y), texto, tamanho, fonte: v.fonte, cor: v.cor };
  }
  if (Object.keys(textos).length > 200) throw new ErroApi(400, 'Textos demais no organograma.');
  // Linhas soltas: de (x1, y1) a (x2, y2), espessura de 0 a 20 px e cor #rrggbb
  const linhas: Record<string, { x1: number; y1: number; x2: number; y2: number; espessura: number; cor: string; seta?: boolean }> = {};
  for (const [k, v] of Object.entries((b.linhas ?? {}) as Record<string, any>)) {
    const espessura = Math.round(Number(v?.espessura));
    if (!/^-\d+$/.test(k) || nomes[k] || pontos[k] || areas[k] || textos[k] || !(espessura >= 0 && espessura <= 20) || !/^#[0-9a-fA-F]{6}$/.test(String(v?.cor)))
      throw new ErroApi(400, 'Linha inválida no organograma.');
    linhas[k] = { x1: coord(v?.x1), y1: coord(v?.y1), x2: coord(v?.x2), y2: coord(v?.y2), espessura, cor: v.cor, ...(v?.seta === true && { seta: true }) };
  }
  if (Object.keys(linhas).length > 200) throw new ErroApi(400, 'Linhas demais no organograma.');
  // Círculos: caixa da elipse, contorno de 0 (sem borda) a 20 px, cor #rrggbb e preenchido
  const circulos: Record<string, { x: number; y: number; w: number; h: number; espessura: number; cor: string; preenchido?: boolean }> = {};
  for (const [k, v] of Object.entries((b.circulos ?? {}) as Record<string, any>)) {
    const espessura = Math.round(Number(v?.espessura));
    const w = Math.round(Number(v?.w)),
      h = Math.round(Number(v?.h));
    if (
      !/^-\d+$/.test(k) || nomes[k] || pontos[k] || areas[k] || textos[k] || linhas[k] || !(espessura >= 0 && espessura <= 20) ||
      !/^#[0-9a-fA-F]{6}$/.test(String(v?.cor)) || !(w >= 20 && w <= 20000) || !(h >= 20 && h <= 20000)
    )
      throw new ErroApi(400, 'Círculo inválido no organograma.');
    circulos[k] = { x: coord(v?.x), y: coord(v?.y), w, h, espessura, cor: v.cor, ...(v?.preenchido === true && { preenchido: true }) };
  }
  if (Object.keys(circulos).length > 200) throw new ErroApi(400, 'Círculos demais no organograma.');
  const lig = Array.isArray(b.ligacoes) ? b.ligacoes : [];
  if (lig.length > 1000) throw new ErroApi(400, 'Ligações demais no organograma.');
  const vistas = new Set<string>();
  const ligacoes = lig
    // [de, para] ou [de, para, lado de saída, lado de chegada] (t, b, l, r: ligação puxada de um lado do card)
    .map((l: unknown) => {
      if (!Array.isArray(l)) return [];
      const lado = (v: unknown) => /^[tblr]$/.test(String(v));
      return [Number(l[0]), Number(l[1]), ...(lado(l[2]) ? (lado(l[3]) ? [l[2], l[3]] : [l[2]]) : [])];
    })
    .filter(
      ([a, c]: any[]) => a !== c && (nos[a] || pontos[a]) && (nos[c] || pontos[c]) && !vistas.has(`${a}-${c}`) && vistas.add(`${a}-${c}`),
    );
  // Ponto sem a ligação em que fica sai (a tela já tira em cascata; isto só barra o que vier torto)
  for (const k of Object.keys(pontos)) if (!vistas.has(pontos[k].em.join('-'))) delete pontos[k];
  // Módulos tirados do desenho (botão direito → Deletar)
  const ocultos = [...new Set((Array.isArray(b.ocultos) ? b.ocultos : []).map(Number))] as number[];
  if (ocultos.length > 1000 || ocultos.some((m) => !Number.isInteger(m) || m <= 0)) throw new ErroApi(400, 'Módulo oculto inválido no organograma.');
  for (const m of ocultos) delete nos[m];
  return {
    nos,
    ocultos,
    ligacoes: ligacoes.filter(([a, c]: any[]) => (nos[a] || pontos[a]) && (nos[c] || pontos[c])),
    nomes,
    atalhos,
    pontos,
    areas,
    textos,
    linhas,
    circulos,
  };
}

/** App Express com todas as rotas /api. Local: server.ts adiciona o Vite e o listen; Vercel: api/index.ts */
export function createApp() {
  const app = express();
  // Imagens do PDV vêm em base64 (o Master já reduz; a folga é para PNG grande)
  app.use('/api/empresas/:id/imagens', express.json({ limit: '4mb' }));
  app.use(express.json({ limit: '1mb' }));

  // ==========================================================
  // Login igual ao do bm-estoque: usuário do ERP (sys_usuarios.login + senha_hash). Senha em branco no banco =
  // primeiro acesso; senhas legadas (texto, md5, sha) passam para bcrypt. O banco do ERP sai do login (server/banco.ts).
  // ==========================================================
  app.post(
    '/api/login',
    rota(async (req) => {
      const login = texto(req.body?.login, 'Usuário', 100, true);
      // lembrete: a senha lembrada no navegador (cifrada por aqui, cifrarLembrete), no lugar da senha digitada
      const lembrete = typeof req.body?.lembrete === 'string' ? req.body.lembrete : '';
      const senha = lembrete ? abrirLembrete(login, lembrete) : typeof req.body?.senha === 'string' ? req.body.senha : '';
      if (senha === null) throw new ErroApi(401, 'A senha lembrada não vale mais: digite a senha.');
      return comBanco(await bancoDoLogin(pool, login), () => entrar(login, senha, req.body?.manter === true));
    }),
  );
  const entrar = async (login: string, senha: string, manter: boolean) => {
    const [rows] = await pool.query<Linha[]>(`SELECT ${COLUNAS_SESSAO}, senha_hash, (SELECT ${EDICAO} FROM sys_grupos g WHERE g.id = grupo_id) AS edicao FROM sys_usuarios WHERE ativo = 1 AND LOWER(TRIM(login)) = ? LIMIT 1`, [login.toLowerCase()]);
    const u = rows[0];
    if (!u) throw new ErroApi(401, `O usuário "${login}" não foi localizado ou está inativo.`);

    const gravada = String(u.senha_hash ?? '');
    if (!gravada.trim() || gravada.toUpperCase() === 'NULL') {
      if (senha.trim().length < 4) throw new ErroApi(401, 'Primeiro acesso: defina uma senha com pelo menos 4 caracteres.');
      await pool.query('UPDATE sys_usuarios SET senha_hash = ? WHERE id = ?', [await bcrypt.hash(senha, 10), u.id]);
    } else {
      if (!(await senhaConfere(senha, gravada))) throw new ErroApi(401, 'Usuário/senha inválido(s).');
      if (!ehBcrypt(gravada)) await pool.query('UPDATE sys_usuarios SET senha_hash = ? WHERE id = ?', [await bcrypt.hash(senha, 10), u.id]);
    }
    if (u.edicao === 'lite' && u.nivel !== 'super') throw new ErroApi(403, 'Sua empresa usa o BM-ERP Lite: entre por ele.');
    await pool.query('UPDATE sys_usuarios SET ultimo_acesso = NOW() WHERE id = ?', [u.id]).catch(() => undefined);

    return { token: emitirToken(Number(u.id), bancoAtual(), String(u.login), senha, manter), lembrete: cifrarLembrete(login, senha), usuario: usuarioErp(u) };
  };

  // ==========================================================
  // Daqui para baixo, toda rota /api exige um token válido. O usuário é relido a cada
  // requisição: desativado no ERP ou com o nível/grupo trocado, vale na hora.
  // ==========================================================
  app.use('/api', async (req: Request, res: Response, next: NextFunction) => {
    const sessao = lerToken(String(req.header('authorization') || '').replace(/^Bearer\s+/i, ''));
    if (!sessao) return res.status(401).json({ erro: 'Sessão expirada. Entre novamente.' });
    try {
      // Daqui até o fim da requisição, o pool é o do banco do usuário
      await comBanco(sessao.banco, async () => {
        const [rows] = await pool.query<Linha[]>(`SELECT ${COLUNAS_SESSAO} FROM sys_usuarios WHERE id = ? AND ativo = 1 LIMIT 1`, [sessao.usuarioId]);
        if (!rows.length) return res.status(401).json({ erro: 'Seu usuário foi desativado. Fale com o administrador.' });
        res.locals.usuario = usuarioErp(rows[0]);
        res.locals.credencial = sessao.credencial;
        next();
      });
    } catch (err) {
      console.error('Sessão:', err);
      res.status(503).json({ erro: 'Banco de dados indisponível. Tente novamente.' });
    }
  });

  app.get('/api/sessao', rota(async (_req, res) => ({ usuario: usuarioAtual(res) })));

  // Rodapé das telas: base, grupo, filial (empresa principal) e login
  app.get(
    '/api/rodape',
    rota(async (_req, res) => {
      const [rows] = await pool.query<Linha[]>(
        `SELECT u.login, g.nome AS grupo, COALESCE(NULLIF(e.nome_fantasia, ''), e.razao_social) AS empresa
           FROM sys_usuarios u LEFT JOIN sys_grupos g ON g.id = u.grupo_id LEFT JOIN sys_empresas e ON e.id = u.empresa_id
          WHERE u.id = ?`,
        [usuarioAtual(res).id],
      );
      const r = rows[0] ?? {};
      return { base: bancoAtual(), grupo: r.grupo ?? null, empresa: r.empresa ?? null, usuario: r.login ?? null };
    }),
  );

  // ==========================================================
  // Módulos (todos os papéis)
  // ==========================================================
  app.get('/api/modulos', rota(async (_req, res) => modulosDoUsuario(res)));
  // Organograma dos módulos (sys_grupos.config.organograma = { nos: { <modulo_id>: { x, y } }, ligacoes: [[de, para]],
  // nomes: { <id negativo>: nome }, atalhos: { <id negativo>: { modulo, ir } }, pontos: { <id negativo>: { em, t } } }:
  // os ids negativos são cards só de organização; com atalho, o card abre o módulo direto na tela ir; os pontos são
  // junções em cima da ligação em (fração t do caminho), de onde saem outras ligações; areas: { <id negativo>: { x, y,
  // w, h, nome, cor } } são os grupos, retângulos com cor por trás dos cards; textos: { <id negativo>: { x, y, texto,
  // tamanho, fonte, cor } } são textos soltos):
  // um por grupo, só desenho (não muda a hierarquia de sys_modulos). Todos leem o do próprio grupo; o admin grava o do
  // grupo dele; o super lê e grava o de qualquer grupo (?grupo=).
  const grupoDoOrganograma = (req: Request, res: Response) => {
    const eu = usuarioAtual(res);
    return eu.role === 'super' && req.query.grupo ? id(req.query.grupo, 'Grupo') : Number(eu.grupo_id);
  };
  // Organogramas extras do grupo (sys_grupos.config.organogramas = { <id>: { nome, empresas: [ids], usuarios: [ids],
  // dados } }): o usuário marcado vê o dele; senão, a empresa principal dele decide; senão, vale o padrão do grupo
  // (config.organograma). Uma empresa ou um usuário só pode estar em um deles.
  type Extra = { nome: string; empresas: number[]; usuarios: number[]; dados: unknown };
  const variante = (req: Request) => {
    const v = Number(req.query.variante ?? 0);
    if (!Number.isInteger(v) || v < 0) throw new ErroApi(400, 'Organograma inválido.');
    return v;
  };
  const lerOrganogramas = async (grupoId: number) => {
    const [[g]] = await pool.query<Linha[]>(
      "SELECT JSON_EXTRACT(IF(JSON_VALID(config), config, '{}'), '$.organograma') AS o, JSON_EXTRACT(IF(JSON_VALID(config), config, '{}'), '$.organogramas') AS v FROM sys_grupos WHERE id = ?",
      [grupoId],
    );
    if (!g) throw new ErroApi(404, 'Grupo não encontrado.');
    const json = (x: unknown) => (x ? (typeof x === 'string' ? JSON.parse(x) : x) : null);
    return { padrao: json(g.o), extras: (json(g.v) ?? {}) as Record<string, Extra> };
  };
  /** Grava o desenho no padrão (variante 0) ou num extra; extras = a lista inteira (criar, renomear, apagar) */
  const gravarOrganogramas = async (grupoId: number, v: number, dados?: unknown, extras?: Record<string, Extra>) => {
    if (v && dados) {
      extras ??= (await lerOrganogramas(grupoId)).extras;
      if (!extras[v]) throw new ErroApi(404, 'Organograma não encontrado.');
      extras[v] = { ...extras[v], dados };
    }
    const [r] = await pool.query<ResultSetHeader>(
      extras
        ? "UPDATE sys_grupos SET config = JSON_SET(IF(JSON_VALID(config), config, '{}'), '$.organogramas', CAST(? AS JSON)) WHERE id = ?"
        : "UPDATE sys_grupos SET config = JSON_SET(IF(JSON_VALID(config), config, '{}'), '$.organograma', CAST(? AS JSON)) WHERE id = ?",
      [JSON.stringify(extras ?? dados), grupoId],
    );
    if (!r.affectedRows) throw new ErroApi(404, 'Grupo não encontrado.');
  };
  /** Nome, empresas e usuários de um extra: do grupo, e cada empresa/usuário em um só */
  const conferirExtra = async (grupoId: number, b: any, extras: Record<string, Extra>, proprio: number) => {
    const nome = String(b?.nome ?? '').trim().slice(0, 60);
    if (!nome) throw new ErroApi(400, 'Informe o nome do organograma.');
    const ids = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0))];
    const empresas = ids(b?.empresas);
    const usuarios = ids(b?.usuarios);
    if (empresas.length) {
      const [e] = await pool.query<Linha[]>('SELECT id FROM sys_empresas WHERE grupo_id = ? AND id IN (?)', [grupoId, empresas]);
      if (e.length !== empresas.length) throw new ErroApi(400, 'Empresa de outro grupo no organograma.');
    }
    if (usuarios.length) {
      const [u] = await pool.query<Linha[]>('SELECT id FROM sys_usuarios WHERE grupo_id = ? AND id IN (?)', [grupoId, usuarios]);
      if (u.length !== usuarios.length) throw new ErroApi(400, 'Usuário de outro grupo no organograma.');
    }
    for (const [k, v] of Object.entries(extras)) {
      if (Number(k) === proprio) continue;
      if (v.empresas.some((x) => empresas.includes(x))) throw new ErroApi(400, `Uma das empresas marcadas já usa o organograma "${v.nome}".`);
      if (v.usuarios.some((x) => usuarios.includes(x))) throw new ErroApi(400, `Um dos usuários marcados já usa o organograma "${v.nome}".`);
    }
    return { nome, empresas, usuarios };
  };
  // Novo extra: já com o desenho que está na tela
  app.post(
    '/api/organograma/variantes',
    rota(async (req, res) => {
      exigirAdmin(res);
      const grupoId = grupoDoOrganograma(req, res);
      const { extras } = await lerOrganogramas(grupoId);
      const meta = await conferirExtra(grupoId, req.body, extras, 0);
      const novo = Math.max(0, ...Object.keys(extras).map(Number)) + 1;
      await gravarOrganogramas(grupoId, 0, undefined, { ...extras, [novo]: { ...meta, dados: limparOrganograma(req.body?.dados ?? {}) } });
      return { id: novo };
    }),
  );
  app.put(
    '/api/organograma/variantes/:id',
    rota(async (req, res) => {
      exigirAdmin(res);
      const grupoId = grupoDoOrganograma(req, res);
      const v = id(req.params.id, 'Organograma');
      const { extras } = await lerOrganogramas(grupoId);
      if (!extras[v]) throw new ErroApi(404, 'Organograma não encontrado.');
      await gravarOrganogramas(grupoId, 0, undefined, { ...extras, [v]: { ...extras[v], ...(await conferirExtra(grupoId, req.body, extras, v)) } });
    }),
  );
  app.delete(
    '/api/organograma/variantes/:id',
    rota(async (req, res) => {
      exigirAdmin(res);
      const grupoId = grupoDoOrganograma(req, res);
      const v = id(req.params.id, 'Organograma');
      const { extras } = await lerOrganogramas(grupoId);
      if (!extras[v]) throw new ErroApi(404, 'Organograma não encontrado.');
      delete extras[v];
      await gravarOrganogramas(grupoId, 0, undefined, extras);
    }),
  );
  app.get(
    '/api/organograma',
    rota(async (req, res) => {
      const grupoId = grupoDoOrganograma(req, res);
      const eu = usuarioAtual(res);
      const { padrao, extras } = await lerOrganogramas(grupoId);
      let atual = 0;
      if (req.query.variante !== undefined) {
        // Tela de desenho: o organograma escolhido (0 = padrão do grupo)
        exigirAdmin(res);
        atual = variante(req);
        if (atual && !extras[atual]) throw new ErroApi(404, 'Organograma não encontrado.');
      } else {
        // O que este usuário vê: o marcado para ele; senão, o da empresa principal dele; senão, o padrão do grupo
        const [[u]] = await pool.query<Linha[]>('SELECT empresa_id FROM sys_usuarios WHERE id = ?', [eu.id]);
        const achar = (f: (v: Extra) => boolean) => Object.entries(extras).find(([, v]) => f(v))?.[0];
        atual = Number(achar((v) => v.usuarios.includes(eu.id)) ?? achar((v) => v.empresas.includes(Number(u?.empresa_id))) ?? 0);
      }
      const organograma = atual ? extras[atual].dados : padrao;
      // Módulos do desenho que o usuário não pode abrir: vão só com nome e sigla (sem endereço), para aparecerem
      // desativados no lugar deles
      const liberados = new Set((await modulosDoUsuario(res)).map((m) => Number(m.id)));
      const usados = [
        ...Object.keys(organograma?.nos ?? {}).map(Number),
        ...Object.values((organograma?.atalhos ?? {}) as Record<string, { modulo: number }>).map((a) => Number(a?.modulo)),
      ].filter((m) => m > 0 && !liberados.has(m));
      // Módulo inativo (ativo = 0) some do desenho
      const [achados] = usados.length ? await pool.query<Linha[]>('SELECT * FROM sys_modulos WHERE id IN (?)', [[...new Set(usados)]]) : [[]];
      const bloqueados = (achados as Linha[])
        .filter((m) => Number(m.ativo ?? 1) !== 0)
        .map(({ id, pai_id, sigla, descricao }) => ({ id, pai_id, sigla, descricao }));
      const variantes =
        eu.role === 'admin' || eu.role === 'super'
          ? Object.entries(extras).map(([k, v]) => ({ id: Number(k), nome: v.nome, empresas: v.empresas, usuarios: v.usuarios }))
          : undefined;
      // Opções do menu que o perfil libera (só os módulos com lista; "*" e sem perfil = todas): o card de tela fora dela fica desativado
      const perfil = await acessosDoPerfil(usuarioAtual(res).id);
      const telas = perfil ? Object.fromEntries(Object.entries(perfil).filter(([, v]) => Array.isArray(v))) : {};
      return { grupo_id: grupoId, variante: atual, organograma, bloqueados, variantes, telas };
    }),
  );
  app.put(
    '/api/organograma',
    rota(async (req, res) => {
      exigirAdmin(res);
      const grupoId = grupoDoOrganograma(req, res);
      await gravarOrganogramas(grupoId, variante(req), limparOrganograma(req.body || {}));
    }),
  );
  // Logo do topo da tela de Módulos: a da empresa principal do usuário; sem ela, a do grupo; sem nenhuma, o BMsoft (null)
  app.get(
    '/api/logo',
    rota(async (_req, res) => {
      const [[l]] = await pool.query<Linha[]>(
        `SELECT IF(e.logo IS NULL, g.logo, e.logo) AS logo, IF(e.logo IS NULL, g.logo_tipo, e.logo_tipo) AS tipo
           FROM sys_usuarios u LEFT JOIN sys_empresas e ON e.id = u.empresa_id LEFT JOIN sys_grupos g ON g.id = u.grupo_id WHERE u.id = ?`,
        [usuarioAtual(res).id],
      );
      return { imagem: l?.logo ? `data:${l.tipo};base64,${Buffer.from(l.logo).toString('base64')}` : null };
    }),
  );

  /** Endereço do módulo com o acesso do usuário: montado aqui para a senha não ir ao navegador */
  app.get(
    '/api/modulos/:id/link',
    rota(async (req, res) => {
      const m = (await modulosDoUsuario(res)).find((x) => Number(x.id) === id(req.params.id));
      if (!m) throw new ErroApi(404, 'Módulo não encontrado ou não liberado para o seu perfil.');
      const url = String(m.url || '');
      if (!url) throw new ErroApi(400, `O módulo "${m.descricao}" não tem endereço cadastrado.`);
      if (!noBancoPadrao() && !COM_BANCO_POR_LOGIN.includes(String(m.sigla))) throw new ErroApi(400, `O módulo "${m.descricao}" ainda não está disponível para a base da sua empresa.`);
      const user = Buffer.from(String(res.locals.credencial)).toString('base64');
      // O módulo entra direto (sem login) no grupo e na empresa principal do usuário; em erro, volta para o Master
      // (volta = endereço do Master no navegador) com ?erro=<mensagem>
      const [[u]] = await pool.query<Linha[]>('SELECT grupo_id, empresa_id FROM sys_usuarios WHERE id = ?', [usuarioAtual(res).id]);
      const params = new URLSearchParams({ g: String(u.grupo_id), e: String(u.empresa_id), user });
      const volta = String(req.query.volta || '');
      if (/^https?:\/\/[^\s]+$/i.test(volta)) params.set('volta', volta);
      // Tema do Master (light/dark): o módulo abre no mesmo modo
      if (req.query.tema === 'light' || req.query.tema === 'dark') params.set('tema', req.query.tema);
      // Tela do menu do módulo (card de tela do organograma): o módulo valida e abre direto nela
      if (/^\/[a-z0-9_-]{1,40}$/.test(String(req.query.ir ?? ''))) params.set('ir', String(req.query.ir));
      return { url: `${url}${url.includes('?') ? '&' : '?'}${params}` };
    }),
  );

  // ==========================================================
  // Preferências das listas e formulários (todos os usuários). sys_usuarios.config_listas é compartilhado com o
  // Romaneio e o bm-estoque: o Master usa só a chave "master_listas"
  // ==========================================================
  const CHAVE_LISTAS = 'master_listas';
  const configListas = async (usuarioId: number): Promise<Record<string, unknown>> => {
    const [[u]] = await pool.query<Linha[]>('SELECT config_listas FROM sys_usuarios WHERE id = ?', [usuarioId]);
    try {
      const obj = JSON.parse(String(u?.config_listas || '{}'));
      return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
    } catch {
      return {};
    }
  };
  app.get('/api/config-listas', rota(async (_req, res) => (await configListas(usuarioAtual(res).id))[CHAVE_LISTAS] || {}));
  app.put(
    '/api/config-listas',
    rota(async (req, res) => {
      const corpo = req.body;
      if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) throw new ErroApi(400, 'Configuração inválida.');
      const { id: usuarioId } = usuarioAtual(res);
      const json = JSON.stringify({ ...(await configListas(usuarioId)), [CHAVE_LISTAS]: corpo });
      if (json.length > 60_000) throw new ErroApi(413, 'Configuração muito grande.');
      await pool.query('UPDATE sys_usuarios SET config_listas = ? WHERE id = ?', [json, usuarioId]);
    }),
  );

  // ==========================================================
  // Cadastros: super (tudo) e admin (só o próprio grupo)
  // ==========================================================
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    try {
      exigirAdmin(res);
      next();
    } catch (err) {
      res.status((err as ErroApi).status).json({ erro: (err as ErroApi).message });
    }
  });

  app.get(
    '/api/indicadores',
    rota(async (_req, res) => {
      const f = doGrupo(res, 'grupo_id');
      const [[t]] = await pool.query<Linha[]>(
        `SELECT (SELECT COUNT(*) FROM sys_usuarios WHERE ativo = 1 AND ${f.sql}) AS usuarios, (SELECT COUNT(*) FROM sys_empresas WHERE ativo = 1 AND ${f.sql}) AS empresas`,
        [...f.params, ...f.params],
      );
      return { usuarios: Number(t.usuarios), empresas: Number(t.empresas) };
    }),
  );

  /**
   * POST e PUT de grupos, empresas e perfis: só o super grava (o admin só vê). As colunas vêm só de ler(), nunca
   * das chaves do corpo.
   */
  const gravacao = (rotaBase: string, tabela: string, ler: (b: Record<string, unknown>) => Record<string, unknown>) => {
    app.post(
      `/api/${rotaBase}`,
      rota(async (req, res) => {
        exigirSuper(res);
        const [r] = await pool.query<ResultSetHeader>(`INSERT INTO ${tabela} SET ?`, [ler(req.body || {})]);
        return { id: r.insertId };
      }),
    );
    app.put(
      `/api/${rotaBase}/:id`,
      rota(async (req, res) => {
        exigirSuper(res);
        const codigo = id(req.params.id);
        const [r] = await pool.query<ResultSetHeader>(`UPDATE ${tabela} SET ? WHERE id = ?`, [ler(req.body || {}), codigo]);
        if (!r.affectedRows) throw new ErroApi(404, 'Registro não encontrado.');
        return { id: codigo };
      }),
    );
  };
  /**
   * Logo do grupo/empresa no corpo da gravação: sem a chave, mantém a gravada; '' remove; data URL (WebP/PNG já
   * ajustada ao espaço pelo Master) troca.
   */
  const lerLogo = (b: Record<string, unknown>) => {
    if (!('logo' in b)) return {};
    if (!b.logo) return { logo: null, logo_tipo: null };
    const m = /^data:(image\/(?:webp|png));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.logo));
    if (!m) throw new ErroApi(400, 'Logo inválida: use uma imagem PNG, JPG ou WebP.');
    const logo = Buffer.from(m[2], 'base64');
    if (logo.length > 512 * 1024) throw new ErroApi(400, 'Logo grande demais (máximo 512 KB).');
    return { logo, logo_tipo: m[1] };
  };
  /** Logo gravada de um grupo/empresa (admin: só do grupo dele) */
  const rotaLogo = (rotaBase: string, tabela: string, colunaGrupo: string) =>
    app.get(
      `/api/${rotaBase}/:id/logo`,
      rota(async (req, res) => {
        const f = doGrupo(res, colunaGrupo);
        const [[l]] = await pool.query<Linha[]>(`SELECT logo, logo_tipo FROM ${tabela} WHERE id = ? AND ${f.sql}`, [id(req.params.id), ...f.params]);
        return { imagem: l?.logo ? `data:${l.logo_tipo};base64,${Buffer.from(l.logo).toString('base64')}` : null };
      }),
    );

  /** Exclusão lógica (só o super): cadastros do ERP com movimentação não são apagados */
  const inativar = (rotaBase: string, tabela: string) =>
    app.delete(
      `/api/${rotaBase}/:id`,
      rota(async (req, res) => {
        exigirSuper(res);
        const [r] = await pool.query<ResultSetHeader>(`UPDATE ${tabela} SET ativo = 0 WHERE id = ?`, [id(req.params.id)]);
        if (!r.affectedRows) throw new ErroApi(404, 'Registro não encontrado.');
      }),
    );

  // ---------- Grupos (admin: só vê o dele) ----------
  app.get(
    '/api/grupos',
    rota(async (_req, res) => {
      const f = doGrupo(res, 'g.id');
      return (await pool.query<Linha[]>(`SELECT g.id, g.nome, g.ativo, COALESCE(${EDICAO} = 'lite', 0) AS lite, (SELECT COUNT(*) FROM sys_empresas e WHERE e.grupo_id = g.id) AS empresas FROM sys_grupos g WHERE ${f.sql} ORDER BY g.nome`, f.params))[0];
    }),
  );
  gravacao('grupos', 'sys_grupos', (b) => ({
    nome: texto(b.nome, 'Nome do grupo', 100, true),
    ativo: flag(b.ativo),
    // Só a chave edicao do JSON: o resto da configuração do grupo fica como está
    ...('lite' in b && { config: mysql.raw(flag(b.lite) ? "JSON_SET(IF(JSON_VALID(config), config, '{}'), '$.edicao', 'lite')" : "IF(JSON_VALID(config), JSON_REMOVE(config, '$.edicao'), config)") }),
    ...lerLogo(b),
  }));
  inativar('grupos', 'sys_grupos');
  rotaLogo('grupos', 'sys_grupos', 'id');

  // ---------- Configurações dos módulos por grupo (sys_grupos.config, JSON com uma chave por módulo) ----------
  // Super: qualquer grupo; admin: só o dele. Gravar um módulo não mexe nas chaves dos outros.
  const lerConfigGrupo = async (grupoId: number): Promise<Record<string, any>> => {
    const [[g]] = await pool.query<Linha[]>('SELECT config FROM sys_grupos WHERE id = ?', [grupoId]);
    if (!g) throw new ErroApi(404, 'Grupo não encontrado.');
    try {
      const obj = JSON.parse(String(g.config || '{}'));
      return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
    } catch {
      return {};
    }
  };
  /** Modelos do Assistente IA que o grupo pode escolher (o primeiro é o padrão) */
  const MODELOS_IA = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
  /**
   * Valida o que cada módulo grava (antes = o que estava gravado); módulo novo = entrada nova aqui e aba nova em
   * Configuracoes.tsx
   */
  const CONFIG_MODULOS: Record<string, (b: Record<string, unknown>, antes: Record<string, any>) => Record<string, unknown>> = {
    // Assistente IA dos módulos: sempre com a chave do próprio grupo (nunca uma da BMsoft); a chave não volta para a tela
    ia: (b, antes) => {
      const modelo = String(b.modelo || MODELOS_IA[0]);
      if (!MODELOS_IA.includes(modelo)) throw new ErroApi(400, 'Modelo inválido.');
      const chave = texto(b.chave, 'Chave da API', 300) || String(antes?.chave || ''); // em branco mantém a gravada
      const ativo = flag(b.ativo);
      if (ativo && !chave) throw new ErroApi(400, 'Informe a chave da API da Anthropic para ligar o assistente.');
      return { ativo, modelo, chave, web: flag(b.web) };
    },
    estoque: (b) => {
      const fonte = String(b.imagens_fonte || 'google');
      if (fonte !== 'google' && fonte !== 'serper') throw new ErroApi(400, 'Fonte das imagens inválida.');
      const chave = texto(b.serper_api_key, 'Chave da API Serper', 100);
      if (fonte === 'serper' && !chave) throw new ErroApi(400, 'Informe a chave da API Serper.');
      return { imagens_fonte: fonte, serper_api_key: chave };
    },
  };
  app.get(
    '/api/grupos/:id/config',
    rota(async (req, res) => {
      const c = await lerConfigGrupo(grupoPermitido(res, id(req.params.id)));
      // A chave da IA nunca vai para a tela: só se existe
      if (c.ia) c.ia = { ativo: !!c.ia.ativo, modelo: c.ia.modelo, web: !!c.ia.web, tem_chave: !!c.ia.chave };
      return c;
    }),
  );
  app.put(
    '/api/grupos/:id/config/:modulo',
    rota(async (req, res) => {
      const grupoId = grupoPermitido(res, id(req.params.id));
      const validar = CONFIG_MODULOS[req.params.modulo];
      if (!validar) throw new ErroApi(400, 'Módulo sem configuração.');
      const atual = await lerConfigGrupo(grupoId);
      const json = JSON.stringify({ ...atual, [req.params.modulo]: validar(req.body || {}, atual[req.params.modulo] || {}) });
      if (json.length > 60_000) throw new ErroApi(413, 'Configuração muito grande.');
      await pool.query('UPDATE sys_grupos SET config = ? WHERE id = ?', [json, grupoId]);
    }),
  );

  // ---------- Campos das pesquisas do erp-vendas por grupo (ven_pesquisa_campos): só o super ----------
  // O suporte escolhe tabela e coluna em listas; o erp-vendas monta o SQL. Nada digitado vira SQL.
  // Tabelas, campos do sistema e SQL vêm de pesquisaCatalogo.ts, cópia idêntica do arquivo do erp-vendas.
  type TabelaPesquisa = { tabela: string; rotulo: string; alias: string; colunas?: string[] };
  /** Tabelas liberadas por pesquisa (as que o catálogo já junta no FROM) */
  const TABELAS_PESQUISA: Record<string, TabelaPesquisa[]> = Object.fromEntries(
    Object.entries(CATALOGOS).map(([p, c]) => [p, Object.entries(c.tabelas).map(([tabela, t]) => ({ tabela, ...t }))]),
  );
  /**
   * Campos do sistema (os `campos` do catálogo): "Criar Pesquisa" grava um por linha, sem tabela, para o suporte mudar
   * nome, pesquisa e "no grid", ou desligar. `usa` = tabela.coluna que o campo mostra: escolhida no "Novo", grava a
   * linha do campo do sistema (nunca um extra repetido); some da lista de colunas enquanto essa linha existir no grupo.
   */
  type CampoPadrao = { chave: string; label: string; formato?: string; busca?: string; visivel?: boolean; usa?: string };
  const PADRAO_PESQUISA: Record<string, CampoPadrao[]> = Object.fromEntries(
    Object.entries(CATALOGOS).map(([p, c]) => [p, Object.entries(c.campos).map(([chave, f]) => ({ chave, label: f.label, formato: f.formato, busca: f.busca, visivel: f.visivel, usa: f.usa }))]),
  );
  const FORMATOS_PESQUISA = FORMATOS;
  const MODOS_PESQUISA = MODOS;

  const tabelaPesquisa = (pesquisa: unknown, tabela: unknown): TabelaPesquisa => {
    const t = TABELAS_PESQUISA[String(pesquisa)]?.find((x) => x.tabela === tabela);
    if (!t) throw new ErroApi(400, 'Tabela não liberada para esta pesquisa.');
    return t;
  };
  /** Campo do sistema que já mostra esta coluna */
  const doSistema = (pesquisa: string, tabela: string, coluna: string) => PADRAO_PESQUISA[pesquisa]?.find((c) => c.usa === `${tabela}.${coluna}`);
  /** Colunas liberadas; `existentes` = chaves de campos do sistema já gravados no grupo (essas colunas ficam de fora) */
  const colunasPesquisa = async (pesquisa: string, t: TabelaPesquisa, existentes = new Set<string>()) => {
    const [r] = await pool.query<Linha[]>(
      'SELECT column_name AS coluna, data_type AS tipo FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? ORDER BY ordinal_position',
      [t.tabela],
    );
    return r
      .map((x) => {
        const s = doSistema(pesquisa, t.tabela, String(x.coluna));
        return { coluna: String(x.coluna), tipo: String(x.tipo), ...(s && { sistema: s.label, chave: s.chave, formato: s.formato ?? '', busca: s.busca ?? '' }) };
      })
      .filter((c) => !COLUNAS_BLOQUEADAS.test(c.coluna) && (!t.colunas || t.colunas.includes(c.coluna)) && !(c.chave && existentes.has(c.chave)));
  };
  const opcao = (v: unknown, lista: string[], rotulo: string) => {
    const s = String(v ?? '');
    if (s && !lista.includes(s)) throw new ErroApi(400, `${rotulo} inválido.`);
    return s || null;
  };
  const lerCampoPesquisa = async (b: Record<string, unknown>) => {
    const t = tabelaPesquisa(b.pesquisa, b.tabela);
    const coluna = String(b.coluna ?? '');
    const sistema = doSistema(String(b.pesquisa), t.tabela, coluna);
    // Coluna de campo do sistema: grava a linha dele (sem tabela), nunca um campo extra repetido
    if (sistema)
      return {
        pesquisa: String(b.pesquisa),
        chave: sistema.chave,
        tabela: null,
        coluna: null,
        label: texto(b.label, 'Nome na pesquisa', 60, true),
        formato: sistema.formato ?? null,
        busca: sistema.busca ? opcao(b.busca, MODOS_PESQUISA, 'Tipo de pesquisa') : null,
        visivel: flag(b.visivel),
        ativo: flag(b.ativo),
      };
    if (!(await colunasPesquisa(String(b.pesquisa), t)).some((c) => c.coluna === coluna)) throw new ErroApi(400, 'Escolha uma coluna desta tabela.');
    return {
      pesquisa: String(b.pesquisa),
      chave: `${t.alias}_${coluna}`.slice(0, 40),
      tabela: t.tabela,
      coluna,
      label: texto(b.label, 'Nome na pesquisa', 60, true),
      formato: opcao(b.formato, FORMATOS_PESQUISA, 'Formato'),
      busca: opcao(b.busca, MODOS_PESQUISA, 'Tipo de pesquisa'),
      visivel: flag(b.visivel),
      ativo: flag(b.ativo),
    };
  };
  const grupoExiste = async (grupoId: number) => {
    const [[g]] = await pool.query<Linha[]>('SELECT id FROM sys_grupos WHERE id = ?', [grupoId]);
    if (!g) throw new ErroApi(404, 'Grupo não encontrado.');
    return grupoId;
  };

  app.get(
    '/api/pesquisa-campos/tabelas',
    rota(async (_req, res) => {
      exigirSuper(res);
      return Object.fromEntries(Object.entries(TABELAS_PESQUISA).map(([p, l]) => [p, l.map(({ tabela, rotulo }) => ({ tabela, rotulo }))]));
    }),
  );
  app.get(
    '/api/pesquisa-campos/colunas',
    rota(async (req, res) => {
      exigirSuper(res);
      const pesquisa = String(req.query.pesquisa);
      const [r] = await pool.query<Linha[]>('SELECT chave FROM ven_pesquisa_campos WHERE grupo_id = ? AND pesquisa = ? AND tabela IS NULL', [Number(req.query.grupo), pesquisa]);
      return colunasPesquisa(pesquisa, tabelaPesquisa(pesquisa, req.query.tabela), new Set(r.map((x) => String(x.chave))));
    }),
  );
  app.get(
    '/api/grupos/:id/pesquisa-campos',
    rota(async (req, res) => {
      exigirSuper(res);
      const [r] = await pool.query<Linha[]>(
        'SELECT id, pesquisa, chave, tabela, coluna, label, formato, busca, visivel, ativo FROM ven_pesquisa_campos WHERE grupo_id = ? AND pesquisa = ? ORDER BY tabela IS NOT NULL, id',
        [id(req.params.id), String(req.query.pesquisa ?? '')],
      );
      // buscavel: campo do sistema que não pesquisa (ex.: imagem, estoque) não aceita tipo de pesquisa
      return r.map((x) => ({ ...x, buscavel: !!x.tabela || !!PADRAO_PESQUISA[x.pesquisa]?.find((c) => c.chave === x.chave)?.busca }));
    }),
  );
  app.post(
    '/api/grupos/:id/pesquisa-campos',
    rota(async (req, res) => {
      exigirSuper(res);
      const grupoId = await grupoExiste(id(req.params.id));
      const c = await lerCampoPesquisa(req.body || {});
      const [r] = await pool.query<ResultSetHeader>('INSERT INTO ven_pesquisa_campos SET ?, grupo_id = ?, criado_em = NOW(), usuario_id = ?', [c, grupoId, usuarioAtual(res).id]);
      return { id: r.insertId };
    }),
  );
  app.put(
    '/api/grupos/:id/pesquisa-campos/:campo',
    rota(async (req, res) => {
      exigirSuper(res);
      const [[atual]] = await pool.query<Linha[]>('SELECT pesquisa, chave, tabela FROM ven_pesquisa_campos WHERE id = ? AND grupo_id = ?', [id(req.params.campo), id(req.params.id)]);
      if (!atual) throw new ErroApi(404, 'Campo não encontrado.');
      const b = req.body || {};
      // Campo do sistema: só nome, pesquisa (se ele pesquisa), "no grid" e ativo
      const padrao = atual.tabela ? null : PADRAO_PESQUISA[atual.pesquisa]?.find((x) => x.chave === atual.chave);
      const c = padrao
        ? {
            label: texto(b.label, 'Nome na pesquisa', 60, true),
            busca: padrao.busca ? opcao(b.busca, MODOS_PESQUISA, 'Tipo de pesquisa') : null,
            visivel: flag(b.visivel),
            ativo: flag(b.ativo),
          }
        : await lerCampoPesquisa(b);
      await pool.query('UPDATE ven_pesquisa_campos SET ?, atualizado_em = NOW(), usuario_id = ? WHERE id = ?', [c, usuarioAtual(res).id, id(req.params.campo)]);
      return { id: id(req.params.campo) };
    }),
  );
  app.delete(
    '/api/grupos/:id/pesquisa-campos/:campo',
    rota(async (req, res) => {
      exigirSuper(res);
      const [r] = await pool.query<ResultSetHeader>('DELETE FROM ven_pesquisa_campos WHERE id = ? AND grupo_id = ?', [id(req.params.campo), id(req.params.id)]);
      if (!r.affectedRows) throw new ErroApi(404, 'Campo não encontrado.');
    }),
  );
  // SQL da pesquisa: o padrão (gerado do catálogo + campos do grupo) e o próprio do grupo, que o suporte edita.
  // O próprio fica em sys_grupos.config → pesquisas_sql.<pesquisa>; o erp-vendas usa ele no lugar do padrão.
  const catalogoSql = async (grupoId: number, pesquisa: unknown) => {
    const cat = await catalogoDoGrupo(pool, String(pesquisa ?? ''), grupoId);
    if (!cat) throw new ErroApi(400, 'Pesquisa inválida.');
    return cat;
  };
  /** O modelo com os marcadores trocados: uma filial do grupo (a primeira) e a busca de exemplo */
  const sqlFinal = async (grupoId: number, pesquisa: string, sql: string, busca: string) => {
    const erro = validarSqlProprio(sql);
    if (erro) throw new ErroApi(400, erro);
    const cat = await catalogoSql(grupoId, pesquisa);
    const [[e]] = await pool.query<Linha[]>('SELECT id FROM sys_empresas WHERE grupo_id = ? ORDER BY id LIMIT 1', [grupoId]);
    if (!e) throw new ErroApi(400, 'O grupo não tem empresa para testar o SQL.');
    return { cat, empresa: Number(e.id), q: aplicarModelo(sql, cat, busca.slice(0, 100), [], { servico: '0' }, Number(e.id)) };
  };
  /** Roda o SQL (somente leitura) com uma filial do grupo e a busca de exemplo: linhas e colunas do grid que faltam */
  const testarSql = async (grupoId: number, pesquisa: string, sql: string, busca: string) => {
    const { cat, q } = await sqlFinal(grupoId, pesquisa, sql, busca);
    let linhas: unknown[];
    let campos: { name: string }[];
    try {
      [linhas, campos] = (await executarLeitura(pool, q.sql, q.params)) as any;
    } catch (err: any) {
      throw new ErroApi(400, `O SQL não rodou: ${err?.sqlMessage || err?.message || err}`);
    }
    const tem = new Set(campos.map((f) => f.name));
    const faltam = ['id', ...Object.keys(cat.campos)].filter((k) => !tem.has(k)).map((k) => cat.campos[k]?.label ?? k);
    return { linhas: linhas.length, faltam };
  };
  app.get(
    '/api/grupos/:id/pesquisa-sql',
    rota(async (req, res) => {
      exigirSuper(res);
      const grupoId = await grupoExiste(id(req.params.id));
      const cat = await catalogoSql(grupoId, req.query.pesquisa);
      const proprio = (await lerConfigGrupo(grupoId)).pesquisas_sql?.[String(req.query.pesquisa)];
      return { padrao: modeloSql(cat), proprio: typeof proprio === 'string' ? proprio : null };
    }),
  );
  // Raw: o SQL final, com os valores no lugar dos ? (só para ver e copiar; no erp-vendas eles vão como parâmetros)
  app.post(
    '/api/grupos/:id/pesquisa-sql/raw',
    rota(async (req, res) => {
      exigirSuper(res);
      const b = req.body || {};
      const { empresa, q } = await sqlFinal(await grupoExiste(id(req.params.id)), String(b.pesquisa ?? ''), String(b.sql ?? ''), String(b.busca ?? ''));
      let i = 0;
      const sql = q.sql.replace(/\?/g, () => {
        const v = q.params[i++];
        return typeof v === 'number' ? String(v) : `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
      });
      return { sql, empresa };
    }),
  );
  app.post(
    '/api/grupos/:id/pesquisa-sql/testar',
    rota(async (req, res) => {
      exigirSuper(res);
      const b = req.body || {};
      return testarSql(await grupoExiste(id(req.params.id)), String(b.pesquisa ?? ''), String(b.sql ?? ''), String(b.busca ?? ''));
    }),
  );
  app.put(
    '/api/grupos/:id/pesquisa-sql',
    rota(async (req, res) => {
      exigirSuper(res);
      const grupoId = await grupoExiste(id(req.params.id));
      const b = req.body || {};
      const pesquisa = String(b.pesquisa ?? '');
      const sql = String(b.sql ?? '').trim();
      // Só grava o que roda: um erro aqui pararia a pesquisa do grupo (o erp-vendas cairia no padrão)
      const teste = await testarSql(grupoId, pesquisa, sql, 'teste');
      if (teste.faltam.includes('id')) throw new ErroApi(400, 'O SQL precisa trazer a coluna id (a chave da linha).');
      const config = await lerConfigGrupo(grupoId);
      const json = JSON.stringify({ ...config, pesquisas_sql: { ...config.pesquisas_sql, [pesquisa]: sql } });
      if (json.length > 60_000) throw new ErroApi(413, 'Configuração muito grande.');
      await pool.query('UPDATE sys_grupos SET config = ? WHERE id = ?', [json, grupoId]);
      return teste;
    }),
  );
  // Voltar Padrão: tira o SQL próprio (o erp-vendas volta a gerar o SQL)
  app.delete(
    '/api/grupos/:id/pesquisa-sql',
    rota(async (req, res) => {
      exigirSuper(res);
      const grupoId = await grupoExiste(id(req.params.id));
      const config = await lerConfigGrupo(grupoId);
      const { [String(req.query.pesquisa)]: _, ...resto } = config.pesquisas_sql ?? {};
      const { pesquisas_sql: __, ...sem } = config;
      await pool.query('UPDATE sys_grupos SET config = ? WHERE id = ?', [JSON.stringify(Object.keys(resto).length ? { ...sem, pesquisas_sql: resto } : sem), grupoId]);
    }),
  );
  // Criar Pesquisa: grava os campos do sistema que faltam no grupo, para o suporte ajustar em vez de digitar um a um
  app.post(
    '/api/grupos/:id/pesquisa-campos/padrao',
    rota(async (req, res) => {
      exigirSuper(res);
      const grupoId = await grupoExiste(id(req.params.id));
      const pesquisa = String(req.query.pesquisa ?? '');
      const campos = PADRAO_PESQUISA[pesquisa];
      if (!campos) throw new ErroApi(400, 'Pesquisa inválida.');
      const usuario = usuarioAtual(res).id;
      // A chave única (grupo, pesquisa, chave) deixa de fora os que já existem
      const [r] = await pool.query<ResultSetHeader>(
        `INSERT IGNORE INTO ven_pesquisa_campos (grupo_id, pesquisa, chave, label, formato, busca, visivel, ativo, criado_em, usuario_id)
         VALUES ${campos.map(() => '(?, ?, ?, ?, ?, ?, ?, 1, NOW(), ?)').join(', ')}`,
        campos.flatMap((c) => [grupoId, pesquisa, c.chave, c.label, c.formato ?? null, c.busca ?? null, c.visivel ? 1 : 0, usuario]),
      );
      return { criados: r.affectedRows };
    }),
  );
  // Voltar ao padrão: apaga os campos do grupo numa pesquisa (o erp-vendas volta a usar só os do sistema, como vêm)
  app.delete(
    '/api/grupos/:id/pesquisa-campos',
    rota(async (req, res) => {
      exigirSuper(res);
      const pesquisa = String(req.query.pesquisa ?? '');
      if (!(pesquisa in TABELAS_PESQUISA)) throw new ErroApi(400, 'Pesquisa inválida.');
      const [r] = await pool.query<ResultSetHeader>('DELETE FROM ven_pesquisa_campos WHERE grupo_id = ? AND pesquisa = ?', [id(req.params.id), pesquisa]);
      return { excluidos: r.affectedRows };
    }),
  );

  // ---------- Empresas (admin: só vê as do grupo dele) ----------
  app.get(
    '/api/empresas',
    rota(async (_req, res) => {
      const f = doGrupo(res, 'e.grupo_id');
      return (
        await pool.query<Linha[]>(
          `SELECT e.id, e.grupo_id, g.nome AS grupo_nome, e.razao_social, e.nome_fantasia, e.cnpj, e.inscricao_estadual, e.inscricao_municipal,
                  e.tipo_atuacao, e.cep, e.logradouro, e.numero, e.complemento, e.bairro, e.cidade, e.uf, e.paf_uf, e.paf_restaurante, e.telefone, e.email, e.ativo
             FROM sys_empresas e LEFT JOIN sys_grupos g ON g.id = e.grupo_id WHERE ${f.sql} ORDER BY e.razao_social`,
          f.params,
        )
      )[0];
    }),
  );
  gravacao('empresas', 'sys_empresas', (b) => {
    const cnpj = limparCnpj(String(b.cnpj ?? ''));
    if (!cnpjValido(cnpj)) throw new ErroApi(400, 'CNPJ inválido: confira os dígitos.');
    const tipo = String(b.tipo_atuacao || '');
    if (!TIPOS_ATUACAO.includes(tipo)) throw new ErroApi(400, 'Informe o tipo de atuação.');
    const uf = String(b.uf || '').toUpperCase();
    if (uf && !UFS.includes(uf)) throw new ErroApi(400, 'UF inválida.');
    const cep = digitos(b.cep, 8);
    if (cep && cep.length !== 8) throw new ErroApi(400, 'O CEP tem 8 dígitos.');
    // PAF-NFC-e: só os estados que o sistema atende (cada estado tem os seus requisitos)
    const pafUf = String(b.paf_uf || '').toUpperCase();
    if (pafUf && !PAF_UFS.includes(pafUf)) throw new ErroApi(400, `O PAF-NFC-e de ${pafUf} ainda não é atendido pelo sistema.`);
    // Mesas e comandas são do PAF-NFC-e (Bloco II): sem PAF, não há bar/restaurante
    if (flag(b.paf_restaurante) && !pafUf) throw new ErroApi(400, 'Bar/restaurante só com PAF-NFC-e: esta empresa não usa PAF. Escolha o estado do PAF antes de ligar.');
    return {
      grupo_id: id(b.grupo_id, 'Grupo'),
      razao_social: texto(b.razao_social, 'Razão social', 150, true),
      nome_fantasia: opcional(b.nome_fantasia, 'Nome fantasia', 100),
      cnpj,
      inscricao_estadual: opcional(b.inscricao_estadual, 'Inscrição estadual', 20),
      inscricao_municipal: opcional(b.inscricao_municipal, 'Inscrição municipal', 20),
      tipo_atuacao: tipo,
      cep: cep || null,
      logradouro: opcional(b.logradouro, 'Logradouro', 150),
      numero: opcional(b.numero, 'Número', 10),
      complemento: opcional(b.complemento, 'Complemento', 60),
      bairro: opcional(b.bairro, 'Bairro', 80),
      cidade: opcional(b.cidade, 'Cidade', 80),
      uf: uf || null,
      paf_uf: pafUf || null,
      paf_restaurante: flag(b.paf_restaurante),
      telefone: digitos(b.telefone, 20) || null,
      email: opcional(b.email, 'E-mail', 120),
      ativo: flag(b.ativo),
      ...lerLogo(b),
    };
  });
  inativar('empresas', 'sys_empresas');
  rotaLogo('empresas', 'sys_empresas', 'grupo_id');

  // Módulos que a empresa pode usar (sys_empresas_modulos; nenhum = todos): só o super vê e grava
  app.get(
    '/api/empresas/:id/modulos',
    rota(async (req, res) => {
      exigirSuper(res);
      try {
        const [l] = await pool.query<Linha[]>('SELECT modulo_id FROM sys_empresas_modulos WHERE empresa_id = ?', [id(req.params.id)]);
        return l.map((x) => Number(x.modulo_id));
      } catch (err) {
        if ((err as { code?: string }).code === 'ER_NO_SUCH_TABLE') throw new ErroApi(400, FALTA_EMPRESAS_MODULOS);
        throw err;
      }
    }),
  );
  app.put(
    '/api/empresas/:id/modulos',
    rota(async (req, res) => {
      exigirSuper(res);
      const empresaId = id(req.params.id);
      // Sem a lista, recusa: gravar vazio liberaria todos
      if (!Array.isArray(req.body?.modulos)) throw new ErroApi(400, 'Informe os módulos da empresa.');
      const modulos = [...new Set((req.body.modulos as unknown[]).map((m) => id(m, 'Módulo')))];
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        await conn.query('DELETE FROM sys_empresas_modulos WHERE empresa_id = ?', [empresaId]);
        if (modulos.length) await conn.query('INSERT INTO sys_empresas_modulos (empresa_id, modulo_id) VALUES ?', [modulos.map((m) => [empresaId, m])]);
        await conn.commit();
      } catch (err) {
        await conn.rollback();
        const { code } = err as { code?: string };
        if (code === 'ER_NO_SUCH_TABLE') throw new ErroApi(400, FALTA_EMPRESAS_MODULOS);
        if (code === 'ER_NO_REFERENCED_ROW_2') throw new ErroApi(400, 'Empresa ou módulo não encontrado.');
        throw err;
      } finally {
        conn.release();
      }
    }),
  );

  // ---------- Certificados digitais A1 da empresa (super: qualquer empresa; admin: só as do grupo dele) ----------
  // Um por empresa em sys_empresas_certificados, lido pelo erp-nfe e pelo erp-nfs (senha em texto, como eles esperam;
  // só o Master grava). Nenhuma rota devolve o arquivo nem a senha. server/certificado.ts é cópia idêntica do erp-nfe.
  const empresaPermitida = async (res: Response, empresaId: number) => {
    const [[e]] = await pool.query<Linha[]>('SELECT grupo_id FROM sys_empresas WHERE id = ?', [empresaId]);
    if (!e) throw new ErroApi(404, 'Empresa não encontrada.');
    grupoPermitido(res, Number(e.grupo_id));
    return empresaId;
  };
  /** Data do certificado no horário de Brasília, como o MySQL grava ("aaaa-mm-dd hh:mm:ss") */
  const dataBrasilia = (d: Date) => d.toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' });

  app.get(
    '/api/empresas/:id/certificado',
    rota(async (req, res) => {
      const empresaId = await empresaPermitida(res, id(req.params.id));
      const [linhas] = await pool.query<Linha[]>(
        `SELECT nome_arquivo, cnpj, razao_social, numero_serie, emissor, valido_de, valido_ate, DATEDIFF(valido_ate, NOW()) AS dias, atualizado_em
           FROM sys_empresas_certificados WHERE empresa_id = ?`,
        [empresaId],
      );
      return { certificado: linhas[0] ?? null };
    }),
  );
  app.put(
    '/api/empresas/:id/certificado',
    rota(async (req, res) => {
      const empresaId = await empresaPermitida(res, id(req.params.id));
      const b = req.body || {};
      const senha = typeof b.senha === 'string' ? b.senha : '';
      if (!senha) throw new ErroApi(400, 'Informe a senha do certificado.');
      const pfx = Buffer.from(String(b.arquivo || ''), 'base64');
      if (!pfx.length) throw new ErroApi(400, 'Escolha o arquivo do certificado (.pfx ou .p12).');
      if (pfx.length > 200_000) throw new ErroApi(400, 'Arquivo grande demais para um certificado A1.');
      const nome = texto(b.nome, 'Nome do arquivo', 160) || 'certificado.pfx';
      let info;
      try {
        info = carregarPfx(pfx, senha).info; // senha errada ou arquivo inválido não chegam ao banco
      } catch (err) {
        throw new ErroApi(400, (err as Error).message);
      }
      await pool.query(
        `INSERT INTO sys_empresas_certificados (empresa_id, nome_arquivo, arquivo, senha, cnpj, razao_social, numero_serie, emissor, valido_de, valido_ate)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE nome_arquivo = VALUES(nome_arquivo), arquivo = VALUES(arquivo), senha = VALUES(senha), cnpj = VALUES(cnpj),
           razao_social = VALUES(razao_social), numero_serie = VALUES(numero_serie), emissor = VALUES(emissor),
           valido_de = VALUES(valido_de), valido_ate = VALUES(valido_ate)`,
        [empresaId, nome, pfx, senha, info.cnpj || null, info.razaoSocial.slice(0, 160) || null, info.numeroSerie.slice(0, 80) || null, info.emissor.slice(0, 255) || null, dataBrasilia(info.validoDe), dataBrasilia(info.validoAte)],
      );
    }),
  );
  app.delete(
    '/api/empresas/:id/certificado',
    rota(async (req, res) => {
      const empresaId = await empresaPermitida(res, id(req.params.id));
      const [r] = await pool.query<ResultSetHeader>('DELETE FROM sys_empresas_certificados WHERE empresa_id = ?', [empresaId]);
      if (!r.affectedRows) throw new ErroApi(404, 'Certificado não encontrado.');
    }),
  );

  // ---------- Contas de e-mail da empresa (sys_empresas_smtp; SQL em ../extras/2026-11-24_smtp_*.sql) ----------
  // Uma por finalidade (FINALIDADES_SMTP): o módulo usa a da sua finalidade e, sem ela, a 'padrao'. Lidas pelo erp-nfe
  // (XML/DANFE, inclusive os do erp-pdv) e pelo erp-compras (cotações). Senha em texto, como o certificado (os módulos
  // autenticam com ela); nenhuma rota a devolve. Mesmas permissões do certificado. Excluir apaga (não há movimentação).
  /** Corpo da tela → linha da tabela; senha em branco mantém a gravada (fica de fora) */
  const smtpDoCorpo = (b: any) => {
    const porta = Number(b.porta) || (flag(b.usa_ssl) ? 465 : 587);
    if (!Number.isInteger(porta) || porta < 1 || porta > 65535) throw new ErroApi(400, 'Porta inválida.');
    const finalidade = String(b.finalidade || '');
    if (!FINALIDADES_SMTP[finalidade]) throw new ErroApi(400, 'Escolha a finalidade da conta.');
    const senha = typeof b.senha === 'string' && b.senha ? b.senha : undefined;
    if (senha && senha.length > 255) throw new ErroApi(400, 'Senha: no máximo 255 caracteres.');
    return {
      finalidade,
      host: texto(b.host, 'Servidor SMTP', 255, true),
      porta,
      usuario: opcional(b.usuario, 'Usuário', 255),
      remetente: opcional(b.remetente, 'Remetente', 255),
      responder_para: opcional(b.responder_para, 'Responder para', 255),
      usa_ssl: flag(b.usa_ssl),
      usa_tls: flag(b.usa_tls),
      ...(senha !== undefined && { senha }),
    };
  };
  const gravarSmtp = async (req: Request, res: Response, smtpId: number | null) => {
    const empresaId = await empresaPermitida(res, id(req.params.id));
    const s = smtpDoCorpo(req.body || {});
    try {
      if (smtpId === null) {
        await pool.query('INSERT INTO sys_empresas_smtp SET ?, empresa_id = ?', [s, empresaId]);
      } else {
        const [r] = await pool.query<ResultSetHeader>('UPDATE sys_empresas_smtp SET ? WHERE id = ? AND empresa_id = ?', [s, smtpId, empresaId]);
        if (!r.affectedRows) throw new ErroApi(404, 'Conta de e-mail não encontrada.');
      }
    } catch (err) {
      if ((err as { code?: string }).code === 'ER_DUP_ENTRY') throw new ErroApi(400, `Já existe uma conta para ${FINALIDADES_SMTP[s.finalidade]} nesta empresa.`);
      throw err;
    }
  };

  app.get(
    '/api/empresas/:id/smtp',
    rota(async (req, res) => {
      const empresaId = await empresaPermitida(res, id(req.params.id));
      return (
        await pool.query<Linha[]>(
          `SELECT id, finalidade, host, porta, usuario, remetente, responder_para, usa_ssl, usa_tls,
                  senha IS NOT NULL AND senha <> '' AS tem_senha, DATE_FORMAT(atualizado_em, '%Y-%m-%d %H:%i') AS atualizado_em
             FROM sys_empresas_smtp WHERE empresa_id = ? ORDER BY finalidade <> 'padrao', finalidade`,
          [empresaId],
        )
      )[0];
    }),
  );
  app.post('/api/empresas/:id/smtp', rota((req, res) => gravarSmtp(req, res, null)));
  app.put('/api/empresas/:id/smtp/:smtpId', rota((req, res) => gravarSmtp(req, res, id(req.params.smtpId))));
  app.delete(
    '/api/empresas/:id/smtp/:smtpId',
    rota(async (req, res) => {
      const empresaId = await empresaPermitida(res, id(req.params.id));
      const [r] = await pool.query<ResultSetHeader>('DELETE FROM sys_empresas_smtp WHERE id = ? AND empresa_id = ?', [id(req.params.smtpId), empresaId]);
      if (!r.affectedRows) throw new ErroApi(404, 'Conta de e-mail não encontrada.');
    }),
  );
  /** Conecta e autentica com o que está na tela (senha em branco = a gravada da conta `id`), sem enviar e-mail */
  app.post(
    '/api/empresas/:id/smtp/testar',
    rota(async (req, res) => {
      const empresaId = await empresaPermitida(res, id(req.params.id));
      const s = smtpDoCorpo(req.body || {});
      const smtpId = Number(req.body?.id) || 0;
      const senha =
        s.senha ??
        (await pool.query<Linha[]>('SELECT senha FROM sys_empresas_smtp WHERE id = ? AND empresa_id = ?', [smtpId, empresaId]))[0][0]?.senha ??
        '';
      const transporte = nodemailer.createTransport({
        host: s.host,
        port: s.porta,
        secure: !!s.usa_ssl || s.porta === 465,
        requireTLS: !!s.usa_tls && !s.usa_ssl,
        auth: s.usuario ? { user: s.usuario, pass: senha } : undefined,
        connectionTimeout: 15_000,
      });
      try {
        await transporte.verify();
      } catch (err) {
        throw new ErroApi(400, `O servidor recusou a conexão: ${(err as Error).message}`);
      }
    }),
  );

  // ---------- Empresa das imagens do PDV (só admin/super; os caixas do PDV ficam no erp-pdv-admin) ----------
  const empresaDoPdv = async (req: Request, res: Response) => {
    exigirAdmin(res);
    return empresaPermitida(res, id(req.params.id));
  };

    // ---------- Imagens do PDV da empresa (pdv_imagens; SQL em erp-pdv/code/extras/2026-11-20_pdv_imagens.sql) ----------
  // Vitrines do erp-pdv (tela = caixa: tela de venda; cliente: tela do cliente, vertical; SQL 2026-11-21_pdv_imagens_tela.sql):
  // as ativas dentro do período se revezam. A imagem chega em base64 (o Master
  // reduz para WebP antes de enviar) e só sai pela rota da própria imagem, nunca na lista.
  const TIPOS_IMAGEM = ['image/webp', 'image/jpeg', 'image/png'];
  const dataOpcional = (v: unknown, rotulo: string) => {
    const t = String(v ?? '').trim();
    if (!t) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) throw new ErroApi(400, `${rotulo} inválida.`);
    return t;
  };
  app.get(
    '/api/empresas/:id/imagens',
    rota(async (req, res) => {
      const empresaId = await empresaDoPdv(req, res);
      return (
        await pool.query<Linha[]>(
          `SELECT id, titulo, tipo, LENGTH(imagem) AS tamanho, DATE_FORMAT(data_inicio, '%Y-%m-%d') AS data_inicio,
                  DATE_FORMAT(data_fim, '%Y-%m-%d') AS data_fim, ordem, ativo
             FROM pdv_imagens WHERE empresa_id = ? AND tela = ? ORDER BY ordem, id`,
          [empresaId, req.query.tela === 'cliente' ? 'cliente' : 'caixa'],
        )
      )[0];
    }),
  );
  app.get(
    '/api/empresas/:id/imagens/:img',
    rota(async (req, res) => {
      const empresaId = await empresaDoPdv(req, res);
      const [[i]] = await pool.query<Linha[]>('SELECT imagem, tipo FROM pdv_imagens WHERE id = ? AND empresa_id = ?', [id(req.params.img), empresaId]);
      if (!i) throw new ErroApi(404, 'Imagem não encontrada.');
      return { imagem: Buffer.from(i.imagem).toString('base64'), tipo: i.tipo };
    }),
  );
  const gravarImagem = async (req: Request, res: Response, imagemId: number | null) => {
    const empresaId = await empresaDoPdv(req, res);
    const b = req.body || {};
    const titulo = opcional(b.titulo, 'Texto', 100);
    const [inicio, fim] = [dataOpcional(b.data_inicio, 'Data de início'), dataOpcional(b.data_fim, 'Data de fim')];
    if (inicio && fim && fim < inicio) throw new ErroApi(400, 'A data de fim é anterior à de início.');
    const ordem = Number.isInteger(Number(b.ordem)) ? Number(b.ordem) : 0;
    const tela = b.tela === 'cliente' ? 'cliente' : 'caixa';
    // Na edição a imagem é opcional: sem ela, mantém a gravada
    let imagem: Buffer | null = null;
    if (b.imagem) {
      if (!TIPOS_IMAGEM.includes(b.tipo)) throw new ErroApi(400, 'Imagem em formato não aceito (use JPG, PNG ou WebP).');
      imagem = Buffer.from(String(b.imagem), 'base64');
      if (imagem.length > 3 * 1024 * 1024) throw new ErroApi(400, 'Imagem grande demais (máximo 3 MB).');
    } else if (imagemId === null) throw new ErroApi(400, 'Escolha a imagem.');
    if (imagemId !== null) {
      const [r] = await pool.query<ResultSetHeader>(
        `UPDATE pdv_imagens SET titulo = ?, data_inicio = ?, data_fim = ?, ordem = ?, ativo = ?,
                imagem = COALESCE(?, imagem), tipo = IF(? IS NULL, tipo, ?), atualizado_em = NOW() WHERE id = ? AND empresa_id = ?`,
        [titulo, inicio, fim, ordem, flag(b.ativo), imagem, imagem, b.tipo ?? null, imagemId, empresaId],
      );
      if (!r.affectedRows) throw new ErroApi(404, 'Imagem não encontrada.');
      return { id: imagemId };
    }
    const [r] = await pool.query<ResultSetHeader>(
      `INSERT INTO pdv_imagens (empresa_id, tela, titulo, imagem, tipo, data_inicio, data_fim, ordem, ativo, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
      [empresaId, tela, titulo, imagem, b.tipo, inicio, fim, ordem, b.ativo === undefined ? 1 : flag(b.ativo)],
    );
    return { id: r.insertId };
  };
  app.post('/api/empresas/:id/imagens', rota((req, res) => gravarImagem(req, res, null)));
  app.put('/api/empresas/:id/imagens/:img', rota((req, res) => gravarImagem(req, res, id(req.params.img))));
  // Imagem não tem movimentação: excluir apaga
  app.delete(
    '/api/empresas/:id/imagens/:img',
    rota(async (req, res) => {
      const empresaId = await empresaDoPdv(req, res);
      const [r] = await pool.query<ResultSetHeader>('DELETE FROM pdv_imagens WHERE id = ? AND empresa_id = ?', [id(req.params.img), empresaId]);
      if (!r.affectedRows) throw new ErroApi(404, 'Imagem não encontrada.');
    }),
  );

  // ---------- Desenvolvedor do PAF-NFC-e (sys_paf, uma linha para todo o ERP; lida pelo erp-pdv): só o super ----------
  const CAMPOS_PAF = 'desenvolvedor_razao, desenvolvedor_cnpj, desenvolvedor_ie, desenvolvedor_im, desenvolvedor_endereco, desenvolvedor_telefone, desenvolvedor_responsavel, arq_bd, arq_sist, versao, atualizado_em';
  app.get(
    '/api/desenvolvedor',
    rota(async (_req, res) => {
      exigirSuper(res);
      const [[p]] = await pool.query<Linha[]>(`SELECT ${CAMPOS_PAF} FROM sys_paf WHERE id = 1`);
      return { desenvolvedor: p ?? null };
    }),
  );
  app.put(
    '/api/desenvolvedor',
    rota(async (req, res) => {
      exigirSuper(res);
      const b = req.body || {};
      const cnpj = limparCnpj(String(b.desenvolvedor_cnpj ?? ''));
      if (!cnpjValido(cnpj)) throw new ErroApi(400, 'CNPJ inválido: confira os dígitos.');
      const p = {
        desenvolvedor_razao: texto(b.desenvolvedor_razao, 'Razão social', 50, true),
        desenvolvedor_cnpj: cnpj,
        desenvolvedor_ie: digitos(b.desenvolvedor_ie, 14),
        desenvolvedor_im: digitos(b.desenvolvedor_im, 14),
        desenvolvedor_endereco: texto(b.desenvolvedor_endereco, 'Endereço', 150),
        desenvolvedor_telefone: digitos(b.desenvolvedor_telefone, 20),
        desenvolvedor_responsavel: texto(b.desenvolvedor_responsavel, 'Responsável técnico', 60),
        arq_bd: arquitetura(b.arq_bd, 'Arquitetura do banco', ARQ_BD),
        arq_sist: arquitetura(b.arq_sist, 'Arquitetura do sistema', ARQ_SIST),
        versao: texto(b.versao, 'Versão do PAF-NFC-e', 10, true),
      };
      // atualizado_em é a "data da última atualização instalada" do Menu Fiscal (Requisito VI, I): só anda quando a versão muda
      // (vem antes do SET dos campos, porque o MySQL avalia da esquerda para a direita)
      await pool.query('INSERT INTO sys_paf SET ?, id = 1, criado_em = NOW() ON DUPLICATE KEY UPDATE atualizado_em = IF(versao <=> VALUES(versao), atualizado_em, NOW()), ?', [p, p]);
    }),
  );

  // ---------- Perfis (de cada grupo; o admin cuida dos do grupo dele) ----------
  // acessos: { <modulo_id>: '*' | [opções do menu] } (null = tudo liberado); vale para o nível user (acessosDoPerfil)
  app.get(
    '/api/perfis',
    rota(async (_req, res) => {
      exigirAdmin(res);
      const f = doGrupo(res, 'p.grupo_id');
      return (
        await pool.query<Linha[]>(
          `SELECT p.id, p.grupo_id, g.nome AS grupo_nome, p.nome, p.descricao, p.acessos,
                  (SELECT COUNT(*) FROM sys_usuarios u WHERE u.perfil_id = p.id) AS usuarios
             FROM sys_perfis p LEFT JOIN sys_grupos g ON g.id = p.grupo_id
            WHERE ${f.sql} ORDER BY g.nome, p.nome`,
          f.params,
        )
      )[0];
    }),
  );
  /** Confere os acessos vindos da tela: módulos que existem e opções do menu (as chaves do TELAS_MODULOS) */
  const lerAcessos = async (v: unknown): Promise<string | null> => {
    if (v == null) return null;
    if (typeof v !== 'object' || Array.isArray(v)) throw new ErroApi(400, 'Acessos do perfil inválidos.');
    const ids = Object.keys(v).map(Number);
    if (ids.length > 500 || ids.some((m) => !Number.isInteger(m) || m <= 0)) throw new ErroApi(400, 'Módulo inválido nos acessos do perfil.');
    if (ids.length) {
      const [l] = await pool.query<Linha[]>('SELECT id FROM sys_modulos WHERE id IN (?)', [ids]);
      if (l.length !== ids.length) throw new ErroApi(400, 'Módulo inexistente nos acessos do perfil.');
    }
    const a: Record<string, '*' | string[]> = {};
    for (const [k, opcoes] of Object.entries(v as Record<string, unknown>)) {
      if (opcoes === '*') a[k] = '*';
      else if (Array.isArray(opcoes) && opcoes.length <= 200 && opcoes.every((o) => typeof o === 'string' && /^[\w\/?=&.-]{1,100}$/.test(o)))
        a[k] = [...new Set(opcoes as string[])];
      else throw new ErroApi(400, 'Opção de menu inválida nos acessos do perfil.');
    }
    return JSON.stringify(a);
  };
  const gravarPerfil = async (codigo: number | null, b: Record<string, unknown>, res: Response) => {
    exigirAdmin(res);
    const dados = {
      grupo_id: grupoPermitido(res, id(b.grupo_id, 'Grupo')),
      nome: texto(b.nome, 'Nome do perfil', 60, true),
      descricao: opcional(b.descricao, 'Descrição', 255),
      acessos: await lerAcessos(b.acessos),
    };
    try {
      if (codigo === null) return { id: (await pool.query<ResultSetHeader>('INSERT INTO sys_perfis SET ?', [dados]))[0].insertId };
      const f = doGrupo(res, 'grupo_id');
      const [[antes]] = await pool.query<Linha[]>(`SELECT grupo_id FROM sys_perfis WHERE id = ? AND ${f.sql}`, [codigo, ...f.params]);
      if (!antes) throw new ErroApi(404, 'Perfil não encontrado.');
      // Trocar de grupo com usuário de outro grupo no perfil deixaria o usuário com perfil alheio
      if (Number(antes.grupo_id) !== dados.grupo_id) {
        const [[u]] = await pool.query<Linha[]>('SELECT COUNT(*) AS n FROM sys_usuarios WHERE perfil_id = ?', [codigo]);
        if (Number(u.n)) throw new ErroApi(400, 'O perfil tem usuários: não dá para trocar o grupo dele.');
      }
      await pool.query('UPDATE sys_perfis SET ? WHERE id = ?', [dados, codigo]);
      return { id: codigo };
    } catch (err) {
      if ((err as { code?: string }).code === 'ER_DUP_ENTRY') throw new ErroApi(400, 'Já existe um perfil com esse nome no grupo.');
      throw err;
    }
  };
  app.post('/api/perfis', rota(async (req, res) => gravarPerfil(null, req.body || {}, res)));
  app.put('/api/perfis/:id', rota(async (req, res) => gravarPerfil(id(req.params.id), req.body || {}, res)));
  // Sem coluna ativo: apaga de verdade; em uso por usuário, a chave estrangeira recusa
  app.delete(
    '/api/perfis/:id',
    rota(async (req, res) => {
      exigirAdmin(res);
      const f = doGrupo(res, 'grupo_id');
      const [r] = await pool.query<ResultSetHeader>(`DELETE FROM sys_perfis WHERE id = ? AND ${f.sql}`, [id(req.params.id), ...f.params]);
      if (!r.affectedRows) throw new ErroApi(404, 'Perfil não encontrado.');
    }),
  );

  // ---------- Usuários (admin: só os do grupo dele, sem mexer em super) ----------
  /** Usuários que o logado vê e altera: o super, todos; o admin, os do grupo dele que não são super */
  const usuariosAlteraveis = (res: Response, prefixo = '') => {
    const f = doGrupo(res, `${prefixo}grupo_id`);
    return usuarioAtual(res).role === 'super' ? f : { sql: `${f.sql} AND ${prefixo}nivel <> 'super'`, params: f.params };
  };

  app.get(
    '/api/usuarios',
    rota(async (_req, res) => {
      const f = usuariosAlteraveis(res, 'u.');
      const [rows] = await pool.query<Linha[]>(
        `SELECT u.id, u.login, u.nome, u.grupo_id, g.nome AS grupo_nome, u.empresa_id, COALESCE(NULLIF(e.nome_fantasia, ''), e.razao_social) AS empresa_nome,
                u.perfil_id, p.nome AS perfil_nome, u.nivel, u.balcao, u.ativo, DATE_FORMAT(u.ultimo_acesso, '%Y-%m-%d %H:%i') AS ultimo_acesso,
                (SELECT GROUP_CONCAT(ue.empresa_id) FROM sys_usuarios_empresas ue WHERE ue.usuario_id = u.id) AS empresas
           FROM sys_usuarios u LEFT JOIN sys_grupos g ON g.id = u.grupo_id LEFT JOIN sys_empresas e ON e.id = u.empresa_id
           LEFT JOIN sys_perfis p ON p.id = u.perfil_id
          WHERE ${f.sql}
          ORDER BY grupo_nome, empresa_nome, u.login`,
        f.params,
      );
      // Módulos liberados (sys_usuarios_modulos; sem a tabela, nenhum = todos)
      const modulos = new Map<number, number[]>();
      if (rows.length) {
        try {
          const [l] = await pool.query<Linha[]>('SELECT usuario_id, modulo_id FROM sys_usuarios_modulos WHERE usuario_id IN (?)', [rows.map((u) => u.id)]);
          for (const x of l) modulos.set(Number(x.usuario_id), [...(modulos.get(Number(x.usuario_id)) ?? []), Number(x.modulo_id)]);
        } catch (err) {
          if ((err as { code?: string }).code !== 'ER_NO_SUCH_TABLE') throw err;
        }
      }
      return rows.map((u) => ({ ...u, empresas: u.empresas ? String(u.empresas).split(',').map(Number) : [], modulos: modulos.get(Number(u.id)) ?? [] }));
    }),
  );

  /**
   * Login novo ou trocado: único entre todos os bancos (é ele que diz o banco, server/banco.ts). Usuário de um banco que
   * não é o padrão entra em bmsoft.login_banco, na mesma transação. `anterior` = login antes da troca (null na inclusão).
   */
  const registrarLogin = async (conn: PoolConnection, login: string, anterior: string | null) => {
    const novo = login.trim().toLowerCase();
    const antigo = anterior?.trim().toLowerCase() ?? null;
    if (novo === antigo) return;
    const emUso = new ErroApi(400, `O login "${login}" já é usado em outra base. Escolha outro.`);
    try {
      const [[l]] = await conn.query<Linha[]>('SELECT banco FROM bmsoft.login_banco WHERE login = ? FOR UPDATE', [novo]);
      if (l && l.banco !== bancoAtual()) throw emUso;
      if (noBancoPadrao()) return;
      const [[p]] = await conn.query<Linha[]>(`SELECT id FROM \`${BANCO_PADRAO}\`.sys_usuarios WHERE LOWER(TRIM(login)) = ?`, [novo]);
      if (p) throw emUso;
      if (antigo) await conn.query('DELETE FROM bmsoft.login_banco WHERE login = ? AND banco = ?', [antigo, bancoAtual()]);
      if (!l) await conn.query('INSERT INTO bmsoft.login_banco (login, banco) VALUES (?, ?)', [novo, bancoAtual()]);
    } catch (err) {
      // Antes do script sqls/bmsoft/2026-12-08_login_banco.sql só existe o banco padrão
      if ((err as { code?: string }).code !== 'ER_NO_SUCH_TABLE') throw err;
    }
  };

  /**
   * Grava o usuário e as empresas liberadas (sys_usuarios_empresas) numa transação. A empresa principal e as
   * liberadas precisam ser do grupo do usuário (sys_usuarios.grupo_id).
   */
  const gravarUsuario = async (codigo: number | null, b: Record<string, unknown>, res: Response) => {
    const eu = usuarioAtual(res);
    const nivel = String(b.nivel ?? '') as Nivel;
    if (!NIVEIS.includes(nivel)) throw new ErroApi(400, 'Informe o nível do usuário.');
    if (nivel === 'super' && eu.role !== 'super') throw new ErroApi(403, 'Só o usuário super pode criar outro super.');
    const dados: Record<string, unknown> = {
      nome: texto(b.nome, 'Nome', 150, true),
      login: texto(b.login, 'Login', 60, true),
      grupo_id: grupoPermitido(res, id(b.grupo_id, 'Grupo')),
      empresa_id: id(b.empresa_id, 'Empresa principal'),
      perfil_id: b.perfil_id == null || b.perfil_id === '' ? null : id(b.perfil_id, 'Perfil'),
      nivel,
      // Usuário de balcão (vendedor): no erp-vendas o pedido novo já vem como pré-venda
      balcao: flag(b.balcao),
      ativo: flag(b.ativo),
    };
    if (codigo === eu.id && (nivel !== eu.role || !dados.ativo)) throw new ErroApi(400, 'Você não pode mudar o seu próprio nível nem se inativar.');
    const senha = typeof b.senha === 'string' ? b.senha : '';
    if (senha && senha.trim().length < 4) throw new ErroApi(400, 'A senha precisa ter pelo menos 4 caracteres.');
    // Senha em branco: na inclusão, é definida no primeiro acesso; na edição, não altera
    if (senha) dados.senha_hash = await bcrypt.hash(senha, 10);
    else if (codigo === null) dados.senha_hash = '';
    const empresas = [...new Set((Array.isArray(b.empresas) ? b.empresas : []).map((e) => id(e, 'Empresa')))];
    const usadas = [...new Set([dados.empresa_id as number, ...empresas])];
    // Módulos liberados: só valem para o operador (user); nenhum = todos
    const modulos = [...new Set((Array.isArray(b.modulos) ? b.modulos : []).map((m) => id(m, 'Módulo')))];

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [doGrupo] = await conn.query<Linha[]>('SELECT id FROM sys_empresas WHERE grupo_id = ? AND id IN (?)', [dados.grupo_id, usadas]);
      if (doGrupo.length !== usadas.length) throw new ErroApi(400, 'A empresa principal e as empresas liberadas precisam ser do grupo do usuário.');
      if (dados.perfil_id !== null) {
        const [[p]] = await conn.query<Linha[]>('SELECT grupo_id FROM sys_perfis WHERE id = ?', [dados.perfil_id]);
        if (!p || Number(p.grupo_id) !== dados.grupo_id) throw new ErroApi(400, 'O perfil precisa ser do grupo do usuário.');
      }
      if (codigo !== null) {
        const f = usuariosAlteraveis(res);
        const [[antes]] = await conn.query<Linha[]>(`SELECT login FROM sys_usuarios WHERE id = ? AND ${f.sql}`, [codigo, ...f.params]);
        if (!antes) throw new ErroApi(404, 'Usuário não encontrado.');
        await registrarLogin(conn, String(dados.login), String(antes.login));
        const [r] = await conn.query<ResultSetHeader>(`UPDATE sys_usuarios SET ? WHERE id = ? AND ${f.sql}`, [dados, codigo, ...f.params]);
        if (!r.affectedRows) throw new ErroApi(404, 'Usuário não encontrado.');
      } else {
        await registrarLogin(conn, String(dados.login), null);
        codigo = (await conn.query<ResultSetHeader>('INSERT INTO sys_usuarios SET ?', [dados]))[0].insertId;
      }
      await conn.query('DELETE FROM sys_usuarios_empresas WHERE usuario_id = ?', [codigo]);
      if (empresas.length) await conn.query('INSERT INTO sys_usuarios_empresas (usuario_id, empresa_id) VALUES ?', [empresas.map((e) => [codigo, e])]);
      try {
        await conn.query('DELETE FROM sys_usuarios_modulos WHERE usuario_id = ?', [codigo]);
        if (modulos.length) await conn.query('INSERT INTO sys_usuarios_modulos (usuario_id, modulo_id) VALUES ?', [modulos.map((m) => [codigo, m])]);
      } catch (err) {
        // Sem a tabela, o usuário sem módulos marcados grava como antes; com módulos marcados, falta o script
        if ((err as { code?: string }).code !== 'ER_NO_SUCH_TABLE') throw err;
        if (modulos.length) throw new ErroApi(400, 'Falta criar a tabela dos módulos liberados: rode o script extras/2026-11-29_usuarios_modulos.sql.');
      }
      await conn.commit();
      return { id: codigo };
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  };
  app.post('/api/usuarios', rota(async (req, res) => gravarUsuario(null, req.body || {}, res)));
  app.put('/api/usuarios/:id', rota(async (req, res) => gravarUsuario(id(req.params.id), req.body || {}, res)));
  app.delete(
    '/api/usuarios/:id',
    rota(async (req, res) => {
      const codigo = id(req.params.id);
      if (codigo === usuarioAtual(res).id) throw new ErroApi(400, 'Você não pode inativar o seu próprio usuário.');
      const f = usuariosAlteraveis(res);
      const [r] = await pool.query<ResultSetHeader>(`UPDATE sys_usuarios SET ativo = 0 WHERE id = ? AND ${f.sql}`, [codigo, ...f.params]);
      if (!r.affectedRows) throw new ErroApi(404, 'Usuário não encontrado.');
    }),
  );

  // Rota inexistente: JSON, não o index.html do Vite
  app.use('/api', (_req: Request, res: Response) => res.status(404).json({ erro: 'Rota não encontrada.' }));

  return app;
}
