# Histórico de versões

Mais recente primeiro. PATCH a cada envio ao GitHub; MAJOR/MINOR só quando pedido.

## 0.1.35 — 2026-12-14

- Organograma: olho na barra do modo de desenho mostra a tela como o usuário comum vê (sem edição, sem a barra de desenho, sem o painel e sem o menu lateral; clique abre o módulo). Olho riscado volta ao desenho; não grava nem recarrega.

## 0.1.34 — 2026-12-14

- Módulo com sys_modulos.ativo = 0 não aparece: some da tela de Módulos, das listas, do link de entrada e do organograma (com os cards de tela dele).
- Leitura do sys_modulos tolera a falta das colunas ativo e url_debug.

## 0.1.33 — 2026-12-14

- sys_modulos.url_debug: endereço de desenvolvimento (localhost) do módulo; o Master usa só para o login com bmsoft.login_banco.debug = 1, os outros abrem pelo url.
- Na demonstração (bmerp_999999) o url passou a ser o de produção, para cliente testar; o localhost ficou em url_debug (script D:/projetos/sqls/2026-12-14_sys_modulos_url_debug.sql, com reversão).

## 0.1.32 — 2026-12-14

- Configurações do grupo > Assistente IA: toggle "Busca na internet" (config.ia.web), cobrada à parte na chave do grupo.
- Depois do login, todos os níveis abrem na tela de Módulos.
- Entrada (login e link do Master): o banco do login é procurado sempre a partir do banco padrão. A sessão antiga do navegador ("Manter Conectado" de um banco que não existe mais, como o bmerp_000000) não derruba mais a entrada com "Banco de dados indisponível".

## 0.1.31 — 2026-12-13

- Configurações do grupo: aba Assistente IA (liga/desliga, modelo e chave da API da Anthropic do próprio grupo, em sys_grupos.config.ia). A chave nunca volta para a tela; em branco mantém a gravada.
- Organograma: no modo de montar, o logo da empresa fica à esquerda no lugar do título, sem subtítulo.

## 0.1.30 — 2026-12-13

- Rodapé com versão, base, grupo, filial e usuário no pé das telas do Master, igual ao dos módulos (rota /api/rodape).
- Banco padrão do ERP passa a ser o bmerp_000001 (banco.ts, .env.example e CLAUDE.md).

## 0.1.29 — 2026-12-10

- Organograma: logo da empresa (ou do grupo) no header, como na tela de Módulos; para quem monta, um pouco menor no começo da barra, sem apertar o título.

## 0.1.28 — 2026-12-10

- Organograma: marca d'água "BMsoft" como na tela de Módulos, parada no canto inferior direito e por cima do desenho (não pega o clique).

## 0.1.27 — 2026-12-10

- Login: "Manter Conectado" (sessão de 30 dias, até Sair), o último usuário já preenchido e a senha lembrada cifrada pelo servidor (o campo mostra só pontinhos; senha trocada pede de novo). Campos que o navegador reconhece para salvar a senha.

## 0.1.26 — 2026-12-10

- Grupos: ação "Perfis" abre só os perfis do grupo (Novo já vem com o grupo).
- Telas abertas por outra mostram o caminho no cabeçalho, cada tela anterior clicável (ex.: "Grupos > Empresas > Configurações"); o botão de voltar fica no cabeçalho, à direita do título.

## 0.1.25 — 2026-12-10

- Perfis de cada grupo de empresas (o admin cuida dos do grupo dele): em cada perfil, os módulos que o usuário abre e as opções do menu de cada módulo (script D:/projetos/sqls/2026-12-10_perfis_por_grupo.sql, com reversão).
- Lançador e organograma seguem o perfil do usuário; o perfil do usuário precisa ser do grupo dele.
- Organograma: desenhos por empresa e por usuário (select "Organograma", "Quem vê"); botão direito no card com "Deletar" (também os marcados pelo laço, que agora pega grupos, textos, linhas e círculos); módulo deletado volta pela seção "Fora do desenho".
- Grupos: ação "Usuários" abre os usuários do grupo; listas no padrão BMsoft (olho e modo botões na coluna Ações, menu "..." com mais de 4 ações).

## 0.1.24 — 2026-12-10

- Organograma: módulos do desenho que o usuário não pode abrir aparecem no lugar deles, bem clarinhos e sem clique, com as telas e as ligações deles (antes sumiam e as telas viravam cards soltos).

