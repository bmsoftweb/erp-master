# ERP-Master (Gerenciador Web)

@../../_claude/web.md

Cadastro central dos sistemas BMsoft: grupos de empresas, empresas (filiais), usuários e perfis do ERP, e o lançador
de módulos. Modelo 1 (Vite + React + Express), igual ao crmWeb (`D:\projetos\bm-crm\code`). Usa o mesmo database do
bm-estoque (ERP BMsoft): só tabelas `sys_*`.

- `server.ts` sobe o Express local (Vite em dev, `dist/` em produção); `api/index.ts` serve a Vercel. Todas as rotas
  ficam em `server/app.ts`; banco `mysql2` em `server/db.ts` (fuso `-03:00`).
- Frontend em `src/`: `App.tsx` com `activeTab` (sem router), telas em `src/components/`, chamadas em
  `src/services/api.ts`. Tema claro/escuro só na tela de login (`src/utils/theme.ts`).
- Cadastros no padrão do bm-estoque: `CadastroCrm` monta a tela com `ListaCrm` (lista com busca, paginação, colunas
  redimensionáveis/reordenáveis e menu "Salvar Configuração") e, ao incluir/editar, `FormCrm` no lugar da lista
  (grade de 4 colunas, `<Campo>`, Cancelar/Salvar no pé). `ListaCrm` e `FormCrm` vêm de
  `D:\projetos\bm-estoque\code\components`. Preferências de lista e layout em `sys_usuarios.config_listas`, chave
  `master_listas` (o resto do JSON é do Romaneio e do estoque).
- Logo no topo da tela de Módulos e do Organograma (no Organograma de quem monta, à esquerda no lugar do título, sem subtítulo; campo Logo em Grupos e Empresas, só o super grava): `sys_grupos.logo`/`sys_empresas.logo`
  + `logo_tipo` (script `D:/projetos/sqls/2026-12-10_logo_grupos_empresas.sql`). Vale a da empresa principal do usuário;
  sem ela, a do grupo; sem nenhuma, o BMsoft (só no nível user). `CampoLogo` ajusta a imagem ao espaço (200 × 40 px,
  gravada em 400 × 80 WebP: zoom, arrastar, Caber/Preencher) e vai no corpo da gravação (`logo`: sem a chave mantém, ''
  remove). A lista nunca traz a imagem: `/api/<grupos|empresas>/:id/logo` e `/api/logo` (a do usuário).
