import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Maximize, Minimize, Trash2 } from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog';
import { lerLogo } from '../services/api';

/** Espaço da logo no topo da tela de Módulos (px de tela); a imagem é gravada no dobro, para ficar nítida */
export const ESPACO_LOGO = { largura: 200, altura: 40 };
const W = ESPACO_LOGO.largura * 2;
const H = ESPACO_LOGO.altura * 2;

const kb = (dataUrl: string) => `${Math.max(1, Math.round(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4 / 1024))} KB`;

/**
 * Logo do grupo/empresa ajustada ao espaço do topo: zoom, arrastar para posicionar, Caber/Preencher.
 * valor: undefined = mantém a gravada; '' = remover; data URL = a nova (já no tamanho do espaço).
 */
export const CampoLogo: React.FC<{
  valor: string | undefined;
  /** Registro de onde vem a logo gravada (id null = inclusão) */
  cadastro: 'grupos' | 'empresas';
  id: number | null;
  onChange: (v: string) => void;
  somenteLeitura?: boolean;
  /** Texto quando não há logo (ex.: "Sem logo: vale a do grupo") */
  semLogo: string;
}> = ({ valor, cadastro, id, onChange, somenteLeitura, semLogo }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1); // 1 = cabe inteira no espaço
  const [pos, setPos] = useState({ x: 0, y: 0 }); // deslocamento do centro, em px da imagem gravada
  const [mexeu, setMexeu] = useState(false);
  const [removendo, setRemovendo] = useState(false);
  const [saida, setSaida] = useState<string | null>(null);
  const arrasto = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const [gravada, setGravada] = useState<string | null>(null);
  useEffect(() => {
    if (id !== null) lerLogo(cadastro, id).then((r) => setGravada(r.imagem)).catch(() => undefined);
  }, [cadastro, id]);

  // A gravada vira o ponto de partida (ela já tem o tamanho do espaço)
  const origem = valor === '' ? null : (valor ?? gravada);
  useEffect(() => {
    if (mexeu || !origem) return void (!origem && setImg(null));
    const i = new Image();
    i.onload = () => setImg(i);
    i.src = origem;
  }, [origem, mexeu]);

  // Desenha e, depois que o usuário mexeu, devolve a imagem pronta
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    if (!img) return setSaida(null);
    const s = Math.min(W / img.naturalWidth, H / img.naturalHeight) * zoom;
    const dw = img.naturalWidth * s;
    const dh = img.naturalHeight * s;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, (W - dw) / 2 + pos.x, (H - dh) / 2 + pos.y, dw, dh);
    const url = c.toDataURL('image/webp', 0.9);
    setSaida(url);
    if (mexeu) onChange(url);
  }, [img, zoom, pos, mexeu]);

  const escolher = (f: File | undefined) => {
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      const i = new Image();
      i.onload = () => {
        setImg(i);
        setZoom(1);
        setPos({ x: 0, y: 0 });
        setMexeu(true);
      };
      i.src = String(r.result);
    };
    r.readAsDataURL(f);
  };
  const ajustar = (z: number) => {
    setZoom(z);
    setPos({ x: 0, y: 0 });
    setMexeu(true);
  };
  /** "Preencher": a imagem cobre o espaço todo (corta as sobras) */
  const preencher = () => img && ajustar(Math.max(W / img.naturalWidth, H / img.naturalHeight) / Math.min(W / img.naturalWidth, H / img.naturalHeight));

  const arrastar = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = arrasto.current;
    if (!a) return;
    const k = W / e.currentTarget.getBoundingClientRect().width; // a tela pode mostrar o quadro menor
    setPos({ x: a.px + (e.clientX - a.x) * k, y: a.py + (e.clientY - a.y) * k });
    setMexeu(true);
  };

  const botao = 'inline-flex items-center gap-1.5 h-[30px] px-2.5 rounded-md text-xs font-medium border border-stone-300 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start gap-4">
        {/* Quadro de ajuste: o dobro do espaço real, fundo xadrez = transparente */}
        <canvas
          ref={canvas}
          width={W}
          height={H}
          title={img && !somenteLeitura ? 'Arraste para posicionar a logo no espaço' : undefined}
          onPointerDown={(e) => {
            if (!img || somenteLeitura) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            arrasto.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
          }}
          onPointerMove={arrastar}
          onPointerUp={() => (arrasto.current = null)}
          className={`max-w-full rounded-md border border-dashed border-stone-300 dark:border-stone-600 ${img && !somenteLeitura ? 'cursor-move touch-none' : ''}`}
          style={{ width: W, aspectRatio: `${W} / ${H}`, backgroundImage: 'repeating-conic-gradient(rgba(120,113,108,.15) 0 25%, transparent 0 50%)', backgroundSize: '16px 16px' }}
        />
        {/* Como fica no topo, no tamanho real, nos modos claro e escuro */}
        <div className="flex flex-col gap-1.5 text-[11px] text-stone-500 dark:text-stone-400">
          <span>No topo da tela de Módulos (tamanho real):</span>
          {['bg-white border-stone-200', 'bg-stone-900 border-stone-800'].map((fundo) => (
            <div key={fundo} className={`${fundo} border rounded-md px-3 py-2 w-fit`}>
              {saida ? <img src={saida} alt="" style={{ width: ESPACO_LOGO.largura, height: ESPACO_LOGO.altura }} /> : <div style={{ width: ESPACO_LOGO.largura, height: ESPACO_LOGO.altura }} className="flex items-center justify-center text-stone-400">{semLogo}</div>}
            </div>
          ))}
        </div>
      </div>
      <div className="text-[11px] text-stone-500 dark:text-stone-400">
        Espaço no topo: {ESPACO_LOGO.largura} × {ESPACO_LOGO.altura} px (proporção 5:1; gravada em {W} × {H} px).
        {img && ` Imagem escolhida: ${img.naturalWidth} × ${img.naturalHeight} px.`}
        {saida && ` Gravada: ${kb(saida)}.`}
      </div>
      {!somenteLeitura && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => arquivo.current?.click()} className={botao}>
            <ImagePlus className="w-3.5 h-3.5" /> {img ? 'Trocar imagem' : 'Escolher imagem'}
          </button>
          <input ref={arquivo} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(e) => (escolher(e.target.files?.[0]), (e.target.value = ''))} />
          <label className="inline-flex items-center gap-2 text-xs text-stone-600 dark:text-stone-300">
            Zoom
            <input type="range" min={10} max={500} value={Math.round(zoom * 100)} disabled={!img} onChange={(e) => (setZoom(Number(e.target.value) / 100), setMexeu(true))} className="w-36 accent-blue-600" />
            <span className="w-10 tabular-nums text-right">{Math.round(zoom * 100)}%</span>
          </label>
          <button type="button" disabled={!img} onClick={() => ajustar(1)} title="Caber" data-dica-desc="A imagem inteira dentro do espaço, centralizada" className={botao}>
            <Minimize className="w-3.5 h-3.5" /> Caber
          </button>
          <button type="button" disabled={!img} onClick={preencher} title="Preencher" data-dica-desc="A imagem cobre o espaço todo, centralizada (corta as sobras)" className={botao}>
            <Maximize className="w-3.5 h-3.5" /> Preencher
          </button>
          <button type="button" disabled={!img} onClick={() => setRemovendo(true)} title="Remover" data-dica-desc="Tira a logo (ao salvar)" className={`${botao} text-red-600 dark:text-red-400`}>
            <Trash2 className="w-3.5 h-3.5" /> Remover
          </button>
        </div>
      )}
      {removendo && (
        <ConfirmDialog
          titulo="Remover a logo"
          mensagem="A logo sai ao salvar. Pode escolher outra antes disso."
          confirmar="Remover"
          tom="perigo"
          onCancelar={() => setRemovendo(false)}
          onConfirmar={() => {
            setRemovendo(false);
            setImg(null);
            setMexeu(false);
            onChange('');
          }}
        />
      )}
    </div>
  );
};