## 0.1.23 — 2026-12-10

- Organograma: componente "Seta" (linha com ponta, espessura e cor) e componente "Círculo" (sempre redondo, contorno, cor e preenchimento; só o contorno pega o clique).
- Contorno da linha, da seta e do círculo pode ser 0 (sem borda).
- Paleta: seção "Módulos" no alto e "Componentes" embaixo.

## 0.1.22 — 2026-12-10

- Organograma: botão "Criar Padrão" monta o desenho com todos os módulos em 6 colunas (cada uma empilha os seus), com os módulos filhos e as telas do menu pendurados e ligados (vale ao gravar).
- Componente "Linha": linha solta com espessura (1 a 20 px) e cor; arrastar move, as pontas mudam o traçado, duplo clique edita.
- Arrastar um card leva junto as opções de menu penduradas nele.
- Encaixe de 4 px ao soltar (as opções penduradas mantêm a folga de 2 px).

## 0.1.21 — 2026-12-10

- Organograma: linha ligada em linha. Puxar de uma linha (ou soltar a bolinha de um card em cima dela) cria um ponto de junção, de onde sai a ligação nova; clique no ponto remove ele e as linhas dele.
- Pontos de contato em cima e dos lados do card, além do pé; a ligação guarda o lado de saída e o de chegada.
- Laço: arrastar no espaço vazio marca os cards do retângulo, que se movem juntos (Esc ou clique no vazio desmarca).
- Módulos filhos (`pai_id > 0` no `sys_modulos`) com o formato de opção de menu, pendurados e ligados embaixo do pai.
- Seção "Componentes" na paleta: "Novo card", "Grupo" (retângulo com nome e cor por trás dos cards, para departamentos: redimensiona pelo canto, arrasta com os cards de dentro) e "Texto" (texto solto com tamanho, fonte e cor). A seção "Telas" passou a se chamar "Módulos".
- Linhas de ligação com 1 px.
- Card com nome em branco mostra o aviso no diálogo em vez de travar; duplo clique no texto e no nome do grupo edita.

## 0.1.20 — 2026-12-10

- Organograma (menu Sistemas; no nível user, botão no topo de Módulos): os módulos em cards que o super e o admin arrastam, ligam e gravam, um por grupo, em `sys_grupos.config.organograma`. Só desenho: não muda a tela de Módulos.
- "Novo card": card só de organização, com nome, que não abre nada (duplo clique renomeia, X remove).
- Paleta "Telas": as opções do menu de cada módulo, com o mesmo ícone do menu, para arrastar até o desenho; solta em cima de um card, fica pendurada embaixo dele e já ligada. Clicar no card de tela abre o módulo direto naquela tela (`ir` no link).
- Visual como o organograma do erp-lite: card de módulo grande, nome em MAIÚSCULAS e sem a sigla; card de tela pequeno; encaixe de 2 px ao soltar.
- NF-e, NFS-e e Bancos (siglas NFE, NFS, BAN) com banco do ERP por login e ícone próprio do Bancos.

## 0.1.19 — 2026-12-10

- Logo do grupo e da empresa (campo Logo em Grupos e Empresas, só o super grava): aparece no topo da tela de Módulos no lugar do BMsoft. Vale a da empresa principal do usuário; sem ela, a do grupo. Script `D:/projetos/sqls/2026-12-10_logo_grupos_empresas.sql` (colunas `logo` e `logo_tipo`).
- Ajuste da logo ao espaço do topo (200 × 40 px, gravada em 400 × 80): zoom, arrastar, Caber/Preencher, tamanho da imagem e prévia no tamanho real nos modos claro e escuro.
- Tela de Módulos: "BMsoft" bem fraquinho (Jost fina) no canto inferior direito, por trás dos cards.

## 0.1.18 — 2026-12-10

- Modo claro/escuro: o módulo aberto por outro dentro do Master (erp-vendas › NFe, NFS-e e Produtos; erp-financ › Rotinas Bancárias; erp-producao › Estoque) abre no mesmo modo do Master (`tema` acrescentado no link).

## 0.1.17 — 2026-12-10

- Desenvolvimento: o HMR do Vite passa a usar a mesma porta do app (sem a porta 24680 disputada com os outros projetos).

## 0.1.16 — 2026-12-09