- Organograma (menu Sistemas; no nível user, botão no topo de Módulos): os módulos do usuário em cards que o super e o
  admin arrastam, ligam (bolinha no pé do card) e gravam, um por grupo (o admin, o dele; o super escolhe o grupo), em
  `sys_grupos.config.organograma` (`{ nos: { <modulo_id>: {x, y} }, ligacoes: [[de, para]], nomes: { <id negativo>: nome } }`). Só desenho: não muda
  `pai_id` nem a tela de Módulos. O usuário comum só vê o do próprio grupo e clica para abrir o módulo. Olho na barra
  (quem monta): mostra o desenho da tela como o usuário comum vê, sem edição e sem o menu lateral (`comoUsuario`/`onComoUsuario`; não grava nem recarrega). Além do padrão do grupo, o grupo pode ter organogramas extras em
  `sys_grupos.config.organogramas` (`{ <id>: { nome, empresas: [ids], usuarios: [ids], dados } }`; select "Organograma" na
  barra, "+ Novo organograma…" copia o desenho da tela, "Quem vê" marca empresas e usuários do grupo, lixeira apaga):
  quem entra vê o extra que marca o usuário; senão, o que marca a empresa principal dele; senão, o padrão. Cada empresa
  e cada usuário só pode estar em um extra (conferido no servidor). `GET /api/organograma` sem `variante` resolve o do
  usuário; com `variante` (0 = padrão) é a tela de desenho. Módulo do desenho que o usuário não pode abrir vem
  em `bloqueados` (só id, pai, sigla e nome) e aparece no lugar dele bem clarinho e sem clique, com as telas e as ligações dele. Botão direito num card ou componente (quem monta) abre um menu, por ora só com "Deletar" (com confirmação; num card marcado junto com outros pelo laço, deleta todos os marcados): card de
  organização e de tela saem; módulo vai para `ocultos: [ids]` (não aparece no desenho; volta pela seção "Fora do desenho"
  da paleta). Card sem posição
  fica no lugar dele na fileira do alto; gravar fixa a posição de todos. Módulo filho (`pai_id > 0` no `sys_modulos`)
  tem o formato de opção de menu (card pequeno, como o de tela); sem lugar no desenho, já entra pendurado embaixo do pai
  e ligado nele (vale ao gravar). Pontos de contato (bolinhas) no pé, em cima e dos lados do card: a do pé faz o
  caminho padrão; as outras gravam a ligação como `[de, para, lado de saída, lado de chegada]` (t, b, l, r; a chegada é o
  lado do outro card mais perto de onde soltou). Arrastar no espaço vazio marca os cards do retângulo (e as linhas, círculos e textos que ele toca; o grupo, só se pegar ele inteiro; atributo `data-comp`) (laço; Esc ou
  clique no vazio desmarca); arrastar um marcado move todos juntos; arrastar um card leva junto as opções de menu penduradas nele (em cascata). Linha ligada em linha: puxar da linha (ou
  soltar a bolinha de um card em cima dela) cria um ponto de junção (`pontos: { <id negativo>: { em: [de, para], t } }`,
  t = fração do caminho; acompanha a linha), de onde sai a ligação nova; clique no ponto remove ele e as linhas dele;
  clique na linha remove a ligação (em cascata, com os pontos e as linhas puxadas dela).
  "Criar Padrão" (quem monta) troca o desenho da tela pelos módulos principais em 6 colunas (cada uma empilha os seus, sem fileira), com os filhos
  e todas as telas do `TELAS_MODULOS` pendurados e ligados (vale ao gravar).
  Painel à direita (quem monta): seção "Módulos" no alto e "Componentes" embaixo; "Componentes" (por ora só "Novo card": arrasta até o desenho ou clica; card só
  de organização, id negativo, nome em `nomes`, liga e arrasta como os outros, não abre nada, duplo clique renomeia, X
  remove; "Grupo": retângulo com nome e cor por trás dos cards, para departamentos, em
  `areas: { <id negativo>: { x, y, w, h, nome, cor } }` (cores em `CORES_AREA`, conferidas no servidor): a faixa do nome
  arrasta o grupo com os cards que estão inteiros dentro, o canto muda o tamanho, duplo clique edita, X remove sem tirar os
  cards; o miolo deixa passar o clique (laço e cards); "Texto": texto solto (várias linhas) em
  `textos: { <id negativo>: { x, y, texto, tamanho, fonte, cor } }` (8 a 96 px, fontes em `FONTES_TEXTO`, cor `#rrggbb`),
  arrasta, duplo clique edita, X remove; "Linha": linha solta em
  `linhas: { <id negativo>: { x1, y1, x2, y2, espessura, cor } }` (0 a 20 px, cor `#rrggbb`): arrastar move, clicada mostra
  as pontas (arrastar muda o traçado) e o X, duplo clique muda espessura e cor; "Seta": a mesma linha com `seta: true` (ponta em x2, y2); "Círculo" (sempre redondo, w = h) em
  `circulos: { <id negativo>: { x, y, w, h, espessura, cor, preenchido } }`: só o contorno pega o clique (arrasta),
  marcado mostra o canto (tamanho) e o X, duplo clique muda contorno, cor e preenchimento; componente novo entra na lista dela no `Organograma.tsx`) e seção
  "Módulos": as opções do menu de cada módulo (`src/utils/telasModulos.ts`: caminho, nome
  e o mesmo ícone do menu do módulo; tela nova lá, acrescente aqui) para arrastar até o desenho (solta em cima de um
  card, fica pendurada embaixo dele e já ligada); o card de tela grava
  `atalhos: { <id negativo>: { modulo, ir } }` e abre o módulo direto na tela: o link leva `ir=/<tela>` e a entrada
  automática (`server/auth.ts`) de vendas, compras, estoque, financ, producao, report e pdv-admin redireciona para ela
  (só `/[a-z0-9-]+`). CRM e B2B trocam de tela por estado interno: a entrada passa `?tela=<opção>` e a aba começa
  nela (`telaInicial` do `src/utils/origemMaster.ts` deles). NF-e, NFS-e e Bancos (siglas NFE, NFS, BAN; `sys_modulos.url` =
  `<app>/api/entrar`) entram com `#sso=<token>&tela=<aba ou rota>`. Visual como o organograma do erp-lite: card de
  módulo grande, nome em MAIÚSCULAS e sem a sigla; card de tela pequeno (160 × 30), pendurado à direita do card de
  cima com a linha descendo pela esquerda dele; encaixe de 4 px ao soltar (os pontinhos do fundo são só referência).
