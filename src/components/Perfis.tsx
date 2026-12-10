import React, { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { CadastroCrm } from './CadastroCrm';
import { Campo, INPUT_CLASS } from './FormCrm';
import { Toggle } from './Toggle';
import { AvisoErro } from './AvisoErro';
import { listar, meusModulos } from '../services/api';
import { ehSuper } from '../utils/menu';
import { TELAS_MODULOS } from '../utils/telasModulos';
import type { Grupo, Modulo, Perfil, Usuario } from '../types';

type Acessos = Record<string, '*' | string[]>;

interface Form {
  grupo_id: number | null;
  nome: string;
  descricao: string;
  /** null = todos os módulos e todas as opções do menu */
  acessos: Acessos | null;
}

/** Módulos em ordem de árvore (pai e logo abaixo os filhos), com a profundidade de cada um */
function porArvore(modulos: Modulo[], pai = 0, nivel = 0): [Modulo, number][] {
  if (nivel > 10) return [];
  return modulos.filter((m) => m.pai_id === pai && m.id !== pai).flatMap((m) => [[m, nivel] as [Modulo, number], ...porArvore(modulos, m.id, nivel + 1)]);
}

/** Resumo da coluna Módulos da lista */
const resumo = (a: Acessos | null, modulos: Modulo[]) => {
  if (!a) return 'Todos';
  const ids = Object.keys(a).map(Number);
  if (!ids.length) return 'Nenhum';
  return modulos
    .filter((m) => ids.includes(m.id))
    .map((m) => (Array.isArray(a[m.id]) ? `${m.descricao} (${(a[m.id] as string[]).length})` : m.descricao))
    .join(', ');
};

/**
 * Perfis de acesso (sys_perfis), de cada grupo. Cada perfil diz os módulos que o operador (nível user) abre e, em
 * cada módulo, as opções do menu que ele vê (chaves do TELAS_MODULOS, as mesmas do organograma). Admin e super veem
 * tudo. O admin cuida dos perfis do grupo dele.
 * grupo: aberto pela ação "Perfis" da lista de Grupos, só os perfis dele ("← Grupos" volta).
 */
export const Perfis: React.FC<{ usuario: Usuario; grupo?: Grupo; onVoltar?: () => void }> = ({ usuario, grupo, onVoltar }) => {
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [modulos, setModulos] = useState<Modulo[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    const falhou = (err: Error) => setErro(`Não foi possível carregar as opções do formulário: ${err.message}`);
    listar<Grupo>('grupos').then(setGrupos).catch(falhou);
    meusModulos().then(setModulos).catch(falhou);
  }, []);

  return (
    <>
      {erro && <AvisoErro mensagem={erro} onFechar={() => setErro(null)} />}
      <CadastroCrm<Perfil, Form>
        cadastro="perfis"
        titulo="Perfis"
        caminho={onVoltar && [{ nome: 'Grupos', onClick: onVoltar }]}
        subtitulo={grupo ? `Perfis de acesso do grupo ${grupo.nome}` : 'Perfis de acesso dos usuários de cada grupo: módulos e opções do menu'}
        filtro={grupo && ((p) => p.grupo_id === grupo.id)}
        acoesTopo={
          onVoltar && (
            <button type="button" onClick={onVoltar} title="Volta para a lista de grupos" className="shrink-0 inline-flex items-center gap-1.5 h-[34px] px-3 rounded-md text-xs font-medium text-stone-600 dark:text-stone-300 border border-stone-300 dark:border-stone-700 cursor-pointer hover:bg-stone-100 dark:hover:bg-stone-800">
              <ArrowLeft className="w-3.5 h-3.5" />
              Grupos
            </button>
          )
        }
        registro="Perfil"
        nomeDe={(p) => p.nome}
        colunas={[
          { key: 'id', label: 'ID', alinhar: 'numero', largura: 70 },
          ...(ehSuper(usuario) ? [{ key: 'grupo_nome', label: 'Grupo', largura: 220 }] : []),
          { key: 'nome', label: 'Nome', largura: 200 },
          { key: 'descricao', label: 'Descrição', largura: 260 },
          { key: 'acessos', label: 'Módulos', largura: 320, render: (p: Perfil) => resumo(p.acessos, modulos) },
          { key: 'usuarios', label: 'Usuários', alinhar: 'numero', largura: 100 },
        ]}
        novo={() => ({ grupo_id: grupo?.id ?? grupos.find((g) => g.ativo)?.id ?? null, nome: '', descricao: '', acessos: null })}
        doRegistro={(p) => ({ grupo_id: p.grupo_id, nome: p.nome, descricao: p.descricao || '', acessos: p.acessos })}
        campos={(f, alterar) => {
          const a = f.acessos ?? {};
          const marcar = (m: Modulo, v: boolean) => {
            // O módulo e os de dentro dele juntos
            const ids = [m.id, ...porArvore(modulos, m.id, 1).map(([x]) => x.id)];
            const novo = { ...a };
            for (const i of ids) v ? (novo[i] = novo[i] ?? '*') : delete novo[i];
            alterar({ acessos: novo });
          };
          return (
            <>
              <Campo rotulo="Grupo" span={2}>
                <select
                  required
                  value={f.grupo_id ?? ''}
                  disabled={!ehSuper(usuario)}
                  onChange={(e) => alterar({ grupo_id: e.target.value === '' ? null : Number(e.target.value) })}
                  className={INPUT_CLASS}
                >
                  <option value="">Escolha o grupo</option>
                  {grupos.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.nome}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo rotulo="Nome do perfil" span={2}>
                <input autoFocus required maxLength={60} value={f.nome} onChange={(e) => alterar({ nome: e.target.value })} onFocus={(e) => e.target.select()} className={INPUT_CLASS} />
              </Campo>
              <Campo rotulo="Descrição" span={4}>
                <input maxLength={255} value={f.descricao} onChange={(e) => alterar({ descricao: e.target.value })} onFocus={(e) => e.target.select()} className={INPUT_CLASS} />
              </Campo>
              <Campo
                rotulo="Todos os módulos e opções"
                span={4}
                dica="Ligado: o operador (nível user) com este perfil abre todos os módulos liberados para ele, com o menu inteiro. Desligado: só os marcados abaixo. Admin e super sempre veem tudo."
              >
                <div className="h-[34px] flex items-center">
                  <Toggle checked={f.acessos === null} onChange={(v) => alterar({ acessos: v ? null : {} })} />
                </div>
              </Campo>
              {f.acessos !== null && (
                <Campo rotulo="Módulos e opções do menu" span={4}>
                  <div className="p-3 rounded-lg border border-stone-200 dark:border-stone-800 flex flex-col gap-2">
                    {porArvore(modulos).map(([m, nivel]) => {
                      const telas = TELAS_MODULOS[m.sigla];
                      const v = a[m.id];
                      return (
                        <div key={m.id} style={{ paddingLeft: nivel * 20 }} className="flex flex-col gap-1.5">
                          <Toggle size="sm" checked={v !== undefined} onChange={(x) => marcar(m, x)} label={<span className="font-semibold">{m.descricao}</span>} />
                          {v !== undefined && telas && (
                            <div className="ml-10 pl-3 border-l border-stone-200 dark:border-stone-800 flex flex-col gap-1.5">
                              <Toggle
                                size="sm"
                                checked={v === '*'}
                                onChange={(x) => alterar({ acessos: { ...a, [m.id]: x ? '*' : telas.map(([ir]) => ir) } })}
                                label="Todas as opções do menu"
                              />
                              {v !== '*' && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1.5">
                                  {telas.map(([ir, nome]) => (
                                    <Toggle
                                      key={ir}
                                      size="sm"
                                      checked={v.includes(ir)}
                                      onChange={(x) => alterar({ acessos: { ...a, [m.id]: x ? [...v, ir] : v.filter((t) => t !== ir) } })}
                                      label={nome}
                                    />
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {!Object.keys(a).length && <span className="text-xs text-stone-400">Nenhum módulo marcado: o operador com este perfil não abre nenhum módulo.</span>}
                  </div>
                </Campo>
              )}
            </>
          );
        }}
      />
    </>
  );
};
