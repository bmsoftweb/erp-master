import type { Usuario } from '../types';

/**
 * Sessão no navegador: só o token assinado pelo servidor e os dados públicos do usuário (sem senha).
 * Normal: no sessionStorage, termina ao fechar o navegador (token de 12 h). "Manter conectado" no login: no
 * localStorage, continua ao reabrir até o token vencer (30 dias) ou o usuário sair.
 */
const CHAVE = 'bmmaster_sessao';
/** Última escolha do "Manter conectado" (o toggle do login começa nela) */
const CHAVE_MANTER = 'bmmaster_manter';

export interface Sessao {
  usuario: Usuario;
  token: string;
}

export function lerSessao(): Sessao | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(CHAVE) || localStorage.getItem(CHAVE) || 'null') as Sessao | null;
    return s?.token && s.usuario ? s : null;
  } catch {
    return null;
  }
}

/** manter: grava no localStorage; sem dizer, continua onde a sessão já está */
export function salvarSessao(s: Sessao, manter = localStorage.getItem(CHAVE) !== null) {
  try {
    (manter ? localStorage : sessionStorage).setItem(CHAVE, JSON.stringify(s));
    (manter ? sessionStorage : localStorage).removeItem(CHAVE);
  } catch {
    // sem storage: vale só até recarregar
  }
}

export function limparSessao() {
  try {
    sessionStorage.removeItem(CHAVE);
    localStorage.removeItem(CHAVE);
  } catch {
    // idem
  }
}

export const manterConectado = () => {
  try {
    return localStorage.getItem(CHAVE_MANTER) === '1';
  } catch {
    return false;
  }
};

export function escolherManter(v: boolean) {
  try {
    localStorage.setItem(CHAVE_MANTER, v ? '1' : '0');
  } catch {
    // idem
  }
}

/** Último usuário que entrou neste navegador: o login já vem com ele (o navegador embutido não guarda senhas) */
const CHAVE_LOGIN = 'bmmaster_ultimo_login';

export const ultimoLogin = () => {
  try {
    return localStorage.getItem(CHAVE_LOGIN) || '';
  } catch {
    return '';
  }
};

export function guardarLogin(login: string) {
  try {
    localStorage.setItem(CHAVE_LOGIN, login);
  } catch {
    // idem
  }
}

/**
 * Senha lembrada: o que o servidor devolve no login (a senha cifrada por ele, presa ao login). Não se lê aqui; o login
 * manda isto no lugar da senha. Some ao entrar com outra senha ou quando o servidor recusar.
 */
const CHAVE_LEMBRETE = 'bmmaster_lembrete';

export const lembreteDe = (login: string): string => {
  try {
    const l = JSON.parse(localStorage.getItem(CHAVE_LEMBRETE) || 'null') as { login: string; lembrete: string } | null;
    return l && l.login === login.trim().toLowerCase() ? l.lembrete : '';
  } catch {
    return '';
  }
};

export function guardarLembrete(login: string, lembrete: string | null) {
  try {
    if (lembrete) localStorage.setItem(CHAVE_LEMBRETE, JSON.stringify({ login: login.trim().toLowerCase(), lembrete }));
    else localStorage.removeItem(CHAVE_LEMBRETE);
  } catch {
    // idem
  }
}