- Banco do ERP pelo login (`server/banco.ts`): quem está no `bmsoft.login_banco` usa o banco dele (a demonstração é o `bmerp_999999`); os outros continuam no `bmerp_000000`. O cadastro de usuários mantém a tabela, e o link dos módulos adaptados leva o banco.
- Caixas do PDV saíram das Configurações da empresa: agora são cadastrados no módulo PDV - Admin (erp-pdv-admin).
- Empresas: campo de bar/restaurante (PAF-NFC-e), só com o estado do PAF escolhido.
- Desenvolvedor: arquitetura do banco de dados e do sistema por lista (Requisito VI, I, c/d), com a empresa contratada quando na nuvem.
- Módulos: ícone e cor do Relatórios (erp-report), `FileChartColumn` em vermelho.

## 0.1.15 — 2026-12-08

- Configurações da empresa: aba "Módulos" (só o super) com os módulos que a empresa pode usar (`sys_empresas_modulos`; nenhum marcado = todos). Os outros somem da tela de Módulos e cada módulo recusa o acesso, mesmo pelo endereço direto.
- Usuários: a lista abre na ordem de grupo, empresa principal e login.
- Módulos: ícone e cor do PCP (erp-producao), `Factory` em verde-limão.
- Configurações › Pesquisas, produtos: a coluna Disponível não soma mais as localizações virtuais (avarias) nem as de terceiros.

## 0.1.14 — 2026-12-07

- Grupos: campo "Edição Lite" (só o super), gravado em `sys_grupos.config.edicao`. O grupo marcado usa o BM-ERP Lite (erp-all-in-one): os usuários dele não entram no Master nem em Vendas, Compras, Estoque, Financeiro, CRM e B2B; o PDV e os emissores continuam aceitando.

## 0.1.13 — 2026-11-30

- Abas de módulo: app pedido por um módulo sem cadastro em Módulos (erp-nfe, erp-nfs) abre numa aba com o título enviado e o ícone de nota fiscal; clicar de novo só passa para ela.

## 0.1.12 — 2026-11-30

- Abas de módulo: um módulo aberto no Master pode pedir a aba de outro, já logado (mensagem `bm:abrir-modulo` com sigla e link; ex.: erp-vendas › Produtos abre o Estoque). Só vale para mensagem de um módulo aberto aqui e para módulo liberado ao usuário; com a aba já aberta, só passa para ela, sem recarregar.

## 0.1.11 — 2026-11-29

- Usuários: campo "Módulos liberados" (operador), com toggles em árvore; nenhum marcado = vê todos. Grava em `sys_usuarios_modulos` (script `erp-master/extras/2026-11-29_usuarios_modulos.sql`); super e admin continuam vendo todos.
- Módulos: o operador vê só os liberados, mais os pais para chegar até eles, e o link de abertura respeita a liberação. Sem a tabela, tudo segue como antes.
- Empresa › E-mail (SMTP): botão "Gmail" preenche `smtp.gmail.com`, porta 587 e TLS e leva o foco ao usuário (ou à senha).

## 0.1.10 — 2026-11-29

- PAF-NFC-e (Ato DIAT 54/2026, Requisito VI, I): a data da última atualização (`sys_paf.atualizado_em`) só muda quando a versão do PAF muda; editar os outros dados da desenvolvedora não mexe nela.

## 0.1.9 — 2026-11-29

- Empresas: campo "PAF-NFC-e" (`sys_empresas.paf_uf`, script `erp-pdv/code/extras/2026-11-29_sys_empresas_paf_uf.sql`): "Não usa" ou o estado do PAF (por enquanto só SC, cada estado tem requisitos próprios). Os módulos ligam ou desligam as exigências do PAF por filial.
- Módulos: ícone e cor do portal B2B.

## 0.1.8 — 2026-11-24

- Configurações da empresa: aba "E-mail (SMTP)" com as contas de envio da empresa (`sys_empresas_smtp`), uma por finalidade (Padrão, NF-e, Compras, CRM comercial, CRM suporte), "Responder para" e "Testar conexão". O erp-nfe, o erp-compras e o erp-crm passam a ler dali.

## 0.1.7 — 2026-11-23

- Marca BM na tela: título da aba, login, menu e log do servidor voltam a "BM-Master".

## 0.1.6 — 2026-11-23