- Usuários e Perfis também abrem pelas ações "Usuários" e "Perfis" da lista de Grupos, filtrados pelo grupo ("← Grupos" volta; Novo já vem com o grupo).
  O botão de voltar para a tela anterior fica sempre no cabeçalho, à direita do título (`acoesTopo` do CadastroCrm,
  `acoes` do `Tela`), nunca na barra da lista. Tela aberta por outra mostra o caminho antes do título (`caminho` do `Tela` e do
  CadastroCrm: "Grupos > Empresas > Configurações", cada tela anterior clicável).
  A lista de Grupos tem 5 ações para o super: vão no menu "..." (`acoesEmMenu` do `CadastroCrm`).
- Empresas não tem item no menu: abre pela ação "Empresas" da lista de Grupos, sempre filtrada pelo grupo (sem
  desfiltrar; "← Grupos" ou o menu voltam).
- Edição do grupo (toggle "Edição Lite" em Grupos, só o super): `sys_grupos.config.edicao = 'lite'`; sem a chave, é Pro. Grupo Lite usa o
  erp-all-in-one: o login do Master (menos super), vendas, compras, estoque, financ, CRM e B2B recusa. PDV e os emissores (nfe, nfs, bancos) aceitam.
- Configurações (`sys_grupos.config`, uma aba por módulo) também não tem item no menu: abre pela ação "Configurações"
  da lista de Grupos, sempre de um grupo. Aba Assistente IA (`config.ia = { ativo, modelo, chave, web }`; `web` liga a
  busca na internet da API da Anthropic, cobrada à parte): o assistente dos
  módulos (por ora só o erp-estoque, `server/ia.ts` de lá) usa sempre a chave da API da Anthropic do próprio grupo,
  nunca uma da BMsoft; sem chave ou desligado, o botão some e a rota recusa. A chave nunca volta para a tela (o GET
  devolve `tem_chave`) e em branco mantém a gravada. No estoque o assistente também consulta o banco (só SELECT,
  `server/iaSql.ts` de lá): cada tabela citada vira uma CTE de mesmo nome já filtrada pelo grupo/filial da sessão e
  com só as colunas liberadas; tabela fora da lista ou de tela que o perfil não libera é recusada (teste
  `npx tsx server/iaSql.test.ts`). A aba Pesquisas (campos extras das pesquisas do erp-vendas e da de
  fornecedores do erp-compras, `ven_pesquisa_campos`) é só do super. O catálogo e o SQL das pesquisas ficam em
  `server/pesquisaCatalogo.ts`, cópia idêntica do arquivo do erp-vendas e do erp-compras (mudou num, copie para os outros). "Ver SQL" mostra e edita a consulta que o
  erp-vendas roda para o grupo: o SQL próprio (marcadores `:empresa`, `{filtros}`, `{busca}`) fica em
  `sys_grupos.config.pesquisas_sql.<pesquisa>`, só SELECT, testado antes de gravar e rodado em transação somente
  leitura; se falhar no erp-vendas, ele usa o padrão e registra no log. A aba "Raw" mostra o SQL final (só leitura,
  para copiar), com a primeira filial do grupo e a busca de exemplo no lugar dos marcadores. "Voltar Padrão" apaga o SQL próprio. "Criar Pesquisa" grava os campos do sistema (linhas sem tabela, chave do
  catálogo, lista em `PADRAO_PESQUISA`) para renomear, mudar a pesquisa ou desligar; "Voltar ao Padrão"
  apaga todos os campos da pesquisa no grupo. A coluna que um campo do sistema mostra (`usa`) nunca vira campo extra:
  no "Novo" ela aparece marcada "(campo do sistema: …)" enquanto a linha dele não existir no grupo, e gravá-la grava
  o campo do sistema.
