import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, LayoutGrid, Loader2, LogOut, Plus, RotateCcw, Save, Tag, X } from 'lucide-react';
import { Tela, Carregando } from './Tela';
import { AvisoErro, Toast } from './AvisoErro';
import { ConfirmDialog } from './ConfirmDialog';
import { INPUT_CLASS } from './FormCrm';
import { gravarOrganograma, lerOrganograma, listar, meusModulos, type DadosOrganograma } from '../services/api';
import { BOTAO_SECUNDARIO } from '../utils/formStyles';
import { visualApp } from '../utils/apps';
import { ehAdmin, ehSuper } from '../utils/menu';
import { TELAS_MODULOS } from '../utils/telasModulos';
import type { Grupo, Modulo, Usuario } from '../types';

/** Tamanho dos cards (como no organograma do erp-lite: módulo grande, tela do menu pequena) e grade do encaixe */
const W = 220;
const H = 56;
const TW = 160;
const TH = 30;
type Caixa = { x: number; y: number; w: number; h: number };
const GRADE = 20; // pontinhos do fundo (referência)
const ENCAIXE = 2; // passo em que o card se encaixa ao soltar
const encaixar = (v: number) => Math.max(0, Math.round(v / ENCAIXE) * ENCAIXE);
/** Módulo ainda sem posição: entra numa fileira no alto, 6 por linha */
const posPadrao = (i: number) => ({
  x: 20 + (i % 6) * (W + 40),
  y: 20 + Math.floor(i / 6) * (H + 60),
  w: W,
  h: H,
});

/** Linha de organograma: desce do pé de um card, anda na horizontal e desce até o topo do outro */
/**
 * Card de tela pendurado (à direita do pé do card de cima, como no organograma do erp-lite): a linha desce pela
 * esquerda do card de cima, embaixo do ícone, e entra de lado no meio do card de tela.
 */
const LADO = 24;
const caminho = (a: Caixa, b: Caixa, tela = false) => {
  if (tela && b.x > a.x + LADO && b.y + b.h / 2 > a.y + a.h) return `M${a.x + LADO},${a.y + a.h} V${b.y + b.h / 2} H${b.x}`;
  const x1 = a.x + a.w / 2,
    y1 = a.y + a.h,
    x2 = b.x + b.w / 2,
    y2 = b.y;
  const meio = y2 > y1 ? (y1 + y2) / 2 : Math.max(y1, y2 + b.h) + GRADE;
  return `M${x1},${y1} V${meio} H${x2} V${y2}`;
};

/**
 * Organograma dos módulos: um por grupo, só desenho (a hierarquia da tela de Módulos não muda).
 * Super e admin arrastam os cards, ligam um ao outro (puxando a bolinha do pé do card) e gravam (o admin só o do grupo
 * dele; o super escolhe o grupo); o usuário comum só vê.
 * Clicar num card (sem arrastar) abre o módulo. Quem monta também cria cards só de organização (id negativo, com nome):
 * não abrem nada; duplo clique renomeia. Cards de tela (arrastados da paleta "Telas" à direita, catálogo em
 * utils/telasModulos.ts): abrem o módulo direto numa tela do menu dele.
 */
