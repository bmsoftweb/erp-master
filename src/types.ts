/** sys_usuarios.nivel: super = todos os grupos; admin = cadastros do próprio grupo; user = só os módulos, sem menu */
export type Papel = 'super' | 'admin' | 'user';

/** Usuário logado (sem senha) */
export interface Usuario {
  id: number;
  nome: string;
  email: string;
  role: Papel;
  perfil_id: number;
}

/** sys_grupos */
export interface Grupo {
  id: number;
  nome: string;
  ativo: number;
  /** 1 = usa o BM-ERP Lite: os usuários não entram no Master nem nos módulos (menos o PDV) */
  lite: number;
  /** Quantidade de empresas do grupo */
  empresas: number;
}

/** sys_empresas */
export interface Empresa {
  id: number;
  grupo_id: number;
  grupo_nome: string | null;
  razao_social: string;
  nome_fantasia: string | null;
  cnpj: string;
  inscricao_estadual: string | null;
  inscricao_municipal: string | null;
  tipo_atuacao: string;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  /** UF do PAF-NFC-e que a filial segue (null = não usa PAF) */
  paf_uf: string | null;
  /** Bar/restaurante: mesas e comandas no PDV (PAF-NFC-e, Bloco II) */
  paf_restaurante: number;
  telefone: string | null;
  email: string | null;
  ativo: number;
}

/** sys_perfis (de cada grupo) */
export interface Perfil {
  id: number;
  grupo_id: number;
  grupo_nome?: string | null;
  nome: string;
  /** { <modulo_id>: '*' | [opções do menu] }; null = tudo (vale para o nível user) */
  acessos: Record<string, '*' | string[]> | null;
  descricao: string | null;
  /** Quantidade de usuários com o perfil */
  usuarios: number;
}

/** sys_usuarios (sem a senha) */
export interface UsuarioLista {
  id: number;
  login: string;
  nome: string | null;
  grupo_id: number;
  grupo_nome: string | null;
  empresa_id: number;
  empresa_nome: string | null;
  perfil_id: number | null;
  perfil_nome: string | null;
  nivel: Papel;
  /** Usuário de balcão (vendedor): pedido novo do erp-vendas já como pré-venda */
  balcao: number;
  ativo: number;
  /** "aaaa-mm-dd hh:mm" (ordena certo na lista; formatado na tela) */
  ultimo_acesso: string | null;
  /** Empresas liberadas (sys_usuarios_empresas) */
  empresas: number[];
  /** Módulos liberados ao operador (sys_usuarios_modulos); vazio = todos */
  modulos: number[];
}

/** sys_modulos */
export interface Modulo {
  id: number;
  empresa_id: number;
  pai_id: number;
  sigla: string;
  descricao: string;
  descricao_detalhada: string;
  url: string;
  obs: string;
}
