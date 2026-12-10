import React from 'react';
import { Building2, Settings, Shield, Users } from 'lucide-react';
import { CadastroCrm } from './CadastroCrm';
import { Campo, INPUT_CLASS } from './FormCrm';
import { BotaoAcao } from './MenuAcoes';
import { Toggle } from './Toggle';
import { CampoLogo } from './CampoLogo';
import { simNao } from '../utils/formato';
import { ehSuper } from '../utils/menu';
import type { Grupo, Usuario } from '../types';

interface Form {
  nome: string;
  ativo: boolean;
  lite: boolean;
  /** undefined = mantém; '' = remove; data URL = nova */
  logo?: string;
}

/** Grupos de empresas (sys_grupos) */
/** O admin só vê o próprio grupo (sem incluir, editar nem excluir). Empresas e Configurações abrem no lugar da lista */
export const Grupos: React.FC<{ usuario: Usuario; onEmpresas: (g: Grupo) => void; onUsuarios: (g: Grupo) => void; onPerfis: (g: Grupo) => void; onConfiguracoes: (g: Grupo) => void }> = ({
  usuario,
  onEmpresas,
  onUsuarios,
  onPerfis,
  onConfiguracoes,
}) => (
  <CadastroCrm<Grupo, Form>
    cadastro="grupos"
    titulo="Grupos"
    subtitulo="Grupos de empresas do ERP"
    registro="Grupo"
    inativa
    somenteLeitura={!ehSuper(usuario)}
    acoesEmMenu={ehSuper(usuario)}
    nomeDe={(g) => g.nome}
    acoesExtras={(g) => (
      <>
        <BotaoAcao icone={Building2} titulo="Empresas" descricao="Abre as empresas deste grupo" onClick={() => onEmpresas(g)} />
        <BotaoAcao icone={Users} titulo="Usuários" descricao="Abre os usuários deste grupo" onClick={() => onUsuarios(g)} />
        <BotaoAcao icone={Shield} titulo="Perfis" descricao="Abre os perfis de acesso deste grupo" onClick={() => onPerfis(g)} />
        <BotaoAcao icone={Settings} titulo="Configurações" rotulo="Config" descricao="Configurações dos módulos para este grupo" onClick={() => onConfiguracoes(g)} />
      </>
    )}
    colunas={[
      { key: 'id', label: 'ID', alinhar: 'numero', largura: 70 },
      { key: 'nome', label: 'Nome', largura: 320 },
      { key: 'empresas', label: 'Empresas', alinhar: 'numero', largura: 100 },
      { key: 'lite', label: 'Edição', alinhar: 'centro', largura: 80, render: (g) => (Number(g.lite) ? 'Lite' : 'Pro') },
      { key: 'ativo', label: 'Ativo', alinhar: 'centro', largura: 80, render: (g) => simNao(g.ativo) },
    ]}
    novo={() => ({ nome: '', ativo: true, lite: false })}
    doRegistro={(g) => ({ nome: g.nome, ativo: !!g.ativo, lite: !!Number(g.lite) })}
    campos={(f, alterar, editando) => (
      <>
        <Campo rotulo="Nome do grupo" span={2}>
          <input autoFocus required maxLength={100} value={f.nome} onChange={(e) => alterar({ nome: e.target.value })} className={INPUT_CLASS} />
        </Campo>
        <Campo rotulo="Ativo">
          <div className="h-[34px] flex items-center">
            <Toggle checked={f.ativo} onChange={(v) => alterar({ ativo: v })} />
          </div>
        </Campo>
        <Campo rotulo="Edição Lite" dica="Os usuários do grupo entram só no BM-ERP Lite: o Master e os módulos do Pro recusam o login (menos o PDV)">
          <div className="h-[34px] flex items-center">
            <Toggle checked={f.lite} onChange={(v) => alterar({ lite: v })} />
          </div>
        </Campo>
        <Campo rotulo="Logo" span={4} dica="Aparece no lugar do BMsoft no topo da tela de Módulos para os usuários do grupo (a empresa pode ter uma própria)">
          <CampoLogo cadastro="grupos" id={editando?.id ?? null} valor={f.logo} onChange={(logo) => alterar({ logo })} somenteLeitura={!ehSuper(usuario)} semLogo="Sem logo: BMsoft" />
        </Campo>
      </>
    )}
  />
);
