import React, { useEffect, useState } from 'react';
import { ArrowLeft, Settings } from 'lucide-react';
import { CadastroCrm } from './CadastroCrm';
import { ConfiguracoesEmpresa } from './ConfiguracoesEmpresa';
import { BotaoAcao } from './MenuAcoes';
import { Campo, INPUT_CLASS } from './FormCrm';
import { Toggle } from './Toggle';
import { CampoLogo } from './CampoLogo';
import { AvisoErro } from './AvisoErro';
import { listar } from '../services/api';
import { cnpjValido, formatarCnpj, limparCnpj } from '../utils/cnpj';
import { formatarCep, formatarTelefone, limparDigitos, simNao } from '../utils/formato';
import { NOME_ATUACAO, PAF_UFS, TIPOS_ATUACAO, UFS } from '../utils/listas';
import { ehSuper } from '../utils/menu';
import type { Empresa, Grupo, Usuario } from '../types';

type Form = Omit<Empresa, 'id' | 'grupo_id' | 'grupo_nome' | 'ativo' | 'paf_restaurante'> & { grupo_id: number | null; ativo: boolean; paf_restaurante: boolean; logo?: string };

const TEXTOS = ['nome_fantasia', 'inscricao_estadual', 'inscricao_municipal', 'cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'telefone', 'email'] as const;

/** Empresas (sys_empresas) de um grupo: abre pela ação "Empresas" da tela de Grupos. O admin só vê */
export const Empresas: React.FC<{ usuario: Usuario; grupo: Grupo; onVoltar: () => void }> = ({ usuario, grupo, onVoltar }) => {
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  // Configurações de uma empresa (certificados etc.): abrem no lugar da lista
  const [configurando, setConfigurando] = useState<Empresa | null>(null);
  useEffect(() => {
    listar<Grupo>('grupos')
      .then(setGrupos)
      .catch((err: Error) => setErro(`Não foi possível carregar os grupos: ${err.message}`));
  }, []);

  const texto = (f: Form, alterar: (p: Partial<Form>) => void, k: (typeof TEXTOS)[number], max: number, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input maxLength={max} value={f[k] ?? ''} onChange={(e) => alterar({ [k]: e.target.value })} className={INPUT_CLASS} {...extra} />
  );

  if (configurando) return <ConfiguracoesEmpresa
        usuario={usuario}
        empresa={configurando}
        onVoltar={() => setConfigurando(null)}
        caminho={[{ nome: 'Grupos', onClick: onVoltar }, { nome: 'Empresas', onClick: () => setConfigurando(null) }]}
      />;

  return (
    <>
    {erro && <AvisoErro mensagem={erro} onFechar={() => setErro(null)} />}
    <CadastroCrm<Empresa, Form>
      cadastro="empresas"
      titulo="Empresas"
      caminho={[{ nome: 'Grupos', onClick: onVoltar }]}
      subtitulo={`Empresas do grupo ${grupo.nome}`}
      registro="Empresa"
      feminino
      inativa
      filtro={(e) => e.grupo_id === grupo.id}
      somenteLeitura={!ehSuper(usuario)}
      acoesTopo={
        <button type="button" onClick={onVoltar} title="Volta para a lista de grupos" className="shrink-0 inline-flex items-center gap-1.5 h-[34px] px-3 rounded-md text-xs font-medium text-stone-600 dark:text-stone-300 border border-stone-300 dark:border-stone-700 cursor-pointer hover:bg-stone-100 dark:hover:bg-stone-800">
          <ArrowLeft className="w-3.5 h-3.5" />
          Grupos
        </button>
      }
      nomeDe={(e) => e.nome_fantasia || e.razao_social}
      acoesExtras={(e) => <BotaoAcao icone={Settings} titulo="Configurações" rotulo="Config" descricao="Certificados e outras configurações desta empresa" onClick={() => setConfigurando(e)} />}
      colunas={[
        { key: 'id', label: 'ID', alinhar: 'numero', largura: 70 },
        { key: 'razao_social', label: 'Razão social', largura: 260 },
        { key: 'nome_fantasia', label: 'Nome fantasia', largura: 180 },
        { key: 'cnpj', label: 'CNPJ', largura: 150, render: (e) => formatarCnpj(e.cnpj) },
        { key: 'grupo_nome', label: 'Grupo', largura: 160 },
        { key: 'tipo_atuacao', label: 'Atuação', largura: 120, render: (e) => NOME_ATUACAO[e.tipo_atuacao] ?? e.tipo_atuacao },
        { key: 'cidade', label: 'Cidade', largura: 150, render: (e) => [e.cidade, e.uf].filter(Boolean).join(' / ') },
        { key: 'ativo', label: 'Ativo', alinhar: 'centro', largura: 80, render: (e) => simNao(e.ativo) },
      ]}
      novo={() => {
        const vazio = Object.fromEntries(TEXTOS.map((k) => [k, ''])) as Record<(typeof TEXTOS)[number], string>;
        return { ...vazio, grupo_id: grupo.id, razao_social: '', cnpj: '', tipo_atuacao: '', paf_uf: null, paf_restaurante: false, ativo: true };
      }}
      doRegistro={({ id: _id, grupo_nome: _g, ativo, paf_restaurante, ...e }) => ({ ...e, paf_restaurante: !!paf_restaurante, ativo: !!ativo })}
      validar={(f) => (!cnpjValido(f.cnpj) ? 'CNPJ inválido: confira os dígitos.' : f.paf_restaurante && !f.paf_uf ? 'Bar/restaurante só com PAF-NFC-e: esta empresa não usa PAF. Escolha o estado do PAF antes de ligar.' : null)}
      campos={(f, alterar, editando) => (
        <>
          <Campo rotulo="Razão social" span={2}>
            <input autoFocus required maxLength={150} value={f.razao_social} onChange={(e) => alterar({ razao_social: e.target.value })} className={INPUT_CLASS} />
          </Campo>
          <Campo rotulo="Nome fantasia" span={2}>
            {texto(f, alterar, 'nome_fantasia', 100)}
          </Campo>
          <Campo rotulo="CNPJ">
            <input required value={formatarCnpj(f.cnpj)} onChange={(e) => alterar({ cnpj: limparCnpj(e.target.value) })} placeholder="00.000.000/0000-00" className={`${INPUT_CLASS} tabular-nums`} />
          </Campo>
          <Campo rotulo="Inscrição estadual">{texto(f, alterar, 'inscricao_estadual', 20)}</Campo>
          <Campo rotulo="Inscrição municipal">{texto(f, alterar, 'inscricao_municipal', 20)}</Campo>
          <Campo rotulo="Tipo de atuação">
            <select required value={f.tipo_atuacao} onChange={(e) => alterar({ tipo_atuacao: e.target.value })} className={INPUT_CLASS}>
              <option value="">Selecione…</option>
              {TIPOS_ATUACAO.map((t) => (
                <option key={t} value={t}>
                  {NOME_ATUACAO[t]}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Grupo" span={2}>
            <select required value={f.grupo_id ?? ''} onChange={(e) => alterar({ grupo_id: e.target.value === '' ? null : Number(e.target.value) })} className={INPUT_CLASS}>
              <option value="">Selecione…</option>
              {grupos.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.nome}
                  {g.ativo ? '' : ' (inativo)'}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Ativa">
            <div className="h-[34px] flex items-center">
              <Toggle checked={f.ativo} onChange={(v) => alterar({ ativo: v })} />
            </div>
          </Campo>
          <Campo rotulo="CEP">
            <input value={formatarCep(f.cep)} onChange={(e) => alterar({ cep: limparDigitos(e.target.value, 8) })} placeholder="00000-000" inputMode="numeric" className={`${INPUT_CLASS} tabular-nums`} />
          </Campo>
          <Campo rotulo="Logradouro" span={2}>
            {texto(f, alterar, 'logradouro', 150)}
          </Campo>
          <Campo rotulo="Número">{texto(f, alterar, 'numero', 10)}</Campo>
          <Campo rotulo="Complemento">{texto(f, alterar, 'complemento', 60)}</Campo>
          <Campo rotulo="Bairro">{texto(f, alterar, 'bairro', 80)}</Campo>
          <Campo rotulo="Cidade">{texto(f, alterar, 'cidade', 80)}</Campo>
          <Campo rotulo="UF">
            <select value={f.uf ?? ''} onChange={(e) => alterar({ uf: e.target.value })} className={INPUT_CLASS}>
              <option value="" />
              {UFS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="PAF-NFC-e" dica="Cada estado tem requisitos próprios; só aparecem os estados já atendidos pelo sistema.">
            <select value={f.paf_uf ?? ''} onChange={(e) => alterar({ paf_uf: e.target.value || null })} className={INPUT_CLASS}>
              <option value="">Não usa</option>
              {/* Gravado direto no banco com um estado não atendido: aparece para o usuário ver e trocar */}
              {[...PAF_UFS, ...(f.paf_uf && !PAF_UFS.includes(f.paf_uf) ? [f.paf_uf] : [])].map((u) => (
                <option key={u} value={u}>
                  PAF de {u}
                </option>
              ))}
            </select>
          </Campo>
          <Campo rotulo="Bar/restaurante" dica="Liga mesas e comandas no PDV e o cadastro de mesas no PDV - Admin.">
            <div className="h-[34px] flex items-center">
              <Toggle checked={f.paf_restaurante} onChange={(v) => alterar({ paf_restaurante: v })} />
            </div>
          </Campo>
          <Campo rotulo="Telefone">
            <input value={formatarTelefone(f.telefone)} onChange={(e) => alterar({ telefone: limparDigitos(e.target.value, 11) })} placeholder="(00) 00000-0000" inputMode="tel" className={`${INPUT_CLASS} tabular-nums`} />
          </Campo>
          <Campo rotulo="E-mail" span={3}>
            {texto(f, alterar, 'email', 120, { type: 'email' })}
          </Campo>
          <Campo rotulo="Logo" span={4} dica="Aparece no lugar do BMsoft no topo da tela de Módulos para quem tem esta como empresa principal; sem ela, vale a do grupo">
            <CampoLogo cadastro="empresas" id={editando?.id ?? null} valor={f.logo} onChange={(logo) => alterar({ logo })} somenteLeitura={!ehSuper(usuario)} semLogo="Sem logo: a do grupo" />
          </Campo>
        </>
      )}
    />
    </>
  );
};
