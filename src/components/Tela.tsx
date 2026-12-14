import React, { createContext, useContext } from 'react';
import { Loader2, Menu } from 'lucide-react';

/** Abre o menu lateral no celular (fornecido pelo App; null = tela sem menu, nível user) */
export const AbrirMenuMobile = createContext<(() => void) | null>(null);

/** Tela de onde esta foi aberta (tela "mãe"); com onClick, volta para ela */
export interface Passo {
  nome: string;
  onClick?: () => void;
}

interface TelaProps {
  titulo: React.ReactNode;
  /** Caminho até esta tela, antes do título: "Grupos > Empresas" */
  caminho?: Passo[];
  subtitulo?: React.ReactNode;
  /** Botões à direita do header (ex.: "Novo") */
  acoes?: React.ReactNode;
  /** Conteúdo no meio do header (ex.: marca BMsoft na tela do nível user); some em tela estreita */
  centro?: React.ReactNode;
  children: React.ReactNode;
}

/** Header da tela + área de trabalho com rolagem (padrão crmWeb) */
export const Tela: React.FC<TelaProps> = ({ titulo, caminho, subtitulo, acoes, centro, children }) => {
  const abrirMenu = useContext(AbrirMenuMobile);
  return (
    <>
      <header className="h-[var(--altura-topo)] shrink-0 z-20 bg-white dark:bg-stone-900 border-b border-stone-200 dark:border-stone-800">
        <div className="relative h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {abrirMenu && (
              <button
                onClick={abrirMenu}
                title="Abrir menu de navegação"
                className="lg:hidden p-2 rounded-xl text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 border border-stone-200 dark:border-stone-700 transition-colors cursor-pointer shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100 leading-tight truncate">
                {caminho?.map((p, i) => (
                  <React.Fragment key={i}>
                    {p.onClick ? (
                      <button type="button" onClick={p.onClick} className="font-semibold text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 cursor-pointer">
                        {p.nome}
                      </button>
                    ) : (
                      <span className="font-semibold text-stone-500 dark:text-stone-400">{p.nome}</span>
                    )}
                    <span className="mx-1.5 font-normal text-stone-400 dark:text-stone-500">&gt;</span>
                  </React.Fragment>
                ))}
                {titulo}
              </h2>
              {subtitulo && <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate hidden sm:block">{subtitulo}</div>}
            </div>
          </div>
          {centro && <div className="hidden md:flex absolute left-1/2 -translate-x-1/2 items-center pointer-events-none">{centro}</div>}
          {acoes && <div className="flex items-center gap-2.5 shrink-0">{acoes}</div>}
        </div>
      </header>
      <main className="flex-1 min-h-0 flex flex-col overflow-auto">{children}</main>
    </>
  );
};

export const Carregando: React.FC<{ texto?: string }> = ({ texto }) => (
  <div className="flex-1 min-h-[50vh] flex items-center justify-center gap-3 text-stone-400">
    <Loader2 className="w-6 h-6 animate-spin" />
    {texto && <span className="text-xs font-medium">{texto}</span>}
  </div>
);

/** Cartão branco que envolve uma grade ou um bloco de conteúdo */
export const Cartao: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <div className={`bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-2xl overflow-hidden ${className}`}>{children}</div>
);