- Configurações da empresa (`ConfiguracoesEmpresa.tsx`) abre pela ação "Configurações" da lista de Empresas, uma aba
  por assunto. Aba Certificados: o A1 (.pfx) da empresa em `sys_empresas_certificados` (um por empresa; o erp-nfe e
  o erp-nfs só leem dali, quem grava é o Master; senha em texto, como eles esperam). A senha é conferida antes
  (`server/certificado.ts`, cópia idêntica do erp-nfe, com `node-forge`) e nenhuma API devolve arquivo nem senha.
  Super: qualquer empresa; admin: só as do grupo dele. Cópia das tabelas antigas (`nfe_certificados`,
  `nfs_certificados`) em `../extras/2026-11-19_certificados_sys_empresas.sql`.
  Aba E-mail (SMTP) (`SmtpEmpresa.tsx`): as contas de envio da empresa em `sys_empresas_smtp` (SQL em
  `../extras/2026-11-24_smtp_sys_empresas.sql` e `..._smtp_finalidades.sql`), uma por finalidade (`FINALIDADES_SMTP` em
  `src/utils/listas.ts`: padrao, nfe, compras, crm_comercial, crm_suporte). Cada módulo usa a conta da sua finalidade
  e, sem ela, a `padrao` (o suporte do CRM passa antes pela crm_comercial): o erp-nfe (XML/DANFE, também os do
  erp-pdv), o erp-compras (cotações) e o erp-crm só leem dali; no erp-nfe ficaram só o assunto e
  a mensagem da NF-e. "Responder para" vai no Reply-To (no compras, o e-mail do comprador tem preferência). Senha em
  texto (os módulos autenticam com ela), nunca volta para a tela; em branco mantém a gravada. "Testar conexão" usa o
  que está na tela. Lista e formulário pelo `CadastroCrm` embutido; excluir apaga. Mesmas permissões do certificado.
  A leitura de respostas por IMAP (pesquisa de satisfação, ainda não portada do bm-crm) vai pedir `imap_host`/`imap_porta`.
  Aba Módulos (`ModulosEmpresa.tsx`, só o super): módulos que a empresa pode usar, em `sys_empresas_modulos` (script
  `../extras/2026-12-08_empresas_modulos.sql`; nenhum = todos; o super entra em todos). O lançador esconde os outros e
  cada módulo recusa o acesso direto (login, `/api/entrar` e sessão aberta, em até 1 min) pelo `server/moduloLiberado.ts`
  dele, que também confere o `sys_usuarios_modulos` do operador. O arquivo se repete (muda a `SIGLA`) em vendas, compras,
  estoque, financ, producao, pdv-admin, crm, b2b/admin e report: mudou a regra, mude em todos e no `modulosDoUsuario`.
  Caixas do PDV (`pdv_caixas`: token, usuário, TEF, série, balança, impressora) saíram daqui em 02/12/2026: são
  cadastrados no módulo PDV - Admin (`D:\projetos\erp-pdv-admin\code`, sigla `PDVA`).
  Aba Imagens do PDV (`ImagensPdvEmpresa.tsx`): vitrine da tela de venda do erp-pdv em `pdv_imagens` (SQL em
  `erp-pdv/code/extras/2026-11-20_pdv_imagens.sql`): imagem, texto opcional sobre ela, período (início/fim vazios =
  sem limite), ordem e ativo. A imagem é reduzida no navegador (WebP até 1200 px) e vai em base64 (rota com limite
  de 4 MB); só sai pela rota da própria imagem, nunca na lista. Excluir apaga (imagem não tem movimentação).
  `DateField.tsx` é cópia do erp-pdv (import do `INPUT_CLASS` trocado para `./FormCrm`).
- Desenvolvedor (menu Cadastros, só o super): empresa desenvolvedora e arquitetura do PAF-NFC-e em `sys_paf`, uma
  linha só (`id = 1`) para todo o ERP; o erp-pdv lê dali o Menu Fiscal, o U2 do Arquivo I e o arqBD/arqSist do XML.
- Tabelas: Grupos → `sys_grupos`; Empresas → `sys_empresas`; Usuários → `sys_usuarios` + `sys_usuarios_empresas`
  (empresas liberadas); Perfis → `sys_perfis`; Módulos → `sys_modulos`. Excluir grupo, empresa ou usuário é lógico
  (`ativo = 0`); perfil (sem `ativo`) é apagado, e a chave estrangeira recusa se estiver em uso. O código 0 é válido
  (era o da demonstração, apagada do `bmerp_000000` em 09/12/2026: a demonstração agora é o `bmerp_999999`; cópia das
  linhas em `D:\projetos\backups_banco\2026-12-09_demo_bmerp_000000.sql`).
