import React, { useEffect, useState } from 'react';
import { CadastroCrm } from './CadastroCrm';
import { Campo, INPUT_CLASS } from './FormCrm';
import { Toggle } from './Toggle';
import { AvisoErro } from './AvisoErro';
import { listar, meusModulos } from '../services/api';
import { formatarDataHora, simNao } from '../utils/formato';
import { NOME_PAPEL, ehSuper } from '../utils/menu';
import type { Empresa, Grupo, Modulo, Papel, Perfil, Usuario, UsuarioLista } from '../types';

const DICA_NIVEL: Record<Papel, string> = {
  super: 'Todos os grupos e empresas.',
  admin: 'Cadastros do Master, só do próprio grupo.',
  user: 'Só os módulos, sem o menu.',
};

interface Form {
  nome: string;
  login: string;
  senha: string;
  grupo_id: number | null;
  empresa_id: number | null;
  perfil_id: number | null;
  nivel: Papel;
  balcao: boolean;
  ativo: boolean;
  empresas: number[];
  modulos: number[];
}

const nomeEmpresa = (e: Empresa) => e.nome_fantasia || e.razao_social;

/** Módulos em ordem de árvore (pai e logo abaixo os filhos), com a profundidade de cada um */
function porArvore(modulos: Modulo[], pai = 0, nivel = 0): [Modulo, number][] {
  if (nivel > 10) return [];
  return modulos.filter((m) => m.pai_id === pai && m.id !== pai).flatMap((m) => [[m, nivel] as [Modulo, number], ...porArvore(modulos, m.id, nivel + 1)]);
}