export const Organograma: React.FC<{
  usuario: Usuario;
  onAbrir: (m: Modulo, ir?: string) => Promise<void>;
  nome?: string;
  onSair?: () => void;
  onModulos?: () => void;
}> = ({ usuario, onAbrir, nome, onSair, onModulos }) => {
  const editor = ehAdmin(usuario);
  const escolheGrupo = ehSuper(usuario);
  const [modulos, setModulos] = useState<Modulo[] | null>(null);
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [grupoId, setGrupoId] = useState<number | undefined>(undefined);
  const [org, setOrg] = useState<DadosOrganograma>({ nos: {}, ligacoes: [] });
  const [alterado, setAlterado] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [removendo, setRemovendo] = useState<[number, number] | null>(null);
  const [nomeando, setNomeando] = useState<{ id: number | null; nome: string } | null>(null);
  const [tirandoCard, setTirandoCard] = useState<number | null>(null);
  const [paletaAberta, setPaletaAberta] = useState<number | null>(null);
  const [puxando, setPuxando] = useState<{
    de: number;
    x: number;
    y: number;
  } | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const arrasto = useRef<{
    id: number;
    dx: number;
    dy: number;
    x0: number;
    y0: number;
    mexeu: boolean;
  } | null>(null);

  const carregar = (grupo?: number) =>
    lerOrganograma(grupo)
      .then((r) => {
        setGrupoId(r.grupo_id);
        setOrg(r.organograma ?? { nos: {}, ligacoes: [] });
        setAlterado(false);
      })
      .catch((e) => setErro(e.message));

  useEffect(() => {
    meusModulos()
      .then(setModulos)
      .catch((e) => (setModulos([]), setErro(e.message)));
    carregar();
    if (escolheGrupo)
      listar<Grupo>('grupos')
        .then(setGrupos)
        .catch(() => undefined);
  }, []);

  // Posição de cada módulo: a gravada ou o lugar dele na fileira do alto (fixo pela ordem da lista: os outros não
  // mudam de lugar quando um é arrastado)
  const pos = useMemo(() => {
    const p: Record<number, Caixa> = {};
    (modulos ?? []).forEach((m, i) => (p[m.id] = org.nos[m.id] ? { ...org.nos[m.id], w: W, h: H } : posPadrao(i)));
    for (const k of Object.keys(org.nomes ?? {})) {
      const tela = !!org.atalhos?.[k];
      p[+k] = { ...(org.nos[k] ?? posPadrao(0)), w: tela ? TW : W, h: tela ? TH : H };
    }
    return p;
  }, [modulos, org.nos, org.nomes, org.atalhos]);
  const largura = Math.max(1200, ...Object.values(pos).map((p) => p.x + p.w + 200));
  const altura = Math.max(700, ...Object.values(pos).map((p) => p.y + p.h + 200));

  const pontoNaArea = (e: React.PointerEvent) => {
    const r = area.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const mover = (id: number, x: number, y: number) => {
    setOrg((o) => ({ ...o, nos: { ...o.nos, [id]: { x, y } } }));
    setAlterado(true);
  };

  const soltarCard = (m?: Modulo, ir?: string) => {
    const a = arrasto.current;
    arrasto.current = null;
    if (a && !a.mexeu && m?.url) onAbrir(m, ir).catch((e) => setErro(e.message));
  };
  const novoId = (o: DadosOrganograma) => Math.min(0, ...Object.keys(o.nomes ?? {}).map(Number)) - 1;
  // Tela arrastada da paleta: vira card de tela onde foi solta
  /**
   * Lugar do próximo card de tela pendurado num card (estilo do organograma do erp-lite): à direita do pé dele, um
   * embaixo do outro, abaixo das telas que já estão penduradas nele.
   */
  const lugarPendurado = (o: DadosOrganograma, de: number) => {
    const a = pos[de];
    const filhas = o.ligacoes.filter(([x, y]) => x === de && o.atalhos?.[y]).length;
    return { x: a.x + 60, y: encaixar(a.y + a.h + 2) + filhas * (TH + 2) };
  };
  // Tela arrastada da paleta: vira card de tela onde foi solta; solta em cima de um card, já fica pendurada e ligada nele
  const soltarTela = (e: React.DragEvent) => {
    const dado = e.dataTransfer.getData('application/x-bm-tela');
    if (!dado) return;
    e.preventDefault();
    const t = JSON.parse(dado) as { modulo: number; ir: string; nome: string };
    const r = area.current!.getBoundingClientRect();
    const sobre = Number((document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-modulo]')?.dataset.modulo);
    setOrg((o) => {
      const id = novoId(o);
      const pai = sobre && pos[sobre] ? sobre : null;
      const lugar = pai ? lugarPendurado(o, pai) : { x: encaixar(e.clientX - r.left - TW / 2), y: encaixar(e.clientY - r.top - TH / 2) };
      return {
        ...o,
        nomes: { ...o.nomes, [id]: t.nome },
        atalhos: { ...o.atalhos, [id]: { modulo: t.modulo, ir: t.ir } },
        nos: { ...o.nos, [id]: lugar, ...(pai && { [pai]: { x: pos[pai].x, y: pos[pai].y } }) },
        ligacoes: pai ? [...o.ligacoes, [pai, id]] : o.ligacoes,
      };
    });
    setAlterado(true);
  };
  const iniciarArrasto = (e: React.PointerEvent<HTMLDivElement>, id: number) => {
    if ((e.target as HTMLElement).closest('[data-alca]') || !editor) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const q = pontoNaArea(e);
    arrasto.current = { id, dx: q.x - pos[id].x, dy: q.y - pos[id].y, x0: q.x, y0: q.y, mexeu: false };
  };

  // Card de organização: o novo entra abaixo de todos; renomear mantém o lugar
  const salvarNome = () => {
    const nome = nomeando?.nome.trim().slice(0, 60);
    if (!nomeando || !nome) return;
    setOrg((o) => {
      const id = nomeando.id ?? novoId(o);
      const baixo = Math.max(0, ...Object.values(pos).map((p) => p.y + p.h));
      return {
        ...o,
        nomes: { ...o.nomes, [id]: nome },
        nos: nomeando.id === null ? { ...o.nos, [id]: { x: 20, y: encaixar(baixo + 40) } } : o.nos,
      };
    });
    setAlterado(true);
    setNomeando(null);
  };
  const tirarCard = (id: number) => {
    setOrg((o) => {
      const { [id]: _n, ...nomes } = o.nomes ?? {};
      const { [id]: _p, ...nos } = o.nos;
      const { [id]: _a, ...atalhos } = o.atalhos ?? {};
      return { nos, nomes, atalhos, ligacoes: o.ligacoes.filter(([a, b]) => a !== id && b !== id) };
    });
    setAlterado(true);
    setTirandoCard(null);
  };

  const soltarLigacao = (e: React.PointerEvent) => {
    const p = puxando;
    setPuxando(null);
    if (!p) return;
    const alvo = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-modulo]');
    const para = Number(alvo?.dataset.modulo);
    if (!para || para === p.de || org.ligacoes.some(([a, b]) => (a === p.de && b === para) || (a === para && b === p.de))) return;
    // Ligar grava a posição dos dois (um módulo que ainda estava na fileira do alto passa a ter lugar fixo); card de tela
    // ligado num card que não é de tela vai para o lugar dele, pendurado embaixo
    setOrg((o) => ({
      ...o,
      nos: {
        ...o.nos,
        [p.de]: { x: pos[p.de].x, y: pos[p.de].y },
        [para]: o.atalhos?.[para] && !o.atalhos?.[p.de] ? lugarPendurado(o, p.de) : { x: pos[para].x, y: pos[para].y },
      },
      ligacoes: [...o.ligacoes, [p.de, para]],
    }));
    setAlterado(true);
  };

  const gravar = async () => {
    if (grupoId === undefined) return;
    setGravando(true);
    try {
      // Grava a posição de todos os módulos que aparecem (inclusive os que ficaram na fileira do alto)
      const nos = Object.fromEntries(Object.entries(pos).map(([k, v]) => [k, { x: v.x, y: v.y }]));
      await gravarOrganograma(grupoId, { nos, ligacoes: org.ligacoes, nomes: org.nomes ?? {}, atalhos: org.atalhos ?? {} });
      setOrg((o) => ({ ...o, nos }));
      setAlterado(false);
      setToast('Organograma gravado.');
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setGravando(false);
    }
  };

  // Alça de ligação (bolinha no pé do card): puxe até outro card
  const alca = (de: number) =>
    editor && (
      <span
        data-alca
        title="Ligar"
        data-dica-desc="Puxe até outro card para ligar os dois"
        onPointerDown={(e) => {
          e.stopPropagation();
          area.current!.setPointerCapture(e.pointerId);
          setPuxando({ de, ...pontoNaArea(e) });
        }}
        className="absolute left-1/2 -bottom-[7px] -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-blue-500 border-2 border-white dark:border-stone-900 cursor-crosshair opacity-0 group-hover:opacity-100 transition-opacity"
      />
    );

  // X no canto dos cards criados no organograma (de organização e de tela)
  const botaoTirar = (cid: number) => (
    <button
      type="button"
      data-alca
      onClick={() => setTirandoCard(cid)}
      title="Remover card"
      className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 text-stone-400 hover:text-rose-600 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
    >
      <X className="w-3 h-3" />
    </button>
  );

  const visiveis = modulos ?? [];
  const existe = (id: number) => (id < 0 ? !!org.nomes?.[id] : visiveis.some((m) => m.id === id));

  return (
    <Tela
      titulo="Organograma"
      subtitulo={editor ? 'Arraste os módulos, puxe a bolinha do pé de um card até outro para ligar e grave.' : 'Clique num módulo para abrir.'}
      acoes={
        <>
          {editor && (
            <>
              {escolheGrupo && (
                <select
                  value={grupoId ?? ''}
                  onChange={(e) => carregar(Number(e.target.value))}
                  title="Grupo"
                  data-dica-desc="O organograma é de cada grupo"
                  className={`${INPUT_CLASS} w-56`}
                >
                  {grupoId !== undefined && !grupos.some((g) => g.id === grupoId) && <option value={grupoId}>Grupo {grupoId}</option>}
                  {grupos.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.nome}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={() => setNomeando({ id: null, nome: '' })}
                title="Novo card"
                data-dica-desc="Card só para organizar o desenho (não abre nada)"
                className={BOTAO_SECUNDARIO}
              >
                <Plus className="w-4 h-4" /> Novo card
              </button>
              <button
                type="button"
                disabled={!alterado || gravando}
                onClick={() => carregar(grupoId)}
                title="Descartar"
                data-dica-desc="Volta ao organograma gravado"
                className={BOTAO_SECUNDARIO}
              >
                <RotateCcw className="w-4 h-4" /> Descartar
              </button>
              <button
                type="button"
                disabled={gravando || grupoId === undefined}
                onClick={gravar}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50"
              >
                {gravando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Gravar
              </button>
            </>
          )}
          {onModulos && (
            <button type="button" onClick={onModulos} className={BOTAO_SECUNDARIO}>
              <LayoutGrid className="w-4 h-4" /> Módulos
            </button>
          )}
          {onSair && (
            <>
              {nome && <span className="hidden sm:inline text-xs font-medium text-stone-500 dark:text-stone-400">{nome}</span>}
              <button onClick={onSair} title="Sair do sistema" className={BOTAO_SECUNDARIO}>
                <LogOut className="w-4 h-4" /> Sair
              </button>
            </>
          )}
        </>
      }
    >
      {!modulos ? (
        <Carregando texto="Carregando módulos…" />
      ) : (
        <div className="flex-1 flex min-h-0">
          <div className="flex-1 overflow-auto">
            <div
              ref={area}
              onDragOver={(e) => editor && e.dataTransfer.types.includes('application/x-bm-tela') && e.preventDefault()}
              onDrop={soltarTela}
              className="relative select-none"
              style={{
                width: largura,
                height: altura,
                // Pontinhos da grade só para quem monta
                backgroundImage: editor ? 'radial-gradient(circle, rgba(120,113,108,.25) 1px, transparent 1px)' : undefined,
                backgroundSize: `${GRADE}px ${GRADE}px`,
              }}
              // Arrastar card e puxar ligação: o card (ou a área) captura o ponteiro e o movimento sobe até aqui
              onPointerMove={(e) => {
                const p = pontoNaArea(e);
                if (puxando) return setPuxando({ ...puxando, ...p });
                const a = arrasto.current;
                if (!a) return;
                if (!a.mexeu && Math.hypot(p.x - a.x0, p.y - a.y0) < 4) return;
                a.mexeu = true;
                mover(a.id, encaixar(p.x - a.dx), encaixar(p.y - a.dy));
              }}
              onPointerUp={(e) => puxando && soltarLigacao(e)}
            >
              {/* Ligações (por baixo dos cards); a faixa larga e invisível é para clicar e remover */}
              <svg className="absolute inset-0 pointer-events-none" width={largura} height={altura}>
                {org.ligacoes
                  .filter(([a, b]) => existe(a) && existe(b))
                  .map(([a, b]) => {
                    const d = caminho(pos[a], pos[b], !!org.atalhos?.[b]);
                    return (
                      <g key={`${a}-${b}`}>
                        <path d={d} fill="none" strokeWidth={2} className="stroke-stone-400 dark:stroke-stone-500" />
                        {editor && (
                          <path
                            d={d}
                            fill="none"
                            stroke="transparent"
                            strokeWidth={12}
                            className="pointer-events-auto cursor-pointer hover:stroke-red-500/30"
                            onClick={() => setRemovendo([a, b])}
                          >
                            <title>Clique para remover a ligação</title>
                          </path>
                        )}
                      </g>
                    );
                  })}
                {puxando && (
                  <line
                    x1={pos[puxando.de].x + pos[puxando.de].w / 2}
                    y1={pos[puxando.de].y + pos[puxando.de].h}
                    x2={puxando.x}
                    y2={puxando.y}
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    className="stroke-blue-500"
                  />
                )}
              </svg>

              {visiveis.map((m) => {
                const { Icone, fundo } = visualApp(m.sigla);
                const p = pos[m.id];
                return (
                  <div
                    key={m.id}
                    data-modulo={m.id}
                    onPointerDown={(e) => iniciarArrasto(e, m.id)}
                    onPointerUp={() => editor && soltarCard(m)}
                    onClick={() => !editor && m.url && onAbrir(m).catch((err) => setErro(err.message))}
                    title={m.descricao}
                    data-dica-desc={m.url ? (editor ? 'Clique para abrir; arraste para mudar de lugar' : 'Clique para abrir') : 'Agrupador (sem endereço)'}
                    className={`group absolute bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl px-3 flex items-center gap-2.5 shadow-sm hover:border-blue-300 dark:hover:border-blue-800 transition-colors ${editor ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
                    style={{
                      left: p.x,
                      top: p.y,
                      width: p.w,
                      height: p.h,
                      touchAction: 'none',
                    }}
                  >
                    <div className={`w-8 h-8 shrink-0 rounded-lg ${fundo} text-white flex items-center justify-center`}>
                      <Icone className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 text-xs font-bold uppercase tracking-wide text-stone-900 dark:text-stone-100 truncate">{m.descricao}</div>
                    {alca(m.id)}
                  </div>
                );
              })}

              {/* Cards só de organização: não abrem nada */}
              {Object.entries(org.nomes ?? {}).map(([k, nome]) => {
                const cid = Number(k);
                const p = pos[cid];
                const at = org.atalhos?.[k];
                const mod = at && visiveis.find((x) => x.id === at.modulo);
                if (mod && at) {
                  const { Icone, texto } = visualApp(mod.sigla);
                  const IconeTela = TELAS_MODULOS[mod.sigla]?.find((t) => t[0] === at.ir)?.[2] ?? Icone;
                  return (
                    <div
                      key={k}
                      data-modulo={cid}
                      onPointerDown={(e) => iniciarArrasto(e, cid)}
                      onPointerUp={() => editor && soltarCard(mod, at.ir)}
                      onClick={() => !editor && onAbrir(mod, at.ir).catch((err) => setErro(err.message))}
                      onDoubleClick={() => editor && setNomeando({ id: cid, nome })}
                      title={nome}
                      data-dica-desc={`${mod.descricao} › ${at.ir}: clique para abrir${editor ? '; duplo clique renomeia; arraste para mudar de lugar' : ''}`}
                      className={`group absolute bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-md px-1.5 flex items-center gap-1.5 hover:border-blue-400 dark:hover:border-blue-500 transition-colors ${editor ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
                      style={{ left: p.x, top: p.y, width: p.w, height: p.h, touchAction: 'none' }}
                    >
                      <IconeTela className={`w-4 h-4 shrink-0 ${texto}`} />
                      <div className="min-w-0 text-[11px] leading-tight font-medium text-stone-800 dark:text-stone-100 truncate">{nome}</div>
                      {editor && botaoTirar(cid)}
                      {alca(cid)}
                    </div>
                  );
                }
                return (
                  <div
                    key={k}
                    data-modulo={cid}
                    onPointerDown={(e) => iniciarArrasto(e, cid)}
                    onPointerUp={() => editor && soltarCard()}
                    onDoubleClick={() => editor && setNomeando({ id: cid, nome })}
                    title={nome}
                    data-dica-desc={editor ? 'Card de organização: duplo clique renomeia; arraste para mudar de lugar' : 'Card de organização'}
                    className={`group absolute bg-stone-50 dark:bg-stone-800/60 border border-dashed border-stone-300 dark:border-stone-700 rounded-xl px-3 flex items-center gap-2.5 ${editor ? 'cursor-grab active:cursor-grabbing' : ''}`}
                    style={{ left: p.x, top: p.y, width: p.w, height: p.h, touchAction: 'none' }}
                  >
                    <div className="w-8 h-8 shrink-0 rounded-lg bg-stone-200 dark:bg-stone-700 text-stone-500 dark:text-stone-300 flex items-center justify-center">
                      <Tag className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 text-xs font-bold text-stone-700 dark:text-stone-200 truncate">{nome}</div>
                    {editor && botaoTirar(cid)}
                    {alca(cid)}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Paleta: as telas do menu de cada módulo, para arrastar até o desenho */}
          {editor && (
            <aside className="w-60 shrink-0 border-l border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 overflow-y-auto">
              <div className="px-3 pt-3 pb-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">Telas</div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">Arraste uma tela até o desenho: o card abre o módulo direto nela.</div>
              </div>
              {visiveis
                .filter((m) => m.url && TELAS_MODULOS[m.sigla])
                .map((m) => {
                  const { Icone, fundo, texto } = visualApp(m.sigla);
                  const aberto = paletaAberta === m.id;
                  return (
                    <div key={m.id} className="border-t border-stone-100 dark:border-stone-800">
                      <button
                        type="button"
                        onClick={() => setPaletaAberta(aberto ? null : m.id)}
                        className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer"
                      >
                        {aberto ? <ChevronDown className="w-3.5 h-3.5 text-stone-400" /> : <ChevronRight className="w-3.5 h-3.5 text-stone-400" />}
                        <span className={`w-5 h-5 shrink-0 rounded-md ${fundo} text-white flex items-center justify-center`}>
                          <Icone className="w-3 h-3" />
                        </span>
                        <span className="truncate">{m.descricao}</span>
                      </button>
                      {aberto && (
                        <div className="pb-2">
                          {TELAS_MODULOS[m.sigla].map(([ir, nomeTela, IconeTela]) => (
                            <div
                              key={ir}
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.setData('application/x-bm-tela', JSON.stringify({ modulo: m.id, ir, nome: nomeTela }));
                                e.dataTransfer.effectAllowed = 'copy';
                              }}
                              title={nomeTela}
                              data-dica-desc={`Arraste até o desenho: abre ${m.descricao} direto nesta tela`}
                              className="mx-2 my-1 px-2 py-1.5 flex items-center gap-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 text-xs text-stone-700 dark:text-stone-200 cursor-grab active:cursor-grabbing hover:border-blue-300 dark:hover:border-blue-800"
                            >
                              <IconeTela className={`w-3.5 h-3.5 shrink-0 ${texto}`} />
                              <span className="truncate">{nomeTela}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
            </aside>
          )}
        </div>
      )}
      {removendo && (
        <ConfirmDialog
          titulo="Remover ligação"
          mensagem="A linha entre os dois módulos sai do organograma (vale ao gravar)."
          confirmar="Remover"
          tom="perigo"
          onCancelar={() => setRemovendo(null)}
          onConfirmar={() => {
            const [a, b] = removendo;
            setOrg((o) => ({
              ...o,
              ligacoes: o.ligacoes.filter(([x, y]) => !(x === a && y === b)),
            }));
            setAlterado(true);
            setRemovendo(null);
          }}
        />
      )}
      {nomeando && (
        <ConfirmDialog
          titulo={nomeando.id === null ? 'Novo card' : 'Renomear card'}
          mensagem="Card só para organizar o desenho: não abre nenhum módulo."
          confirmar="Salvar"
          tom="normal"
          onCancelar={() => setNomeando(null)}
          onConfirmar={salvarNome}
        >
          <input
            autoFocus
            maxLength={60}
            value={nomeando.nome}
            onChange={(e) => setNomeando({ ...nomeando, nome: e.target.value })}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => e.key === 'Enter' && salvarNome()}
            placeholder="Nome do card"
            data-obrigatorio
            className={`${INPUT_CLASS} w-full`}
          />
        </ConfirmDialog>
      )}
      {tirandoCard !== null && (
        <ConfirmDialog
          titulo="Remover card"
          mensagem={`O card "${org.nomes?.[tirandoCard]}" e as ligações dele saem do organograma (vale ao gravar).`}
          confirmar="Remover"
          tom="perigo"
          onCancelar={() => setTirandoCard(null)}
          onConfirmar={() => tirarCard(tirandoCard)}
        />
      )}
      {erro && <AvisoErro mensagem={erro} onFechar={() => setErro(null)} />}
      {toast && <Toast mensagem={toast} onFechar={() => setToast(null)} />}
    </Tela>
  );
};
