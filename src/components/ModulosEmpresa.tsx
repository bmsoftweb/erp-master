import React, { useEffect, useState } from 'react';
import { Carregando } from './Tela';
import { Campo, FormCrm } from './FormCrm';
import { EscolhaModulos } from './EscolhaModulos';
import { Toast } from './AvisoErro';
import { lerModulosEmpresa, meusModulos, salvarModulosEmpresa } from '../services/api';
import type { Modulo } from '../types';

/**
 * Aba "Módulos" das Configurações da empresa (só o super): os módulos do ERP que a empresa pode usar
 * (sys_empresas_modulos; nenhum = todos). O Master esconde os outros no lançador e cada módulo recusa o acesso direto
 * pelo endereço (server/moduloLiberado.ts de cada um).
 */
export const ModulosEmpresa: React.FC<{ empresaId: number }> = ({ empresaId }) => {
  const [modulos, setModulos] = useState<Modulo[]>([]);
  const [gravados, setGravados] = useState<number[] | null>(null);
  const [marcados, setMarcados] = useState<number[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([meusModulos(), lerModulosEmpresa(empresaId)])
      .then(([lista, ids]) => {
        setModulos(lista);
        setGravados(ids);
        setMarcados(ids);
      })
      .catch((e: Error) => setErro(e.message));
  }, [empresaId]);

  const salvar = async () => {
    if (!gravados) return; // não carregou: gravar agora liberaria todos
    setSalvando(true);
    setErro(null);
    try {
      await salvarModulosEmpresa(empresaId, marcados);
      setGravados(marcados);
      setToast('Módulos da empresa gravados.');
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <>
      <FormCrm onSubmit={salvar} onCancel={() => setMarcados(gravados ?? [])} saving={salvando} erro={erro} onFecharErro={() => setErro(null)} rodape={`Empresa #${empresaId} • Módulos`}>
        {gravados === null ? (
          <Carregando />
        ) : (
          <Campo rotulo="Módulos liberados para a empresa" span={4} dica="Os outros somem da tela de Módulos e recusam o acesso, mesmo pelo endereço direto. Quem já está dentro perde o acesso em até 1 minuto.">
            <EscolhaModulos modulos={modulos} marcados={marcados} onChange={setMarcados} vazio="Nenhum marcado: a empresa usa todos os módulos." />
          </Campo>
        )}
      </FormCrm>
      {toast && <Toast mensagem={toast} onFechar={() => setToast(null)} />}
    </>
  );
};
