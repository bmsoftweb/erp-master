import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { Tela, type Passo } from './Tela';
import { ListaCrm, type ColunaLista } from './ListaCrm';
import { FormCrm } from './FormCrm';
import { AvisoErro, Toast } from './AvisoErro';
import { ConfirmDialog } from './ConfirmDialog';
import { BotaoAcao, SeparadorAcoes } from './MenuAcoes';
import { excluirCadastro, listar, salvarCadastro, type Cadastro } from '../services/api';

const mensagem = (err: unknown) => (err instanceof Error ? err.message : 'Erro de conexão com o servidor.');

interface Props<T extends { id: number }, F> {
  /** Rota /api/<cadastro>; com `fonte`, só identifica a lista e o formulário nas preferências */
  cadastro: Cadastro | string;
  /** Dados de outra origem (ex.: campos da pesquisa de um grupo) */
  fonte?: { listar: () => Promise<T[]>; salvar: (id: number | null, dados: F) => Promise<unknown>; excluir: (id: number) => Promise<unknown> };
  /** Dentro de outra tela: sem o cabeçalho próprio (Tela) */
  embutido?: boolean;
  titulo: string;
  /** Caminho das telas "mães" antes do título ("Grupos > Empresas") */
  caminho?: Passo[];
  subtitulo: string;
  /** Nome do registro, ex.: "Grupo" (rodapé do formulário e mensagens) */
  registro: string;
  /** "Nova" em vez de "Novo" */
  feminino?: boolean;
  colunas: ColunaLista<T>[];
  /** Formulário em branco da inclusão */
  novo: () => F;
  /** Formulário a partir do registro (edição) */
  doRegistro: (r: T) => F;
  /** Campos (<Campo>) do formulário */
  campos: (form: F, alterar: (p: Partial<F>) => void, editando: T | null) => React.ReactNode;
  /** Validação antes de gravar: texto do erro ou null */
  validar?: (form: F) => string | null;
  nomeDe: (r: T) => string;
  /** Exclusão lógica (UPDATE ativo = 0) em vez de apagar o registro */
  inativa?: boolean;
  /** A lista mudou (ex.: para recarregar as opções de outra tela) */
  aoCarregar?: (linhas: T[]) => void;
  /** Ícones antes de Editar/Excluir na coluna Ações */
  acoesExtras?: (r: T) => React.ReactNode;
  /** mais de 4 ações: botão "..." com o menu (Editar e Excluir no fim, depois da linha) */
  acoesEmMenu?: boolean;
  /** Mostra só as linhas que passam (ex.: empresas de um grupo) */
  filtro?: (r: T) => boolean;
  /** Controles a mais na barra da lista */
  barraExtra?: React.ReactNode;
  /** Botões no cabeçalho da tela, à direita do título (ex.: voltar para a tela anterior) */
  acoesTopo?: React.ReactNode;
  /** Só a lista: sem Novo, Editar e Excluir (o servidor também recusa) */
  somenteLeitura?: boolean;
}

/**
 * Cadastro no padrão do bm-estoque: lista (ListaCrm) ocupando a tela e, ao incluir ou editar, o formulário
 * (FormCrm) no lugar dela, com Cancelar e Salvar fixos no pé.
 */
