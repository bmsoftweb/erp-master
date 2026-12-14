import React, { useEffect, useState } from 'react';
import { ArrowLeft, Package, Search, Sparkles } from 'lucide-react';
import { Toggle } from './Toggle';
import { Tela, Carregando } from './Tela';
import { FormCrm, Campo, INPUT_CLASS, HINT_CLASS } from './FormCrm';
import { Toast } from './AvisoErro';
import { abaClasse, abaTexto } from './BarraAbas';
import { lerConfigGrupo, salvarConfigGrupo } from '../services/api';
import { PesquisaCampos } from './PesquisaCampos';
import { ehSuper } from '../utils/menu';
import type { Grupo, Usuario } from '../types';

/**
 * Configurações dos módulos de um grupo (sys_grupos.config, JSON com uma chave por módulo): abre pela ação
 * "Configurações" da lista de Grupos, como Empresas (o admin só vê o próprio grupo).
 * Uma aba por módulo; módulo novo = aba aqui + validação em CONFIG_MODULOS (server/app.ts).
 * A aba Pesquisas (campos das pesquisas do erp-vendas) é só do super.
 */

interface ConfigEstoque {
  imagens_fonte: 'google' | 'serper';
  serper_api_key: string;
}

/** Assistente IA dos módulos: só com a chave do próprio grupo; a chave gravada nunca volta (tem_chave) */
interface ConfigIa {
  ativo: boolean;
  modelo: string;
  web: boolean;
  chave: string;
  tem_chave: boolean;
}
const MODELOS_IA = [
  ['claude-opus-5-5', 'Claude Opus 5.5 (melhor resultado)'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5 (mais barato)'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5 (bem mais barato, mais simples)'],
];
const daIa = (c: any): ConfigIa => ({ ativo: !!c?.ativo, modelo: c?.modelo || MODELOS_IA[0][0], web: !!c?.web, chave: '', tem_chave: !!c?.tem_chave });

const ABAS = [
  { id: 'estoque', titulo: 'Estoque', Icone: Package, soSuper: false },
  { id: 'ia', titulo: 'Assistente IA', Icone: Sparkles, soSuper: false },
  { id: 'pesquisas', titulo: 'Pesquisas', Icone: Search, soSuper: true },
] as const;
type Aba = (typeof ABAS)[number]['id'];

const doEstoque = (c: any): ConfigEstoque => ({ imagens_fonte: c?.imagens_fonte === 'serper' ? 'serper' : 'google', serper_api_key: c?.serper_api_key || '' });