- O usuário tem `grupo_id` (SQL em `../extras/2026-11-10_usuarios_grupo.sql`). A empresa principal (`empresa_id`,
  lida no login dos outros sistemas: não remover) e as empresas liberadas precisam ser desse grupo.
- Componentes padrão: `ConfirmDialog`, `AvisoErro`/`Toast` (canto inferior direito), `MenuAcoes`/`BotaoAcao`, `Toggle`.
  `RodapeSistema` no pé da aba Master (versão, base, grupo, filial e usuário; `/api/rodape`), igual ao dos módulos (erp-vendas).
  `ListaCrm` e `MenuAcoes` são cópia dos do erp-vendas (olho e modo botões na coluna Ações, grade "ambas", posições fixas
  com `Vazio`), com dois acréscimos: clique na coluna Ações seleciona a linha (`onClickCapture`, como no erp-estoque) e
  título de coluna cortado mostra o nome na Dica (como no freteMicar). Mais de 4 ações: `acoesEmMenu` no `CadastroCrm`.
  Ação cuja primeira palavra não cabe no botão de 62 px leva `rotulo` (Configurações → "Config").
- Cada app tem ícone e cor próprios (`src/utils/apps.ts`, pela sigla do `sys_modulos`): o mesmo no logo do menu do
  app, no card de Módulos e na aba. O logo dos outros apps repete à mão o daqui (Estoque: `Package` em esmeralda).
- Sessão sem estado (`server/sessao.ts`): token HMAC com `SESSION_SECRET` (obrigatório, ≥ 32 caracteres), válido por
  12 h, guardado no `sessionStorage` (termina ao fechar o navegador). "Manter Conectado" no login (toggle; a escolha fica em
  `localStorage.bmmaster_manter`): token de 30 dias no `localStorage`, continua ao reabrir até vencer ou Sair (`src/utils/session.ts`).
  O login tem `name`/`autoComplete` nos campos e chama `navigator.credentials.store` para o navegador oferecer salvar a senha. O login já vem com o último
  usuário que entrou neste navegador (`localStorage.bmmaster_ultimo_login`) e a senha lembrada: o login devolve `lembrete`
  (a senha cifrada pelo servidor e presa ao login, `cifrarLembrete`/`abrirLembrete` do `server/sessao.ts`), guardado em
  `localStorage.bmmaster_lembrete` e mandado no lugar da senha (o campo mostra só pontinhos; a senha em texto nunca fica no
  navegador). Recusado (senha trocada, outro login), some e o login pede a senha. Com os dois lembrados, o foco vai para Entrar. Leva login:senha cifrados (AES-GCM) só porque os módulos recebem
  `user=base64(login:senha)`: o link é montado no servidor (`/api/modulos/:id/link`) e a senha não chega ao navegador.
- Entrada automática nos módulos: o link leva `user`, `g` (grupo do usuário), `e` (empresa principal), `tema`
  (`light`/`dark`, o modo do Master: o módulo abre igual; vale também para o módulo aberto por outro, `bm:abrir-modulo`, em
  que o Master acrescenta o `tema` no link, e fora do Master o módulo que abre manda o próprio modo, `comTema` do `lib/api.ts`) e `volta` (endereço do Master). O módulo entra sem login (no bm-estoque, `sys_modulos.url` = `<estoque>/api/entrar`); em
  erro, volta para `<Master>/?erro=<mensagem>`: o Master fecha a aba do módulo e mostra o aviso (sem o Master de
  origem, mostra ali mesmo). O módulo só aceita `volta` do `MASTER_URL` do .env dele.
- Módulos abrem em abas do próprio Master (`BarraAbas` no topo + `iframe` por módulo, no `App.tsx`): clicar num
  módulo já aberto só ativa a aba; as abas ficam carregadas ao trocar; Sair fecha todas. O ícone ↗ da aba abre o
  módulo numa aba do navegador (para módulo que não funcione em iframe). Sair dentro do módulo fecha a aba dele, sem
  ir para o login: o módulo (aberto com `master=1`) manda `postMessage({tipo: 'bm:fechar-modulo'})` ao Master (no
  bm-estoque, `lib/origemMaster.ts`).
