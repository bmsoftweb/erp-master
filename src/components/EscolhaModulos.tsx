import React from 'react';
import { Toggle } from './Toggle';
import type { Modulo } from '../types';

/** Módulos em ordem de árvore (pai e logo abaixo os filhos), com a profundidade de cada um */
function porArvore(modulos: Modulo[], pai = 0, nivel = 0): [Modulo, number][] {
  if (nivel > 10) return [];
  return modulos.filter((m) => m.pai_id === pai && m.id !== pai).flatMap((m) => [[m, nivel] as [Modulo, number], ...porArvore(modulos, m.id, nivel + 1)]);
}

/** Toggles dos módulos liberados (cadastro de Usuários e Configurações da empresa): marcar um marca os de dentro dele */
export const EscolhaModulos: React.FC<{ modulos: Modulo[]; marcados: number[]; onChange: (ids: number[]) => void; vazio: string }> = ({ modulos, marcados, onChange, vazio }) => (
  <div className="p-3 rounded-lg border border-stone-200 dark:border-stone-800">
    {/* Em colunas, cada módulo com os de dentro logo abaixo (recuados) e sem quebrar entre colunas */}
    <div className="columns-1 sm:columns-2 lg:columns-3 gap-2">
      {modulos.filter((m) => m.pai_id === 0).map((raiz) => (
        <div key={raiz.id} className="break-inside-avoid flex flex-col gap-2 pb-2">
          {[[raiz, 0] as [Modulo, number], ...porArvore(modulos, raiz.id, 1)].map(([m, nivel]) => (
            <div key={m.id} style={{ paddingLeft: nivel * 20 }}>
              <Toggle
                size="sm"
                checked={marcados.includes(m.id)}
                onChange={(v) => {
                  // O módulo e todos os de dentro dele juntos
                  const ids = [m.id, ...porArvore(modulos, m.id, 1).map(([x]) => x.id)];
                  onChange(v ? [...new Set([...marcados, ...ids])] : marcados.filter((x) => !ids.includes(x)));
                }}
                label={m.descricao}
              />
            </div>
          ))}
        </div>
      ))}
    </div>
    {marcados.length === 0 && <span className="block text-xs text-stone-400">{vazio}</span>}
  </div>
);