export const Configuracoes: React.FC<{ usuario: Usuario; grupo: Grupo; onVoltar: () => void }> = ({ usuario, grupo, onVoltar }) => {
  const grupoId = grupo.id;
  const [aba, setAba] = useState<Aba>('estoque');
  const [config, setConfig] = useState<Record<string, any> | null>(null);
  const [estoque, setEstoque] = useState<ConfigEstoque>(doEstoque(null));
  const [ia, setIa] = useState<ConfigIa>(daIa(null));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const carregar = (id: number) => {
    setConfig(null);
    lerConfigGrupo(id)
      .then((c) => {
        setConfig(c);
        setEstoque(doEstoque(c.estoque));
        setIa(daIa(c.ia));
      })
      .catch((e) => setErro(e.message));
  };
  useEffect(() => carregar(grupoId), [grupoId]);

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setSalvando(true);
    setErro(null);
    try {
      if (aba === 'ia') {
        await salvarConfigGrupo(grupoId, 'ia', { ativo: ia.ativo, modelo: ia.modelo, web: ia.web, chave: ia.chave });
        setIa({ ...ia, chave: '', tem_chave: ia.tem_chave || !!ia.chave.trim() });
      } else await salvarConfigGrupo(grupoId, aba, estoque);
      setToast('Configurações salvas.');
    } catch (err: any) {
      setErro(err.message);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Tela
      titulo="Configurações"
      caminho={[{ nome: 'Grupos', onClick: onVoltar }]}
      subtitulo={`Configurações dos módulos do grupo ${grupo.nome}`}
      acoes={
        <button type="button" onClick={onVoltar} title="Volta para a lista de grupos" className="shrink-0 inline-flex items-center gap-1.5 h-[34px] px-3 rounded-md text-xs font-medium text-stone-600 dark:text-stone-300 border border-stone-300 dark:border-stone-700 cursor-pointer hover:bg-stone-100 dark:hover:bg-stone-800">
          <ArrowLeft className="w-3.5 h-3.5" />
          Grupos
        </button>
      }
    >
      <div className="flex shrink-0 bg-stone-100 dark:bg-stone-950 border-b border-stone-200 dark:border-stone-800">
        {ABAS.filter((a) => !a.soSuper || ehSuper(usuario)).map(({ id, titulo, Icone }) => (
          <div key={id} className={abaClasse(aba === id) + ' px-4'}>
            <button type="button" onClick={() => setAba(id)} className={abaTexto(aba === id)}>
              <Icone className="w-3.5 h-3.5" />
              {titulo}
            </button>
          </div>
        ))}
      </div>

      {aba === 'pesquisas' ? (
        <PesquisaCampos grupoId={grupoId} />
      ) : !config ? (
        <Carregando />
      ) : aba === 'ia' ? (
        <FormCrm
          onSubmit={salvar}
          onCancel={() => carregar(grupoId)}
          saving={salvando}
          erro={erro}
          onFecharErro={() => setErro(null)}
          rodape={`Grupo #${grupoId} • Assistente IA`}
        >
          <Campo rotulo="Assistente IA" dica="Ligado, os módulos mostram o botão Assistente IA no menu (por ora só o Estoque).">
            <Toggle checked={ia.ativo} onChange={(v) => setIa({ ...ia, ativo: v })} />
          </Campo>
          <Campo
            rotulo="Busca na internet"
            dica="O assistente pode pesquisar na web (ficha de produto, fabricante, NCM provável). Cada busca é cobrada à parte na chave do grupo."
          >
            <Toggle checked={ia.web} onChange={(v) => setIa({ ...ia, web: v })} />
          </Campo>
          <Campo rotulo="Modelo" span={2} dica="Os modelos mais baratos custam menos por pedido, mas erram mais em tarefas longas.">
            <select value={ia.modelo} onChange={(e) => setIa({ ...ia, modelo: e.target.value })} className={INPUT_CLASS}>
              {MODELOS_IA.map(([v, t]) => (
                <option key={v} value={v}>{t}</option>
              ))}
            </select>
          </Campo>
          <Campo
            rotulo="Chave da API da Anthropic"
            span={4}
            dica={
              ia.tem_chave
                ? 'Há uma chave gravada (não é mostrada). Em branco, mantém a gravada; digite outra para trocar.'
                : 'Chave do próprio grupo (platform.claude.com → API Keys): o uso é cobrado na conta dele. Sem chave, o assistente não funciona.'
            }
          >
            <input
              type="password"
              required={ia.ativo && !ia.tem_chave}
              maxLength={300}
              autoComplete="new-password"
              spellCheck={false}
              placeholder={ia.tem_chave ? '•••••••• (gravada)' : 'sk-ant-...'}
              value={ia.chave}
              onChange={(e) => setIa({ ...ia, chave: e.target.value })}
              onFocus={(e) => e.target.select()}
              className={INPUT_CLASS + ' font-mono'}
            />
          </Campo>
        </FormCrm>
      ) : (
        aba === 'estoque' && (
          <FormCrm
            onSubmit={salvar}
            onCancel={() => carregar(grupoId)}
            saving={salvando}
            erro={erro}
            onFecharErro={() => setErro(null)}
            rodape={`Grupo #${grupoId} • Estoque`}
          >
            <Campo
              rotulo="Fonte das imagens de produto"
              span={2}
              dica={
                estoque.imagens_fonte === 'google'
                  ? 'Sem custo: "Buscar na internet" abre o Google Imagens numa aba; copie a imagem ou o link e cole (Ctrl+V) na tela de imagens.'
                  : 'Os resultados aparecem dentro do estoque e um clique adiciona a foto. Cada busca gasta uma consulta do Serper (serper.dev).'
              }
            >
              <select value={estoque.imagens_fonte} onChange={(e) => setEstoque({ ...estoque, imagens_fonte: e.target.value as ConfigEstoque['imagens_fonte'] })} className={INPUT_CLASS}>
                <option value="google">Google Imagens (sem custo)</option>
                <option value="serper">Serper (pago por consulta)</option>
              </select>
            </Campo>
            {estoque.imagens_fonte === 'serper' && (
              <Campo rotulo="Chave da API Serper" span={2}>
                <input
                  required
                  maxLength={100}
                  autoComplete="off"
                  spellCheck={false}
                  value={estoque.serper_api_key}
                  onChange={(e) => setEstoque({ ...estoque, serper_api_key: e.target.value })}
                  onFocus={(e) => e.target.select()}
                  className={INPUT_CLASS + ' font-mono'}
                />
              </Campo>
            )}
            {estoque.imagens_fonte === 'google' && estoque.serper_api_key && (
              <p className={HINT_CLASS + ' col-span-full'}>A chave do Serper continua guardada para quando voltar a usá-lo.</p>
            )}
          </FormCrm>
        )
      )}
      {toast && <Toast mensagem={toast} onFechar={() => setToast(null)} />}
    </Tela>
  );
};