- Banco do ERP por login (`server/banco.ts`, cópia idêntica em todos os apps; teste `npx tsx server/banco.test.ts`):
  `bmsoft.login_banco` (script `D:/projetos/sqls/bmsoft/2026-12-08_login_banco.sql`) tem só as exceções; login fora dela
  abre o `MYSQL_DATABASE` (`bmerp_000001`). A demonstração é o `bmerp_999999`: o `url` dos módulos dela é o de produção
  (cliente pode testar) e o localhost fica em `sys_modulos.url_debug`, que o Master usa só para o login com
  `bmsoft.login_banco.debug = 1` (`loginEmDebug`; script `D:/projetos/sqls/2026-12-14_sys_modulos_url_debug.sql`). O banco vai na sessão ou no token assinado e
  vale para a requisição inteira: o `pool` já é o do usuário. O login é único entre os bancos e o cadastro de usuários mantém
  a tabela (`registrarLogin`; o do erp-lite também). Todo ALTER roda em todos os bancos.
  O mesmo id existe em cada banco: cache em memória por id leva `bancoAtual()` na chave; id mandado a outro app (token,
  `X-Empresa-Id`, link público) vai com `refBanco` e é lido com `lerRef` (no padrão, o número de sempre; nos outros,
  `bmerp_999999:123`, que app não adaptado recusa). Quem chega só com um token, sem login (proposta do CRM, caixa do PDV,
  chave de API do Bancos), é achado com `acharBanco`.
  Adaptados: Master, vendas, compras, estoque, financ, producao, pdv-admin, pdv, crm, b2b/admin, nfe, nfs, bancos, lite e report.
  Só no banco padrão: cron, timers, webhooks (WhatsApp, D4Sign, Meta, mensagens) e o portal do comprador (b2b/client).
  App novo: inclua a sigla em `COM_BANCO_POR_LOGIN` (`server/app.ts`); fora dela, não abre para quem é de outro banco.
- Login igual ao do bm-estoque: `sys_usuarios.login` + `senha_hash`. Senha em branco no banco = primeiro acesso (grava
  a digitada); senhas legadas (texto, md5, sha) passam para bcrypt. O usuário é relido do `sys_usuarios` a cada
  requisição (desativado, nível ou grupo trocado, vale na hora). Ninguém muda o próprio nível nem se inativa.
- `sys_usuarios.nivel` (enum): **super** = tudo, todos os grupos; **admin** = só do próprio grupo (`doGrupo()` no
  servidor filtra as listas): grupo e empresas só vê (`somenteLeitura` no CadastroCrm; gravar grupo e empresa é só do
  super), e cadastra os usuários e os perfis do grupo (sem ver nem criar super); **user** = só a tela de Módulos, sem o
  menu lateral, com os módulos que o perfil libera, menos os que a lista do cadastro dele não marca
  (`sys_usuarios_modulos`, script `../extras/2026-11-29_usuarios_modulos.sql`; nenhum = todos; liberar um módulo libera
  os filhos, e os pais aparecem para chegar até eles; o admin vê todos os da empresa e o super, todos).
- Perfis são de cada grupo (`sys_perfis.grupo_id`, nome único no grupo; script `D:/projetos/sqls/2026-12-10_perfis_por_grupo.sql`,
  que copiou os perfis globais para cada grupo). `sys_perfis.acessos` (JSON): `{ <modulo_id>: "*" | [opções do menu] }`
  (módulo fora = bloqueado; `*` = menu inteiro; NULL = tudo), com as chaves do `TELAS_MODULOS`. Vale só para o nível
  user (`acessosDoPerfil` no servidor): o lançador some com o módulo, o organograma apaga o card de tela fora da lista
  (`telas` no GET) e cada módulo esconde a opção do menu e recusa a entrada (`opcoesDoPerfil` e `perfilLibera` no
  `server/moduloLiberado.ts` deles; NF-e, NFS-e e Bancos: `server/perfilOpcoes.ts`). O perfil do usuário precisa ser do
  grupo dele (conferido no servidor). Módulo novo ou opção nova no menu: acrescente no `TELAS_MODULOS`.
- Nenhuma API devolve senha ou hash. No cadastro de usuário, senha em branco: na inclusão, definida no primeiro
  acesso; na edição, não altera.
- `sys_usuarios.config` (JSON) guarda as configurações do usuário para todos os módulos; o Master ainda não lê nem
  grava esse campo.
- CNPJ gravado sem pontuação e validado em `src/utils/cnpj.ts` (aceita o CNPJ alfanumérico); CEP e telefone só com
  dígitos (`src/utils/formato.ts` formata na tela).
- Não há criação automática de tabelas.