/** Usuários do ERP (sys_usuarios): o login do Master e dos módulos */
export const Usuarios: React.FC<{ usuario: Usuario }> = ({ usuario }) => {
  // O admin não cria nem promove ninguém a super (o servidor também recusa)
  const niveis: Papel[] = ehSuper(usuario) ? ['super', 'admin', 'user'] : ['admin', 'user'];
  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [perfis, setPerfis] = useState<Perfil[]>([]);
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [modulos, setModulos] = useState<Modulo[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    const falhou = (err: Error) => setErro(`Não foi possível carregar as opções do formulário: ${err.message}`);
    listar<Empresa>('empresas').then(setEmpresas).catch(falhou);
    listar<Perfil>('perfis').then(setPerfis).catch(falhou);
    listar<Grupo>('grupos').then(setGrupos).catch(falhou);
    meusModulos().then(setModulos).catch(falhou);
  }, []);

  // Empresa principal e liberadas só do grupo do usuário (o servidor também confere)
  const doGrupo = (g: number | null) => empresas.filter((e) => e.grupo_id === g);
  const principalDe = (g: number | null) => doGrupo(g).find((e) => e.ativo)?.id ?? null;

  return (
    <>
    {erro && <AvisoErro mensagem={erro} onFechar={() => setErro(null)} />}
    <CadastroCrm<UsuarioLista, Form>
      cadastro="usuarios"
      titulo="Usuários"
      subtitulo="Usuários do ERP: login do Master e dos módulos"
      registro="Usuário"
      inativa
      nomeDe={(u) => u.nome || u.login}
      colunas={[
        { key: 'id', label: 'ID', alinhar: 'numero', largura: 70 },
        { key: 'nome', label: 'Nome', largura: 220 },
        { key: 'login', label: 'Login', largura: 140 },
        { key: 'grupo_nome', label: 'Grupo', largura: 160 },
        { key: 'empresa_nome', label: 'Empresa principal', largura: 220 },
        { key: 'perfil_nome', label: 'Perfil', largura: 150 },
        { key: 'nivel', label: 'Nível', alinhar: 'centro', largura: 120, render: (u) => NOME_PAPEL[u.nivel] ?? u.nivel },
        { key: 'ultimo_acesso', label: 'Último acesso', alinhar: 'centro', largura: 140, render: (u) => formatarDataHora(u.ultimo_acesso) },
        { key: 'balcao', label: 'Balcão', alinhar: 'centro', largura: 80, render: (u) => simNao(u.balcao) },
        { key: 'ativo', label: 'Ativo', alinhar: 'centro', largura: 80, render: (u) => simNao(u.ativo) },
      ]}
      novo={() => {
        const grupo_id = grupos.find((g) => g.ativo)?.id ?? null;
        return { nome: '', login: '', senha: '', grupo_id, empresa_id: principalDe(grupo_id), perfil_id: null, nivel: 'user', balcao: false, ativo: true, empresas: [], modulos: [] };
      }}
      doRegistro={(u) => {
        // Liberações antigas de empresas de outro grupo saem ao gravar (só com as empresas carregadas: sem elas,
        // o filtro apagaria todas as liberações)
        const ids = doGrupo(u.grupo_id).map((e) => e.id);
        const liberadas = empresas.length ? u.empresas.filter((e) => ids.includes(e)) : u.empresas;
        return { nome: u.nome ?? '', login: u.login, senha: '', grupo_id: u.grupo_id, empresa_id: u.empresa_id, perfil_id: u.perfil_id, nivel: u.nivel, balcao: !!u.balcao, ativo: !!u.ativo, empresas: liberadas, modulos: u.modulos ?? [] };
      }}
      campos={(f, alterar, editando) => (
        <>
          <Campo rotulo="Nome" span={2}>
            <input autoFocus required maxLength={150} value={f.nome} onChange={(e) => alterar({ nome: e.target.value })} className={INPUT_CLASS} />
          </Campo>
          <Campo rotulo="Login">
            <input required maxLength={60} autoComplete="off" value={f.login} onChange={(e) => alterar({ login: e.target.value })} className={INPUT_CLASS} />
          </Campo>
          <Campo rotulo={editando ? 'Nova senha' : 'Senha'} dica={editando ? 'Em branco = não altera.' : 'Em branco = o usuário define no primeiro acesso.'}>
            <input type="password" autoComplete="new-password" value={f.senha} onChange={(e) => alterar({ senha: e.target.value })} className={INPUT_CLASS} />
          </Campo>
          <Campo rotulo="Grupo" span={2}>
            <select
              required
              value={f.grupo_id ?? ''}
              onChange={(e) => {
                const g = e.target.value === '' ? null : Number(e.target.value);
                alterar({ grupo_id: g, empresa_id: principalDe(g), empresas: [] });
              }}
              className={INPUT_CLASS}
            >
              <option value="">Selecione…</option>
              {grupos.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nome}
                  {g.ativo ? '' : ' (inativo)'}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Empresa principal" span={2}>
            <select required value={f.empresa_id ?? ''} onChange={(e) => alterar({ empresa_id: e.target.value === '' ? null : Number(e.target.value) })} className={INPUT_CLASS}>
              <option value="">Selecione…</option>
              {doGrupo(f.grupo_id).map((e) => (
                <option key={e.id} value={e.id}>
                  {nomeEmpresa(e)}
                  {e.ativo ? '' : ' (inativa)'}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Perfil" span={2}>
            <select value={f.perfil_id ?? ''} onChange={(e) => alterar({ perfil_id: e.target.value === '' ? null : Number(e.target.value) })} className={INPUT_CLASS}>
              <option value="">Sem perfil</option>
              {perfis.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Nível" dica={DICA_NIVEL[f.nivel]}>
            <select required value={f.nivel} onChange={(e) => alterar({ nivel: e.target.value as Papel })} className={INPUT_CLASS}>
              {niveis.map((n) => (
                <option key={n} value={n}>
                  {NOME_PAPEL[n]}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Usuário de balcão" dica="Vendedor de balcão: no BM-Vendas o pedido novo já vem como pré-venda (senha para pagar no caixa).">
            <div className="h-[34px] flex items-center">
              <Toggle checked={f.balcao} onChange={(v) => alterar({ balcao: v })} />
            </div>
          </Campo>
          <Campo rotulo="Ativo">
            <div className="h-[34px] flex items-center">
              <Toggle checked={f.ativo} onChange={(v) => alterar({ ativo: v })} />
            </div>
          </Campo>
          <Campo rotulo="Empresas liberadas" span={4} dica="Filiais em que o usuário pode entrar nos módulos.">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 p-3 rounded-lg border border-stone-200 dark:border-stone-800">
              {doGrupo(f.grupo_id).map((e) => (
                <Toggle
                  key={e.id}
                  size="sm"
                  checked={f.empresas.includes(e.id)}
                  onChange={(v) => alterar({ empresas: v ? [...f.empresas, e.id] : f.empresas.filter((x) => x !== e.id) })}
                  label={`${nomeEmpresa(e)}${e.ativo ? '' : ' (inativa)'}`}
                />
              ))}
              {doGrupo(f.grupo_id).length === 0 && <span className="text-xs text-stone-400">{f.grupo_id === null ? 'Escolha o grupo.' : 'Nenhuma empresa neste grupo.'}</span>}
            </div>
          </Campo>
          <Campo rotulo="Módulos liberados" span={4} dica="Módulos que o usuário vê na tela de Módulos. Nenhum marcado = todos. Liberar um módulo libera também os de dentro dele.">
            {f.nivel === 'user' ? (
              <div className="p-3 rounded-lg border border-stone-200 dark:border-stone-800">
                {/* Em colunas, cada módulo com os de dentro logo abaixo (recuados) e sem quebrar entre colunas */}
                <div className="columns-1 sm:columns-2 lg:columns-3 gap-2">
                  {modulos.filter((m) => m.pai_id === 0).map((raiz) => (
                    <div key={raiz.id} className="break-inside-avoid flex flex-col gap-2 pb-2">
                      {[[raiz, 0] as [Modulo, number], ...porArvore(modulos, raiz.id, 1)].map(([m, nivel]) => (
                        <div key={m.id} style={{ paddingLeft: nivel * 20 }}>
                          <Toggle
                            size="sm"
                            checked={f.modulos.includes(m.id)}
                            onChange={(v) => {
                              // O módulo e todos os de dentro dele juntos
                              const ids = [m.id, ...porArvore(modulos, m.id, 1).map(([x]) => x.id)];
                              alterar({ modulos: v ? [...new Set([...f.modulos, ...ids])] : f.modulos.filter((x) => !ids.includes(x)) });
                            }}
                            label={m.descricao}
                          />
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
                {f.modulos.length === 0 && <span className="block text-xs text-stone-400">Nenhum marcado: o usuário vê todos os módulos.</span>}
              </div>
            ) : (
              <span className="block text-xs text-stone-400 py-2">{NOME_PAPEL[f.nivel]} vê todos os módulos.</span>
            )}
          </Campo>
        </>
      )}
    />
    </>
  );
};