- Nome "ERP-Master" no lugar de "BM-Master" (título, pacote, telas).
- Desenvolvedor: campo "Versão do PAF-NFC-e" (`sys_paf.versao`).
- Usuários: toggle e coluna "Usuário de balcão" (`sys_usuarios.balcao`).
- Logo BMsoft centralizado no cabeçalho para o nível usuário.
- Pesquisas: aba "Fornecedores" (usada pelo erp-compras).

## 0.1.5 — 2026-11-21

- Configurações da empresa ganham abas: Caixas (PDV), com token de registro de cada computador, teclado virtual, TEF SiTEF e balança (velocidade e formato) por caixa; Imagens do caixa e Imagens da tela do cliente, vitrines do erp-pdv.

## 0.1.4 — 2026-11-20

- Configurações do grupo saem do menu e abrem pela ação "Configurações" da lista de Grupos.
- Nova aba Pesquisas (só super) nas Configurações do grupo: campos extras das pesquisas do erp-vendas, criar/voltar ao padrão os campos do sistema e SQL próprio da pesquisa ("Ver SQL", testado antes de gravar, e aba "Raw" com o SQL final).
- Empresas: nova ação "Configurações" com a aba Certificados — o A1 (.pfx) da empresa, com a senha conferida antes de gravar, em `sys_empresas_certificados` (lido pelo erp-nfe e pelo erp-nfs). Cópia dos certificados antigos em `extras/2026-11-19_certificados_sys_empresas.sql`.
- Novo cadastro Desenvolvedor (só super): empresa desenvolvedora e arquitetura do PAF-NFC-e em `sys_paf`, lidas pelo erp-pdv.
- Campos: no foco, moldura de 2px na cor da barra; selects com a lista arredondada e a seta em chevron.
- Banco: conexões paradas são fechadas antes de serem reaproveitadas (evita ECONNRESET).

## 0.1.3 — 2026-11-19

- Dicas (tooltips) no padrão BMsoft em todo o app: caixa escura com seta no lugar da dica nativa do navegador.
- Nova tela Configurações (só administrador) com a configuração dos módulos por grupo; aba Estoque com a fonte das imagens (Google ou Serper e chave da API).

## 0.1.2 — 2026-11-11

Ajustes gerais.

- Corrigido: editar o grupo ou a empresa de código 0 (demonstração) incluía um registro novo em vez de alterar.
- Usuários: abrir um usuário para editar antes de as empresas carregarem não apaga mais as empresas liberadas dele ao gravar.
- Usuários e Empresas: falha ao carregar grupos, empresas ou perfis do formulário mostra o aviso de erro (antes as listas ficavam vazias sem explicação).
- Inativar grupo/empresa e excluir perfil inexistente responde "não encontrado".
- Logo do login igual ao do menu e da aba; aba de módulo sem fundo branco no modo escuro.
- Removidas dependências sem uso (`@google/genai`, `@hookform/resolvers`, `jsonwebtoken`, `firebase-tools`).

## 0.1.1 — 2026-11-11

Primeiro envio ao GitHub.

- Projeto no modelo do crmWeb (Vite + React + Express), no mesmo banco do bm-estoque (tabelas `sys_*`); login pelo `sys_usuarios`.
- Cadastros no padrão do bm-estoque (lista com busca, colunas configuráveis e formulário em grade): Grupos, Usuários, Perfis e Módulos. Empresas abre pela ação "Empresas" da lista de Grupos, sempre filtrada pelo grupo.
- Usuário com grupo (`sys_usuarios.grupo_id`, `extras/2026-11-10_usuarios_grupo.sql`); empresa principal e empresas liberadas só do grupo dele.
- Níveis (`sys_usuarios.nivel`): super vê tudo; admin só o próprio grupo, vê grupo e empresas sem alterar e cadastra os usuários do grupo; user só vê os Módulos, sem o menu.
- Módulos abrem em abas do próprio Master, com entrada automática (sem login): clicar num módulo já aberto só ativa a aba, Sair fecha todas, ↗ abre o módulo numa aba do navegador. O módulo abre no mesmo modo claro/escuro do Master; erro na entrada fecha a aba e mostra o aviso; Sair dentro do módulo fecha a aba dele.
- Cada app com ícone e cor próprios no logo, no card de Módulos e na aba; cards de Módulos menores, 5 por linha.
