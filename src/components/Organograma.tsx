import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Trash2,
  Users,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  LayoutGrid,
  LayoutTemplate,
  Loader2,
  Minus,
  Circle,
  MoveRight,
  LogOut,
  RotateCcw,
  Save,
  SquareDashed,
  Tag,
  Type,
  X,
} from 'lucide-react';
import { Tela, Carregando } from './Tela';
import { AvisoErro, Toast } from './AvisoErro';
import { ConfirmDialog } from './ConfirmDialog';
import { Toggle } from './Toggle';
import { INPUT_CLASS } from './FormCrm';
import { ESPACO_LOGO } from './CampoLogo';
import {
  criarVarianteOrganograma,
  excluirVarianteOrganograma,
  gravarOrganograma,
  lerOrganograma,
  listar,
  meusModulos,
  minhaLogo,
  salvarVarianteOrganograma,
  type CorArea,
  type DadosOrganograma,
  type FonteTexto,
  type Lado,
  type VarianteOrganograma,
} from '../services/api';
import { BOTAO_SECUNDARIO } from '../utils/formStyles';
import { visualApp } from '../utils/apps';
import { ehAdmin, ehSuper } from '../utils/menu';
import { TELAS_MODULOS } from '../utils/telasModulos';
import type { Empresa, Grupo, Modulo, Usuario, UsuarioLista } from '../types';

/** Tamanho dos cards (como no organograma do erp-lite: módulo grande, tela do menu pequena) e grade do encaixe */
const W = 220;
const H = 56;
const TW = 160;
const TH = 30;
type Caixa = { x: number; y: number; w: number; h: number };
const GRADE = 20; // pontinhos do fundo (referência)
const ENCAIXE = 4; // passo em que o card se encaixa ao soltar
const encaixar = (v: number) => Math.max(0, Math.round(v / ENCAIXE) * ENCAIXE);
/** Módulo ainda sem posição: entra numa fileira no alto, 6 por linha */
const posPadrao = (i: number) => ({
  x: 20 + (i % 6) * (W + 40),
  y: 20 + Math.floor(i / 6) * (H + 80),
  w: W,
  h: H,
});

type Pt = [number, number];
/**
 * Linha de organograma (os cantos, em ângulo reto): desce do pé de um card, anda na horizontal e desce até o topo do
 * outro. Card de tela pendurado (à direita do pé do card de cima, como no organograma do erp-lite): desce pela esquerda
 * do card de cima, embaixo do ícone, e entra de lado no meio do card de tela. Saindo de um ponto de junção (caixa sem
 * tamanho, em cima de outra linha): vai até a altura do meio do card e entra de lado.
 */
/** Cores dos grupos: [fundo e borda do retângulo, faixa do nome, bolinha da escolha] */
const CORES_AREA: Record<CorArea, [string, string, string]> = {
  azul: ['bg-blue-500/[0.07] border-blue-400/50', 'text-blue-700 dark:text-blue-300', 'bg-blue-500'],
  verde: ['bg-emerald-500/[0.07] border-emerald-400/50', 'text-emerald-700 dark:text-emerald-300', 'bg-emerald-500'],
  ambar: ['bg-amber-500/[0.08] border-amber-400/50', 'text-amber-700 dark:text-amber-300', 'bg-amber-500'],
  rosa: ['bg-rose-500/[0.07] border-rose-400/50', 'text-rose-700 dark:text-rose-300', 'bg-rose-500'],
  violeta: ['bg-violet-500/[0.07] border-violet-400/50', 'text-violet-700 dark:text-violet-300', 'bg-violet-500'],
  ciano: ['bg-cyan-500/[0.07] border-cyan-400/50', 'text-cyan-700 dark:text-cyan-300', 'bg-cyan-500'],
  laranja: ['bg-orange-500/[0.07] border-orange-400/50', 'text-orange-700 dark:text-orange-300', 'bg-orange-500'],
  cinza: ['bg-stone-500/[0.07] border-stone-400/50', 'text-stone-600 dark:text-stone-300', 'bg-stone-500'],
};
/** Fontes do componente Texto: [nome na tela, font-family] */
const FONTES_TEXTO: Record<FonteTexto, [string, string]> = {
  padrao: ['Padrão', 'inherit'],
  serifada: ['Serifada', 'Georgia, "Times New Roman", serif'],
  mono: ['Monoespaçada', 'ui-monospace, Consolas, monospace'],
  manuscrita: ['Manuscrita', '"Segoe Script", "Comic Sans MS", cursive'],
};
const AREA_W = 480;
const AREA_H = 240;
const LADO = 24;
const SAIDA = 16; // trecho reto ao sair (e ao chegar) pelo lado do card
const DIRECAO: Record<Lado, Pt> = { t: [0, -1], b: [0, 1], l: [-1, 0], r: [1, 0] };
/** Meio da borda do card no lado pedido */
const naBorda = (c: Caixa, l: Lado): Pt =>
  l === 't' ? [c.x + c.w / 2, c.y] : l === 'b' ? [c.x + c.w / 2, c.y + c.h] : l === 'l' ? [c.x, c.y + c.h / 2] : [c.x + c.w, c.y + c.h / 2];
/** Lado do card mais perto de (x, y) */
const ladoMaisPerto = (c: Caixa, x: number, y: number): Lado => {
  const d: [Lado, number][] = [
    ['t', Math.abs(y - c.y)],
    ['b', Math.abs(y - c.y - c.h)],
    ['l', Math.abs(x - c.x)],
    ['r', Math.abs(x - c.x - c.w)],
  ];
  return d.reduce((m, v) => (v[1] < m[1] ? v : m))[0];
};
/**
 * Ligação puxada de um lado do card: sai reta por esse lado, faz o caminho em ângulo reto e chega reta pelo lado do
 * outro card (num ponto de junção, chega nele)
 */
const pelosLados = (a: Caixa, b: Caixa, la: Lado, lb?: Lado): Pt[] => {
  const S = naBorda(a, la);
  const S1: Pt = [S[0] + DIRECAO[la][0] * SAIDA, S[1] + DIRECAO[la][1] * SAIDA];
  const chega = b.w ? (lb ?? 't') : null;
  const E: Pt = chega ? naBorda(b, chega) : [b.x, b.y];
  const E1: Pt = chega ? [E[0] + DIRECAO[chega][0] * SAIDA, E[1] + DIRECAO[chega][1] * SAIDA] : E;
  const vS = la === 't' || la === 'b';
  const vE = chega ? chega === 't' || chega === 'b' : !vS;
  const meio: Pt[] =
    vS && vE
      ? [
          [S1[0], (S1[1] + E1[1]) / 2],
          [E1[0], (S1[1] + E1[1]) / 2],
        ]
      : !vS && !vE
        ? [
            [(S1[0] + E1[0]) / 2, S1[1]],
            [(S1[0] + E1[0]) / 2, E1[1]],
          ]
        : vS
          ? [[S1[0], E1[1]]]
          : [[E1[0], S1[1]]];
  return [S, S1, ...meio, E1, E].filter((q, i, l) => !i || q[0] !== l[i - 1][0] || q[1] !== l[i - 1][1]);
};
const rota = (a: Caixa, b: Caixa, tela = false, la?: Lado, lb?: Lado): Pt[] => {
  if (la && a.w) return pelosLados(a, b, la, lb);
  if (!a.w) {
    const cy = b.y + b.h / 2;
    if (b.x > a.x)
      return [
        [a.x, a.y],
        [a.x, cy],
        [b.x, cy],
      ];
    if (b.x + b.w < a.x)
      return [
        [a.x, a.y],
        [a.x, cy],
        [b.x + b.w, cy],
      ];
    const cx = b.x + b.w / 2;
    return [
      [a.x, a.y],
      [cx, a.y],
      [cx, b.y > a.y ? b.y : b.y + b.h],
    ];
  }
  if (tela && b.x > a.x + LADO && b.y + b.h / 2 > a.y + a.h)
    return [
      [a.x + LADO, a.y + a.h],
      [a.x + LADO, b.y + b.h / 2],
      [b.x, b.y + b.h / 2],
    ];
  const x1 = a.x + a.w / 2,
    y1 = a.y + a.h,
    x2 = b.x + b.w / 2,
    y2 = b.y;
  const meio = y2 > y1 ? (y1 + y2) / 2 : Math.max(y1, y2 + b.h) + GRADE;
  return [
    [x1, y1],
    [x1, meio],
    [x2, meio],
    [x2, y2],
  ];
};
const tracado = (p: Pt[]) => 'M' + p.map(([x, y]) => `${x},${y}`).join(' L');
const trecho = (p: Pt[], i: number) => Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
const comprimento = (p: Pt[]) => p.slice(1).reduce((s, _q, i) => s + trecho(p, i + 1), 0);
/** Lugar a uma fração t (0..1) do comprimento da linha */
const pontoEm = (p: Pt[], t: number): Pt => {
  let resto = t * comprimento(p);
  for (let i = 1; i < p.length; i++) {
    const s = trecho(p, i);
    if (s && resto <= s)
      return [Math.round(p[i - 1][0] + ((p[i][0] - p[i - 1][0]) * resto) / s), Math.round(p[i - 1][1] + ((p[i][1] - p[i - 1][1]) * resto) / s)];
    resto -= s;
  }
  return p[p.length - 1];
};
/** Fração (0..1) do lugar da linha mais perto de (x, y) */
const fracaoMaisPerto = (p: Pt[], x: number, y: number) => {
  const total = comprimento(p) || 1;
  let melhor = { d: Infinity, t: 0 },
    andado = 0;
  for (let i = 1; i < p.length; i++) {
    const [ax, ay] = p[i - 1],
      [bx, by] = p[i],
      s = trecho(p, i);
    const f = s ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (s * s))) : 0;
    const d = Math.hypot(ax + (bx - ax) * f - x, ay + (by - ay) * f - y);
    if (d < melhor.d) melhor = { d, t: (andado + f * s) / total };
    andado += s;
  }
  return melhor.t;
};
/**
 * Tira, em cascata, as ligações de cards ou pontos que sumiram e os pontos de junção sem a linha em que estão ou sem
 * nenhuma linha saindo deles.
 */
/** Componentes soltos marcados (laço): andam junto com os cards marcados */
type Comps = Pick<DadosOrganograma, 'areas' | 'textos' | 'linhas' | 'circulos'>;

