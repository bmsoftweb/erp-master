import type { Modulo, Usuario } from '../types';
import { temaAtual } from '../utils/theme';

/** O token da sessão acompanha toda requisição no header Authorization */
let tokenAtual: string | null = null;
let aoExpirar: ((msg: string) => void) | null = null;

export const setTokenSessao = (token: string | null) => {
  cacheListas = null; // outro usuário: outras preferências
  tokenAtual = token;
};

/** Chamado quando o servidor recusa o token (sessão expirada ou usuário removido) */
export const setAoExpirarSessao = (fn: ((msg: string) => void) | null) => {
  aoExpirar = fn;
};

async function chamar<T>(method: string, url: string, corpo?: unknown): Promise<T> {
  const h: Record<string, string> = {};
  if (tokenAtual) h.Authorization = `Bearer ${tokenAtual}`;
  if (corpo !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(url, { method, headers: h, body: corpo === undefined ? undefined : JSON.stringify(corpo), cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.erro || `Falha na requisição (HTTP ${res.status}).`;
    if (res.status === 401 && tokenAtual && aoExpirar) aoExpirar(msg);
    throw new Error(msg);
  }
  return data as T;
}

const get = <T>(url: string) => chamar<T>('GET', url);

// ---------- Sessão ----------
/** lembrete: a senha lembrada (cifrada pelo servidor) no lugar da senha digitada */
export const login = (login: string, senha: string, manter = false, lembrete?: string) =>
  chamar<{ token: string; lembrete: string; usuario: Usuario }>('POST', '/api/login', lembrete ? { login, lembrete, manter } : { login, senha, manter });
export const revalidarSessao = () => get<{ usuario: Usuario }>('/api/sessao');

// ---------- Painel ----------
export const indicadores = () => get<{ usuarios: number; empresas: number }>('/api/indicadores');

// ---------- Cadastros (tabelas sys_* do ERP) ----------
export type Cadastro = 'grupos' | 'empresas' | 'perfis' | 'usuarios';
export const listar = <T>(cadastro: Cadastro) => get<T[]>(`/api/${cadastro}`);
export const salvarCadastro = (cadastro: Cadastro, id: number | null, dados: object) =>
  // id 0 é válido (grupo e empresa de demonstração): só null é inclusão
  chamar<{ id: number }>(id !== null ? 'PUT' : 'POST', id !== null ? `/api/${cadastro}/${id}` : `/api/${cadastro}`, dados);
/** Logo gravada do grupo/empresa (data URL) e a do topo da tela de Módulos (empresa principal; sem ela, a do grupo) */
export const lerLogo = (cadastro: 'grupos' | 'empresas', id: number) => get<{ imagem: string | null }>(`/api/${cadastro}/${id}/logo`);
/** Organograma dos módulos de um grupo (só desenho): posição de cada módulo e as ligações entre eles */
/** Lado do card de onde sai ou onde chega uma ligação do organograma: em cima, embaixo, esquerda, direita */
export type Lado = 't' | 'b' | 'l' | 'r';
export interface DadosOrganograma {
  nos: Record<string, { x: number; y: number }>;
  /** [de, para] ou, puxada de um lado do card, [de, para, lado de saída, lado de chegada] */
  ligacoes: [number, number, Lado?, Lado?][];
  /** Cards só de organização (id negativo): o nome de cada um */
  nomes?: Record<string, string>;
  /** Cards de tela: abrem o módulo direto numa tela do menu dele */
  atalhos?: Record<string, { modulo: number; ir: string }>;
  /** Pontos de junção (id negativo): em cima da ligação em (fração t do caminho dela), de onde saem outras ligações */
  pontos?: Record<string, { em: [number, number]; t: number }>;
  /** Grupos (id negativo): retângulo com nome e cor por trás dos cards (departamentos, por exemplo) */
  areas?: Record<string, { x: number; y: number; w: number; h: number; nome: string; cor: CorArea }>;
  /** Textos soltos (id negativo): tamanho da fonte em px, fonte (FONTES_TEXTO do Organograma.tsx) e cor (#rrggbb) */
  textos?: Record<string, { x: number; y: number; texto: string; tamanho: number; fonte: FonteTexto; cor: string }>;
  /** Linhas soltas (id negativo; seta: com ponta em (x2, y2)): de (x1, y1) a (x2, y2), espessura em px (0 a 20) e cor (#rrggbb) */
  linhas?: Record<string, { x1: number; y1: number; x2: number; y2: number; espessura: number; cor: string; seta?: boolean }>;
  /** Círculos (id negativo): caixa (x, y, w, h) da elipse, contorno de 0 (sem borda) a 20 px, cor (#rrggbb) e preenchido (fundo na cor, bem fraco) */
  circulos?: Record<string, { x: number; y: number; w: number; h: number; espessura: number; cor: string; preenchido?: boolean }>;
  /** módulos tirados do desenho (botão direito → Deletar); voltam pela paleta */
  ocultos?: number[];
}
export type FonteTexto = 'padrao' | 'serifada' | 'mono' | 'manuscrita';
/** Cores dos grupos do organograma (a lista e as classes ficam no Organograma.tsx; o servidor confere a lista) */
export type CorArea = 'azul' | 'verde' | 'ambar' | 'rosa' | 'violeta' | 'ciano' | 'laranja' | 'cinza';
/** grupo: só o super escolhe; os outros recebem o do próprio grupo */
/** Organograma extra do grupo: quem vê (empresas pela empresa principal do usuário, e usuários marcados) */
export interface VarianteOrganograma {
  id: number;
  nome: string;
  empresas: number[];
  usuarios: number[];
}
const consultaOrganograma = (grupo?: number, variante?: number) => {
  const q = new URLSearchParams();
  if (grupo !== undefined) q.set('grupo', String(grupo));
  if (variante !== undefined) q.set('variante', String(variante));
  return q.size ? `?${q}` : '';
};
/** variante: o organograma a editar (0 = padrão do grupo); sem ela, o que este usuário vê */
export const lerOrganograma = (grupo?: number, variante?: number) =>
  get<{
    grupo_id: number;
    variante: number;
    organograma: DadosOrganograma | null;
    bloqueados?: Pick<Modulo, 'id' | 'pai_id' | 'sigla' | 'descricao'>[];
    variantes?: VarianteOrganograma[];
    /** opções do menu que o perfil do operador libera, por módulo (módulo fora = todas) */
    telas?: Record<string, string[]>;
  }>(`/api/organograma${consultaOrganograma(grupo, variante)}`);
export const gravarOrganograma = (grupo: number, dados: DadosOrganograma, variante = 0) =>
  chamar<void>('PUT', `/api/organograma${consultaOrganograma(grupo, variante)}`, dados);
export const criarVarianteOrganograma = (grupo: number, dados: Omit<VarianteOrganograma, 'id'> & { dados: DadosOrganograma }) =>
  chamar<{ id: number }>('POST', `/api/organograma/variantes${consultaOrganograma(grupo)}`, dados);
export const salvarVarianteOrganograma = (grupo: number, v: VarianteOrganograma) =>
  chamar<void>('PUT', `/api/organograma/variantes/${v.id}${consultaOrganograma(grupo)}`, v);
export const excluirVarianteOrganograma = (grupo: number, id: number) => chamar<void>('DELETE', `/api/organograma/variantes/${id}${consultaOrganograma(grupo)}`);
export const minhaLogo = () => get<{ imagem: string | null }>('/api/logo');
export const lerRodape = () => get<{ base: string; grupo: string | null; empresa: string | null; usuario: string | null }>('/api/rodape');
export const excluirCadastro = (cadastro: Cadastro, id: number) => chamar<void>('DELETE', `/api/${cadastro}/${id}`);

// ---------- Configurações dos módulos por grupo (sys_grupos.config) ----------
export const lerConfigGrupo = (grupoId: number) => get<Record<string, any>>(`/api/grupos/${grupoId}/config`);
export const salvarConfigGrupo = (grupoId: number, modulo: string, dados: object) => chamar<void>('PUT', `/api/grupos/${grupoId}/config/${modulo}`, dados);

// ---------- Certificado digital A1 da empresa (sys_empresas_certificados: o erp-nfe e o erp-nfs leem dali) ----------
/** Dados públicos do certificado (sem arquivo nem senha); datas "aaaa-mm-dd hh:mm:ss" */
export interface Certificado {
  nome_arquivo: string;
  cnpj: string | null;
  razao_social: string | null;
  numero_serie: string | null;
  emissor: string | null;
  valido_de: string;
  valido_ate: string;
  /** Dias para vencer (negativo = vencido) */
  dias: number;
  atualizado_em: string;
}
export const lerCertificado = (empresaId: number) => get<{ certificado: Certificado | null }>(`/api/empresas/${empresaId}/certificado`);
/** arquivo: .pfx em base64 */
export const gravarCertificado = (empresaId: number, dados: { arquivo: string; nome: string; senha: string }) =>
  chamar<void>('PUT', `/api/empresas/${empresaId}/certificado`, dados);
export const removerCertificado = (empresaId: number) => chamar<void>('DELETE', `/api/empresas/${empresaId}/certificado`);

// ---------- Contas de e-mail da empresa (sys_empresas_smtp: o erp-nfe e o erp-compras leem dali) ----------
/** Conta como vem da lista (sem a senha); atualizado_em "aaaa-mm-dd hh:mm" */
export interface ContaSmtp {
  id: number;
  finalidade: string;
  host: string;
  porta: number;
  usuario: string | null;
  remetente: string | null;
  responder_para: string | null;
  usa_ssl: number;
  usa_tls: number;
  tem_senha: number;
  atualizado_em: string;
}
/** O que a tela manda; senha em branco mantém a gravada */
export interface FormSmtp {
  finalidade: string;
  host: string;
  porta: string;
  usuario: string;
  senha: string;
  remetente: string;
  responder_para: string;
  usa_ssl: boolean;
  usa_tls: boolean;
}
export const listarSmtp = (empresaId: number) => get<ContaSmtp[]>(`/api/empresas/${empresaId}/smtp`);
export const salvarSmtp = (empresaId: number, smtpId: number | null, dados: FormSmtp) =>
  smtpId === null ? chamar<void>('POST', `/api/empresas/${empresaId}/smtp`, dados) : chamar<void>('PUT', `/api/empresas/${empresaId}/smtp/${smtpId}`, dados);
export const excluirSmtp = (empresaId: number, smtpId: number) => chamar<void>('DELETE', `/api/empresas/${empresaId}/smtp/${smtpId}`);
/** id: a conta em edição (para usar a senha gravada quando a da tela está em branco) */
export const testarSmtp = (empresaId: number, dados: FormSmtp & { id?: number }) => chamar<void>('POST', `/api/empresas/${empresaId}/smtp/testar`, dados);

// ---------- Imagens do PDV da empresa (pdv_imagens: vitrine da tela de venda do erp-pdv) ----------
/** Datas "aaaa-mm-dd"; a imagem só vem por lerImagemPdv */
export interface ImagemPdv {
  id: number;
  titulo: string | null;
  tipo: string;
  /** Bytes da imagem gravada */
  tamanho: number;
  data_inicio: string | null;
  data_fim: string | null;
  ordem: number;
  ativo: number;
}
/** tela: caixa = vitrine da tela de venda (3:2); cliente = coluna da tela do cliente (vertical 2:3) */
export type TelaImagem = 'caixa' | 'cliente';
export const listarImagensPdv = (empresaId: number, tela: TelaImagem) => get<ImagemPdv[]>(`/api/empresas/${empresaId}/imagens?tela=${tela}`);
export const lerImagemPdv = (empresaId: number, imagemId: number) => get<{ imagem: string; tipo: string }>(`/api/empresas/${empresaId}/imagens/${imagemId}`);
/** imagem em base64 (sem o "data:"); na edição, sem imagem mantém a gravada */
export const salvarImagemPdv = (
  empresaId: number,
  imagemId: number | null,
  dados: { tela: TelaImagem; titulo: string; data_inicio: string; data_fim: string; ordem: number; ativo: boolean; imagem?: string; tipo?: string },
) => chamar<{ id: number }>(imagemId !== null ? 'PUT' : 'POST', imagemId !== null ? `/api/empresas/${empresaId}/imagens/${imagemId}` : `/api/empresas/${empresaId}/imagens`, dados);
export const excluirImagemPdv = (empresaId: number, imagemId: number) => chamar<void>('DELETE', `/api/empresas/${empresaId}/imagens/${imagemId}`);

// ---------- Desenvolvedor do PAF-NFC-e (sys_paf, uma linha para todo o ERP; só o super) ----------
export interface Desenvolvedor {
  desenvolvedor_razao: string;
  desenvolvedor_cnpj: string;
  desenvolvedor_ie: string;
  desenvolvedor_im: string;
  desenvolvedor_endereco: string;
  desenvolvedor_telefone: string;
  desenvolvedor_responsavel: string;
  arq_bd: string;
  arq_sist: string;
  /** Versão do PAF-NFC-e: uma só para o erp-pdv e o erp-vendas (verProc e registro 3 do Menu Fiscal) */
  versao: string;
  atualizado_em?: string | null;
}
export const lerDesenvolvedor = () => get<{ desenvolvedor: Desenvolvedor | null }>('/api/desenvolvedor');
export const gravarDesenvolvedor = (d: Desenvolvedor) => chamar<void>('PUT', '/api/desenvolvedor', d);

// ---------- Campos das pesquisas do erp-vendas por grupo (ven_pesquisa_campos; só o super) ----------
export interface CampoPesquisa {
  id: number;
  pesquisa: string;
  chave: string;
  /** null = campo do sistema (chave do catálogo do erp-vendas) */
  tabela: string | null;
  coluna: string | null;
  label: string;
  formato: string | null;
  busca: string | null;
  visivel: number;
  ativo: number;
  buscavel: boolean;
}
export const tabelasPesquisa = () => get<Record<string, { tabela: string; rotulo: string }[]>>('/api/pesquisa-campos/tabelas');
/** sistema = nome do campo do sistema que mostra a coluna (gravá-la grava esse campo) */
export interface ColunaPesquisa {
  coluna: string;
  tipo: string;
  sistema?: string;
  formato?: string;
  busca?: string;
}
export const colunasPesquisa = (grupoId: number, pesquisa: string, tabela: string) =>
  get<ColunaPesquisa[]>(`/api/pesquisa-campos/colunas?grupo=${grupoId}&pesquisa=${encodeURIComponent(pesquisa)}&tabela=${encodeURIComponent(tabela)}`);
export const listarCamposPesquisa = (grupoId: number, pesquisa: string) => get<CampoPesquisa[]>(`/api/grupos/${grupoId}/pesquisa-campos?pesquisa=${encodeURIComponent(pesquisa)}`);
export const salvarCampoPesquisa = (grupoId: number, id: number | null, dados: object) =>
  chamar<{ id: number }>(id !== null ? 'PUT' : 'POST', `/api/grupos/${grupoId}/pesquisa-campos${id !== null ? `/${id}` : ''}`, dados);
export const excluirCampoPesquisa = (grupoId: number, id: number) => chamar<void>('DELETE', `/api/grupos/${grupoId}/pesquisa-campos/${id}`);
// SQL da pesquisa: padrão (gerado) e próprio do grupo (sys_grupos.config → pesquisas_sql)
export const lerSqlPesquisa = (grupoId: number, pesquisa: string) =>
  get<{ padrao: string; proprio: string | null }>(`/api/grupos/${grupoId}/pesquisa-sql?pesquisa=${encodeURIComponent(pesquisa)}`);
/** Roda o SQL só leitura: linhas e colunas do grid que faltam */
export const testarSqlPesquisa = (grupoId: number, pesquisa: string, sql: string, busca: string) =>
  chamar<{ linhas: number; faltam: string[] }>('POST', `/api/grupos/${grupoId}/pesquisa-sql/testar`, { pesquisa, sql, busca });
/** Raw: o SQL final, com os marcadores trocados pelos valores (filial do grupo e busca de exemplo) */
export const rawSqlPesquisa = (grupoId: number, pesquisa: string, sql: string, busca: string) =>
  chamar<{ sql: string; empresa: number }>('POST', `/api/grupos/${grupoId}/pesquisa-sql/raw`, { pesquisa, sql, busca });
/** Testa e grava o SQL próprio do grupo */
export const salvarSqlPesquisa = (grupoId: number, pesquisa: string, sql: string) =>
  chamar<{ linhas: number; faltam: string[] }>('PUT', `/api/grupos/${grupoId}/pesquisa-sql`, { pesquisa, sql });
/** Voltar Padrão: apaga o SQL próprio */
export const padraoSqlPesquisa = (grupoId: number, pesquisa: string) => chamar<void>('DELETE', `/api/grupos/${grupoId}/pesquisa-sql?pesquisa=${encodeURIComponent(pesquisa)}`);
/** Criar Pesquisa: grava os campos do sistema que faltam no grupo */
export const criarPadraoPesquisa = (grupoId: number, pesquisa: string) =>
  chamar<{ criados: number }>('POST', `/api/grupos/${grupoId}/pesquisa-campos/padrao?pesquisa=${encodeURIComponent(pesquisa)}`);
/** Voltar ao padrão: apaga todos os campos do grupo nessa pesquisa */
export const padraoCamposPesquisa = (grupoId: number, pesquisa: string) =>
  chamar<{ excluidos: number }>('DELETE', `/api/grupos/${grupoId}/pesquisa-campos?pesquisa=${encodeURIComponent(pesquisa)}`);

// ---------- Preferências das listas e formulários (sys_usuarios.config_listas) ----------
// Lidas uma vez por sessão e gravadas por chave. Se a leitura falhar, nada é gravado: um PUT só com uma chave
// apagaria as demais.
let cacheListas: Promise<Record<string, any>> | null = null;

export function lerConfigListas(): Promise<Record<string, any>> {
  if (!cacheListas) {
    cacheListas = get<Record<string, any>>('/api/config-listas').catch((e) => {
      cacheListas = null;
      throw e;
    });
  }
  return cacheListas;
}

export async function gravarConfigLista(chave: string, valor: unknown) {
  const novo = { ...(await lerConfigListas()), [chave]: valor };
  await chamar<void>('PUT', '/api/config-listas', novo);
  cacheListas = Promise.resolve(novo);
}

// ---------- Módulos ----------
/** Árvore de módulos que o usuário acessa (pai_id 0 = raiz) */
/** Módulos liberados para a empresa (sys_empresas_modulos, só o super); vazio = todos */
export const lerModulosEmpresa = (empresaId: number) => get<number[]>(`/api/empresas/${empresaId}/modulos`);
export const salvarModulosEmpresa = (empresaId: number, modulos: number[]) => chamar<void>('PUT', `/api/empresas/${empresaId}/modulos`, { modulos });
export const meusModulos = () => get<Modulo[]>('/api/modulos');
/** Endereço de acesso a um módulo, montado no servidor. volta:o módulo volta para este endereço do Master (com ?erro=) se não conseguir entrar; tema: o modo do Master */
export const linkModulo = (id: number, ir?: string) =>
  get<{ url: string }>(
    `/api/modulos/${id}/link?volta=${encodeURIComponent(window.location.origin + '/')}&tema=${temaAtual()}${ir ? `&ir=${encodeURIComponent(ir)}` : ''}`,
  );