export function CadastroCrm<T extends { id: number }, F extends object>({ cadastro, fonte, embutido, titulo, caminho, subtitulo, registro, feminino, colunas, novo, doRegistro, campos, validar, nomeDe, inativa, aoCarregar, acoesExtras, acoesEmMenu, filtro, barraExtra, acoesTopo, somenteLeitura }: Props<T, F>) {
  const [linhas, setLinhas] = useState<T[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [form, setForm] = useState<F | null>(null);
  const [editando, setEditando] = useState<T | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [excluindo, setExcluindo] = useState<T | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const dados = fonte ?? {
    listar: () => listar<T>(cadastro as Cadastro),
    salvar: (id: number | null, f: F) => salvarCadastro(cadastro as Cadastro, id, f),
    excluir: (id: number) => excluirCadastro(cadastro as Cadastro, id),
  };

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const l = await dados.listar();
      setLinhas(l);
      aoCarregar?.(l);
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setCarregando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- aoCarregar e fonte mudam a cada render (outra fonte = outra key)
  }, [cadastro]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const abrir = (r: T | null) => {
    setEditando(r);
    setForm(r ? doRegistro(r) : novo());
  };

  const salvar = async () => {
    if (!form) return;
    const invalido = validar?.(form);
    if (invalido) return setErro(invalido);
    setSalvando(true);
    try {
      await dados.salvar(editando?.id ?? null, form);
      setForm(null);
      setToast(editando ? `${registro} alterad${feminino ? 'a' : 'o'}.` : `${registro} incluíd${feminino ? 'a' : 'o'}.`);
      carregar();
    } catch (err) {
      setErro(mensagem(err));
    } finally {
      setSalvando(false);
    }
  };

  const excluir = async (r: T) => {
    setExcluindo(null);
    try {
      await dados.excluir(r.id);
      setToast(inativa ? `${registro} inativad${feminino ? 'a' : 'o'}.` : `${registro} excluíd${feminino ? 'a' : 'o'}.`);
      carregar();
    } catch (err) {
      setErro(mensagem(err));
    }
  };

  const conteudo = (
    <>
      {form ? (
        <FormCrm
          id={cadastro}
          onSubmit={salvar}
          onCancel={() => setForm(null)}
          saving={salvando}
          rodape={editando ? `${registro} #${editando.id}` : `${feminino ? 'Nova' : 'Novo'} ${registro.toLowerCase()}`}
        >
          {campos(form, (p) => setForm({ ...form, ...p }), editando)}
        </FormCrm>
      ) : (
        <ListaCrm
          className="flex-1"
          id={cadastro}
          colunas={colunas}
          linhas={filtro ? linhas.filter(filtro) : linhas}
          chave={(r) => r.id}
          carregando={carregando}
          onNovo={somenteLeitura ? undefined : () => abrir(null)}
          onEditar={somenteLeitura ? undefined : abrir}
          barraExtra={barraExtra}
          vazio={`Nenhum registro cadastrado.`}
          acoesEmMenu={acoesEmMenu}
          acoes={(r) => (
            <>
              {acoesExtras?.(r)}
              {!somenteLeitura && (
                <>
                  <SeparadorAcoes />
                  <BotaoAcao icone={Pencil} titulo="Editar" descricao="Abre o registro para edição" onClick={() => abrir(r)} />
                  <BotaoAcao
                    icone={Trash2}
                    titulo="Excluir"
                    descricao={inativa ? 'Inativa o registro (pede confirmação)' : 'Apaga o registro (pede confirmação)'}
                    tom="perigo"
                    onClick={() => setExcluindo(r)}
                  />
                </>
              )}
            </>
          )}
        />
      )}

      {excluindo && (
        <ConfirmDialog
          titulo={`Excluir ${registro.toLowerCase()}?`}
          mensagem={
            inativa
              ? `"${nomeDe(excluindo)}" fica inativ${feminino ? 'a' : 'o'} (exclusão lógica): some das escolhas, mas o histórico continua no ERP.`
              : `"${nomeDe(excluindo)}" será excluíd${feminino ? 'a' : 'o'}. Esta ação não pode ser desfeita.`
          }
          onConfirmar={() => excluir(excluindo)}
          onCancelar={() => setExcluindo(null)}
        />
      )}

      {erro && <AvisoErro mensagem={erro} onFechar={() => setErro(null)} />}
      {toast && <Toast mensagem={toast} onFechar={() => setToast(null)} />}
    </>
  );
  return embutido ? conteudo : (
    <Tela titulo={titulo} caminho={caminho} subtitulo={subtitulo} acoes={acoesTopo}>
      {conteudo}
    </Tela>
  );
}