const limpar = (o: DadosOrganograma): DadosOrganograma => {
  let ligacoes = o.ligacoes,
    pontos = o.pontos ?? {};
  for (;;) {
    const vivo = (id: number) => id >= 0 || !!o.nomes?.[id] || !!pontos[id];
    const lig = ligacoes.filter(([a, b]) => vivo(a) && vivo(b));
    const pts = Object.fromEntries(
      Object.entries(pontos).filter(([k, p]) => lig.some(([a, b]) => a === p.em[0] && b === p.em[1]) && lig.some(([a, b]) => a === +k || b === +k)),
    );
    if (lig.length === ligacoes.length && Object.keys(pts).length === Object.keys(pontos).length) return { ...o, ligacoes, pontos };
    ligacoes = lig;
    pontos = pts;
  }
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
  /** Olho ligado/desligado: o App esconde o menu lateral enquanto mostra como o usuário vê */
  onComoUsuario?: (v: boolean) => void;
}> = ({ usuario, onAbrir, nome, onSair, onModulos, onComoUsuario }) => {
  // Logo da empresa principal (ou do grupo) no header, como na tela de Módulos; undefined enquanto carrega (não pisca o BMsoft)
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    minhaLogo().then((r) => setLogo(r.imagem)).catch(() => setLogo(null));
  }, []);
  const podeMontar = ehAdmin(usuario);
  // Olho na barra: quem monta vê o desenho como o usuário comum (sem edição, clique abre o módulo); nada é gravado
  const [comoUsuario, setComoUsuario] = useState(false);
  const editor = podeMontar && !comoUsuario;
  useEffect(() => {
    onComoUsuario?.(comoUsuario);
  }, [comoUsuario]);
  useEffect(() => () => onComoUsuario?.(false), []); // saiu da tela: o menu volta
  const escolheGrupo = ehSuper(usuario);
  const [modulos, setModulos] = useState<Modulo[] | null>(null);
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [grupoId, setGrupoId] = useState<number | undefined>(undefined);
  // Organogramas do grupo: 0 = padrão; os extras valem para as empresas (principal do usuário) e os usuários marcados
  const [varianteId, setVarianteId] = useState(0);
  const [variantes, setVariantes] = useState<VarianteOrganograma[]>([]);
  const [editandoVariante, setEditandoVariante] = useState<(Omit<VarianteOrganograma, 'id'> & { id: number | null }) | null>(null);
  const [tirandoVariante, setTirandoVariante] = useState(false);
  const [doGrupo, setDoGrupo] = useState<{ empresas: Empresa[]; usuarios: UsuarioLista[] } | null>(null);
  const [org, setOrg] = useState<DadosOrganograma>({ nos: {}, ligacoes: [] });
  const [alterado, setAlterado] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [removendo, setRemovendo] = useState<[number, number] | null>(null);
  const [nomeando, setNomeando] = useState<{ id: number | null; nome: string; lugar?: { x: number; y: number } } | null>(null);
  const [tirandoCard, setTirandoCard] = useState<number | null>(null);
  // Vários cards marcados (laço) deletados juntos pelo menu do botão direito
  const [tirandoVarios, setTirandoVarios] = useState<number[] | null>(null);
  // Menu do botão direito num card (por ora só Deletar)
  const [menuCard, setMenuCard] = useState<{ id: number; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!menuCard) return;
    const fecha = () => setMenuCard(null);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && fecha();
    window.addEventListener('pointerdown', fecha);
    window.addEventListener('scroll', fecha, true);
    window.addEventListener('keydown', esc);
    return () => (
      window.removeEventListener('pointerdown', fecha),
      window.removeEventListener('scroll', fecha, true),
      window.removeEventListener('keydown', esc)
    );
  }, [menuCard]);
  const [criandoPadrao, setCriandoPadrao] = useState(false);
  const [paletaAberta, setPaletaAberta] = useState<number | null>(null);
  const [puxando, setPuxando] = useState<{
    de: number;
    x: number;
    y: number;
    /** ponto de junção criado ao puxar da linha: sai se a ligação não for feita */
    novo?: boolean;
    /** puxada da bolinha de cima ou dos lados (a do pé é o caminho padrão do organograma) */
    lado?: Lado;
  } | null>(null);
  const area = useRef<HTMLDivElement>(null);
  // Linha apertada: soltar sem mexer remove a ligação; mexer puxa dela uma ligação nova (ponto de junção)
  const linha = useRef<{ a: number; b: number; x0: number; y0: number } | null>(null);
  const arrasto = useRef<{
    id: number;
    x0: number;
    y0: number;
    mexeu: boolean;
    /** posição, no começo do arrasto, de cada card que vai junto (o arrastado e, se ele estiver marcado, os marcados) */
    inicio: Record<number, { x: number; y: number }>;
    /** grupos, textos, linhas e círculos marcados: vão junto com o card marcado */
    comps?: Comps;
  } | null>(null);
  // Seleção por laço: arrastar no espaço vazio marca os cards dentro do retângulo; arrastar um marcado leva todos
  const [selecao, setSelecao] = useState<number[]>([]);
  const [laco, setLaco] = useState<{ x0: number; y0: number; x: number; y: number } | null>(null);
  const marca = (id: number) => (selecao.includes(id) ? 'ring-2 ring-blue-500 ring-offset-1 dark:ring-offset-stone-950' : '');
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setSelecao([]);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);

  // Quem monta abre o organograma escolhido (padrão do grupo no começo); quem só vê recebe o dele
  const carregar = (grupo?: number, variante?: number) =>
    lerOrganograma(grupo, podeMontar ? (variante ?? 0) : undefined)
      .then((r) => {
        setGrupoId(r.grupo_id);
        setVarianteId(r.variante ?? 0);
        setVariantes(r.variantes ?? []);
        setOrg(r.organograma ?? { nos: {}, ligacoes: [] });
        setTelasPerfil(r.telas ?? {});
        setBloqueados((r.bloqueados ?? []).map((m) => ({ ...m, empresa_id: 0, descricao_detalhada: '', url: '', obs: '' })));
        setSelecao([]);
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
  // Módulos filhos (pai_id > 0 no sys_modulos): no formato de opção de menu (card pequeno, pendurado no card de cima)
  // Módulos do desenho que o usuário não pode abrir: ficam no lugar deles, bem clarinhos e sem clique (as telas deles também)
  const [bloqueados, setBloqueados] = useState<Modulo[]>([]);
  const todos = useMemo(() => (modulos ? [...modulos, ...bloqueados.filter((b) => !modulos.some((m) => m.id === b.id))] : null), [modulos, bloqueados]);
  const bloq = useMemo(() => new Set(bloqueados.map((b) => b.id)), [bloqueados]);
  const oculto = useMemo(() => new Set(org.ocultos ?? []), [org.ocultos]);
  const DESATIVADO = 'opacity-25 grayscale';
  /** Card (módulo ou tela) de módulo que o usuário não pode abrir */
  // Opções do menu que o perfil do operador libera (módulo fora = todas)
  const [telasPerfil, setTelasPerfil] = useState<Record<string, string[]>>({});
  const telaFora = (id: number) => {
    const a = org.atalhos?.[id];
    return !!a && !!telasPerfil[a.modulo] && !telasPerfil[a.modulo].includes(a.ir);
  };
  const desativado = (id: number) => bloq.has(id) || bloq.has(org.atalhos?.[id]?.modulo ?? 0) || telaFora(id);
  const filhos = useMemo(() => new Set((todos ?? []).filter((m) => m.pai_id > 0).map((m) => m.id)), [todos]);
  /** Card no formato de opção de menu: card de tela ou módulo filho */
  const ehOpcao = (o: DadosOrganograma, id: number) => !!o.atalhos?.[id] || filhos.has(id);
  // Módulo filho ainda sem lugar no desenho: pendurado embaixo do pai e ligado nele, como as opções de menu (entra na
  // gravação como os outros; quem não monta só vê)
  useEffect(() => {
    if (!modulos) return;
    const ids = new Set(modulos.map((m) => m.id));
    const soltos = modulos.filter((m) => m.pai_id > 0 && ids.has(m.pai_id) && !org.nos[m.id] && !oculto.has(m.id) && !oculto.has(m.pai_id));
    if (!soltos.length) return;
    const espera = new Set(soltos.map((m) => m.id));
    setOrg((o) => {
      const nos = { ...o.nos };
      const ligacoes = [...o.ligacoes];
      for (let volta = 0; volta < 10 && soltos.some((m) => !nos[m.id]); volta++)
        for (const m of soltos) {
          if (nos[m.id]) continue;
          const c = nos[m.pai_id] ? { ...nos[m.pai_id], h: filhos.has(m.pai_id) ? TH : H } : !espera.has(m.pai_id) && pos[m.pai_id];
          if (!c) continue; // pai também é filho e ainda não tem lugar: na próxima volta
          const penduradas = ligacoes.filter(([x, y]) => x === m.pai_id && ehOpcao(o, y)).length;
          nos[m.pai_id] = { x: c.x, y: c.y };
          nos[m.id] = { x: c.x + 60, y: c.y + c.h + 2 + penduradas * (TH + 2) };
          if (!ligacoes.some(([x, y]) => (x === m.pai_id && y === m.id) || (x === m.id && y === m.pai_id))) ligacoes.push([m.pai_id, m.id]);
        }
      return { ...o, nos, ligacoes };
    });
  }, [modulos, org.nos, oculto]);
  const pos = useMemo(() => {
    const p: Record<number, Caixa> = {};
    (todos ?? []).forEach((m, i) => {
      if (oculto.has(m.id)) return;
      const [w, h] = m.pai_id > 0 ? [TW, TH] : [W, H];
      p[m.id] = { ...(org.nos[m.id] ?? posPadrao(i)), w, h };
    });
    for (const k of Object.keys(org.nomes ?? {})) {
      const tela = !!org.atalhos?.[k];
      p[+k] = { ...(org.nos[k] ?? posPadrao(0)), w: tela ? TW : W, h: tela ? TH : H };
    }
    // Pontos de junção: no lugar deles sobre a linha em que foram puxados (acompanham a linha quando os cards mudam)
    const ponto = (k: number, fundo = 0): Caixa | undefined => {
      const j = org.pontos?.[k];
      if (p[k] || !j || fundo > 20) return p[k];
      const [a, b] = j.em;
      const ca = ponto(a, fundo + 1),
        cb = ponto(b, fundo + 1);
      if (!ca || !cb) return;
      const l = org.ligacoes.find(([x, y]) => x === a && y === b);
      const [x, y] = pontoEm(rota(ca, cb, ehOpcao(org, b), l?.[2], l?.[3]), j.t);
      return (p[k] = { x, y, w: 0, h: 0 });
    };
    Object.keys(org.pontos ?? {}).forEach((k) => ponto(+k));
    return p;
  }, [modulos, filhos, oculto, org.nos, org.nomes, org.atalhos, org.pontos, org.ligacoes]);
  const caixas = [
    ...Object.values(pos),
    ...Object.values(org.areas ?? {}),
    ...Object.values(org.textos ?? {}).map((t) => ({ ...t, w: 200, h: t.tamanho })),
    ...Object.values(org.linhas ?? {}).map((l) => ({ x: Math.max(l.x1, l.x2), y: Math.max(l.y1, l.y2), w: 0, h: 0 })),
    ...Object.values(org.circulos ?? {}),
  ];
  const largura = Math.max(1200, ...caixas.map((p) => p.x + p.w + 200));
  const altura = Math.max(700, ...caixas.map((p) => p.y + p.h + 200));
  // Grupo: editar (nome e cor), remover e arrastar (pela faixa do nome leva junto os cards que estão dentro; pelo canto,
  // muda o tamanho)
  const [editandoArea, setEditandoArea] = useState<{ id: number | null; nome: string; cor: CorArea; lugar?: { x: number; y: number } } | null>(null);
  const [tirandoArea, setTirandoArea] = useState<number | null>(null);
  const arrastoArea = useRef<{
    id: number;
    modo: 'mover' | 'tamanho';
    x0: number;
    y0: number;
    caixa: { x: number; y: number; w: number; h: number };
    cards: Record<number, { x: number; y: number }>;
  } | null>(null);
  const pegarArea = (e: React.PointerEvent, id: number, modo: 'mover' | 'tamanho') => {
    if (!editor || e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId); // no próprio elemento: o duplo clique continua chegando nele
    const q = pontoNaArea(e);
    const c = org.areas![id];
    const dentro = (p: Caixa) => p.w && p.x >= c.x && p.y >= c.y && p.x + p.w <= c.x + c.w && p.y + p.h <= c.y + c.h;
    arrastoArea.current = {
      id,
      modo,
      x0: q.x,
      y0: q.y,
      caixa: { x: c.x, y: c.y, w: c.w, h: c.h },
      cards:
        modo === 'mover'
          ? Object.fromEntries(
              Object.entries(pos)
                .filter(([, p]) => dentro(p))
                .map(([k, p]) => [k, { x: p.x, y: p.y }]),
            )
          : {},
    };
  };
  const salvarArea = () => {
    const ed = editandoArea;
    if (!ed) return;
    const nome = ed.nome.trim().slice(0, 60);
    setOrg((o) => {
      const id = ed.id ?? novoId(o);
      const antes = o.areas?.[id];
      const lugar = antes ?? { ...(ed.lugar ?? { x: 20, y: 20 }), w: AREA_W, h: AREA_H };
      return { ...o, areas: { ...o.areas, [id]: { x: lugar.x, y: lugar.y, w: lugar.w, h: lugar.h, nome, cor: ed.cor } } };
    });
    setAlterado(true);
    setEditandoArea(null);
  };
  // Texto solto: escrever (texto, tamanho, fonte, cor), arrastar, duplo clique edita, X remove
  type Texto = NonNullable<DadosOrganograma['textos']>[string];
  const [editandoTexto, setEditandoTexto] = useState<(Omit<Texto, 'x' | 'y'> & { id: number | null; lugar?: { x: number; y: number } }) | null>(null);
  const [tirandoTexto, setTirandoTexto] = useState<number | null>(null);
  const arrastoTexto = useRef<{ id: number; x0: number; y0: number; x: number; y: number } | null>(null);
  // Linha solta: arrastar a linha move; as bolinhas das pontas (aparecem com a linha marcada) mudam o traçado; duplo
  // clique muda a espessura e a cor; X remove
  type Linha = NonNullable<DadosOrganograma['linhas']>[string];
  const [linhaAtiva, setLinhaAtiva] = useState<number | null>(null);
  const [editandoLinha, setEditandoLinha] = useState<{ id: number; espessura: number; cor: string } | null>(null);
  const [tirandoLinha, setTirandoLinha] = useState<number | null>(null);
  const arrastoLinha = useRef<{ id: number; modo: 'mover' | 'p1' | 'p2'; x0: number; y0: number; l: Linha } | null>(null);
  const pegarLinha = (e: React.PointerEvent, id: number, modo: 'mover' | 'p1' | 'p2') => {
    if (!editor || e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId); // no próprio elemento: o duplo clique continua chegando nele
    const q = pontoNaArea(e);
    arrastoLinha.current = { id, modo, x0: q.x, y0: q.y, l: org.linhas![id] };
    setLinhaAtiva(id);
  };
  // Círculo: arrastar o contorno move; marcado, o canto muda o tamanho (elipse) e o X remove; duplo clique muda
  // contorno, cor e preenchimento. Só o contorno pega o clique: dentro dele, os cards e o laço continuam funcionando
  type Circulo = NonNullable<DadosOrganograma['circulos']>[string];
  const [circuloAtivo, setCirculoAtivo] = useState<number | null>(null);
  const [editandoCirculo, setEditandoCirculo] = useState<{ id: number; espessura: number; cor: string; preenchido: boolean } | null>(null);
  const [tirandoCirculo, setTirandoCirculo] = useState<number | null>(null);
  const arrastoCirculo = useRef<{ id: number; modo: 'mover' | 'tamanho'; x0: number; y0: number; c: Circulo } | null>(null);
  const pegarCirculo = (e: React.PointerEvent, id: number, modo: 'mover' | 'tamanho') => {
    if (!editor || e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId); // no próprio elemento: o duplo clique continua chegando nele
    const q = pontoNaArea(e);
    arrastoCirculo.current = { id, modo, x0: q.x, y0: q.y, c: org.circulos![id] };
    setCirculoAtivo(id);
  };
  const circuloNovo = (lugar = { x: 40, y: 40 }) => {
    const id = novoId(org);
    setOrg((o) => ({ ...o, circulos: { ...o.circulos, [id]: { ...lugar, w: 160, h: 160, espessura: 2, cor: '#78716c' } } }));
    setCirculoAtivo(id);
    setAlterado(true);
  };
  const linhaNova = (lugar = { x: 40, y: 40 }, seta = false) => {
    const id = novoId(org);
    const nova = { x1: lugar.x, y1: lugar.y, x2: lugar.x + 200, y2: lugar.y, espessura: 2, cor: '#78716c', ...(seta && { seta }) };
    setOrg((o) => ({ ...o, linhas: { ...o.linhas, [id]: nova } }));
    setLinhaAtiva(id);
    setAlterado(true);
  };
  const textoNovo = (lugar?: { x: number; y: number }) => setEditandoTexto({ id: null, texto: '', tamanho: 16, fonte: 'padrao', cor: '#44403c', lugar });
  const salvarTexto = () => {
    const ed = editandoTexto;
    if (!ed) return;
    const texto = ed.texto.trim().slice(0, 500);
    if (!texto) throw new Error('Escreva o texto.');
    if (!(ed.tamanho >= 8 && ed.tamanho <= 96)) throw new Error('Tamanho da fonte entre 8 e 96.');
    setOrg((o) => {
      const id = ed.id ?? novoId(o);
      const lugar = o.textos?.[id] ?? ed.lugar ?? { x: 20, y: 20 };
      return { ...o, textos: { ...o.textos, [id]: { x: lugar.x, y: lugar.y, texto, tamanho: ed.tamanho, fonte: ed.fonte, cor: ed.cor } } };
    });
    setAlterado(true);
    setEditandoTexto(null);
  };

  const pontoNaArea = (e: React.PointerEvent) => {
    const r = area.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  /** Move os cards do arrasto o mesmo tanto (dx, dy) a partir de onde estavam */
  /** Grupos, textos, linhas e círculos marcados (laço), como estavam no começo do arrasto */
  const compsMarcados = (): Comps => {
    const so = <T,>(r: Record<string, T> = {}) => Object.fromEntries(Object.entries(r).filter(([k]) => selecao.includes(+k)));
    return { areas: so(org.areas), textos: so(org.textos), linhas: so(org.linhas), circulos: so(org.circulos) };
  };
  const mover = (inicio: Record<number, { x: number; y: number }>, dx: number, dy: number, comps?: Comps) => {
    // O encaixe vale para o primeiro card (o arrastado); os outros andam o mesmo tanto e mantêm a distância entre eles
    const r = Object.values(inicio)[0];
    if (r) ((dx = encaixar(r.x + dx) - r.x), (dy = encaixar(r.y + dy) - r.y));
    const X = (v: number) => Math.max(0, v + dx),
      Y = (v: number) => Math.max(0, v + dy);
    const anda = <T,>(r: Record<string, T> | undefined, f: (v: T) => T) => Object.fromEntries(Object.entries(r ?? {}).map(([k, v]) => [k, f(v)]));
    setOrg((o) => ({
      ...o,
      nos: { ...o.nos, ...Object.fromEntries(Object.entries(inicio).map(([k, v]) => [k, { x: X(v.x), y: Y(v.y) }])) },
      ...(comps && {
        areas: { ...o.areas, ...anda(comps.areas, (v) => ({ ...v, x: X(v.x), y: Y(v.y) })) },
        textos: { ...o.textos, ...anda(comps.textos, (v) => ({ ...v, x: X(v.x), y: Y(v.y) })) },
        linhas: { ...o.linhas, ...anda(comps.linhas, (v) => ({ ...v, x1: X(v.x1), y1: Y(v.y1), x2: X(v.x2), y2: Y(v.y2) })) },
        circulos: { ...o.circulos, ...anda(comps.circulos, (v) => ({ ...v, x: X(v.x), y: Y(v.y) })) },
      }),
    }));
    setAlterado(true);
  };

  const soltarCard = (m?: Modulo, ir?: string) => {
    const a = arrasto.current;
    arrasto.current = null;
    if (a && !a.mexeu && m?.url) onAbrir(m, ir).catch((e) => setErro(e.message));
  };
  const novoId = (o: DadosOrganograma) =>
    Math.min(
      0,
      ...[
        ...Object.keys(o.nomes ?? {}),
        ...Object.keys(o.pontos ?? {}),
        ...Object.keys(o.areas ?? {}),
        ...Object.keys(o.textos ?? {}),
        ...Object.keys(o.linhas ?? {}),
        ...Object.keys(o.circulos ?? {}),
      ].map(Number),
    ) - 1;
  /** Caminho da ligação a→b (com os lados, quando foi puxada de um lado do card) */
  const rotaDe = (o: DadosOrganograma, a: number, b: number) => {
    const l = o.ligacoes.find(([x, y]) => x === a && y === b);
    return rota(pos[a], pos[b], ehOpcao(o, b), l?.[2], l?.[3]);
  };
  /** Ponto de junção novo na ligação a→b, no lugar dela mais perto de (x, y) */
  const comPonto = (o: DadosOrganograma, id: number, a: number, b: number, x: number, y: number): DadosOrganograma => ({
    ...o,
    pontos: { ...o.pontos, [id]: { em: [a, b], t: fracaoMaisPerto(rotaDe(o, a, b), x, y) } },
  });
  const apertarLinha = (e: React.PointerEvent, a: number, b: number) => {
    e.stopPropagation();
    area.current!.setPointerCapture(e.pointerId);
    const q = pontoNaArea(e);
    linha.current = { a, b, x0: q.x, y0: q.y };
  };
  // Tela arrastada da paleta: vira card de tela onde foi solta
  /**
   * Lugar do próximo card de tela pendurado num card (estilo do organograma do erp-lite): à direita do pé dele, um
   * embaixo do outro, abaixo das telas que já estão penduradas nele.
   */
  const lugarPendurado = (o: DadosOrganograma, de: number) => {
    const a = pos[de];
    const filhas = o.ligacoes.filter(([x, y]) => x === de && ehOpcao(o, y)).length;
    return { x: a.x + 60, y: a.y + a.h + 2 + filhas * (TH + 2) };
  };
  // Tela arrastada da paleta: vira card de tela onde foi solta; solta em cima de um card, já fica pendurada e ligada nele
  const soltarTela = (e: React.DragEvent) => {
    // Componente (seção Componentes da paleta): card de organização no lugar em que foi solto
    const comp = e.dataTransfer.getData('application/x-bm-componente');
    if (comp === 'circulo') {
      e.preventDefault();
      const r = area.current!.getBoundingClientRect();
      return circuloNovo({ x: encaixar(e.clientX - r.left - 80), y: encaixar(e.clientY - r.top - 80) });
    }
    if (comp === 'linha' || comp === 'seta') {
      e.preventDefault();
      const r = area.current!.getBoundingClientRect();
      return linhaNova({ x: encaixar(e.clientX - r.left - 100), y: encaixar(e.clientY - r.top) }, comp === 'seta');
    }
    if (e.dataTransfer.getData('application/x-bm-componente') === 'texto') {
      e.preventDefault();
      const r = area.current!.getBoundingClientRect();
      return textoNovo({ x: encaixar(e.clientX - r.left), y: encaixar(e.clientY - r.top) });
    }
    if (e.dataTransfer.getData('application/x-bm-componente') === 'grupo') {
      e.preventDefault();
      const r = area.current!.getBoundingClientRect();
      return setEditandoArea({ id: null, nome: '', cor: 'azul', lugar: { x: encaixar(e.clientX - r.left - 20), y: encaixar(e.clientY - r.top - 12) } });
    }
    if (e.dataTransfer.getData('application/x-bm-componente') === 'card') {
      e.preventDefault();
      const r = area.current!.getBoundingClientRect();
      return setNomeando({ id: null, nome: '', lugar: { x: encaixar(e.clientX - r.left - W / 2), y: encaixar(e.clientY - r.top - H / 2) } });
    }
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
  /**
   * Organograma padrão (botão "Criar Padrão"): uma coluna por módulo principal, 6 por fileira, com os módulos filhos e
   * as telas do menu (TELAS_MODULOS) pendurados embaixo e ligados. Substitui o desenho da tela (vale ao gravar).
   */
  const criarPadrao = () => {
    const lista = modulos ?? [];
    const ids = new Set(lista.map((m) => m.id));
    const raiz = (m: (typeof lista)[number]) => {
      for (let p = m, volta = 0; volta < 20; volta++) {
        if (!(p.pai_id > 0) || !ids.has(p.pai_id)) return p.id;
        p = lista.find((x) => x.id === p.pai_id)!;
      }
      return m.id;
    };
    const o: DadosOrganograma = { nos: {}, ligacoes: [], nomes: {}, atalhos: {} };
    let id = -1;
    const fundo = [20, 20, 20, 20, 20, 20]; // onde cada coluna termina: o módulo de baixo começa logo depois do de cima
    lista
      .filter((m) => raiz(m) === m.id)
      .forEach((m, i) => {
        const x = 20 + (i % 6) * (W + 40),
          y = fundo[i % 6];
        o.nos[m.id] = { x, y };
        let n = 0;
        const pendura = (de: number, para: number) => {
          o.nos[para] = { x: x + 60, y: y + H + 2 + n++ * (TH + 2) };
          o.ligacoes.push([de, para]);
        };
        for (const f of lista.filter((c) => c.id !== m.id && raiz(c) === m.id)) pendura(f.pai_id, f.id);
        if (m.url)
          for (const [ir, nome] of TELAS_MODULOS[m.sigla] ?? []) {
            o.nomes![id] = nome;
            o.atalhos![id] = { modulo: m.id, ir };
            pendura(m.id, id--);
          }
        fundo[i % 6] = Math.ceil((y + H + 2 + n * (TH + 2) + 60) / ENCAIXE) * ENCAIXE;
      });
    setOrg(o);
    setSelecao([]);
    setAlterado(true);
    setCriandoPadrao(false);
  };
  const iniciarArrasto = (e: React.PointerEvent<HTMLDivElement>, id: number) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('[data-alca]') || !editor) return; // só o botão esquerdo (o direito abre o menu)
    e.currentTarget.setPointerCapture(e.pointerId);
    const q = pontoNaArea(e);
    const junto = selecao.includes(id) ? selecao.filter((k) => pos[k]?.w) : [id];
    if (!selecao.includes(id)) setSelecao([]);
    // As opções de menu penduradas (ligadas a partir do card, em cascata) vão junto
    for (let i = 0; i < junto.length; i++)
      for (const [de, para] of org.ligacoes) if (de === junto[i] && ehOpcao(org, para) && pos[para]?.w && !junto.includes(para)) junto.push(para);
    arrasto.current = {
      id,
      x0: q.x,
      y0: q.y,
      mexeu: false,
      inicio: Object.fromEntries(junto.map((k) => [k, { x: pos[k].x, y: pos[k].y }])),
      comps: selecao.includes(id) ? compsMarcados() : undefined,
    };
  };

  // Card de organização: o novo entra abaixo de todos; renomear mantém o lugar
  const salvarNome = () => {
    const nome = nomeando?.nome.trim().slice(0, 60);
    if (!nomeando) return;
    // Em branco: o erro aparece no próprio diálogo (que libera os botões de novo)
    if (!nome) throw new Error('Informe o nome do card.');
    setOrg((o) => {
      const id = nomeando.id ?? novoId(o);
      const baixo = Math.max(0, ...Object.values(pos).map((p) => p.y + p.h));
      return {
        ...o,
        nomes: { ...o.nomes, [id]: nome },
        nos: nomeando.id === null ? { ...o.nos, [id]: nomeando.lugar ?? { x: 20, y: encaixar(baixo + 40) } } : o.nos,
      };
    });
    setAlterado(true);
    setNomeando(null);
  };
  /** Tira cards do desenho: os de organização e de tela saem; módulo vai para os ocultos */
  const tirarCards = (ids: number[]) => {
    const sai = new Set(ids);
    const fora = <T,>(r: Record<string, T> = {}) => Object.fromEntries(Object.entries(r).filter(([k]) => !sai.has(+k)));
    setOrg((o) =>
      limpar({
        ...o,
        nos: fora(o.nos),
        nomes: fora(o.nomes),
        atalhos: fora(o.atalhos),
        pontos: fora(o.pontos),
        areas: fora(o.areas),
        textos: fora(o.textos),
        linhas: fora(o.linhas),
        circulos: fora(o.circulos),
        ocultos: [...new Set([...(o.ocultos ?? []), ...ids.filter((id) => id > 0)])],
        ligacoes: o.ligacoes.filter(([a, b]) => !sai.has(a) && !sai.has(b)),
      }),
    );
    setAlterado(true);
    setTirandoCard(null);
    setTirandoVarios(null);
    setSelecao([]);
  };
  const tirarCard = (id: number) => tirarCards([id]);

  const soltarLigacao = (e: React.PointerEvent) => {
    const p = puxando;
    setPuxando(null);
    if (!p) return;
    const desiste = () => p.novo && setOrg(limpar);
    const el = document.elementFromPoint(e.clientX, e.clientY);
    let para = Number(el?.closest<HTMLElement>('[data-modulo]')?.dataset.modulo);
    let o = org;
    // Solta em cima de uma linha: ponto de junção nela, ligado a quem puxou
    const sobreLinha = !para && el?.closest('[data-ligacao]')?.getAttribute('data-ligacao');
    if (sobreLinha) {
      const [a, b] = sobreLinha.split(',').map(Number);
      if (a === p.de || b === p.de || org.pontos?.[p.de]?.em.join() === sobreLinha) return desiste();
      para = novoId(org);
      const q = pontoNaArea(e);
      o = comPonto(org, para, a, b, q.x, q.y);
    }
    // Clique num ponto de junção (sem puxar): remove o ponto e as linhas dele
    if (para && para === p.de && org.pontos?.[para] && !p.novo) return setTirandoCard(para);
    if (!para || para === p.de || o.ligacoes.some(([a, b]) => (a === p.de && b === para) || (a === para && b === p.de))) return desiste();
    // Ligar grava a posição dos dois cards (um módulo que ainda estava na fileira do alto passa a ter lugar fixo); card de
    // tela ligado num card que não é de tela vai para o lugar dele, pendurado embaixo
    const fixa = (id: number) => (pos[id]?.w ? { [id]: { x: pos[id].x, y: pos[id].y } } : {});
    const q = pontoNaArea(e);
    const nova: [number, number, Lado?, Lado?] = !p.lado
      ? [p.de, para]
      : pos[para]?.w
        ? [p.de, para, p.lado, ladoMaisPerto(pos[para], q.x, q.y)]
        : [p.de, para, p.lado];
    setOrg({
      ...o,
      nos: {
        ...o.nos,
        ...fixa(p.de),
        ...(!p.lado && ehOpcao(o, para) && !ehOpcao(o, p.de) && pos[p.de]?.w ? { [para]: lugarPendurado(o, p.de) } : fixa(para)),
      },
      ligacoes: [...o.ligacoes, nova],
    });
    setAlterado(true);
  };

  /** Empresas e usuários do grupo, para marcar quem vê um organograma extra */
  const abrirVariante = async (v: Omit<VarianteOrganograma, 'id'> & { id: number | null }) => {
    try {
      const [empresas, usuarios] = await Promise.all([listar<Empresa>('empresas'), listar<UsuarioLista>('usuarios')]);
      setDoGrupo({
        empresas: empresas.filter((e) => e.grupo_id === grupoId && e.ativo),
        usuarios: usuarios.filter((u) => u.grupo_id === grupoId && u.ativo),
      });
      setEditandoVariante(v);
    } catch (e: any) {
      setErro(e.message);
    }
  };
  const salvarVariante = async () => {
    const v = editandoVariante;
    if (!v || grupoId === undefined) return;
    if (!v.nome.trim()) throw new Error('Informe o nome do organograma.');
    if (v.id === null) {
      // Novo: começa com o desenho que está na tela
      const r = await criarVarianteOrganograma(grupoId, { nome: v.nome, empresas: v.empresas, usuarios: v.usuarios, dados: { ...org, nos: posGravar() } });
      setEditandoVariante(null);
      setToast('Organograma criado.');
      return carregar(grupoId, r.id);
    }
    await salvarVarianteOrganograma(grupoId, { ...v, id: v.id });
    setVariantes((l) => l.map((x) => (x.id === v.id ? { ...v, id: v.id! } : x)));
    setEditandoVariante(null);
  };
  const trocarVariante = (v: number) => {
    if (alterado) return setErro('Grave ou descarte as alterações antes de trocar de organograma.');
    if (v < 0) return abrirVariante({ id: null, nome: '', empresas: [], usuarios: [] });
    carregar(grupoId, v);
  };
  const posGravar = () =>
    Object.fromEntries(
      Object.entries(pos)
        .filter(([, v]) => v.w)
        .map(([k, v]) => [k, { x: v.x, y: v.y }]),
    );
  const gravar = async () => {
    if (grupoId === undefined) return;
    setGravando(true);
    try {
      // Grava a posição de todos os módulos que aparecem (inclusive os que ficaram na fileira do alto)
      const nos = Object.fromEntries(
        Object.entries(pos)
          .filter(([, v]) => v.w)
          .map(([k, v]) => [k, { x: v.x, y: v.y }]),
      );
      await gravarOrganograma(
        grupoId,
        {
          nos,
          ligacoes: org.ligacoes,
          nomes: org.nomes ?? {},
          atalhos: org.atalhos ?? {},
          pontos: org.pontos ?? {},
          areas: org.areas ?? {},
          textos: org.textos ?? {},
          linhas: org.linhas ?? {},
          circulos: org.circulos ?? {},
          ocultos: org.ocultos ?? [],
        },
        varianteId,
      );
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
  // Bolinhas de ligação (pontos de contato): a do pé faz o caminho padrão do organograma; as de cima e dos lados saem
  // por aquele lado e chegam pelo lado do outro card mais perto de onde soltou
  const LUGAR_ALCA: [Lado | undefined, string][] = [
    [undefined, 'left-1/2 -bottom-[7px] -translate-x-1/2'],
    ['t', 'left-1/2 -top-[7px] -translate-x-1/2'],
    ['l', 'top-1/2 -left-[7px] -translate-y-1/2'],
    ['r', 'top-1/2 -right-[7px] -translate-y-1/2'],
  ];
  const alca = (de: number) =>
    editor &&
    LUGAR_ALCA.map(([lado, lugar]) => (
      <span
        key={lado ?? 'b'}
        data-alca
        title="Ligar"
        data-dica-desc="Puxe até outro card (ou uma linha) para ligar"
        onPointerDown={(e) => {
          e.stopPropagation();
          area.current!.setPointerCapture(e.pointerId);
          setPuxando({ de, lado, ...pontoNaArea(e) });
        }}
        className={`absolute ${lugar} w-3.5 h-3.5 rounded-full bg-blue-500 border-2 border-white dark:border-stone-900 cursor-crosshair opacity-0 group-hover:opacity-100 transition-opacity`}
      />
    ));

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

  const visiveis = todos ?? [];
  const existe = (id: number) => (id < 0 ? !!org.nomes?.[id] || !!(org.pontos?.[id] && pos[id]) : !oculto.has(id) && visiveis.some((m) => m.id === id));

  // Como na tela de Módulos: a logo da empresa/grupo; sem ela, o BMsoft só no nível user (sem o menu lateral, que tem a marca)
  const marcaTopo = logo ? (
    <img src={logo} alt="Logo da empresa" style={{ width: ESPACO_LOGO.largura, height: ESPACO_LOGO.altura }} />
  ) : (
    onSair && logo === null && <img src="/bmsoft_logo.png" alt="BMsoft" className="h-7 w-auto" />
  );

  return (
    <Tela
      // Quem monta: a logo à esquerda no lugar do título (a barra da direita é cheia); sem logo, o título
      titulo={editor && marcaTopo ? <span className="flex">{marcaTopo}</span> : 'Organograma'}
      // Logo no meio do header, como na tela de Módulos
      centro={!editor && marcaTopo}
      subtitulo={editor ? undefined : 'Clique num módulo para abrir.'}
      acoes={
        <>
          {podeMontar && (
            <button
              type="button"
              onClick={() => {
                setSelecao([]);
                setComoUsuario((v) => !v);
              }}
              title={comoUsuario ? 'Voltar ao desenho' : 'Ver como usuário'}
              data-dica-desc={comoUsuario ? 'Volta a montar o organograma' : 'Mostra o desenho como o usuário comum vê (sem edição; o que não foi gravado também aparece)'}
              className={`${BOTAO_SECUNDARIO} ${comoUsuario ? 'text-blue-600 border-blue-300' : ''}`}
            >
              {comoUsuario ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          )}
          {editor && (
            <>
              {escolheGrupo && (
                <select
                  value={grupoId ?? ''}
                  onChange={(e) => (alterado ? setErro('Grave ou descarte as alterações antes de trocar de grupo.') : carregar(Number(e.target.value), 0))}
                  title="Grupo"
                  data-dica-desc="O organograma é de cada grupo"
                  className={`${INPUT_CLASS} w-max min-w-56 shrink-0 whitespace-nowrap`}
                >
                  {grupoId !== undefined && !grupos.some((g) => g.id === grupoId) && <option value={grupoId}>Grupo {grupoId}</option>}
                  {grupos.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.nome}
                    </option>
                  ))}
                </select>
              )}
              <select
                value={varianteId}
                onChange={(e) => trocarVariante(Number(e.target.value))}
                title="Organograma"
                data-dica-desc="Padrão do grupo ou um organograma só para algumas empresas e usuários"
                className={`${INPUT_CLASS} w-max min-w-52 shrink-0 whitespace-nowrap`}
              >
                <option value={0}>Padrão do grupo</option>
                {variantes.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.nome}
                  </option>
                ))}
                <option value={-1}>+ Novo organograma…</option>
              </select>
              {varianteId > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const v = variantes.find((x) => x.id === varianteId);
                      if (v) abrirVariante({ ...v });
                    }}
                    title="Quem vê"
                    data-dica-desc="Nome, empresas e usuários que veem este organograma"
                    className={`${BOTAO_SECUNDARIO} whitespace-nowrap`}
                  >
                    <Users className="w-4 h-4" /> Quem vê
                  </button>
                  <button
                    type="button"
                    onClick={() => setTirandoVariante(true)}
                    title="Excluir organograma"
                    data-dica-desc="Quem usa este organograma passa a ver o padrão (da empresa ou do grupo)"
                    className={`${BOTAO_SECUNDARIO} text-rose-600`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={gravando || !modulos?.length}
                onClick={() => setCriandoPadrao(true)}
                title="Criar Padrão"
                data-dica-desc="Monta o organograma com todos os módulos e as telas do menu de cada um"
                className={`${BOTAO_SECUNDARIO} whitespace-nowrap`}
              >
                <LayoutTemplate className="w-4 h-4" /> Criar Padrão
              </button>
              <button
                type="button"
                disabled={!alterado || gravando}
                onClick={() => carregar(grupoId, varianteId)}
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
          <div className="relative flex-1 flex min-w-0">
          {/* Marca d'água como na tela de Módulos: parada no canto inferior direito (não rola com o desenho; afastada das barras de rolagem), por cima de tudo (não pega o clique) */}
          <span aria-hidden className="absolute z-10 right-8 bottom-6 font-['Jost'] font-light tracking-tight text-[56px] leading-none text-stone-900/[0.1] dark:text-white/[0.1] select-none pointer-events-none">
            BMsoft
          </span>
          <div className="relative flex-1 overflow-auto">
            <div
              ref={area}
              onDragOver={(e) =>
                editor && ['application/x-bm-tela', 'application/x-bm-componente'].some((t) => e.dataTransfer.types.includes(t)) && e.preventDefault()
              }
              onDrop={soltarTela}
              onContextMenu={(e) => {
                const el = (e.target as Element).closest<HTMLElement | SVGElement>('[data-modulo],[data-comp]');
                const id = Number(el?.dataset.modulo ?? el?.dataset.comp);
                if (!editor || !id) return;
                e.preventDefault();
                setMenuCard({ id, x: e.clientX, y: e.clientY });
              }}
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
                const l = linha.current;
                if (l) {
                  if (Math.hypot(p.x - l.x0, p.y - l.y0) < 4) return;
                  linha.current = null;
                  const id = novoId(org);
                  setOrg((o) => comPonto(o, id, l.a, l.b, l.x0, l.y0));
                  return setPuxando({ de: id, ...p, novo: true });
                }
                if (laco) return setLaco({ ...laco, ...p });
                const ci = arrastoCirculo.current;
                if (ci) {
                  const dx = p.x - ci.x0,
                    dy = p.y - ci.y0;
                  const nova =
                    ci.modo === 'mover'
                      ? { x: encaixar(ci.c.x + dx), y: encaixar(ci.c.y + dy) }
                      : (() => {
                          // Sempre círculo perfeito: o tamanho segue a média do quanto andou na horizontal e na vertical
                          const d = Math.max(20, encaixar(ci.c.w + (dx + dy) / 2));
                          return { w: d, h: d };
                        })();
                  setOrg((o) => ({ ...o, circulos: { ...o.circulos, [ci.id]: { ...o.circulos![ci.id], ...nova } } }));
                  return setAlterado(true);
                }
                const ln = arrastoLinha.current;
                if (ln) {
                  const dx = p.x - ln.x0,
                    dy = p.y - ln.y0;
                  const { l } = ln;
                  const nova =
                    ln.modo === 'mover'
                      ? { x1: encaixar(l.x1 + dx), y1: encaixar(l.y1 + dy), x2: encaixar(l.x2 + dx), y2: encaixar(l.y2 + dy) }
                      : ln.modo === 'p1'
                        ? { x1: encaixar(l.x1 + dx), y1: encaixar(l.y1 + dy) }
                        : { x2: encaixar(l.x2 + dx), y2: encaixar(l.y2 + dy) };
                  setOrg((o) => ({ ...o, linhas: { ...o.linhas, [ln.id]: { ...o.linhas![ln.id], ...nova } } }));
                  return setAlterado(true);
                }
                const t = arrastoTexto.current;
                if (t) {
                  const lugar = { x: encaixar(t.x + p.x - t.x0), y: encaixar(t.y + p.y - t.y0) };
                  setOrg((o) => ({ ...o, textos: { ...o.textos, [t.id]: { ...o.textos![t.id], ...lugar } } }));
                  return setAlterado(true);
                }
                const g = arrastoArea.current;
                if (g) {
                  const dx = p.x - g.x0,
                    dy = p.y - g.y0;
                  const c =
                    g.modo === 'mover'
                      ? { ...g.caixa, x: encaixar(g.caixa.x + dx), y: encaixar(g.caixa.y + dy) }
                      : { ...g.caixa, w: Math.max(120, encaixar(g.caixa.w + dx)), h: Math.max(60, encaixar(g.caixa.h + dy)) };
                  setOrg((o) => ({ ...o, areas: { ...o.areas, [g.id]: { ...o.areas![g.id], ...c } } }));
                  if (g.modo === 'mover') mover(g.cards, dx, dy);
                  return setAlterado(true);
                }
                const a = arrasto.current;
                if (!a) return;
                if (!a.mexeu && Math.hypot(p.x - a.x0, p.y - a.y0) < 4) return;
                a.mexeu = true;
                mover(a.inicio, p.x - a.x0, p.y - a.y0, a.comps);
              }}
              // Laço: começa no espaço vazio (não num card, bolinha ou linha)
              onPointerDown={(e) => {
                const alvo = e.target as Element;
                if (!editor || e.button !== 0 || (alvo !== e.currentTarget && alvo.tagName.toLowerCase() !== 'svg')) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                const p = pontoNaArea(e);
                setLinhaAtiva(null);
                setCirculoAtivo(null);
                setLaco({ x0: p.x, y0: p.y, ...p });
              }}
              onPointerUp={(e) => {
                arrastoArea.current = null;
                arrastoTexto.current = null;
                arrastoLinha.current = null;
                arrastoCirculo.current = null;
                const l = linha.current;
                linha.current = null;
                if (l) setRemovendo([l.a, l.b]);
                else if (puxando) soltarLigacao(e);
                else if (laco) {
                  // Marca os cards que o retângulo toca; clique sem arrastar desmarca tudo
                  const [x1, x2] = [Math.min(laco.x0, laco.x), Math.max(laco.x0, laco.x)];
                  const [y1, y2] = [Math.min(laco.y0, laco.y), Math.max(laco.y0, laco.y)];
                  const pequeno = x2 - x1 < 4 && y2 - y1 < 4;
                  const toca = (c: { x: number; y: number; w: number; h: number }) => c.x < x2 && c.x + c.w > x1 && c.y < y2 && c.y + c.h > y1;
                  setSelecao(
                    pequeno
                      ? []
                      : [
                          ...Object.entries(pos).filter(([, c]) => c.w && toca(c)),
                          // Grupo só quando o laço pega ele inteiro (senão marcaria o grupo ao laçar os cards de dentro)
                          ...Object.entries(org.areas ?? {}).filter(([, g]) => g.x >= x1 && g.x + g.w <= x2 && g.y >= y1 && g.y + g.h <= y2),
                          ...Object.entries(org.circulos ?? {}).filter(([, c]) => toca(c)),
                          ...Object.entries(org.linhas ?? {}).filter(([, l]) =>
                            toca({ x: Math.min(l.x1, l.x2), y: Math.min(l.y1, l.y2), w: Math.abs(l.x2 - l.x1) || 1, h: Math.abs(l.y2 - l.y1) || 1 }),
                          ),
                          ...Object.keys(org.textos ?? {})
                            .map((k) => [k, document.querySelector<HTMLElement>(`[data-comp="${k}"]`)] as const)
                            .filter(([, el]) => el && toca({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight })),
                        ].map(([k]) => +k),
                  );
                  setLaco(null);
                }
              }}
            >
              {/* Grupos (por baixo de tudo): o miolo deixa passar o clique (laço e cards); a faixa do nome arrasta o grupo com os
                  cards de dentro, o canto muda o tamanho, duplo clique na faixa edita, X remove */}
              {Object.entries(org.areas ?? {}).map(([k, g]) => {
                const [fundo, texto] = CORES_AREA[g.cor] ?? CORES_AREA.cinza;
                return (
                  <div
                    key={k}
                    className={`group absolute rounded-xl border pointer-events-none ${fundo} ${marca(+k)}`}
                    style={{ left: g.x, top: g.y, width: g.w, height: g.h }}
                  >
                    <div
                      onPointerDown={(e) => pegarArea(e, +k, 'mover')}
                      data-comp={k}
                      onDoubleClick={() => editor && setEditandoArea({ id: +k, nome: g.nome, cor: g.cor })}
                      title={g.nome || 'Grupo'}
                      data-dica-desc={editor ? 'Arraste para mover o grupo com os cards de dentro; duplo clique muda o nome e a cor' : undefined}
                      className={`pointer-events-auto absolute left-0 top-0 right-6 h-7 px-3 flex items-center text-[11px] font-bold uppercase tracking-wider truncate ${texto} ${editor ? 'cursor-grab active:cursor-grabbing' : ''}`}
                      style={{ touchAction: 'none' }}
                    >
                      {g.nome}
                    </div>
                    {editor && (
                      <>
                        <button
                          type="button"
                          onClick={() => setTirandoArea(+k)}
                          title="Remover grupo"
                          className="pointer-events-auto absolute top-1 right-1 w-5 h-5 rounded-full text-stone-400 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                        <span
                          onPointerDown={(e) => pegarArea(e, +k, 'tamanho')}
                          title="Mudar o tamanho"
                          className="pointer-events-auto absolute -right-1 -bottom-1 w-3.5 h-3.5 rounded-sm bg-white dark:bg-stone-900 border border-stone-400 cursor-nwse-resize opacity-60 hover:opacity-100"
                          style={{ touchAction: 'none' }}
                        />
                      </>
                    )}
                  </div>
                );
              })}

              {/* Círculos: só o contorno (faixa larga e invisível) pega o clique; marcado, mostra o canto e o X */}
              <svg className="absolute inset-0 pointer-events-none" width={largura} height={altura}>
                {Object.entries(org.circulos ?? {}).map(([k, c]) => {
                  const [cx, cy, rx, ry] = [c.x + c.w / 2, c.y + c.h / 2, c.w / 2, c.h / 2];
                  return (
                    <g key={k}>
                      {(circuloAtivo === +k || selecao.includes(+k)) && (
                        <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="#3b82f6" strokeOpacity={0.35} strokeWidth={c.espessura + 6} />
                      )}
                      <ellipse
                        cx={cx}
                        cy={cy}
                        rx={rx}
                        ry={ry}
                        fill={c.preenchido ? c.cor : 'none'}
                        fillOpacity={0.12}
                        stroke={c.cor}
                        strokeWidth={c.espessura}
                      />
                      {editor && (
                        <ellipse
                          cx={cx}
                          cy={cy}
                          rx={rx}
                          ry={ry}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={Math.max(12, c.espessura + 8)}
                          className="cursor-grab active:cursor-grabbing"
                          style={{ pointerEvents: 'stroke', touchAction: 'none' }}
                          onPointerDown={(e) => pegarCirculo(e, +k, 'mover')}
                          data-comp={k}
                          onDoubleClick={() => setEditandoCirculo({ id: +k, espessura: c.espessura, cor: c.cor, preenchido: !!c.preenchido })}
                        >
                          <title>Círculo: arraste o contorno para mover; duplo clique muda o contorno, a cor e o preenchimento</title>
                        </ellipse>
                      )}
                    </g>
                  );
                })}
              </svg>
              {editor &&
                circuloAtivo !== null &&
                org.circulos?.[circuloAtivo] &&
                (() => {
                  const c = org.circulos[circuloAtivo];
                  return (
                    <>
                      <span
                        onPointerDown={(e) => pegarCirculo(e, circuloAtivo, 'tamanho')}
                        title="Mudar o tamanho"
                        className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-sm bg-white dark:bg-stone-900 border-2 border-blue-500 cursor-nwse-resize z-10"
                        style={{ left: c.x + c.w, top: c.y + c.h, touchAction: 'none' }}
                      />
                      <button
                        type="button"
                        onClick={() => setTirandoCirculo(circuloAtivo)}
                        title="Remover círculo"
                        className="absolute w-4 h-4 -ml-2 -mt-2 rounded-full bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 text-stone-400 hover:text-rose-600 flex items-center justify-center cursor-pointer z-10"
                        style={{ left: c.x + c.w, top: c.y }}
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </>
                  );
                })()}

              {/* Linhas soltas: a faixa larga e invisível pega o clique; marcada, mostra as pontas e o X */}
              <svg className="absolute inset-0 pointer-events-none" width={largura} height={altura}>
                {Object.entries(org.linhas ?? {}).map(([k, l]) => {
                  const s = 8 + l.espessura * 3; // comprimento da ponta da seta
                  const len = Math.hypot(l.x2 - l.x1, l.y2 - l.y1) || 1;
                  const [ux, uy] = [(l.x2 - l.x1) / len, (l.y2 - l.y1) / len];
                  const [bx, by] = [l.x2 - ux * s, l.y2 - uy * s];
                  return (
                    <g key={k}>
                      {(linhaAtiva === +k || selecao.includes(+k)) && (
                        <line
                          x1={l.x1}
                          y1={l.y1}
                          x2={l.x2}
                          y2={l.y2}
                          stroke="#3b82f6"
                          strokeOpacity={0.35}
                          strokeWidth={l.espessura + 6}
                          strokeLinecap="round"
                        />
                      )}
                      <line
                        x1={l.x1}
                        y1={l.y1}
                        x2={l.seta ? l.x2 - ux * s * 0.8 : l.x2}
                        y2={l.seta ? l.y2 - uy * s * 0.8 : l.y2}
                        stroke={l.cor}
                        strokeWidth={l.espessura}
                        strokeLinecap="round"
                      />
                      {l.seta && (
                        <polygon points={`${l.x2},${l.y2} ${bx - (uy * s) / 2},${by + (ux * s) / 2} ${bx + (uy * s) / 2},${by - (ux * s) / 2}`} fill={l.cor} />
                      )}
                      {editor && (
                        <line
                          x1={l.x1}
                          y1={l.y1}
                          x2={l.x2}
                          y2={l.y2}
                          stroke="transparent"
                          strokeWidth={Math.max(12, l.espessura + 8)}
                          className="cursor-grab active:cursor-grabbing"
                          style={{ pointerEvents: 'stroke', touchAction: 'none' }}
                          onPointerDown={(e) => pegarLinha(e, +k, 'mover')}
                          data-comp={k}
                          onDoubleClick={() => setEditandoLinha({ id: +k, espessura: l.espessura, cor: l.cor })}
                        >
                          <title>{l.seta ? 'Seta' : 'Linha'}: arraste para mover; duplo clique muda a espessura e a cor</title>
                        </line>
                      )}
                    </g>
                  );
                })}
              </svg>
              {editor &&
                linhaAtiva !== null &&
                org.linhas?.[linhaAtiva] &&
                (() => {
                  const l = org.linhas[linhaAtiva];
                  const ponta = (modo: 'p1' | 'p2', x: number, y: number) => (
                    <span
                      key={modo}
                      onPointerDown={(e) => pegarLinha(e, linhaAtiva, modo)}
                      title="Arraste a ponta"
                      className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full bg-white dark:bg-stone-900 border-2 border-blue-500 cursor-crosshair z-10"
                      style={{ left: x, top: y, touchAction: 'none' }}
                    />
                  );
                  return (
                    <>
                      {ponta('p1', l.x1, l.y1)}
                      {ponta('p2', l.x2, l.y2)}
                      <button
                        type="button"
                        onClick={() => setTirandoLinha(linhaAtiva)}
                        title="Remover linha"
                        className="absolute w-4 h-4 -ml-2 rounded-full bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 text-stone-400 hover:text-rose-600 flex items-center justify-center cursor-pointer z-10"
                        style={{ left: (l.x1 + l.x2) / 2, top: (l.y1 + l.y2) / 2 - l.espessura / 2 - 22 }}
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </>
                  );
                })()}

              {/* Textos soltos: arraste para mover; duplo clique edita; X remove */}
              {Object.entries(org.textos ?? {}).map(([k, t]) => (
                <div
                  key={k}
                  data-comp={k}
                  onPointerDown={(e) => {
                    if (!editor || e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId); // no próprio texto: o duplo clique continua chegando nele
                    const q = pontoNaArea(e);
                    arrastoTexto.current = { id: +k, x0: q.x, y0: q.y, x: t.x, y: t.y };
                  }}
                  onDoubleClick={() => editor && setEditandoTexto({ id: +k, texto: t.texto, tamanho: t.tamanho, fonte: t.fonte, cor: t.cor })}
                  title={editor ? 'Texto' : undefined}
                  data-dica-desc={editor ? 'Arraste para mover; duplo clique edita o texto, o tamanho, a fonte e a cor' : undefined}
                  className={`group absolute whitespace-pre leading-tight ${marca(+k)} ${editor ? 'cursor-grab active:cursor-grabbing hover:outline hover:outline-1 hover:outline-dashed hover:outline-stone-300 rounded-sm' : ''}`}
                  style={{ left: t.x, top: t.y, fontSize: t.tamanho, fontFamily: FONTES_TEXTO[t.fonte]?.[1], color: t.cor, touchAction: 'none' }}
                >
                  {t.texto}
                  {editor && (
                    <button
                      type="button"
                      onClick={() => setTirandoTexto(+k)}
                      title="Remover texto"
                      className="absolute -top-2 -right-4 w-4 h-4 rounded-full bg-white dark:bg-stone-900 border border-stone-300 dark:border-stone-700 text-stone-400 hover:text-rose-600 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              ))}

              {/* Ligações (por baixo dos cards); a faixa larga e invisível é para clicar e remover, ou puxar dela outra ligação */}
              <svg className="absolute inset-0 pointer-events-none" width={largura} height={altura}>
                {org.ligacoes
                  .filter(([a, b]) => existe(a) && existe(b))
                  .map(([a, b]) => {
                    const d = tracado(rotaDe(org, a, b));
                    // Ligação de um card não liberado para o usuário: clarinha como ele
                    const apagada = desativado(a) || desativado(b);
                    return (
                      <g key={`${a}-${b}`}>
                        <path
                          d={d}
                          fill="none"
                          strokeWidth={1}
                          shapeRendering="crispEdges"
                          className={`stroke-stone-400 dark:stroke-stone-500 ${apagada ? 'opacity-25' : ''}`}
                        />
                        {editor && (
                          <path
                            d={d}
                            fill="none"
                            stroke="transparent"
                            strokeWidth={12}
                            data-ligacao={`${a},${b}`}
                            className="pointer-events-auto cursor-pointer hover:stroke-blue-500/20"
                            onPointerDown={(e) => apertarLinha(e, a, b)}
                          >
                            <title>Clique para remover a ligação; puxe até um card para ligar esta linha a ele</title>
                          </path>
                        )}
                      </g>
                    );
                  })}
                {puxando && (
                  <line
                    x1={puxando.lado ? naBorda(pos[puxando.de], puxando.lado)[0] : pos[puxando.de].x + pos[puxando.de].w / 2}
                    y1={puxando.lado ? naBorda(pos[puxando.de], puxando.lado)[1] : pos[puxando.de].y + pos[puxando.de].h}
                    x2={puxando.x}
                    y2={puxando.y}
                    strokeWidth={1}
                    strokeDasharray="5 4"
                    className="stroke-blue-500"
                  />
                )}
              </svg>

              {laco && (
                <div
                  className="absolute z-10 pointer-events-none border border-blue-500 bg-blue-500/10 rounded-sm"
                  style={{
                    left: Math.min(laco.x0, laco.x),
                    top: Math.min(laco.y0, laco.y),
                    width: Math.abs(laco.x - laco.x0),
                    height: Math.abs(laco.y - laco.y0),
                  }}
                />
              )}

              {/* Pontos de junção: puxe deles mais uma ligação; clique remove o ponto e as linhas dele */}
              {Object.keys(org.pontos ?? {}).map((k) => {
                const p = pos[+k];
                if (!p) return null;
                return (
                  <div
                    key={k}
                    data-modulo={k}
                    onPointerDown={(e) => {
                      if (!editor) return;
                      e.stopPropagation();
                      area.current!.setPointerCapture(e.pointerId);
                      setPuxando({ de: +k, ...pontoNaArea(e) });
                    }}
                    title={editor ? 'Ponto de ligação' : undefined}
                    data-dica-desc={editor ? 'Puxe até um card para ligar mais uma linha daqui; clique para remover o ponto e as linhas dele' : undefined}
                    className={`absolute w-2 h-2 -ml-1 -mt-1 rounded-full bg-stone-400 dark:bg-stone-500 ${editor ? 'cursor-crosshair hover:bg-blue-500 hover:scale-150 transition-transform' : ''}`}
                    style={{ left: p.x, top: p.y, touchAction: 'none' }}
                  />
                );
              })}

              {visiveis.map((m) => {
                const { Icone, fundo, texto } = visualApp(m.sigla);
                const p = pos[m.id];
                if (!p) return null;
                if (m.pai_id > 0)
                  return (
                    <div
                      key={m.id}
                      data-modulo={m.id}
                      onPointerDown={(e) => iniciarArrasto(e, m.id)}
                      onPointerUp={() => editor && soltarCard(m)}
                      onClick={() => !editor && m.url && onAbrir(m).catch((err) => setErro(err.message))}
                      title={m.descricao}
                      data-dica-desc={
                        bloq.has(m.id)
                          ? 'Não liberado para você'
                          : m.url
                            ? editor
                              ? 'Clique para abrir; arraste para mudar de lugar'
                              : 'Clique para abrir'
                            : 'Agrupador (sem endereço)'
                      }
                      className={`group absolute ${marca(m.id)} ${bloq.has(m.id) ? DESATIVADO : ''} bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-md px-1.5 flex items-center gap-1.5 hover:border-blue-400 dark:hover:border-blue-500 transition-colors ${editor ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
                      style={{ left: p.x, top: p.y, width: p.w, height: p.h, touchAction: 'none' }}
                    >
                      <Icone className={`w-4 h-4 shrink-0 ${texto}`} />
                      <div className="min-w-0 text-[11px] leading-tight font-medium text-stone-800 dark:text-stone-100 truncate">{m.descricao}</div>
                      {alca(m.id)}
                    </div>
                  );
                return (
                  <div
                    key={m.id}
                    data-modulo={m.id}
                    onPointerDown={(e) => iniciarArrasto(e, m.id)}
                    onPointerUp={() => editor && soltarCard(m)}
                    onClick={() => !editor && m.url && onAbrir(m).catch((err) => setErro(err.message))}
                    title={m.descricao}
                    data-dica-desc={
                      bloq.has(m.id)
                        ? 'Não liberado para você'
                        : m.url
                          ? editor
                            ? 'Clique para abrir; arraste para mudar de lugar'
                            : 'Clique para abrir'
                          : 'Agrupador (sem endereço)'
                    }
                    className={`group absolute ${marca(m.id)} ${bloq.has(m.id) ? DESATIVADO : ''} bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-xl px-3 flex items-center gap-2.5 shadow-sm hover:border-blue-300 dark:hover:border-blue-800 transition-colors ${editor ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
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
                // Tela de módulo que não veio (inativo, ativo = 0): some junto com ele
                if (at && !mod) return null;
                if (mod && at) {
                  const { Icone, texto } = visualApp(mod.sigla);
                  const IconeTela = TELAS_MODULOS[mod.sigla]?.find((t) => t[0] === at.ir)?.[2] ?? Icone;
                  return (
                    <div
                      key={k}
                      data-modulo={cid}
                      onPointerDown={(e) => iniciarArrasto(e, cid)}
                      onPointerUp={() => editor && !desativado(cid) && soltarCard(mod, at.ir)}
                      onClick={() => !editor && !desativado(cid) && onAbrir(mod, at.ir).catch((err) => setErro(err.message))}
                      onDoubleClick={() => editor && setNomeando({ id: cid, nome })}
                      title={nome}
                      data-dica-desc={
                        desativado(cid)
                          ? `${mod.descricao}: não liberado para você`
                          : `${mod.descricao} › ${at.ir}: clique para abrir${editor ? '; duplo clique renomeia; arraste para mudar de lugar' : ''}`
                      }
                      className={`group absolute ${marca(cid)} ${desativado(cid) ? DESATIVADO : ''} bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-md px-1.5 flex items-center gap-1.5 hover:border-blue-400 dark:hover:border-blue-500 transition-colors ${editor ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}`}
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
                    className={`group absolute ${marca(cid)} bg-stone-50 dark:bg-stone-800/60 border border-dashed border-stone-300 dark:border-stone-700 rounded-xl px-3 flex items-center gap-2.5 ${editor ? 'cursor-grab active:cursor-grabbing' : ''}`}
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
          </div>

          {/* Paleta: as telas do menu de cada módulo, para arrastar até o desenho */}
          {editor && (
            <aside className="w-60 shrink-0 border-l border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 overflow-y-auto">
              <div className="px-3 pt-3 pb-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">Módulos</div>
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
              {visiveis.some((m) => oculto.has(m.id)) && (
                <>
                  <div className="px-3 pt-3 pb-2 mt-2 border-t border-stone-100 dark:border-stone-800">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">Fora do desenho</div>
                    <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">Clique para o módulo voltar ao desenho.</div>
                  </div>
                  {visiveis
                    .filter((m) => oculto.has(m.id))
                    .map((m) => {
                      const { Icone, texto } = visualApp(m.sigla);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => (setOrg((o) => ({ ...o, ocultos: (o.ocultos ?? []).filter((x) => x !== m.id) })), setAlterado(true))}
                          title={m.descricao}
                          data-dica-desc="Volta ao desenho (na fileira do alto, ou pendurado no pai)"
                          className="mx-2 my-1 w-[calc(100%-1rem)] px-2 py-1.5 flex items-center gap-1.5 rounded-lg border border-dashed border-stone-300 dark:border-stone-700 text-xs text-stone-500 dark:text-stone-400 hover:border-blue-300 dark:hover:border-blue-800 cursor-pointer"
                        >
                          <Icone className={`w-3.5 h-3.5 shrink-0 ${texto}`} />
                          <span className="truncate">{m.descricao}</span>
                        </button>
                      );
                    })}
                </>
              )}
              <div className="px-3 pt-3 pb-2 mt-2 border-t border-stone-100 dark:border-stone-800">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">Componentes</div>
                <div className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">Arraste até o desenho (ou clique).</div>
              </div>
              {(
                [
                  // Componentes para montar o desenho; um novo entra nesta lista
                  ['card', 'Novo card', 'Card só para organizar o desenho, com nome (não abre nada)', Tag],
                  ['grupo', 'Grupo', 'Retângulo com nome e cor para juntar cards (departamentos, por exemplo): redimensione pelo canto', SquareDashed],
                  ['texto', 'Texto', 'Texto solto no desenho, com tamanho da fonte, fonte e cor', Type],
                  ['linha', 'Linha', 'Linha solta no desenho, com espessura e cor: arraste as pontas para mudar o traçado', Minus],
                  ['circulo', 'Círculo', 'Círculo com contorno, cor e preenchimento: redimensione pelo canto (sempre redondo)', Circle],
                  ['seta', 'Seta', 'Seta no desenho, com espessura e cor: arraste as pontas para mudar o traçado (a ponta fica na direita)', MoveRight],
                ] as const
              ).map(([tipo, rotulo, desc, IconeComp]) => (
                <div
                  key={tipo}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-bm-componente', tipo);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onClick={() =>
                    tipo === 'grupo'
                      ? setEditandoArea({ id: null, nome: '', cor: 'azul' })
                      : tipo === 'texto'
                        ? textoNovo()
                        : tipo === 'circulo'
                          ? circuloNovo()
                          : tipo === 'linha' || tipo === 'seta'
                            ? linhaNova(undefined, tipo === 'seta')
                            : setNomeando({ id: null, nome: '' })
                  }
                  title={rotulo}
                  data-dica-desc={desc}
                  className="mx-2 my-1 px-2 py-1.5 flex items-center gap-1.5 rounded-lg border border-dashed border-stone-300 dark:border-stone-700 bg-stone-50 dark:bg-stone-800/60 text-xs text-stone-700 dark:text-stone-200 cursor-grab active:cursor-grabbing hover:border-blue-300 dark:hover:border-blue-800"
                >
                  <IconeComp className="w-3.5 h-3.5 shrink-0 text-stone-500 dark:text-stone-400" />
                  <span className="truncate">{rotulo}</span>
                </div>
              ))}
            </aside>
          )}
        </div>
      )}
      {removendo && (
        <ConfirmDialog
          titulo="Remover ligação"
          mensagem="A linha sai do organograma, com as que foram puxadas dela (vale ao gravar)."
          confirmar="Remover"
          tom="perigo"
          onCancelar={() => setRemovendo(null)}
          onConfirmar={() => {
            const [a, b] = removendo;
            setOrg((o) => limpar({ ...o, ligacoes: o.ligacoes.filter(([x, y]) => !(x === a && y === b)) }));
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
            onKeyDown={(e) => e.key === 'Enter' && nomeando.nome.trim() && salvarNome()}
            placeholder="Nome do card"
            data-obrigatorio
            className={`${INPUT_CLASS} w-full`}
          />
        </ConfirmDialog>
      )}
      {editandoArea && (
        <ConfirmDialog
          titulo={editandoArea.id === null ? 'Novo grupo' : 'Grupo'}
          mensagem="Retângulo para juntar cards (um departamento, por exemplo). Redimensione pelo canto de baixo."
          confirmar="Salvar"
          tom="normal"
          onCancelar={() => setEditandoArea(null)}
          onConfirmar={salvarArea}
        >
          <input
            autoFocus
            maxLength={60}
            value={editandoArea.nome}
            onChange={(e) => setEditandoArea({ ...editandoArea, nome: e.target.value })}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => e.key === 'Enter' && salvarArea()}
            placeholder="Nome do grupo (opcional)"
            className={`${INPUT_CLASS} w-full`}
          />
          <div className="mt-3 flex items-center gap-2">
            {(Object.keys(CORES_AREA) as CorArea[]).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setEditandoArea({ ...editandoArea, cor: c })}
                title={c[0].toUpperCase() + c.slice(1)}
                className={`w-6 h-6 rounded-full ${CORES_AREA[c][2]} cursor-pointer ${editandoArea.cor === c ? 'ring-2 ring-offset-2 ring-blue-500 dark:ring-offset-stone-900' : 'opacity-70 hover:opacity-100'}`}
              />
            ))}
          </div>
        </ConfirmDialog>
      )}
      {editandoTexto && (
        <ConfirmDialog
          titulo={editandoTexto.id === null ? 'Novo texto' : 'Texto'}
          mensagem="Texto solto no desenho. Arraste para mudar de lugar; duplo clique edita."
          confirmar="Salvar"
          tom="normal"
          onCancelar={() => setEditandoTexto(null)}
          onConfirmar={salvarTexto}
        >
          <textarea
            autoFocus
            rows={3}
            maxLength={500}
            value={editandoTexto.texto}
            onChange={(e) => setEditandoTexto({ ...editandoTexto, texto: e.target.value })}
            placeholder="Texto"
            data-obrigatorio
            className={`${INPUT_CLASS} w-full resize-y`}
          />
          <div className="mt-3 grid grid-cols-[80px_1fr_44px] gap-2 items-end">
            <label className="text-[11px] text-stone-500 dark:text-stone-400">
              Tamanho
              <input
                inputMode="numeric"
                value={editandoTexto.tamanho || ''}
                onChange={(e) => setEditandoTexto({ ...editandoTexto, tamanho: Number(e.target.value.replace(/\D/g, '').slice(0, 2)) })}
                onFocus={(e) => e.target.select()}
                data-obrigatorio
                className={`${INPUT_CLASS} w-full text-right`}
              />
            </label>
            <label className="text-[11px] text-stone-500 dark:text-stone-400">
              Fonte
              <select
                value={editandoTexto.fonte}
                onChange={(e) => setEditandoTexto({ ...editandoTexto, fonte: e.target.value as FonteTexto })}
                data-obrigatorio
                className={`${INPUT_CLASS} w-full`}
              >
                {(Object.keys(FONTES_TEXTO) as FonteTexto[]).map((f) => (
                  <option key={f} value={f}>
                    {FONTES_TEXTO[f][0]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[11px] text-stone-500 dark:text-stone-400">
              Cor
              <input
                type="color"
                value={editandoTexto.cor}
                onChange={(e) => setEditandoTexto({ ...editandoTexto, cor: e.target.value })}
                title="Cor do texto"
                className="block w-full h-[34px] rounded-md border border-stone-200 dark:border-stone-700 bg-transparent cursor-pointer"
              />
            </label>
          </div>
          <div
            className="mt-3 px-3 py-2 rounded-lg bg-stone-50 dark:bg-stone-800/60 whitespace-pre overflow-hidden max-h-32"
            style={{ fontSize: Math.min(editandoTexto.tamanho || 16, 48), fontFamily: FONTES_TEXTO[editandoTexto.fonte][1], color: editandoTexto.cor }}
          >
            {editandoTexto.texto || 'Prévia do texto'}
          </div>
        </ConfirmDialog>
      )}
      {editandoCirculo && (
        <ConfirmDialog
          titulo="Círculo"
          mensagem="Contorno, cor e preenchimento. Arraste o contorno para mover e o canto para mudar o tamanho."
          confirmar="Salvar"
          tom="normal"
          onCancelar={() => setEditandoCirculo(null)}
          onConfirmar={() => {
            const ed = editandoCirculo;
            if (!(ed.espessura >= 0 && ed.espessura <= 20)) throw new Error('Contorno entre 0 (sem borda) e 20.');
            setOrg((o) => ({
              ...o,
              circulos: { ...o.circulos, [ed.id]: { ...o.circulos![ed.id], espessura: ed.espessura, cor: ed.cor, preenchido: ed.preenchido || undefined } },
            }));
            setAlterado(true);
            setEditandoCirculo(null);
          }}
        >
          <div className="grid grid-cols-[100px_60px_1fr] gap-3 items-end">
            <label className="text-[11px] text-stone-500 dark:text-stone-400">
              Contorno (px)
              <input
                autoFocus
                inputMode="numeric"
                value={editandoCirculo.espessura}
                onChange={(e) => setEditandoCirculo({ ...editandoCirculo, espessura: Number(e.target.value.replace(/\D/g, '').slice(0, 2)) })}
                onFocus={(e) => e.target.select()}
                data-obrigatorio
                className={`${INPUT_CLASS} w-full text-right`}
              />
            </label>
            <label className="text-[11px] text-stone-500 dark:text-stone-400">
              Cor
              <input
                type="color"
                value={editandoCirculo.cor}
                onChange={(e) => setEditandoCirculo({ ...editandoCirculo, cor: e.target.value })}
                title="Cor do círculo"
                className="block w-full h-[34px] rounded-md border border-stone-200 dark:border-stone-700 bg-transparent cursor-pointer"
              />
            </label>
            <div className="text-[11px] text-stone-500 dark:text-stone-400">
              Preenchido
              <div className="h-[34px] flex items-center">
                <Toggle checked={editandoCirculo.preenchido} onChange={(v) => setEditandoCirculo({ ...editandoCirculo, preenchido: v })} />
              </div>
            </div>
          </div>
        </ConfirmDialog>
      )}
      {tirandoCirculo !== null && (
        <ConfirmDialog
          titulo="Remover círculo"
          mensagem="O círculo sai do organograma; os cards de dentro continuam (vale ao gravar)."
          confirmar="Remover"
          tom="perigo"
          onCancelar={() => setTirandoCirculo(null)}
          onConfirmar={() => {
            setOrg((o) => {
              const { [tirandoCirculo]: _c, ...circulos } = o.circulos ?? {};
              return { ...o, circulos };
            });
            setAlterado(true);
            setCirculoAtivo(null);
            setTirandoCirculo(null);
          }}
        />
      )}
      {editandoLinha && (
        <ConfirmDialog
          titulo={org.linhas?.[editandoLinha.id]?.seta ? 'Seta' : 'Linha'}
          mensagem="Espessura e cor. Arraste para mover e as pontas para mudar o traçado."
          confirmar="Salvar"
          tom="normal"
          onCancelar={() => setEditandoLinha(null)}
          onConfirmar={() => {
            const ed = editandoLinha;
            if (!(ed.espessura >= 0 && ed.espessura <= 20)) throw new Error('Espessura entre 0 e 20.');
            setOrg((o) => ({ ...o, linhas: { ...o.linhas, [ed.id]: { ...o.linhas![ed.id], espessura: ed.espessura, cor: ed.cor } } }));
            setAlterado(true);
            setEditandoLinha(null);
          }}
        >
          <div className="grid grid-cols-[100px_60px_1fr] gap-3 items-end">
            <label className="text-[11px] text-stone-500 dark:text-stone-400">
              Espessura (px)
              <input
                autoFocus
                inputMode="numeric"
                value={editandoLinha.espessura}
                onChange={(e) => setEditandoLinha({ ...editandoLinha, espessura: Number(e.target.value.replace(/\D/g, '').slice(0, 2)) })}
                onFocus={(e) => e.target.select()}
                data-obrigatorio
                className={`${INPUT_CLASS} w-full text-right`}
              />
            </label>
            <label className="text-[11px] text-stone-500 dark:text-stone-400">
              Cor
              <input
                type="color"
                value={editandoLinha.cor}
                onChange={(e) => setEditandoLinha({ ...editandoLinha, cor: e.target.value })}
                title="Cor da linha"
                className="block w-full h-[34px] rounded-md border border-stone-200 dark:border-stone-700 bg-transparent cursor-pointer"
              />
            </label>
            <svg height={34} className="w-full rounded-lg bg-stone-50 dark:bg-stone-800/60">
              <line
                x1="12"
                y1="17"
                x2="94%"
                y2="17"
                stroke={editandoLinha.cor}
                strokeWidth={Math.min(editandoLinha.espessura || 1, 20)}
                strokeLinecap="round"
              />
            </svg>
          </div>
        </ConfirmDialog>
      )}
      {tirandoLinha !== null && (
        <ConfirmDialog
          titulo={org.linhas?.[tirandoLinha]?.seta ? 'Remover seta' : 'Remover linha'}
          mensagem={`${org.linhas?.[tirandoLinha]?.seta ? 'A seta' : 'A linha'} sai do organograma (vale ao gravar).`}
          confirmar="Remover"
          tom="perigo"
          onCancelar={() => setTirandoLinha(null)}
          onConfirmar={() => {
            setOrg((o) => {
              const { [tirandoLinha]: _l, ...linhas } = o.linhas ?? {};
              return { ...o, linhas };
            });
            setAlterado(true);
            setLinhaAtiva(null);
            setTirandoLinha(null);
          }}
        />
      )}
      {tirandoTexto !== null && (
        <ConfirmDialog
          titulo="Remover texto"
          mensagem={`O texto "${org.textos?.[tirandoTexto]?.texto.slice(0, 40)}" sai do organograma (vale ao gravar).`}
          confirmar="Remover"
          tom="perigo"
          onCancelar={() => setTirandoTexto(null)}
          onConfirmar={() => {
            setOrg((o) => {
              const { [tirandoTexto]: _t, ...textos } = o.textos ?? {};
              return { ...o, textos };
            });
            setAlterado(true);
            setTirandoTexto(null);
          }}
        />
      )}
      {tirandoArea !== null && (
        <ConfirmDialog
          titulo="Remover grupo"
          mensagem={`O grupo "${org.areas?.[tirandoArea]?.nome || 'sem nome'}" sai do organograma; os cards de dentro continuam (vale ao gravar).`}
          confirmar="Remover"
          tom="perigo"
          onCancelar={() => setTirandoArea(null)}
          onConfirmar={() => {
            setOrg((o) => {
              const { [tirandoArea]: _g, ...areas } = o.areas ?? {};
              return { ...o, areas };
            });
            setAlterado(true);
            setTirandoArea(null);
          }}
        />
      )}
      {editandoVariante && doGrupo && (
        <ConfirmDialog
          titulo={editandoVariante.id === null ? 'Novo organograma' : 'Quem vê este organograma'}
          mensagem={
            editandoVariante.id === null
              ? 'Começa com o desenho que está na tela. Quem for marcado vê este organograma em vez do padrão do grupo.'
              : 'O usuário marcado vê este organograma; os outros usuários das empresas marcadas (empresa principal) também. Quem não estiver marcado vê o padrão.'
          }
          confirmar="Salvar"
          tom="normal"
          onCancelar={() => setEditandoVariante(null)}
          onConfirmar={salvarVariante}
        >
          <input
            autoFocus
            maxLength={60}
            value={editandoVariante.nome}
            onChange={(e) => setEditandoVariante({ ...editandoVariante, nome: e.target.value })}
            onFocus={(e) => e.target.select()}
            placeholder="Nome (ex.: Lojas, Matriz)"
            data-obrigatorio
            className={`${INPUT_CLASS} w-full`}
          />
          {(
            [
              ['Empresas', doGrupo.empresas.map((e) => [e.id, e.nome_fantasia || e.razao_social] as const), 'empresas'],
              ['Usuários', doGrupo.usuarios.map((u) => [u.id, u.nome ? `${u.nome} (${u.login})` : u.login] as const), 'usuarios'],
            ] as const
          ).map(([titulo, itens, campo]) => (
            <div key={campo} className="mt-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">{titulo}</div>
              <div className="max-h-40 overflow-y-auto rounded-md border border-stone-200 dark:border-stone-700 divide-y divide-stone-100 dark:divide-stone-800">
                {!itens.length && <div className="px-2 py-1.5 text-xs text-stone-400">Nenhum no grupo.</div>}
                {itens.map(([id, nome]) => {
                  const outro = variantes.find((v) => v.id !== editandoVariante.id && v[campo].includes(id));
                  const marcado = editandoVariante[campo].includes(id);
                  return (
                    <div key={id} className="px-2 py-1 flex items-center gap-2 text-xs text-stone-700 dark:text-stone-200">
                      <Toggle
                        size="sm"
                        checked={marcado}
                        disabled={!!outro}
                        onChange={(v) =>
                          setEditandoVariante({
                            ...editandoVariante,
                            [campo]: v ? [...editandoVariante[campo], id] : editandoVariante[campo].filter((x) => x !== id),
                          })
                        }
                        label={
                          <span className={outro ? 'text-stone-400' : ''}>
                            {nome}
                            {outro && <span className="ml-1 text-[10px]">(em "{outro.nome}")</span>}
                          </span>
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </ConfirmDialog>
      )}
      {tirandoVariante && grupoId !== undefined && (
        <ConfirmDialog
          titulo="Excluir organograma"
          mensagem={`O organograma "${variantes.find((v) => v.id === varianteId)?.nome}" é apagado; quem o usava passa a ver o padrão (da empresa ou do grupo).`}
          confirmar="Excluir"
          tom="perigo"
          onCancelar={() => setTirandoVariante(false)}
          onConfirmar={async () => {
            await excluirVarianteOrganograma(grupoId, varianteId);
            setTirandoVariante(false);
            setAlterado(false);
            await carregar(grupoId, 0);
          }}
        />
      )}
      {criandoPadrao && (
        <ConfirmDialog
          titulo="Criar Padrão"
          mensagem="Monta o organograma com todos os módulos e as telas do menu de cada um, no lugar do desenho atual (cards, grupos e textos saem). Só vale ao gravar; Descartar volta ao gravado."
          confirmar="Criar"
          tom="normal"
          onCancelar={() => setCriandoPadrao(false)}
          onConfirmar={criarPadrao}
        />
      )}
      {menuCard && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed z-50 min-w-36 py-1 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 shadow-lg"
          style={{ left: Math.min(menuCard.x, window.innerWidth - 160), top: Math.min(menuCard.y, window.innerHeight - 50) }}
        >
          <button
            type="button"
            onClick={() => {
              // Card marcado junto com outros: deleta todos os marcados
              if (selecao.length > 1 && selecao.includes(menuCard.id)) setTirandoVarios(selecao);
              else if (pos[menuCard.id]) setTirandoCard(menuCard.id);
              else setTirandoVarios([menuCard.id]); // grupo, texto, linha ou círculo
              setMenuCard(null);
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-xs text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Deletar
          </button>
        </div>
      )}
      {tirandoVarios && (
        <ConfirmDialog
          titulo={tirandoVarios.length > 1 ? 'Remover marcados' : 'Remover'}
          mensagem={
            tirandoVarios.length > 1
              ? `Os ${tirandoVarios.length} itens marcados (e as ligações dos cards) saem deste organograma; os módulos voltam pela paleta, em "Fora do desenho" (vale ao gravar).`
              : 'O item sai do organograma (vale ao gravar).'
          }
          confirmar="Remover"
          tom="perigo"
          onCancelar={() => setTirandoVarios(null)}
          onConfirmar={() => tirarCards(tirandoVarios)}
        />
      )}
      {tirandoCard !== null && (
        <ConfirmDialog
          titulo={org.pontos?.[tirandoCard] ? 'Remover ponto' : 'Remover card'}
          mensagem={
            org.pontos?.[tirandoCard]
              ? 'O ponto de ligação e as linhas que saem dele saem do organograma (vale ao gravar).'
              : tirandoCard > 0
                ? `O módulo "${visiveis.find((m) => m.id === tirandoCard)?.descricao}" e as ligações dele saem deste organograma; ele volta pela paleta, em "Fora do desenho" (vale ao gravar).`
                : `O card "${org.nomes?.[tirandoCard]}" e as ligações dele saem do organograma (vale ao gravar).`
          }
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
