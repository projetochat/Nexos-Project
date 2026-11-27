# Trixus — regras de estabilização aprovadas

## Política permanente — limpeza após deploy, autorizada em 23/11/2026

O usuário determinou que **todo deploy autorizado, a partir desta decisão, inclua o procedimento de limpeza das imagens e arquivos antigos**. Após validar a nova versão, retirar imagens/contêineres aposentados, transportes, contextos de build, temporários e cache sem uso, além dos backups de produção efetivamente substituídos. Manter Trixus produção e HML atuais, GLPI e todas as suas dependências, dados e configurações; entre os backups de produção substituídos, reter somente o último conjunto completo, autenticado e recuperável (banco + arquivos + configuração), com os recursos necessários à recuperação. Cofres ativos não são backups descartáveis. Deploy HML não substitui nem autoriza apagar o último backup válido de produção.

Preservar o retorno imediato até concluir a validação. Antes de excluir recursos antigos, encerrar suas dependências de retomada sem enfraquecer os guards, validar o backup que ficará retido e conferir referências/montagens/processos. Se necessário à recuperação, preservar ou arquivar o artefato fora da VPS de forma cifrada e verificada antes de retirar o original. Aplicar manifesto exato e gerenciadores oficiais; não apagar containerd manualmente nem fazer prune genérico de volumes. Volumes/bancos/dados ativos ou de origem incerta exigem prova de descarte seguro e decisões adicionais quando indispensáveis; esta política não autoriza reset, perda de dados ou transferência sensível não autorizada.

Registrar espaço antes/depois e o que foi removido, preservado ou bloqueado. Não alegar limpeza integral com pendências. Esta regra cria a rotina permanente de encerramento dos próximos deploys e substitui apenas a ausência de política automática registrada nas limpezas pontuais anteriores; não autoriza publicar uma versão por si só, ampliar o alvo do deploy ou interferir no GLPI. Procedimento: `docs/operacao/retencao-apos-deploy.md`.

## Complemento de retenção — 23/11/2026

O usuário dispensou a retenção de backups de dados do Trixus HML e solicitou limpar os caches descartáveis da VPS ao concluir a limpeza. Isso não autoriza remover bancos/arquivos em uso, cofres ativos, configurações ou recursos essenciais de recuperação. Backups temporários durante uma publicação podem permanecer até concluir sua validação segura. Preservar o último conjunto completo de produção e a última cópia dos componentes auxiliares não cobertos por ele. Cache de pacotes e de compilação sem uso deve ser removido por seus gerenciadores; não limpar Redis, sessões, filas ou cache de memória do sistema como se fossem arquivos obsoletos.

## Exceção autorizada — preparação para produção, 22/09/2026

Nesta etapa, o usuário autorizou consultar Git/GitHub, integrar a main preservando as funcionalidades locais, resolver conflitos e fazer commits locais na branch de trabalho. Esta autorização substitui a restrição anterior de não usar Git somente para esta preparação. Não enviar para main, fazer merge de PR ou executar deploy. Não alterar serviços da VPS; preservar o isolamento do GLPI. Verificações e migrações de teste devem usar recursos descartáveis, nunca banco de produção. Não desativar verificações, aumentar limites de erros ou enfraquecer testes para obter aprovação. As demais decisões abaixo permanecem vigentes.

## Fonte da verdade

Central: https://app.notion.com/p/3cf8a380df0581c0aa5afa1a9c813863

Plano aprovado pelo usuário nesta conversa, em 21/09/2026. A documentação antiga em `docs` pode misturar histórico e estado atual. Não a tratar como evidência suficiente. Referência local inicial: `C:\dev\preservacao-20260921\segundo-cerebro`.

## Restrições obrigatórias

- Preservar interface, textos, navegação, contratos e fluxos existentes.
- Corrigir bugs que mudem comportamento somente após definir o resultado correto com o usuário.
- Trabalhar localmente, sem comandos Git, commits, branches, worktrees, pushes ou deploy. Comparar arquivos e hashes diretamente. Documentação no Notion está autorizada.
- Preservar backup antes das alterações e documentar retorno. O backup inicial está em `C:\dev\preservacao-20260921`; verificar relatórios e lacunas antes de confiar na recuperação.
- Usar subagentes para subtarefas independentes e delimitadas de inventário, auditoria e revisão. Revisar suas conclusões; afirmações de agentes não substituem provas.
- Entregar apenas com objetivo, justificativa, evidências, verificações executadas, limitações e recuperação. Não alegar teste aprovado sem executá-lo.
- Não remover código apenas por parecer genérico ou sem uso. Demonstrar dependências e impacto.
- Manter mudanças pequenas. Não misturar correções, atualização de dependências e reorganização ampla.
- Não publicar `.env`, credenciais, dados pessoais ou dumps no Notion.
- Não rodar verificação geral, seeds, resets, migrações ou E2E contra os bancos correntes. Conferir isolamento de banco, Redis, arquivos e integrações antes. `scripts/verify.mjs` inclui migrações e testes que alteram estado.

## Plano — preservar a ordem

1. Mapear o sistema antes de alterar.
2. Registrar o comportamento que precisamos preservar, inclusive referências visuais.
3. Fazer auditoria por área, exigindo evidências.
4. Priorizar pelo risco: P0 crítico, P1 alto, P2 médio, P3 baixo.
5. Corrigir em ciclos pequenos e verificáveis, com retorno documentado.
6. Manter regras para o uso de IA e atualizar a documentação com provas.

## Decisão D-001 — permissões individuais

O usuário confirmou em 21/09/2026 que a suspensão de permissões individuais é uma decisão temporária aprovada. Preservar o comportamento de `AuthService` e `PermissionsGuard` que concede a lista de permissões nessa condição. Não ativar controle granular automaticamente nem classificá-lo como bug.

Essa exceção não autoriza remover isolamento entre organizações, vínculo ativo, revogação de sessão ou escopo de instâncias/departamentos. Alterar a exceção exige nova autorização explícita do usuário.

## Integridade documental

As regras aprovadas não podem ser alteradas autonomamente. Registrar nova decisão datada quando o usuário autorizar alteração. Mapas, diagnósticos e testes devem refletir novas evidências e preservar histórico. Separar observado em código, testado, hipótese, decisão aprovada e pendência. Não apresentar inventário inicial como auditoria concluída ou sistema pronto para produção.

## Decisões adicionais aprovadas — 21/09/2026

- D-003: se a gravação do histórico de chamado falhar, cancelar também a alteração. Manter aparência e fluxo de sucesso. Alterações de dados e seu histórico devem ser atômicos; efeitos externos precisam de tratamento próprio.
- D-004: cadastro de atendente não pode substituir senha, nome ou estado de conta global existente em outra empresa. Rejeitar o cadastro e exigir fluxo explícito de convite/vínculo. Não confundir convite com autorização de redefinir credenciais sem prova de posse.
- D-005: recuperar campanhas após falha de fila ou erro transitório comprovadamente anterior à criação da mensagem, mantendo proteção contra duplicação. Resultado de envio/commit ambíguo não autoriza reenviar automaticamente.
- D-006: revalidar vínculo/sessão ativa nas rotas de perfil e empresa e aplicar escopo de instância em leads. A suspensão de permissões individuais D-001 permanece vigente.
- D-007: funcionalidades ainda não implementadas (executores de agendamentos/automações, agente de IA e persistência de configurações) ficam em backlog separado; concluir esta entrega pelo escopo das correções verificadas, sem apresentá-la como certificação integral do sistema.
- D-008 (01/10/2026): como solução paliativa, a criação e a visibilidade de chamados não são restringidas pelos departamentos do atendente ou do contato. Um atendente autorizado a criar chamados pode vinculá-los a qualquer departamento ativo da própria empresa, e usuários com acesso a chamados podem visualizar os chamados da empresa. Preservar obrigatoriamente o isolamento entre tenants e as permissões de acesso a chamados. Uma futura retomada do escopo por departamento exige nova decisão explícita e deve tratar criação e visibilidade em conjunto.
- D-009 (01/10/2026): o usuário substituiu explicitamente a suspensão temporária de permissões da D-001 por autorização granular baseada no Perfil de Acesso. Perfis comuns recebem apenas as permissões atribuídas; o Administrador da tenant mantém o catálogo completo. Um editor só pode adicionar ou remover permissões que ele próprio possui. Preservar vínculo ativo, revogação de sessão, isolamento entre tenants e escopos de instância/departamento.
- D-010 (01/10/2026): Chat é módulo obrigatório de toda tenant. Campanhas e Chamados podem ser habilitados individualmente no Platform; quando desabilitados, menu, configuração de permissões e operações backend do módulo ficam indisponíveis, sem apagar dados. Chamados desabilitado também oculta Gerar Chamado no Chat. Limites individuais são sobrescritas da tenant e não alteram o plano-base; remover a sobrescrita restaura a herança do plano.
- D-011 (19/10/2026): o usuário cancelou explicitamente a alteração de cor prevista na Demanda 09 do PACK 09. Os balões de mensagens enviadas no Chat devem permanecer com a cor azul atual. Não alterar para verde sem nova autorização explícita.
- D-012 (22/10/2026): no Portal do Cliente, o perfil de acesso do contato passa a definir conjuntamente criação, visibilidade e interação com chamados. Acesso Full vê e interage com todos os chamados do próprio cliente e escolhe um departamento ativo desse cliente ao criar; Gerente vê e interage com todos os chamados do seu departamento de lotação; Colaborador vê e interage somente com os chamados em que é o solicitante. A filial de lotação é uma classificação obrigatória para todos os perfis. Gerente e Colaborador também exigem departamento de lotação ativo. Esta decisão substitui a abrangência da D-008 somente para usuários `customer_portal`; a política tenant-wide da D-008 permanece para atendentes internos.
- D-013 (23/10/2026): o acesso ao Portal do Cliente é um vínculo independente do cadastro global do contato e da membership interna. A mesma identidade pode manter acesso interno e possuir múltiplos vínculos de portal, inclusive para clientes distintos na mesma tenant, reutilizando o mesmo e-mail ou alias. Após validar a credencial, havendo mais de um destino válido, o login deve exigir a seleção explícita da organização/cliente antes de criar a sessão. A sessão, o convite, a revogação e o escopo de chamados devem carregar o vínculo de portal escolhido, sem substituir ou ampliar a membership interna e sem afetar os demais vínculos. A repetição do identificador representa a mesma identidade; não autoriza duas identidades independentes a compartilharem credenciais ambíguas.

- D-014 (28/10/2026): o usuário confirmou que o Chat passa a ser opcional na configuração de módulos da tenant no Platform. O wizard atual pertence ao Chat e só é exigido quando esse módulo estiver habilitado. Sem Chat, o wizard e seus bloqueios específicos não devem impedir os demais módulos; o progresso de onboarding e os dados existentes devem ser preservados para eventual reativação. Esta decisão substitui a obrigatoriedade do Chat na D-010; as regras dos demais módulos, permissões, vínculo ativo, sessão e isolamento entre tenants continuam vigentes.

Provas, backups por alteração e limitações em `C:/dev/preservacao-20260921/fechamento`. Testes com mocks não certificam entregas reais; persistir agendamento/regra não comprova que exista executor. Não tratar telas introdutórias ou controles sem persistência como funcionalidades concluídas.

## D-015 — ativação e base limpa local autorizadas em 06/11/2026

O usuário autorizou explicitamente ativar a candidata validada das fronteiras e reiniciar a base local de testes, mantendo somente o acesso à plataforma Central; as tenants serão criadas manualmente por ele. Esta autorização substitui, exclusivamente para o ambiente local identificado por marcador e recursos próprios, as restrições de deploy/reset necessárias a esta operação. Preservar software para retorno, catálogos de localização/permissões, controles técnicos e as instâncias Evolution existentes; não criar tenants, planos, clientes ou usuários demonstrativos. Manter o acesso atual do administrador Central. Segredos devem ser transferidos somente em memória/tmpfs, sem novas cópias em disco. HML, produção, VPS e GLPI permanecem fora da autorização. Registrar evidências da ativação e da limpeza; não reutilizar contra a base limpa as provas históricas que produzem dados.

## D-016 — associação explícita da Trixus existente em 06/11/2026

O usuário confirmou usar a tenant Trixus já criada como raiz da plataforma, preservando todos os cadastros e conversas. A associação administrativa local pode criar/reutilizar o vínculo operacional ativo da identidade Central necessário a esse acesso, sem mudar credenciais ou excluir vínculos existentes. Usar o registro de raiz e o catálogo atual de módulos; não alegar descoberta automática de serviços futuros nem isolamento físico por tenant. A correção de foto colada deve preservar prévia e envio explícito pelo usuário, mantendo validação de MIME e limites no backend. Não enviar mensagens externas de teste. HML, produção, VPS e GLPI permanecem fora do escopo.

## D-017 — publicação modular e base limpa de homologação, 06/11/2026

O usuário confirmou explicitamente preparar e publicar na homologação com a base limpa. Esta decisão autoriza a preparação, verificação e aplicação necessárias exclusivamente na HML, incluindo substituição do fluxo monolítico por publicação modular, referência de retorno de software e limpeza/provisionamento do ambiente HML identificado. Não transportar dados ou credenciais de teste locais; preservar a separação de Central e tenant raiz. Não usar o publicador monolítico como se entregasse a arquitetura modular. Produção, GLPI e dados/serviços locais permanecem fora do escopo. Não executar reset antes de validar alvo, pacote, recursos, caminho de retorno e acesso administrativo necessário. As demais restrições e pendências permanecem vigentes.

## D-018 — publicação HML no perfil atual com risco de capacidade aceito, 07/11/2026

O usuário decidiu aplicar a HML modular da forma atual na VPS existente, mesmo com possível impacto de capacidade, e desligar a HML se ocorrerem problemas. Esta decisão autoriza prosseguir sem exigir previamente ampliação da VPS ou validação de um perfil menor. Não apresentar a capacidade como certificada, alterar os resultados dos gates, reduzir proteções ou aumentar limites de erros para obter aprovação. Preservar o perfil atual e registrar o risco aceito separadamente dos resultados técnicos. Preparar desligamento somente dos recursos HML, sem apagar volumes ou dados. A aceitação do risco de disputa de recursos não autoriza modificar, parar ou resetar produção/GLPI. Continuam obrigatórios o alvo HML identificado, pacote modular verificado, segredos próprios, validações funcionais, limpeza D-017 e caminho de retorno.

## D-019 — retomada HML e acesso à raiz para testes, 07/11/2026

O usuário solicitou explicitamente iniciar novamente a HML parada por ele, deixá-la funcional para os testes e informar os acessos da Central e da raiz Trixus. Esta decisão autoriza a retomada controlada dos recursos HML preservados, recuperação de segredos em memória/tmpfs a partir do vault cifrado existente, reconciliação/readmissão dos processadores e inicialização da tenant raiz Trixus necessária a esse acesso. Preservar o acesso atual da Central, usar identidade existente quando compatível com o fluxo aprovado e não copiar credenciais/dados locais para HML. Não repetir reset/bootstrap de banco inicial, apagar dados ou enviar mensagens externas de teste. Usar somente configurações de homologação; produção, GLPI e recursos/dados locais permanecem fora da alteração. Registrar a política inicial de limites usada na raiz com referência ao preset existente do sistema, mantendo edição pela Central; não apresentar capacidade como certificada nem declarar integrações externas aprovadas sem prova.

## D-020 — Central como módulo exclusivo da raiz, 09/11/2026

O usuário aprovou e solicitou executar a incorporação da Central à tenant raiz Trixus, com a mesma tela/login/sessão operacional, uma única entrada Central na sidebar e autorização por Perfil de Acesso no frontend e backend. Preservar cadastros e funções administrativas existentes, sem apagar dados, mudar senhas ou promover administradores de tenants clientes. Somente a raiz registrada pode conceder/usar permissões Central; perfis comuns exigem grants explícitos e o administrador da raiz segue o catálogo integral conforme D-009. A Central permanece administrável independentemente do wizard do Chat; a exceção é exclusiva das rotas protegidas da Central e não conclui nem libera o Chat. Preservar serviços separados, isolamento, revogação e auditoria. A aprovação substitui as restrições anteriores de navegação/contexto apenas no necessário à Central integrada. Não autoriza produção/GLPI, reset ou envio de mensagens externas.

## D-021 — Cadastros unificados e Campanhas dentro do Chat, 09/11/2026

O usuário solicitou implementar e disponibilizar primeiro em DEV, sem publicar na HML, uma tela única de Cadastros com agrupadores Geral, Chat, Chamados e Assinaturas. Clientes e os demais cadastros compartilhados devem permanecer disponíveis conforme o perfil, independentemente da ativação dos módulos ou do wizard específico do Chat. Reutilizar os cadastros/formulários e seus dados, preservando links existentes, permissões, sessão e isolamento; não confundir Clientes operacionais com os clientes administrativos da Central. Não criar controles fictícios para cadastros ainda inexistentes.

Campanhas passa a ser recurso do Chat na navegação, configuração e autorização efetiva: Chat desabilitado também impede Campanhas, inclusive processadores. Preservar bits, dados, limites e identificadores comerciais legados para reativação/compatibilidade; não conceder licenças ou permissões novas automaticamente. Esta decisão substitui a independência funcional de Campanhas descrita em D-010 somente nesse ponto. Serviços/processadores técnicos podem continuar separados. HML, produção e GLPI não integram esta entrega; nenhum reset ou transporte de dados do destino remoto está autorizado.

Em resposta à perda do banco temporário após a queda de energia, o usuário escolheu explicitamente criar um DEV novo e isolado, com armazenamento persistente, tenant raiz Trixus e acesso administrativo. Essa autorização não permite reutilizar/apagar a base local antiga nem alterar as instâncias Evolution existentes. O provisionamento deve conter apenas a raiz, a identidade administrativa e os catálogos/controles necessários, sem dados demonstrativos.

## D-022 — Clientes da Central unificados ao Geral da raiz, 09/11/2026

O usuário aprovou executar a unificação: Customer da tenant raiz registrada é a fonte dos dados cadastrais comuns; a Central seleciona esse cliente e conserva somente a relação comercial/liberação da tenant. Preservar IDs PlatformClient usados em assinaturas, faturas, tenants e histórico, com RootCustomerLink explícito; não mesclar automaticamente por e-mail, documento ou nome. Os cadastros das demais tenants permanecem isolados. Cancelar uma relação comercial não cancela o cliente Geral nem seus acessos ao Portal/Chamados. O destinatário/responsável pelo acesso administrativo permanece dado protegido da Central, sem alteração por simples edição do e-mail Geral. Dados comuns são editados em Geral conforme contacts.\*, sem conceder essas permissões aos perfis Central automaticamente. Preservar vínculos/históricos e impedir arquivamento do cliente Geral enquanto vinculado à Central.

A execução deve ser validada primeiro no DEV persistente identificado; o usuário informou que disponibilizará acesso HML para publicação posterior. Está autorizada a preparação/publicação desta atualização exclusivamente na HML após alvo, pacote, acesso, reconciliação de cadastros e retorno validados. Preservar dados existentes; não repetir limpeza/reset D-017, bootstrap ou envio de mensagens externas. Produção/GLPI permanecem fora do escopo. Esta decisão substitui D-021 apenas na separação dos clientes administrativos da Central.

## D-023 — continuidade até conclusão do trabalho autorizado, 13/11/2026

O usuário determinou registrar permanentemente que o agente deve avançar até concluir o trabalho já autorizado, incluindo correções, verificações e documentação necessárias, sem encerrar a execução aguardando um novo comando de continuação. Interromper para participação do usuário somente quando faltar informação, decisão ou autorização indispensável, houver bloqueio real que impeça progresso seguro ou o usuário pedir para parar. Essa orientação não amplia o escopo autorizado nem permite ignorar proteções, publicar remotamente, inventar evidências ou declarar conclusão com pendências. Informar com clareza o resultado efetivo e os bloqueios comprovados.

## D-024 — Layout da Listagem de Cadastros, 13/11/2026

O usuário definiu que os pedidos “aplicar a configuração do layout da listagem de cadastros” e “aplicar a configuração da/do listagem de cadastros” referem-se ao mesmo combo completo, usando a tela compartilhada de Clientes como referência visual e funcional. Não interpretar como simples alteração de cabeçalho.

O padrão inclui: cabeçalho da tela com título, contagem e Novo cadastro; painel de busca com ícone e filtros pertinentes; alternância lista/cards com seleção destacada; tabela com cabeçalho, colunas, fontes, dimensões, alinhamento, altura de linhas, espaçamento e hover padronizados; avatar quando aplicável e situação identificada visualmente; ações Visualizar, Duplicar, Editar e Excluir com confirmação e permissões efetivas; rodapé integrado com “Mostrando X de Y”, quantidade10/25/50, página atual/total e anterior/próxima, mantendo texto e seletor na mesma linha; cards em três colunas no desktop, adaptados para tablet/celular; estados de carregamento, vazio e erro com tentar novamente.

Também fazem parte do combo os tamanhos/alturas de botões, ícones e campos, larguras adequadas, fontes, espaçamentos, bordas, arredondamentos, sombras, cores e estados normal/hover/foco/pressionado/desabilitado/erro, seguindo o design system existente e a referência Clientes. A apresentação deve ser confortável em celular/tablet/notebook/desktop, sem overflow da página; tabelas podem ter rolagem interna. Preservar dados, contratos, isolamento e autorizações; não criar ações fictícias ou conceder acesso novo. O nome do padrão não autoriza publicação remota, reset ou mudanças fora da tela solicitada. Ao aplicar, verificar as interações e a apresentação resultantes antes de declarar conclusão.

Complemento visual da D-024 aprovado em 13/11/2026: na apresentação em cards, seguir o CustomerCard de Clientes. Os cards ficam soltos em grade, sem um painel/balão externo envolvendo a grade; três por linha no desktop, adaptação para tablet/celular, inclusive quando há apenas um registro (não esticar o card por toda a linha). Usar preenchimento interno compacto, título e situação no topo, dados pertinentes com ícones/fontes/espaçamentos consistentes, avatar quando aplicável e ações alinhadas à direita no rodapé de cada card, separado por linha com margens internas. A paginação fica em barra própria abaixo da grade, separada dos cards e com “Mostrando X de Y” e seletor na mesma linha. Manter os mesmos tamanhos/estados/hover de botões e permissões da apresentação em lista.

Complemento da D-024 aprovado em 13/11/2026: o botão Duplicar deve ter no estado normal o mesmo fundo do botão Editar e dos demais botões de ação (surface-1); não usar um fundo surface-2 exclusivo para Duplicar. As diferenças de cor devem ocorrer nos estados de interação previstos pelo design system, preservando indicação destrutiva da ação Excluir. Conferir a cor computada, pois regras CSS globais por título/aria-label podem sobrepor as classes locais.

Complemento da D-024 aprovado em 13/11/2026: aplicar globalmente o fundo normal surface-1 a todos os botões Duplicar, inclusive variantes primárias/gradiente (remover imagem de fundo residual nesse estado), identificados por título, aria-label ou classe semântica. Botões de olho (Eye/EyeOff, visualizar/revelar/ocultar) usam hover verde: ícone/texto verde e fundo/borda suavemente verdes, sem gradiente residual; preservar estado normal, função, permissões e aparência desabilitada. Conferir claro/escuro e manter essa regra no combo Layout da Listagem de Cadastros.

Complemento da D-024 aprovado em 13/11/2026: nas confirmações de exclusão, o nome/identificação do registro deve aparecer entre aspas e em negrito (por exemplo, "Vale Exemplo" em elemento strong). Replicar para os registros, sem destaque fixo de um nome específico, preservando avisos, confirmação e comportamento de exclusão.

Complemento da D-024 aprovado em 13/11/2026: Limpar filtros deve ser botão compacto somente com ícone, sem texto visível, mantendo title/aria-label "Limpar filtros". Na apresentação em lista, paginação é rodapé integrado à tabela, sem vão nem bordas externas arredondadas independentes; na apresentação em cards, permanece barra separada abaixo da grade.

Complemento da D-024 aprovado em 13/11/2026: o botão Limpar filtros fica oculto quando nenhum filtro está aplicado e aparece somente enquanto houver filtro ativo. Ao limpar todos os filtros, volta a ficar oculto. Deve continuar somente com ícone e na mesma linha dos filtros; esta orientação substitui a apresentação desabilitada do exemplo sem filtros.

## D-025 — Dicionário de Elementos exclusivo da raiz, 13/11/2026

O usuário determinou que o Dicionário de Elementos, em Empresa, fica disponível exclusivamente no contexto da tenant raiz Trixus registrada. Exigir também a permissão de configurações; usuários Portal não acessam. Ocultar a aba e negar o acesso direto por query nas demais tenants. Usar o indicador/grants de raiz validados pelo servidor conforme D-020, nunca comparação de nome, slug ou ID fixo de ambiente. O dicionário é demonstrativo: exemplos locais, sem gravação em cadastros reais, integrações externas ou persistência de preferências reais da tenant/usuário.

Complemento da D-024 aprovado em 13/11/2026: o hover verde é exclusivo da ação Visualizar/Ver dos registros. Não aplicar ao olho de Mostrar foto, à prévia de foto nem aos controles de mostrar/ocultar senha. Esta orientação substitui a abrangência anterior de todos os ícones Eye/EyeOff; fotos e senhas mantêm seu estilo próprio.

Complemento da D-024 aprovado em 13/11/2026: o seletor de quantidade por página deve acompanhar o mesmo fundo visual do rodapé, sem uma caixa com preenchimento diferente. Aplicar aos rodapés que usam esse controle, preservando borda, seta, opções, tamanho e comportamento. Fundo transparente permite respeitar a superfície real de cada rodapé, inclusive as variantes de modal.

## D-026 — Configurações centralizadas por módulo, 13/11/2026

O usuário solicitou repaginar Configurações no padrão de botões de Cadastros: uma seção Geral e uma por módulo, um botão por contexto, substituindo a navegação vertical e as abas horizontais Empresa/Plataforma/Dicionário e administrativas. Preservar formulários, links antigos, permissões, isolamento e o Dicionário exclusivo da raiz. As seções e os parâmetros específicos dependem da liberação do módulo da tenant; sem Chat, por exemplo, não exibir sua seção nem abrir os respectivos contextos por links antigos. Não criar botões para parâmetros inexistentes.

Financeiro da própria tenant (sua assinatura, cobranças e pagamentos à Trixus) pertence a Geral, independentemente dos módulos contratados e respeitando a permissão existente; não confundir com o financeiro administrativo de Assinaturas. Padrão de Cadastros e Empresa saem dos atalhos de Cadastros/Geral; Numeração de Chamados sai de Cadastros/Chamados e permanece no módulo correspondente de Configurações. O acesso ao editor de menu compartilhado também sai de Cadastros e vira botão em Configurações/Geral, com nome completo “Configuração de Menu”, mantendo menu.configure e a autorização efetiva do servidor. Não transformar a configuração compartilhada em preferência individual nem salvar mudanças de menu apenas por abrir o editor. Entrega local, sem publicação remota.

## D-027 — ano com dois ou quatro dígitos nos protocolos, 13/11/2026

O usuário solicitou e determinou preservar para futuros módulos a opção de ano com 2 ou 4 dígitos em todo Controle de Numeração. Exemplo Ano + Sequencial: 2026.0001 ou 26.0001. Manter 4 dígitos como padrão para compatibilidade e permitir escolha explícita por tenant/módulo. A prévia, a configuração persistida e a emissão efetiva devem produzir o mesmo formato; não implementar apenas uma transformação visual. Aplicar aos formatos que contêm ano, incluindo personalizados. A largura do ano não altera a identidade completa dos períodos dos contadores, reinício, isolamento, sequências nem protocolos já emitidos. Preservar confirmação para mudanças em numeração já utilizada e proteção contra duplicidade. Controles de Numeração de novos módulos devem reutilizar essa regra e o mecanismo compartilhado, sem criar implementação divergente.

## D-028 — caminhos legíveis para telas e contextos, 13/11/2026

O usuário determinou adotar rotas de navegação sem seletores de tela/contexto em query string (como ?module=CHAT ou ?tab=plataforma), usando caminhos próprios e hífen quando necessário. Exemplos: /configuracoes/controle-numeracao-chat e /configuracoes/controle-numeracao-chamados. Aplicar aos novos módulos e ao revisar rotas existentes; atualizar atalhos e preservar redirecionamentos dos links antigos, permissões e contexto correto. O usuário esclareceu expressamente que esta regra se limita a telas e contextos: parâmetros técnicos de filtros, buscas, abertura de registros, autenticação e APIs devem ser preservados. Não remover ou substituir mecanicamente caracteres dos contratos HTTP.

## D-029 — contextos e nome próprio do administrador, 13/11/2026

O usuário confirmou que os atalhos de Configurações usam /configuracoes e os de Cadastros usam /cadastros. Campos Adicionais, Filas do Chat e Numeração do Chat ficam somente em Configurações; preservar permissões, módulos e redirecionamentos legados. Parâmetros técnicos de filtros, registros e APIs permanecem permitidos conforme D-028.

O usuário solicitou remover a seção Credenciais do Usuário Administrador de Empresa e apresentar o aviso informativo no Perfil do administrador. Somente o administrador da tenant, em sessão própria sem impersonação, pode alterar seu próprio nome no Perfil; demais perfis mantêm o nome protegido. A mudança deve atualizar a apresentação do vínculo atual, preservando a identidade global, nomes em outras tenants, e-mail e credenciais. Esta decisão não autoriza publicação remota ou alteração de senhas.

Complemento da D-026 aprovado em 13/11/2026: Financeiro da própria tenant passa a ser uma aba da tela Empresa em /configuracoes/empresas, com caminho direto /configuracoes/empresas-financeiro, preservando settings.manage e independência dos módulos. O usuário confirmou manter também o botão Financeiro em Configurações, abrindo essa aba diretamente. Preservar redirecionamentos dos caminhos anteriores.

Complemento da D-026 aprovado em 13/11/2026: a tela Empresa reúne as abas nesta ordem: Empresa, Financeiro, Padrão de Cadastros, Campos Adicionais, Configuração de Menu, Permissões e Dicionário de Elementos. Os botões em Configurações permanecem atalhos diretos para as abas. Preservar os grants específicos, o editor compartilhado por tenant e o Dicionário exclusivo da raiz. O usuário também solicitou retorno equivalente em Cadastros: “Todos os cadastros”, acima do conteúdo das telas /cadastros/\*, apontando para /cadastros.

Decisão de Produtos aprovada em 13/11/2026: o usuário confirmou que ProductsPage de /assinaturas/produtos é a tela correta para os acessos da raiz, inclusive pelo Cadastros. A rota canônica é /cadastros/assinaturas-produtos; menu e Cadastros devem abrir o mesmo componente/API de catálogo da plataforma, com central.access e platform.plans.read. Preservar ações e grants próprios. Não converter o catálogo operacional de tenants clientes em catálogo global nem migrar seus dados; os contextos comuns preservam a API e autorização existentes. O endereço anterior redireciona.

Complemento visual da D-024 aprovado em 13/11/2026: o usuário determinou usar o fundo normal dos botões do cadastro compartilhado de Clientes (surface-1) para Visualizar, Duplicar, Editar, Excluir/lixeira, Sair e Desligar/Desconectar. Aplicar globalmente às ações, inclusive Produtos e Planos, removendo gradientes residuais nessas ações. Preservar os hovers semânticos (Visualizar verde, Duplicar azul, Editar atenção, Excluir vermelho) e o comportamento. Não alterar controles de foto/senha nem botões de confirmação destrutiva. A lixeira de Produtos usa o mesmo tamanho36×36 e hover destrutivo; sua operação continua arquivamento. Esta confirmação substitui a proposta intermediária de herdar fundos diferentes por variante.

Complemento da D-024 aprovado em 13/11/2026: seletores Lista/Cards são controles de apresentação, não ações Visualizar registro. Preservar a variante ativa azul/gradiente e o hover original da variante inativa. A normalização do fundo de ações não se aplica aos controles aria-pressed.

Decisão de entrada dinâmica aprovada em 13/11/2026: / é a entrada de dashboards para usuários internos autenticados, exibindo o primeiro disponível na mesma ordem visual das abas (Admin, Chat, Chamados, Telemetria, Assinaturas). Exigir módulo habilitado e grant do perfil; Admin exige autorização Central da raiz. Aguardar módulos; erro de consulta não autoriza montar indicadores. Sem dashboard permitido, mostrar mensagem sem conteúdo restrito. Preservar URLs específicas e seleções explícitas sem fallback indevido, Portal separado e wizard apenas quando a aba efetiva é Chat.

Decisão de Clientes por contexto aprovada em 13/11/2026: /chamados/clientes e /assinaturas/clientes devem montar o mesmo cadastro compartilhado directory/customers, preservando a URL de cada módulo, formulários, APIs, IDs, vínculos e permissões contacts.\*. Não duplicar tabelas ou criar fichas por módulo. Acrescentar Clientes ao agrupador Chamados da sidebar, usando /chamados/clientes; o acesso de Clientes em Assinaturas usa /assinaturas/clientes. Respeitar módulo liberado e contacts.read, sem exigir acesso Central para esse cadastro compartilhado nem bloquear pelo wizard do Chat. Classificação funcional mais fina por módulo/produto será definida posteriormente pelo usuário.

Decisão de abas de Clientes por contexto aprovada em 13/11/2026: as abas Filiais, Departamentos e Contatos do cadastro compartilhado ficam disponíveis somente em /chamados/clientes. Suprimir essas abas nos acessos Geral, Assinaturas, Telemetria e demais contextos. Quando restar apenas Geral, remover também sua barra/aba e apresentar diretamente os campos. Preservar dados, vínculos, formulários gerais, APIs e permissões; não excluir estruturas do banco. Não carregar seções específicas ocultas.

## D-030 — execução em fila e status visível, 13/11/2026

O usuário determinou como padrão: novas demandas não interrompem a atividade corrente. Concluir a atividade em andamento antes de iniciar a próxima; acrescentar cada nova demanda ao final da fila pendente. A cada nova demanda, responder com a lista da sessão identificando concluídas, em andamento e pendentes, incluindo a nova no fim. Preservar a fila entre turnos/compactações e avançar autonomamente quando não houver bloqueador. Apenas pedido explícito de prioridade, pausa, cancelamento ou substituição muda a ordem. Correções/clarificações da atividade atual continuam nela, sem criar uma tarefa substituta. Não marcar concluído trabalho apenas implementado sem a validação/ativação exigida.

Complemento da D-030 aprovado em 13/11/2026: no encerramento de cada sessão/execução de trabalho, apresentar a lista atualizada de concluídas, em andamento e pendentes, destacando o que foi efetivamente concluído naquela execução. Não omitir pendências nem tratar implementação sem verificações/ativação exigidas como concluída. O relatório também deve aparecer após cada nova demanda, acrescentando-a ao final da fila quando for uma nova atividade.

Complemento da D-030 aprovado em 13/11/2026: os comandos “atualização de status”, “me atualize” e solicitações equivalentes devem devolver a listagem atualizada de atividades concluídas, em andamento e pendentes da sessão. São consultas de acompanhamento: não interrompem, cancelam ou substituem a atividade corrente nem alteram a ordem da fila.

## D-031 — campos adicionais por tabela e variáveis separadas, 13/11/2026

O usuário solicitou estender a funcionalidade existente de Campos Adicionais de Contatos ao cadastro compartilhado de Clientes. Cada definição seleciona a tabela Contatos ou Clientes; a listagem apresenta e filtra esse alvo. Preservar definições e valores legados de Contatos, isolamento entre tenants, validação e permissões existentes; não transportar valores automaticamente entre alvos. A variável pública usa contato.campo ou cliente.campo para evitar ambiguidade, preservando compatibilidade das variáveis legadas de Contatos. Clientes exige contexto explícito e não pode usar valores de Contatos como fallback. Validar em recursos descartáveis antes de ativar no DEV; HML, produção e serviços externos permanecem fora deste trabalho.

Demandas subsequentes aprovadas, ainda sujeitas à fila D-030: criar Dicionário de Tabelas exclusivo da raiz registrada e do perfil autorizado, com tabelas, campos, telas e rotas; remover a aba/atalho Permissões de Empresa sem remover Perfis de Acesso ou controles de autorização; permitir avanço explícito e irreversível da sequência em Controle de Numeração com aviso/confirmacão, rejeitando números existentes, regressão e colisões concorrentes, preservando emitidos; permitir somente ao administrador da própria tenant, raiz ou cliente, atribuir o perfil Administrador a outros usuários da mesma tenant, preservando regras para os demais e sem conceder poderes Central a tenants clientes. O registro desta autorização não certifica implementação ou ativação dessas demandas.

Complemento operacional autorizado em 13/11/2026: após recusar inicialmente, o usuário confirmou explicitamente a recuperação excepcional somente do executor legado da falha local de Campos Adicionais. A conta compartilhada postgres não será declarada aposentada. Exigir identificação exata do holder, ausência de processos/clientes do executor e transações preparadas, integridade de catálogo/histórico/checksums e recibo auditável que registre a exceção. Não modificar o reconciliador padrão ou liberar outros holders por essa exceção. Nas próximas migrações DEV usar executor exclusivo temporário, retirando LOGIN e senha ao terminar; preservar credenciais administrativas existentes, dados, HML e produção. Esta autorização substitui a resposta anterior de manter a trava exclusivamente para esta ocorrência.

Complemento explícito da D-030, confirmado novamente pelo usuário em 13/11/2026: toda atualização de status, resposta a nova demanda e encerramento de execução deve apresentar a lista acumulada COMPLETA das atividades desta sessão, separada em Concluídas, Em andamento e Pendentes, preservando a ordem da fila. Não substituir a relação acumulada apenas pela última atividade concluída ou pelas mudanças da execução mais recente. Identificar implementação sem ativação/verificação final como em andamento. O usuário solicitou armazenar permanentemente esta regra; não exigir novo comando para continuar trabalho já autorizado quando não houver bloqueador real.

Complemento de ciclo de trabalho da D-030 aprovado em 13/11/2026: /iniciar trabalhos abre um ciclo de acompanhamento; todas as demandas recebidas até /fechar trabalhos integram a mesma lista acumulada, mesmo atravessando dias. /fechar trabalhos encerra o ciclo e exige relatório completo com concluídas, em andamento, pendentes e bloqueios reais, sem marcar pendências como concluídas nem apagar seu histórico. Me atualize/atualização de status apresentam toda a lista acumulada do ciclo. O usuário solicitou consolidar retrospectivamente as atividades de 12 e 13/11/2026. Distinguir implementações finais de propostas substituídas e recursos adiados explicitamente; registrar fontes/evidências para reconstrução, sem certificar de novo o que não foi testado nesta execução.

Complemento de preparação final aprovado em 13/11/2026: após as demandas da fila, sanitizar somente código e pacote para homologação, retirando resíduos de teste e verificando segredos. O usuário excluiu explicitamente limpeza de dados desse escopo. Preservar banco DEV e não inferir autorização de publicação automática na HML dessa preparação.

Preferência permanente confirmada em 13/11/2026 para a pergunta de sanitização: nas próximas preparações para homologação, considerar como resposta padrão “Código e pacote: retirar resíduos de teste e verificar segredos, sem limpar dados”. Não repetir essa pergunta quando o escopo permanecer o mesmo. Alteração/limpeza de dados e publicação remota não são inferidas dessa preferência e exigem autorização específica compatível com as regras vigentes.

Dicionário de Tabelas implementado em DEV em 13/11/2026 conforme demanda: exclusivo da raiz registrada e platform.table_dictionary.read/central.access no backend, respeitando settings.manage na navegação de Empresa. Metadados estáticos versionados do schema e definições adicionais ativas da própria raiz, sem valores de Clientes/Contatos nem credenciais. Rotas verificadas em fonte e classificadas diretas/indiretas; campos físicos, relações e propriedades JSON distintos. Não tratar o catálogo como certificação de produção. Alterações futuras de schema/rotas mapeadas exigem regeneração/verificação do catálogo e revisão do encaminhamento local com rota exata, sem wildcard. Evidências e recuperação em .task-backups/table-dictionary-20261113/ENTREGA-FINAL.md.

Substituição de navegação aprovada em 13/11/2026: retirar a aba/atalho Permissões de Empresa e seu frontend duplicado; preservar integralmente Perfis de Acesso e autorização backend. Links antigos podem somente redirecionar para Empresa, sem reintroduzir a tela. Esta alteração substitui a inclusão de Permissões na ordem de abas da D-029, mantendo as demais abas, inclusive os dicionários.

Complemento aprovado em 14/11/2026: somente o administrador original da tenant pode atribuir o perfil Administrador a outros usuários. Receber esse perfil não transfere a autoridade de atribuí-lo. Distinguir a identidade original por vínculo explícito protegido e validado no servidor; não inferir por nome, e-mail ou primeira data. Preservar isolamento, sessão, permissões e gestão das credenciais do administrador principal. Não ampliar acesso Central a tenants clientes.

Complemento da fila aprovado em 14/11/2026: a sanitização de código e pacote para homologação deve ser sempre a última atividade. Ao receber novas demandas, colocá-las antes da sanitização pendente, preservando a ordem das demais atividades. Se o pacote já tiver sido preparado e houver mudanças posteriores, atualizá-lo e repetir as verificações pertinentes ao final. Não ampliar para limpeza de dados nem publicação automática.

Decisão visual provisória aprovada em 14/11/2026: ocultar os botões Humano e Agente de IA dentro do Chat até segunda ordem, preservando suas funcionalidades, dados e configurações. Executar na ordem da fila, antes da sanitização final.

Exceção pontual solicitada em 14/11/2026: somente na sanitização pendente deste ciclo, perguntar ao usuário antes de executá-la e aguardar autorização explícita, pois ele poderá acrescentar atividades. Não transformar essa confirmação em exigência permanente para outras sanitizações. A sanitização continua por último e mantém escopo código/pacote, sem limpeza de dados nem publicação automática.

Decisão de configuração aprovada em 14/11/2026: todas as seções de Configurações devem reunir seus contextos em abas numa tela do respectivo módulo, no modelo já usado em Empresa/Geral. Preservar botões como atalhos diretos às abas, formulários/persistência únicos, links existentes, módulo habilitado e permissões por contexto. Incluir a nova configuração de filtros do Chat. Executar na fila antes da sanitização, sem criar configurações fictícias.

Complemento do Layout da Listagem de Cadastros aprovado em 14/11/2026: ações textuais do contexto de cadastro (Novo/Nova, Cancelar, Salvar, Excluir e confirmações) usam tamanho médio, com altura mínima40px e fonte14px, inclusive estados de carregamento. Preservar tamanhos e hovers específicos das ações apenas por ícone, filtros, paginação e seletor Lista/Cards. O Dicionário deve refletir o mesmo padrão; exemplos explícitos Pequeno/Médio/Grande continuam ilustrando os tamanhos.

Regra permanente reforçada pelo usuário em 14/11/2026: todos os botões textuais do contexto de cadastro devem ser médios em todas as telas existentes e futuras, incluindo Novo/Cadastrar, Cancelar, Salvar, Excluir, confirmações e Importar/Exportar. Usar o componente compartilhado no padrão médio; para labels dinâmicos/ações novas que não tenham classificação conhecida, marcar explicitamente data-registration-action. Não voltar a size=sm nesse contexto. Manter separadas ações somente por ícone de registros, filtros, paginação e Lista/Cards.

Regra permanente aprovada em 14/11/2026: nos formulários de novo cadastro e edição, a ação principal de gravação deve ter somente o label “Salvar”, inclusive telas futuras. Substituir “Salvar alterações”, “Cadastrar contato” e equivalentes de gravação de cadastro. Preservar mensagens de progresso, autorizações, validação e operação efetiva; não renomear ações distintas como importação, envio, exclusão ou publicação. Executar a atualização das telas atuais na ordem da fila.

Decisão substitutiva permanente aprovada em 14/11/2026: após avaliar o resultado, o usuário REVOGOU o tamanho médio das ações contextuais de cadastro e determinou tamanho PEQUENO para todas as telas atuais e futuras. Novo/Nova, Salvar, Cancelar, Excluir, confirmações, Importar/Exportar e demais ações textuais desse contexto usam altura mínima32px e fonte12px do padrão pequeno. Esta decisão substitui integralmente a regra de40px/fonte14px registrada anteriormente; preservar esse histórico, sem reutilizá-lo como padrão vigente. Ações somente por ícone, filtros, paginação e Lista/Cards continuam com suas dimensões próprias. O label de gravação continua somente “Salvar”.

Decisão substitutiva permanente de labels aprovada em 14/11/2026: o usuário ajustou a regra para “Salvar” no NOVO cadastro e “Salvar alterações” na EDIÇÃO de cadastro, em todas as telas atuais e futuras. Esta decisão substitui somente a parte de edição da regra anterior de label único; preservar progresso, validações, permissões, avisos de efeitos e operações efetivas. Tamanho contextual vigente permanece pequeno. Implementar as telas atuais na ordem da fila, antes da sanitização.

Abrangência explícita confirmada em 14/11/2026: Atualizar dos Dashboards, Config. Dashboard (todas as abas) e Conf. Menu/Configuração de Menu também são botões textuais e participam da mesma padronização contextual de tamanho pequeno, inclusive telas futuras. Preservar controles apenas por ícone e atalhos de navegação em formato de card.

Abrangência explícita reforçada em 14/11/2026: todo botão de gravação que contenha texto, incluindo “Salvar configuração”, “Salvar nome”, “Salvar senha”, “Salvar alterações” e equivalentes, é BOTÃO TEXTUAL e participa do tamanho contextual pequeno com os demais. A classificação de tamanho não deve depender do sufixo do label nem alterar a operação. Mantêm-se as regras específicas de texto por novo/edição de cadastro e as ações distintas.

Regra permanente de ordem aprovada em 14/11/2026: no conjunto de ações do cabeçalho de cada tela, o botão de novo registro (Novo/Nova/Criar/Registrar ocorrência e equivalentes de inclusão) fica SEMPRE por último, depois de Atualizar, importação/exportação e demais ações. Corrigir ordem real dos elementos para manter também sequência de teclado; não resolver apenas por ordemCSS. Executar varredura nas telas existentes e aplicar às futuras. Essa ordem não altera funções, permissões ou botões dos rodapés dos formulários.

Implementação compartilhada de labels novo/edição: usar registrationSaveLabel(isEditing) de src/lib/registration-button.ts nos botões de gravação, passando o modo real do formulário. Duplicação (clone/forceCreate/duplicate/draft/initialData) é novo cadastro e usa “Salvar”, mesmo contendo dados da origem. Não inferir edição só pela presença de dados de rascunho ou por nomes; preservar mensagens de progresso e ações distintas.

Padrão permanente de cards aprovado em 14/11/2026: usar como referências os cards de indicadores existentes de Dashboard Chat, Dashboard Chamados e resumo da tela Chamados (imagens fornecidas nesta data). NÃO alterar os cards dessas três telas nesta padronização. Nas demais telas, alinhar posição/tamanho/fonte de título, subtítulo/texto, valor e posição/tamanho do ícone conforme a variante pertinente dessas referências. Novas telas podem criar cards seguindo esses modelos sem nova confirmação de desenho. Preservar dados, estados, semântica de cores, permissões e responsividade; não transformar painéis de formulário em indicadores nem confundir com o Layout da Listagem de Cadastros vigente. Executar varredura na fila antes da sanitização.

Exceção explícita à preservação das referências de cards, aprovada em 14/11/2026: ANTES de usar Dashboard Chamados como referência da atividade74, ajustar SOMENTE a fonte dos títulos de seus cards para a mesma tipografia dos títulos do Dashboard Chat (imagem1 da demanda original). Preservar valores, ícones e estrutura. Essa correção autorizada substitui apenas a proibição de alterar a fonte desses títulos; depois a versão corrigida passa a referência para as demais telas. DashboardChat e resumoChamados permanecem preservados.

Vocabulário permanente aprovado em 14/11/2026: em telas de cadastro, “Ações padrão”, “Botões de ação padrão”, “Botões de ações” e equivalentes representam os quatro botões Visualizar (olho), Duplicar (cópia), Editar (lápis) e Excluir (lixeira), nesta ordem. Incluir por padrão em novas telas de cadastro e interpretar pedidos de aplicar essas ações em telas existentes como esse conjunto. Reutilizar dimensões, fundo normal, hover, foco, tooltip e comportamento de desabilitado do Layout da Listagem de Cadastros vigente. Preservar permissões individuais e confirmação de exclusão; duplicar abre novo cadastro e não grava automaticamente. Não criar operações fictícias nem ampliar permissões: se uma entidade não suporta uma dessas ações, identificar a limitação e implementar apenas quando houver contrato seguro, sem simular sucesso.

Complemento permanente de cards de indicadores aprovado em 14/11/2026: TODO card de indicador/KPI deve apresentar ícone na lateral, inclusive Assinaturas e indicadores futuros. Usar ícone semântico da métrica; o componente compartilhado deve fornecer ícone lateral padrão quando não houver ícone explícito, nunca renderizar indicador sem ícone. Altura normal segue a variante da referência: resumo96px, horizontal com ícone48px e padding16px (mínimo80px; pode crescer por título/subtítulo). Não aumentar altura automaticamente só pela existência de legenda: para resumo, título12px/linha16, valor30px/linha30 e legenda12px/linha16 devem caber no padrão96px em uma linha. Permitir crescimento somente para conteúdo longo/quebra necessária e acessibilidade, sem cortar valores ou texto. Preservar ícones/valores/estrutura das referências protegidas; essa regra complementa a atividade74 e deve valer para novas telas.

Ajuste explícito da referência resumo de Chamados autorizado em 14/11/2026: reduzir somente o espaço entre título e valor dos cards da tela Chamados, removendo o preenchimento automático entre essas linhas e usando4px de margem; manter mínimo96px, ícones, valores e cores. Abreviar o título visual do card “Aguardando aprovação” para “AG. APROVAÇÃO”, sem renomear o status em filtros, contratos, banco ou outras telas. A referência desse resumo passa a refletir o ajuste autorizado.

Regra permanente substitutiva de espaçamento dos cards de indicadores aprovada em 14/11/2026: usar DashboardChat da imagem fornecida como referência única de espaçamentos internos. Margens internas superior/inferior/esquerda/direita16px; distância entre bloco do título e bloco do valor12px; legenda adicional4px após o valor. Ícone continua lateral e respeita margem16px na borda pertinente. Aplicar aos indicadores/KPIs existentes e futuros, inclusive variantes horizontais e resumoChamados, preservando fontes específicas, dados, ícones, cores, permissões e adaptação às telas. Esta decisão substitui o espaço4px título/valor de Chamados e a compactação vertical anterior quando conflitantes. Altura resulta dos espaços e conteúdo: não comprimir margens, cortar legendas ou sobrepor ícones para forçar96px; cards com subtítulo ou quebra necessária podem crescer. Painéis de formulário, gráficos e cards de registros mantêm seus padrões próprios de contexto.

Regra permanente aprovada em 14/11/2026: todas as telas de listagem com alternância Cards/Lista devem oferecer Exportar Excel somente por ícone, imediatamente antes de Cards, respeitando acesso de leitura e estado da listagem. Hover e nome acessível devem ser EXATAMENTE “Exportar Excel”, sem complemento. Exportar apenas registros da página exibida, já filtrados/ordenados e autorizados, sem buscar automaticamente outros registros, expor ações/segredos/campos protegidos ou modificar dados. Usar ExportExcelButton compartilhado para novas listagens; preservar exportações legadas especializadas existentes. Desabilitar sem registros ou com carregamento/falha.

Regra permanente de largura aprovada em14/11/2026: telas operacionais existentes e futuras devem usar a largura disponível e os mesmos recuos laterais do DashboardAdmin: container w-full/max-w-none, padding horizontal12px base/16px sm/24px md/32px lg/40px xl/48px2xl. Usar PAGE_WIDTH_CLASS de src/lib/page-layout.ts em PageContainer/AdminContainer e nos containers próprios equivalentes. Não reintroduzir limites96rem/112rem em páginas. Preservar adaptações responsivas, rolagem de tabelas/painéis e altura de layouts de conversa; Chat/Inbox já ocupa toda a área disponível e mantém seus painéis próprios. Não aplicar esta regra a modais, diálogos, campos, fotos ou painéis internos: suas dimensões permanecem intactas. Login/autenticação mantêm sua composição específica, sem esticar os formulários.

Correção permanente da regra64/65/91 aprovada em14/11/2026: a visibilidade do retorno depende da ORIGEM da navegação, não da mera presença na sidebar. Ao abrir um cadastro pela sidebar, ocultar Todos os cadastros; ao abrir pelo hub /cadastros, mostrar. Mesma regra para Configurações: sidebar oculta Todas as configurações; hub /configuracoes mostra. Aplicar a todos, inclusiveProdutos. Registrar origem em estado da entrada de histórico do roteador, sem parâmetros naURL nem armazenamento global compartilhado; preservar em mudanças de abas do mesmo contexto e respeitar voltar/avançar. Acesso direto/legado sem origem mantém fallback anterior. Essa marca é exclusivamente visual e não concede permissões. Esta decisão substitui o critério de presença no menu das implementações64/65/91.

Regra permanente de duplicação reafirmada em14/11/2026: em TODAS as telas atuais e futuras que ofereçam Duplicar, o clique deve abrir formulário/modal de NOVO cadastro preenchido com os dados permitidos da origem e identificação/nome com sufixo “ - Cópia”, quando houver esse campo. Nunca persistir/criar registro imediatamente no clique nem exibir sucesso antes de confirmação por Salvar. Cancelar não grava nada. Não copiar IDs, credenciais, acessos, histórico ou identidades técnicas/valores únicos que exijam nova definição; preservar permissões e validações do cadastro de destino. A origem permanece intacta e a cópia é novo cadastro, com label Salvar e sem auditoria de edição. Auditar as telas existentes e corrigir os fluxos que hoje gravam imediatamente.

## Regra aprovada — alcance de regras permanentes e títulos, 14/11/2026

Quando o usuário solicitar armazenar permanentemente uma regra, aplicar às telas atuais e às futuras, além de registrar a decisão. Títulos principais de telas operacionais devem seguir a fonte, tamanho e peso do título de Dashboards; incluir Histórico de Conversas e Agendamentos. Não confundir títulos de tela com títulos internos de cards, seções e modais. Preservar responsividade e hierarquia acessível.

## Regra aprovada — limpar filtros, 14/11/2026

Adotar o botão Limpar filtros do Dashboard Chat como referência visual e comportamental única nas telas atuais e futuras, inclusive Relatórios de Telemetria. Usar somente ícone com nome acessível e tooltip, mesmos estados e dimensões do componente de referência; ocultar quando não houver filtros aplicados. Manter na mesma linha dos filtros e preservar a ação de restaurar o estado padrão de cada tela.

### Complemento aprovado — significado de Limpar filtro, 14/11/2026

Os termos Limpar filtro padrão e Limpar filtro abrangem conjuntamente o botão de limpar os filtros pela referência Dashboard Chat (oculto sem filtros aplicados) e o botão X interno ao campo de busca (oculto sem texto). Aplicar às telas atuais e futuras quando houver busca. O X limpa somente a pesquisa; o botão do painel restaura os filtros conforme o padrão da tela. Manter nome acessível e operação por teclado.

### Precisão aprovada — separar busca dos demais filtros, 14/11/2026

Aplicar os dois controles a todas as telas existentes e futuras, inclusive Integrações de Telemetria. O X interno à busca aparece somente com texto e limpa somente a busca. O botão de limpar filtros do painel segue Dashboard Chat e aparece somente se houver filtros aplicados que NÃO sejam a busca; texto de busca isolado não habilita nem exibe esse botão. Esta precisão substitui interpretações anteriores que contavam a busca na condição de visibilidade do botão do painel.

### Correção explícita aprovada — elegibilidade do painel de filtros, 14/11/2026

O usuário esclareceu e substituiu a precisão anterior: se a tela possui SOMENTE busca, não exibir botão de limpar filtros do painel; usar apenas X interno com texto. Se a tela possui busca E outros filtros, mostrar o botão padrão do painel quando QUALQUER filtro estiver aplicado, inclusive somente texto na busca. O X interno continua aparecendo com texto e limpa apenas a busca. Aplicar às telas atuais e futuras. A presença de outros filtros na tela define elegibilidade; a alteração em qualquer filtro define visibilidade. Esta decisão substitui a exclusão da busca da condição de visibilidade registrada acima.

## D-032 — consolidação dos padrões permanentes, 14/11/2026

O usuário autorizou armazenar todas as regras aprovadas que possam constituir padrão durável. Consultar `docs/padroes-permanentes-trixus.md` para a consolidação vigente de trabalho, navegação, títulos, largura, listagens, ações, formulários, filtros, dashboards e dados compartilhados. A consolidação preserva decisões históricas, restrições e correções posteriores; não transforma medidas provisórias em regras definitivas nem comprova aplicação concluída. Aplicar os padrões às telas atuais e futuras, mantendo validação/ativação pendente na fila até ser comprovada. A regra final de limpeza de filtros é a confirmada explicitamente pelo usuário: tela somente com busca usa X interno; tela com outros filtros mostra botão do painel quando QUALQUER filtro aplicado, inclusive busca. Placeholder final da busca do Chat: Buscar conversas... (plural).

## Regra permanente — subtítulos de contagem, 14/11/2026

O usuário determinou padronizar subtítulos de telas que apresentam contagem de registros para quantidade seguida de registros, como “0 registros”, removendo frases específicas como “0 chamados em acompanhamento”. Aplicar a todas as telas existentes e futuras com esse tipo de subtítulo, preservando o total efetivo e os filtros. Não substituir descrições sem contagem, valores de indicadores nem a contagem/paginação do rodapé. A aplicação segue na fila e não é comprovada pelo registro da regra.

## Regra permanente — espaçamento de painéis BI, 14/11/2026

Usar os painéis BI/gráficos do Dashboard Chat como referência dos espaçamentos internos dos BIs existentes e futuros: distância da borda superior ao título, título ao conteúdo/gráfico e recuos laterais/inferior. Corrigir títulos encostados nas bordas como os painéis de Telemetria da referência enviada. Medir/reutilizar o componente pertinente, sem confundir com os KPIs da regra85 nem alterar dados, eixos, séries, filtros ou autorizações. Aplicação segue na fila; registrar não equivale a implementar.

## Regra permanente — Período antes de intervalo de datas, 14/11/2026

Todo painel de filtros existente ou futuro que tenha Data inicial e Data final deve oferecer Período antes dos dois campos, reutilizando a lista e o comportamento de preenchimento do Dashboard Chat. Aplicar aos painéis que ainda não seguem o padrão, inclusive Relatórios de Telemetria. Preservar fuso e contratos de limites inclusivos/exclusivos da consulta; adaptar a conversão sem perder o último dia. Não confundir campos de datas em formulários de cadastro com painel de filtros. Aplicação registrada na fila.

## Regra permanente — Atualizar pelo Dashboard Chat, 14/11/2026

Todos os botões Atualizar existentes e futuros seguem o comportamento do botão Atualizar em /dashboard-chat, incluindo hover/animação do ícone, estado de carregamento, bloqueio de repetição enquanto atualiza e feedback de falha. Reutilizar a implementação compartilhada após conferir a referência; preservar o escopo dos dados/permissões/filtros da tela, sem substituir por recarregamento global arbitrário nem transformar atualização em gravação ou envio externo. Botões textuais continuam no tamanho pequeno aprovado; ícones mantêm variante apropriada. Aplicação na fila.

### Incremento aprovado — feedback de atualização rápida, 14/11/2026

Na ação manual dos botões Atualizar, se a atualização terminar em menos de1segundo, manter seu estado visual de atualização até completar2segundos desde o clique. Não repetir requisições nem transformar o atraso visual em nova operação. Atualizações que durarem1segundo ou mais mantêm a duração real. Preservar tratamento de falha e bloqueio de cliques repetidos. A regra complementa a referência Dashboard Chat e vale para telas atuais/futuras; não altera polling automático.

### Incremento aprovado — Atualizar com ícone e texto, 14/11/2026

O usuário determinou ícone + texto em TODOS os botões Atualizar, conforme /dashboard-chat, inclusive os que hoje são somente ícone como Eventos de Telemetria. Usar Atualizar no estado normal e Atualizando... durante a ação. Este incremento substitui a preservação de variantes somente ícone para essa ação registrada anteriormente. Manter tamanho textual pequeno, estados e regra de feedback rápido aprovados; preservar a operação real do contexto.

### Complemento aprovado — grupo de datas ao final, 14/11/2026

Nos painéis de filtros, posicionar os campos de datas depois dos demais filtros. Para intervalo, o grupo final segue exatamente Período → Data inicial → Data final. Aplicar às telas existentes e futuras junto da regra112; preservar lista, preenchimento e limites temporais. A ação de limpar continua na linha de filtros conforme seu padrão.

### Incremento aprovado — conteúdo recarregado visualmente, 14/11/2026

O comportamento de Atualizar deve abranger o recarregamento visual do CONTEÚDO da tela como /dashboard-chat: apresentar carregamento/skeleton pertinente enquanto atualiza e depois os dados novos, não apenas animar o ícone. Preservar filtros e contexto conforme a referência; não interpretar como autorização para perder edições ou substituir contratos específicos por reload global. Aplicar conjuntamente aos incrementos de ícone+texto e feedback rápido da regra113.

### Exceção explícita aprovada — Atualizar do Chat, 14/11/2026

O botão Atualizar da tela Chat participa de TODO o comportamento da regra113, inclusive atualização do conteúdo e feedback rápido, mas conserva somente o ícone, sem texto visível Atualizar. Manter tooltip e nome acessível. Esta exceção substitui a exigência universal de ícone+texto apenas nesse botão; demais telas continuam com ícone+texto. Preservar conversa ativa e rascunhos ao atualizar.

### Correção final aprovada — feedback de1,5segundo, 14/11/2026

Na regra113, o usuário substituiu os2segundos de feedback por **1,5segundo** desde o clique quando a atualização terminar em menos de1segundo. Preservar o limiar de1segundo, não repetir requisições e manter os demais comportamentos/exceção do Chat. Esta duração substitui todos os registros anteriores de2segundos nessa regra.

## Regra aprovada — logins de todos os usuários na volumetria, 14/11/2026

A coluna Logins de Volumetria por Cliente deve contabilizar cada login concluído de todos os usuários da tenant no período selecionado e ambiente correspondente, não apenas do administrador nem somente usuários distintos. Exemplo:6usuários com3logins concluídos cada resultam18. Preservar isolamento entre tenants, deduplicação do mesmo evento e distinção de renovação de sessão, que não representa novo login. Não inventar eventos históricos não registrados. Auditoria/correção segue na fila antes da sanitização.

### Duração final substitutiva — feedback de1segundo, 14/11/2026

O usuário corrigiu novamente a regra113: feedback final de **1segundo** desde o clique, substituindo1,5segundo e2segundos anteriores. Quando a atualização terminar antes de1segundo, completar apenas esse intervalo visual; quando durar1segundo ou mais, manter a duração real. Não repetir requisições; preservar demais estados, conteúdo, filtros e exceção do Chat. Esta é a duração vigente.

## Protocolo substitutivo aprovado — relatórios e sanitização, 14/11/2026

Por nova determinação explícita do usuário, a cada nova demanda apresentar somente a atividade em andamento e a lista de pendências. Apresentar o acumulado completo (concluídas, em andamento e pendentes) a cada cinco novas demandas ou quando solicitar “me atualize”/atualização de status. Continuar registrando todas as atividades no relatório acumulado; esta decisão substitui a exigência anterior de reproduzir todas as concluídas em cada mensagem. A fila permanece FIFO e não exige novo comando para continuar.

Sanitização permanece sempre como última atividade e passa a exigir autorização prévia como regra permanente, em todas as sessões, não apenas neste ciclo. Só executar automaticamente ao final quando houver instrução explícita autorizando fazê-la diretamente após a conclusão da lista. Sem tal instrução, concluir as demais atividades e aguardar autorização para sanitizar. Preservar o escopo padrão de código/pacote, resíduos de teste e verificação de segredos, sem limpeza de dados nem publicação implícita. A autorização para desenvolvimento não equivale à autorização para sanitizar.

### Complemento obrigatório — relatório no encerramento, 14/11/2026

O usuário determinou que ao final de cada execução/sessão e ao fechar trabalhos é obrigatório apresentar o relatório acumulado completo (concluídas, em andamento e pendentes), independentemente da contagem de cinco novas demandas. Durante o trabalho permanecem os resumos de andamento+pendências por nova demanda e o acumulado a cada cinco ou mediante pedido de status.

## Regra permanente aprovada — evolução do padrão visual, 14/11/2026

Toda melhoria solicitada de tela, botão, tamanho, espaçamento, fonte e demais elementos de apresentação deve ser tratada, por padrão, como evolução do padrão do sistema. Incorporar os requisitos compatíveis permanentemente neste AGENTS.md e no catálogo de padrões, aplicando-os às telas atuais e futuras conforme o alcance aprovado. Ao final de cada sessão de trabalho, revisar as solicitações e consolidar as regras compatíveis com uso padrão e permanente, preservando histórico e referências verificáveis.

Respeitar delimitações explícitas do usuário: exceções temporárias ou específicas de contexto não se tornam universais por inferência. Não substituir decisões de negócio, permissões, isolamento ou contratos por uma regra visual. Distinguir regra aprovada/registrada, implementação realizada e evidência de validação; pendências continuam na fila. Correção posterior explícita substitui o ponto conflitante sem apagar o histórico.

### Refinamento aprovado — filtros do Chat e Histórico, 14/11/2026

Busca e chips Todos/Privado/Grupos/Não lidas são controles fixos da tela Chat, sem opções de habilitação na configuração dos filtros. Cliente é opcional e vem desmarcado no padrão/restauração; não sobrescrever escolhas persistidas sem ação explícita. Na configuração, identificar os campos adicionais; no filtro aplicado ao Chat/Histórico não exibir o sufixo (adicional). Chat apresenta seletores nativos/adicionais na mesma grade com dois por linha inclusive mobile, com rótulos de primeira letra maiúscula e demais minúsculas. No Histórico, adicionais seguem o mesmo padrão visual dos filtros nativos. Preservar permissões/tenant, consultas e campos protegidos. Aplicação acompanhada na atividade115.

### Refinamento aprovado — fundo de Limpar filtros, 14/11/2026

O botão padrão Limpar filtros deve ter o mesmo fundo normal do botão Nova conversa do padrão de ações, preservando ícone, hover, acessibilidade e condição de exibição vigente. Aplicar pelo componente compartilhado às telas existentes e futuras; implementação acompanhada na atividade116.

### Complemento aprovado — regras no relatório final antes da sanitização, 14/11/2026

No relatório final apresentado antes da sanitização, incluir abaixo do relatório acumulado uma seção identificando as regras incorporadas ao padrão no AGENTS.md durante o trabalho. Apresentar essa seção somente nesse relatório final anterior à sanitização, não em cada atualização intermediária. Distinguir requisitos registrados de aplicação/verificação concluídas. Esta apresentação não substitui a autorização obrigatória para sanitizar.

### Complemento aprovado — oferecer sanitização no encerramento, 14/11/2026

Ao concluir cada sessão de trabalho, perguntar proativamente se o usuário deseja sanitizar a base, mesmo que não tenha solicitado. Apresentar primeiro o relatório acumulado final e a seção das regras incorporadas. A pergunta não autoriza executar: aguardar autorização, preservando dados e o escopo padrão de código/pacote. Se já houver autorização explícita para executar diretamente após a lista, aplicar essa exceção aprovada sem pedir autorização duplicada. Não perguntar repetidamente durante o desenvolvimento nem interromper a fila para isso.

### Duração vigente substitutiva — feedback de meio segundo, 14/11/2026

O usuário alterou a atividade113 para feedback mínimo de **0,5segundo (500ms)** desde o clique, substituindo1segundo e todas as durações anteriores. Se a operação terminar antes, completar somente o intervalo visual restante; se demorar mais, manter a duração real. Não repetir requisições, não atrasar polling, preservar carregamento do conteúdo, filtros, rascunhos e exceção do Chat somenteícone.

### Exceção contextual aprovada — Integrações sem rodapé, 14/11/2026

O usuário solicitou remover o rodapé de /configuracoes/integracoes-telemetria. Esta orientação substitui o rodapé implementado101 somente nessa tela, sem alterar o padrão geral de paginação das demais listagens. Preservar acesso a todos os registros e ações; implementação acompanhada na atividade118.

### Correção aprovada — concordância e pontuação dos subtítulos, 14/11/2026

O complemento da atividade105 substitui o formato literal anterior: subtítulos com contagem devem apresentar **1 registro.** no singular e **0 registros.**, **2 registros.** etc. no plural, sempre com ponto final. Aplicar às telas atuais e futuras, preservando total/filtros e sem alterar descrições sem contagem, indicadores ou rodapés. Registro da regra não equivale à implementação; complemento permanece na fila antes da sanitização.

### Complemento aprovado — período padrão Hoje e datas protegidas, 14/11/2026

Por solicitação explícita do usuário, complementar a atividade112: todos os painéis de filtros com período e datas inicial/final devem adotar o Dashboard Chat como referência, iniciando em **Hoje**, com as datas preenchidas pelo período escolhido. Datas permanecem protegidas contra edição para períodos predefinidos; somente **Personalizado** libera a edição. Aplicar a telas atuais e futuras. Esta decisão substitui a preservação anterior do início sem intervalo nos painéis abrangidos. Preservar fusos horários, contratos inclusivos/exclusivos das consultas e a ordem final Período → Dt. Inicial → Dt. Final. Regra registrada; implementação segue FIFO antes da sanitização.

### Padrão contextual aprovado — cores dos ícones dos contadores do Chat, 14/11/2026

No Dashboard Chat, os ícones dos contadores devem usar: Ativas verde; Stand By vermelho; Fila amarelo; Leads roxo; Fechadas azul; Total preto. Alteração limitada aos ícones desses indicadores, preservando valores, textos, fundos, dimensões e demais dashboards. Registrar como referência permanente desse contexto; implementação pendente na fila antes da sanitização.

### Correção permanente — numeração acumulada nos relatórios, 14/11/2026

Em toda apresentação de andamento, pendências ou relatório completo, usar a numeração acumulada real do ciclo, preservando a ordem da fila. Nunca reiniciar a lista resumida em1 nem substituir números acumulados por uma sequência local. Complementos devem citar a atividade original e, quando enfileirados separadamente, seu número acumulado atual. A numeração exibida deve corresponder ao relatório acumulado gerado da fila; sanitização continua no final.

### Complemento aprovado — posicionamento do cabeçalho de tela, 14/11/2026

A padronização de títulos inclui também posicionamento vertical, margens e espaçamento do cabeçalho em relação ao conteúdo, usando Dashboards, Campanhas e Contatos como referências aprovadas. Corrigir a divergência observada visualmente no Histórico de Conversas sem alterar filtros, conversas, modais ou comportamento responsivo. Aplicação acompanhada na fila, sem alegar validação por imagem isolada.

### Extensão aprovada — configuração de filtros também em Contatos, 14/11/2026

A configuração dos campos de filtro do Chat deve se estender também à listagem de Contatos. Reutilizar seleção compartilhada de campos nativos/adicionais pertinente ao cadastro, preservando permissões, isolamento, busca e ações. Não converter esta preferência visual em bloqueio ao cadastro compartilhado para tenants sem módulo Chat. Implementação segue fila FIFO antes da sanitização; registro não certifica aplicação.

### Reforço permanente — relatório final antes da sanitização, 14/11/2026

A ordem obrigatória de encerramento é: concluir as atividades autorizadas; apresentar o relatório final acumulado completo; abaixo dele apresentar as regras incorporadas ao AGENTS.md; somente depois solicitar autorização e executar a sanitização quando autorizada. Nunca postergar a geração do relatório final para depois da sanitização. Nova demanda anterior à sanitização volta à fila e mantém a sanitização por último. Preservar a exceção de autorização explícita prévia para sanitizar diretamente, apresentando ainda assim o relatório antes da execução.

### Regra permanente — filtro de Instância pela quantidade cadastrada, 14/11/2026

Em Chat, Histórico de Conversas e Contatos, com somente uma instância cadastrada o filtro Instância não é apresentado e aparece desmarcado na seção Demais campos da configuração. Com mais de uma instância cadastrada na própria tenant, o filtro é obrigatório e sua ocultação fica bloqueada. Contar registros não arquivados, independentemente de conexão online; não ampliar opções além dos escopos autorizados ao usuário. Preservar as preferências salvas dos demais campos e derivar a política da quantidade atual. Aplicação em125; sanitização permanece no final.

### Correção permanente — sanitização sem número de demanda, 14/11/2026

A sanitização não deve aparecer como demanda numerada em andamento, pendências ou relatório acumulado. Após a lista de demandas, inserir uma linha com exatamente dois hífens (--) e logo abaixo sua descrição e estado da autorização. Manter essa etapa por último, após relatório final e regras incorporadas, com autorização obrigatória salvo exceção explícita já aprovada. Novas demandas entram na fila numerada antes dessa etapa. Esta apresentação substitui a numeração anterior da sanitização sem alterar seu escopo ou conceder autorização para executar.

### Reforço visual permanente — destaque da sanitização, 14/11/2026

Após o separador de dois hífens, destacar a etapa com título em negrito SANITIZAÇÃO — AGUARDANDO AUTORIZAÇÃO (ou estado real equivalente). A descrição deve explicitar que ocorre ao final, após relatório/regras, abrangendo código/pacote, resíduos de teste e verificação de segredos, preservando dados e sem deploy. Não numerar como demanda. O destaque não concede autorização para execução.

### Apresentação final substitutiva — legenda da sanitização, 14/11/2026

Após o separador -- e o título em negrito SANITIZAÇÃO — AGUARDANDO AUTORIZAÇÃO, apresentar somente esta legenda em itálico: Abrange código/pacote, resíduos de teste e verificação de segredos, preservando os dados e sem deploy. Manter o trecho preservando os dados e sem deploy também em negrito dentro do itálico. Não repetir nessa legenda o texto explicativo sobre numeração, conclusão de demandas, relatório e regras. As exigências de ordem, autorização e escopo continuam vigentes; esta alteração muda somente a apresentação.

### Ajuste permanente — legenda imediatamente abaixo, 14/11/2026

No bloco de sanitização, não inserir linha em branco entre o título em negrito e a legenda em itálico. Usar quebra simples de linha renderizada, mantendo o destaque do título e do trecho final da legenda.

### Apresentação permanente — relatório acumulado em coluna única, 14/11/2026

Apresentar o relatório acumulado em uma única coluna, com atividades em ordem numérica crescente. Não distribuir atividades em colunas paralelas nem tabelas de duas listas. Preservar os números reais, estados, histórico e o bloco destacado de sanitização sem número.

### Denominação aprovada — encerramento em massa, 14/11/2026

O nome da ação no menu e no título correspondente do Chat é Encerrar Conversas em Massa. Preservar operação, permissões e fluxo existente; esta decisão altera somente a denominação contextual.

### Regra permanente — Atualizar e QR nos cards, 14/11/2026

Nos cards de registros, o botão Atualizar deve apresentar somente ícone, com tooltip e nome acessível, preservando carregamento, bloqueio contra duplo clique e feedback mínimo500ms. Esta exceção substitui a exigência ícone+texto somente nas ações de cards; os cabeçalhos de tela continuam no padrão anterior e a exceção do Chat permanece. Os botões Atualizar e GerarQR nos cards usam o mesmo fundo normal do botão Visualizar (surface-1), preservando seus hovers, permissões e operações. Aplicar às telas atuais e futuras pelo contexto card do componente compartilhado. Não executar atualização de integração ou gerarQR como teste visual.

### Regra permanente — confirmação da sanitização por escolhas, 14/11/2026

Ao chegar à etapa SANITIZAÇÃO — AGUARDANDO AUTORIZAÇÃO, após o relatório final e as regras incorporadas, apresentar uma pergunta de autorização com as opções exatas Sim e Ainda não. Aguardar a resposta explícita: Sim autoriza somente o escopo descrito de código/pacote, resíduos de teste e verificação de segredos, preservando dados e sem deploy; Ainda não mantém a etapa pendente e não executa. Uma opção pré-selecionada, ausência de resposta ou tempo decorrido não representa autorização. Preservar a exceção de autorização explícita anterior para execução direta após a fila.

### Correção permanente — atualização restrita ao card, 14/11/2026

Atualizar dentro de card afeta somente o card acionado, sem recarregar a tela/listagem inteira e sem feedback mínimo artificial de500ms. Seu carregamento dura apenas a operação real; manter proteção contra duplo clique no próprio card e não bloquear os outros. Esta exceção substitui a extensão anterior do feedback500ms aos cards. Atualizações de cabeçalho continuam com o padrão anterior. Em Instâncias, preservar o fluxo anterior de verificar webhook e consultar status da instância acionada e a apresentação somenteícone/fundo normal igualVisualizar; atualizar somente esse registro, sem buscar novamente todas as instâncias. Nenhuma atualização de integração ou geração deQR deve ser executada como teste. Sanitização segue explicitamente adiada pela resposta Ainda não de14/11/2026.

### Regra permanente — ações auxiliares do cabeçalho, 14/11/2026

Botões auxiliares no cabeçalho ao lado de Novo registro usam o mesmo fundo normal do Importar/Exportar deContatos (secondary). Preservar o destaque primário de Novo, hovers, dimensões, permissões e ações. Aplicar cabeçalhos atuais e futuros por marcador compartilhado, sem afetar menus suspensos, modais ou ações dos cards.

### Regra permanente — fundo uniforme das ações do registro, 14/11/2026

Todas as ações do registro, tanto nas tabelas quanto nos rodapés dos cards, usam o mesmo fundo normal de Visualizar (surface-1), incluindo Nova/Abrir conversa, Atualizar, QR e demais ações específicas. São as mesmas ações em apresentações diferentes; aplicar marcador compartilhado data-record-actions em componentes de ação/células/rodapés, preservando hovers semânticos, estados desabilitados, permissões e operações. Não afetar cabeçalhos de Novo, formulários, modais, paginação nem itens internos de menus suspensos. Aplicar às telas atuais e futuras.

## Agrupadores dos hubs — 14/11/2026, demandas 131–133

Grupos de WhatsApp é item padrão do agrupador Chat na sidebar, antes de Contatos, mantendo também seu atalho em Cadastros/Chat. Preservar permissões, licenciamento e personalizações explícitas do menu; não deslocar esse item para Cadastros no caso de módulo único.
Somente nas páginas /cadastros e /configuracoes, a legenda do agrupador fica abaixo do título. Os ícones dos agrupadores usam: Geral/engrenagem cinza, Chat azul, Chamados verde, Telemetria vermelho, Assinaturas azul escuro. Não estender essa paleta à sidebar, aos ícones de cada atalho ou às telas internas. Aplicar esse padrão aos agrupadores atuais e futuros desses hubs.

Relatório acumulado — complemento 14/11/2026: manter uma coluna, numeração original e ícones de estado. Separar Concluídas, Em andamento e Aguardando por linhas horizontais.

Formato de relatório fixado pelo usuário em 14/11/2026: uma coluna, IDs acumulados originais, seções Concluídas/Em andamento/Aguardando separadas por linha horizontal, ícones SOMENTE nos títulos das seções; nenhuma atividade individual recebe ícone. Não modificar esse padrão sem nova orientação explícita do usuário.

## Botão Cancelar — demanda 134, 14/11/2026

Cancelar de desistência/fechamento é botão textual pequeno com fundo cinza secondary, borda padrão e hover surface-3, em telas atuais e futuras, inclusive assistentes. Centralizar no Button compartilhado. Preservar operações de cancelamento de campanha/contrato e os controles de ícone para cancelar resposta/edição. Não mudar ação, confirmações ou permissões.

## Confirmação de exclusão — demanda 135, 14/11/2026

O botão final de Excluir/Excluir permanentemente em modal de exclusão usa variante destrutiva vermelha, texto/ícone de contraste e hover destrutivo. Não aplicar o fundo neutro das ações da linha/card a confirmações. Preservar campos de confirmação, validação, bloqueio durante execução, permissões e operação. Padrão obrigatório para telas atuais e futuras.

## Dimensões das ações de registro — demanda 136, 14/11/2026

Em listas e cards de todas as telas atuais e futuras, ações de registro por ícone seguem Clientes:36×36px, ícone16px, borda1px, raio8px e intervalo8px. Ações com texto mantêm largura necessária ao rótulo e mesma altura do conjunto. Aplicar pelo marcador semântico data-record-actions, inclusive wrappers internos; não ampliar globalmente record-action-button pois também é usado em filtros/Atualizar de cabeçalho. Preservar estados/hover, permissões e operações; não alterar foto, filtros, cabeçalhos, paginação, menus suspensos nem confirmações de exclusão.

Complemento da demanda136: Button identifica ações por ícone com rótulo acessível e marcador data-record-control para cobrir listas/cards legados sem wrapper, excluindo foto/senha/resposta e confirmações. Não aplicar essa inferência a ações textuais dos cabeçalhos.

## Filtro Instância opcional com uma instância — demanda137,14/11/2026

Substitui a regra125 somente para quantidade1: permitir selecionar/ocultar Instância na configuração compartilhada de Chat/Histórico/Contatos, inicialmente desmarcada quando não houver escolha persistida. Com mais de uma, obrigatório e bloqueado; com zero, indisponível. Preservar escolha salva com uma instância no backend e frontend, revisão/auditoria, contagem tenant de não arquivadas e escopos de acesso.

## Regras universais de numeração —139/140,14/11/2026

Aprovado para Chat, Chamados e TODOS os controles de numeração atuais e futuros: Dígitos do ano só aparece quando o formato efetivamente envolve ano; o padrão da quantidade de dígitos do sequencial em NOVAS configurações é3. Preservar configurações existentes e protocolos já emitidos. Não tratar essa mudança de padrão como autorização para reformatar dados históricos ou alterar sequência persistida.

Demanda138,14/11/2026: na configuração de filtros, títulos dos campos adicionais não repetem o sufixo (adicional); a identificação fica na descrição abaixo. Preservar IDs e vínculos, sem renomear cadastros/dados.

Demandas141–143,14/11/2026: agrupador Chat usa MessagesSquare nos dois hubs;Assinaturas usa CreditCard nos dois hubs. Manter cores aprovadas e escopo limitado a Cadastros/Configurações. Legenda Chat em Cadastros: Cadastros do atendimento por chat.

Demanda144,14/11/2026: Nova conversa nas listas de contatos/grupos do modal usa o fundo normal surface-1 e o hover/foco primary com texto contrastante, iguais à ação Abrir conversa de Contatos. Preservar seleção, estados desabilitados e operação.

## Erros de acesso — demanda145,14/11/2026

Distinguir falha de transporte/timeout/indisponibilidade de credenciais rejeitadas. Falha de conexão não deve orientar revisar senha. Preservar status/code no cliente de autenticação e diferenciar solicitação de seleção/troca de senha expirada de credenciais incorretas, além de convite expirado,403 e429. Manter mensagens úteis sem exibir detalhes internos. Erros do login aparecem somente no bloco inline correspondente, sem toast duplicado; sucessos mantêm comportamento existente. Aplicar aos fluxos atuais e futuros de acesso.

## Retorno da sanitização com comando de acesso à VPS HML — 14/11/2026

Por solicitação explícita do usuário, junto ao retorno da sanitização para preparação/publicação HML, apresentar o BLOCO COMPLETO do comando de `docs/operacao/renovar-acesso-vps-hml.sh`, pronto para copiar e executar na console da VPS como root. Não fornecer apenas cat ou caminho local do DEV. Explicar que o comando confere o fingerprint, preserva backup e renova por duas horas a chave administrativa conhecida com restrict; não executa deploy, não habilita gate nem altera serviços/configuração do sshd. Essa renovação não é autorização de deploy e não limita tecnicamente o acesso root somente à HML; manter operações dentro do escopo HML autorizado. Conferir a referência de host/chave antes de reapresentar; mudança exige revisão, sem substituir valores silenciosamente. Não enviar chave privada. Manter a ordem já aprovada: relatório final acumulado e regras antes da sanitização, autorização para sanitizar, e retorno da sanitização acompanhado do comando.

## Novo ciclo de trabalho e numeração — 15/11/2026

A cada /INICIAR TRABALHOS, reiniciar a sequência de atividades em1 e apresentar somente as atividades dessa sessão. Preservar o histórico anterior separadamente, sem apagar evidências. Esta decisão substitui a continuação da numeração entre sessões; manter FIFO, relatório completo a cada cinco demandas/ao pedir status/no fechamento, coluna única e ícones somente nos separadores.

## Painéis responsivos e apresentação mobile — sessão 15/11/2026

Regra aprovada para telas e dashboards atuais e futuros: preservar o desktop (a partir de1024px). No mobile (até767px), distribuir os filtros visíveis em2 colunas; no tablet (768–1023px), em4 colunas. Se o total for ímpar, Busca ocupa2 colunas; sem Busca, Período ocupa2 colunas quando existir o conjunto Período/Dt.Inicial/Dt.Final. Contar campos efetivos, sem ações de limpar, dicas ou controles auxiliares do seletor de data. Usar FilterGrid nos painéis, inclusive campos condicionais, sem aplicar aos formulários/modais. Sem Busca nem Período, manter campos com uma coluna. Preservar ordem desktop e contratos de consulta. Datas mobile/tablet usam DashboardDateInput, máscara e sincronização com Período do Dashboard Chat, preservando Hoje como padrão e proteção fora de Personalizado; não mudar competência mensal para intervalo diário nem limites de timezone/fim exclusivo.
No mobile, ocultar os controles de alternância Card/Lista, mantendo o modo atual e as demais ações, sem forçar uma apresentação diferente. Ocultar subtítulos descritivos das telas; preservar contadores de registros, alertas, erros, instruções dos campos e conteúdo dos cards. Usar marcadores semânticos para novos cabeçalhos e controles. Essas decisões substituem regras anteriores somente na distribuição mobile/tablet e visibilidade descritas.

Complemento da atividade1,15/11/2026: no mobile ímpar com Busca e Período, somente Busca ocupa2 colunas; Período ocupa1. Revogada a expansão de campos no tablet: sempre4 colunas, cada filtro ocupa1, inclusive Busca e Período, independentemente da paridade. A última linha pode ficar incompleta quando a quantidade não for múltiplo de4.

## Sanitização somente por solicitação — 15/11/2026

O usuário revogou a pergunta automática de sanitização no encerramento: não perguntar se deseja sanitizar nem abrir opções Sim/Ainda não por iniciativa do agente. Executar sanitização somente mediante solicitação explícita do usuário. Preservar a regra de deixá-la após as demandas de desenvolvimento e o escopo aprovado de código/pacote, resíduos de teste e verificação de segredos, sem limpeza de dados ou deploy implícitos. Esta decisão substitui as instruções anteriores de perguntar automaticamente ao terminar.

15/11/2026 — Sidebar mobile: não apresentar Sair no rodapé do menu lateral; manter a ação de saída no perfil, com confirmação e comportamento existentes. Não remover a saída do perfil nem alterar a apresentação desktop.

## Filtros desktop e termo Filtro de Data — atividade9,15/11/2026

No desktop, cada painel de filtros de telas/dashboards atuais e futuros apresenta até7 campos na mesma linha; o oitavo inicia a segunda e assim sucessivamente. Contar somente campos visíveis, excluindo ações e dicas. Esta regra substitui a manutenção das grades desktop antigas. “Filtro de Data” designa o conjunto Período, Dt. Inicial e Dt. Final: posicioná-lo após todos os demais filtros, nesta ordem, antes das ações do painel, em todos os dispositivos. Preservar regras mobile/tablet aprovadas, valores, máscaras, permissões e contratos de consulta. Novos painéis devem usar FilterGrid e declarar os campos de data por último também na ordem do código.

## Consolidação vigente da sessão — 15/11/2026 (telas atuais e futuras)

Por autorização explícita do usuário, incorporar permanentemente todas as regras aplicáveis desta sessão. Este resumo prevalece sobre formulações anteriores conflitantes; preservar versões antigas como histórico, sem reaplicar regras revogadas.

- Painéis de filtros: mobile até767px com2 colunas; quantidade ímpar amplia somente Busca para2 colunas. Sem Busca, havendo Filtro de Data, ampliar Período para2 colunas. Com Busca e Período, Período ocupa1. Campos pares ocupam1 coluna cada. Sem Busca/Período, não inventar ampliação.
- Tablet768–1023px: sempre4 colunas, cada filtro ocupa1; revogada a ampliação por paridade. Última linha pode ficar incompleta.
- Desktop a partir de1024px: até7 campos por linha; oitavo segue na próxima e assim sucessivamente. Contar filtros visíveis, sem ações, dicas ou seletores auxiliares. Usar FilterGrid nos painéis, sem aplicar essa grade aos formulários/modais.
- “Filtro de Data” é o conjunto Período, Dt. Inicial e Dt. Final. Sempre os últimos filtros do painel, nessa ordem, antes das ações. Usar comportamento e apresentação do Dashboard Chat: Hoje por padrão, datas sincronizadas com Período, máscara e datas protegidas exceto Personalizado. Preservar timezone e limites de consulta. Competência mensal não vira intervalo diário.
- Mobile: ocultar botões de alternância Card/Lista, sem impor mudança de modo nem ocultar demais ações; ocultar subtítulos descritivos de tela, mantendo contadores de registros, alertas, erros e instruções operacionais.
- Contadores de subtítulo: usar recordCountLabel, total da consulta/contexto e padrão “0 registros.”/“1 registro.”/“2 registros.”; manter visíveis no mobile. Aplicado nesta sessão a Campanhas, Agendamentos, Eventos/Integrações Telemetria e Tenants; preservar o padrão nas próximas telas.
- Configurações de Telemetria: Atualizar e Novo evento/Nova integração ficam no cabeçalho superior de Telemetria, acima das abas, com rótulo e comportamento da aba ativa. Atualizar vem antes de Novo; preservar permissões, estado de carregamento, atualização e cadastro, sem salvar automaticamente.
- Sidebar mobile: não mostrar Sair no rodapé. Preservar saída no perfil e comportamento desktop.
- /INICIAR TRABALHOS reinicia numeração em1; relatórios contêm somente atividades da sessão, preservando histórico separado. Manter execução FIFO, revisões vinculadas à atividade original e formato de relatório já aprovado.
- Sanitização: somente por solicitação explícita do usuário, sem pergunta automática ao finalizar. Quando solicitada, por último após desenvolvimento e relatório; escopo código/pacote, resíduos de teste e segredos, preservando dados e sem deploy implícito.

Recuperar o acesso local (atividade4) foi uma operação corretiva, não um novo padrão de alterar serviços automaticamente; preservar limites de ambiente e escopo autorizado.

## Conferência e consolidação da sessão anterior — atividade11,15/11/2026

Revisão documental autorizada das demandas do ciclo12–14/11 (fila histórica1–146), cotejadas com AGENTS.md e este catálogo. Aplicar os padrões reutilizáveis às telas atuais e futuras; preservar decisões específicas no próprio contexto e exceções temporárias. A consolidação não reexecuta testes nem certifica novamente a implementação histórica. Decisões posteriores da sessão15/11 prevalecem nos pontos conflitantes.

### Padrões vigentes de interface e listagens

- Combo “Layout da Listagem de Cadastros”: Clientes como referência de cabeçalho, filtros, tabela, cards, hover/foco/desabilitado, ações, alternância, exportação, rodapé e paginação. Cards soltos3 por linha desktop, responsivos; rodapé separado nos cards e integrado na tabela, sem quebra entre contagem e seletor; seletor com fundo do rodapé e fonte de Clientes. Ações centralizado sobre seu conjunto.
- Ações padrão: Visualizar, Duplicar, Editar, Excluir, nessa ordem. Ícones36×36px, SVG16px, gap8px, borda1px/raio8px; fundo normal surface-1 uniforme em tabela/rodapé de card, incluindo Abrir/Nova conversa, Atualizar, QR, Sair/Desligar quando forem ações do registro. Hovers semânticos preservados: visualizar verde, duplicar azul, editar atenção, excluir vermelho. Foto não herda hover verde.
- Botões textuais contextuais pequenos32px/fonte12px, incluindo sufixos de Salvar, Atualizar, configurações, Importar/Exportar e confirmações. Novo/Criar/Registrar é a última ação de cabeçalho, na ordem real de teclado. Auxiliares ao lado de Novo usam fundo secondary de Importar/Exportar Contatos.
- Novo e duplicação: Salvar. Edição: Salvar alterações. Duplicar abre NOVO formulário preenchido, sufixo “ - Cópia” quando houver nome; não salva direto, não mostra sucesso antes da gravação, Cancelar não persiste e não copia identidades, credenciais, histórico ou valores únicos indevidos.
- Cancelar de desistência/fechamento: secondary cinza, inclusive assistentes; não confundir com cancelamento operacional de campanha/contrato. Excluir final em confirmação: destrutivo vermelho, preservando validações, confirmação e bloqueios. Registro excluído identificado entre aspas e negrito. Novo cadastro não exibe auditoria vazia; consulta/edição preservam auditoria real.
- Exportar Excel: somente ícone antes de Cards, tooltip/nome acessível exatamente “Exportar Excel”; exportar página exibida com filtros/ordenação/autorização, sem ações/segredos. Disponível nas telas com alternância Lista/Cards; desabilitar durante carregamento, falha ou ausência de registros. Preservar hover e estado ativo próprios de Lista/Cards.
- Campos de lista pesquisáveis são um controle único, sem busca/lista empilhadas. Fotos seguem o cadastro de atendentes (mostrar, tirar/carregar, remover e recorte quando disponível). Preservar máscaras, foco de telefone e acessibilidade dos controles.
- Títulos de tela seguem Dashboards, inclusive posição/recuos: text-xl font-semibold tracking-tight sm:text-2xl. Largura/recuos usam PAGE_WIDTH_CLASS, sem impor largura de página a modais/login/painéis internos. Responsividade sem overflow de página; rolagem interna de tabela quando necessária.
- Contagens de subtítulo: “0 registros.”, “1 registro.”, “2 registros.” com formatação pt-BR, total real e filtros preservados. Não confundir com KPI ou paginação.

### Filtros, indicadores e atualização

- Limpar filtro significa X dentro da busca com texto, limpando só busca, e ação padrão do painel igual Dashboard Chat. Só busca: sem botão do painel. Com outros filtros: botão aparece quando qualquer filtro estiver aplicado, inclusive busca; sem filtros aplicados fica oculto. Preservar fundo padrão de Nova conversa e tooltip/nome acessível.
- Filtro de Data usa Período e preenchimento do Dashboard Chat, Hoje padrão, datas protegidas fora de Personalizado e limites/fuso preservados. A regra de distribuição/ordem vigente é a posterior15/11: desktop até7, tablet4, mobile2 e Filtro de Data por último. Não reutilizar layouts revogados.
- Indicadores usam referências Dashboard Chat/Dashboard Chamados/resumo Chamados, ícone lateral semântico, padding16px, título→valor12px e legenda4px; valores e fontes conforme variante, sem cortar conteúdo. Painéis BI: recuos16px e título→conteúdo16px, preservando séries/altura útil; não confundir BI com KPI.
- Contexto Chat: ícones dos contadores Ativas verde, Stand By vermelho, Fila amarelo, Leads roxo, Fechadas azul, Total preto. Stand By por inteiro. Resumo Chamados usa AG. APROVAÇÃO. Não propagar cores específicas indiscriminadamente.
- Atualizar de cabeçalho segue Dashboard Chat: consulta real, loading/skeleton do conteúdo, lock e falhas; feedback mínimo500ms para operação rápida, sem polling artificial nem repetir requisições. Preservar filtros, conversa ativa e rascunhos; não fazer reload global arbitrário. Cabeçalhos ícone+texto; Chat somente ícone.
- Atualizar de card: somente esse registro/card, duração real sem mínimo500ms e sem recarregar listagem/tela; Instâncias conserva verificação de webhook/status apenas da instância. Atualizar/QR dos cards somente ícone e fundo normal igual Visualizar, sem acionar integração/QR como teste visual.
- Volumetria por Cliente soma logins concluídos de todos os usuários da tenant no período/ambiente (6×3=18), sem contar refresh/usuários distintos nem duplicar evento reprocessado ou inventar histórico.

### Navegação e contextos

- Rotas por agrupador sem /admin, sem duplicar nome de módulo, telas/contextos sem ?/=; parâmetros técnicos continuam permitidos. Retornos Todos os cadastros/Todas as configurações dependem da origem: sidebar oculta, hub apresenta, estado do histórico preservado entre abas, sem conceder acesso.
- Configuração de Menu compartilhada por tenant, perfil autorizado, árvore/preview/arrastar/novos agrupadores/restaurar; sem alfinete. Retirar item da sidebar conserva atalho autorizado no agrupador de Cadastros.
- Configurações reúnem contextos em abas por módulo e mantêm botões-atalhos; sem módulo não mostrar seção, com grants por contexto. Empresa/Geral mantém abas existentes autorizadas, sem reintroduzir a aba/frontend Permissões removida; Perfis de Acesso e autorização permanecem.
- Cadastros no rodapé acima de Configurações, sem agrupador próprio; Assinaturas como último agrupador principal. Grupos WhatsApp no Chat antes de Contatos, conservando atalho em Cadastros. Respeitar personalizações explícitas e caso de módulo único: cadastros disponíveis diretamente no agrupador CADASTROS da sidebar, sem duplicar a mesma rotina.
- Somente hubs /cadastros e /configuracoes: legenda abaixo do agrupador; Geral cinza, Chat azul, Chamados verde, Telemetria vermelho, Assinaturas azul escuro. Chat usa MessagesSquare e Assinaturas CreditCard nos dois hubs. Legenda Chat em Cadastros: “Cadastros do atendimento por chat.”
- Ícones específicos: Relatórios Telemetria ChartNoAxesCombined, Eventos ListChecks, Planos ClipboardPen e Financeiro DollarSign. Preservar rotas/grants, sem substituir ícones alheios.
- Dashboard raiz / abre primeiro dashboard autorizado; abas por módulo/grant, raiz conforme política própria; permissões Dashboard no início da subaba do módulo. Modal “Config. Dashboard - [aba]”; botão “Config. Dashboard”, Atualizar antes, inclusão/arrastar/duplicar/editar/excluir/restaurar conforme operações reais.
- Agendamentos abre Dashboard por padrão; acesso direto a tarefa preservado. Agendamentos anteriores/Gestão de Tarefas antes de Novo agendamento e na mesma linha.
- Integrações Telemetria sem painel de busca/filtros nem rodapé de paginação; configurar usa engrenagem. Eventos antes de Integrações. Revisão15/11 move ações ao cabeçalho Telemetria, preservando rótulos/handlers da aba.

### Cadastros, filtros compartilhados e proteção

- Clientes operacionais usam o mesmo cadastro/API/identidade em Geral/Chamados/Assinaturas/Telemetria; sem tabela paralela nem atalho substituindo cadastro real. Filiais/Departamentos/Contatos somente no contexto Clientes de Chamados; nas demais rotas suprimir Geral se única aba. Produtos nos contextos correspondentes reutiliza tela/rota canônica, sem frontend duplicado.
- Campos Adicionais: tabela CONTATOS/CLIENTES com coluna/filtro, namespaces contato.campo/cliente.campo, valores/grants separados. Dicionário de Tabelas: raiz+perfil, tabela/campos/telas/rotas e metadados/adicionais sem dados/segredos; atualizar catálogo ao mudar schema/rotas. Dicionário de Elementos: raiz+perfil, exemplos mockados, sem modificar dados reais.
- Filtros compartilhados por tenant de Chat/Histórico/Contatos: listas nativas/adicionais autorizadas, Escolhidos acima/Demais campos abaixo, restauração; identificação adicional na legenda, sem sufixo no título/painel. Busca e chips Todos/Privado/Grupos/Não lidas não entram como campos configuráveis. Cliente desmarcado por padrão. Busca principal “Buscar conversas...”. Não transformar preferência em licença/permissão.
- Instância: zero indisponível; uma opcional, selecionável e inicialmente desmarcada sem preferência salva; várias obrigatória/bloqueada para ocultação. Contar não arquivadas da tenant independentemente de online e respeitar escopo autorizado. Esta decisão substitui a indisponibilidade com uma instância.
- Humano/Agente de IA ocultos provisoriamente no Chat até nova ordem, preservando recursos/dados. A ação de massa chama “Encerrar Conversas em Massa”. Nova conversa nas listas do modal usa fundo surface-1 e hover/foco primary de Contatos, preservando operação.
- Numeração atual/futura: ano2/4 casas, Dígitos do ano somente se formato usa ano (inclusive tokens personalizados), sequencial padrão3 apenas em novas configurações; continuar após ultrapassar quantidade. Avanço irreversível explícito com aviso/confirmação, rejeitando regressão/colisão, inclusive concorrente. Preservar configurações e protocolos emitidos.
- Somente administrador original atribui Administrador; receber perfil não permite atribuí-lo novamente. Nome próprio editável somente pelo administrador da tenant conforme vínculo original; não ampliar identidade global ou acesso Central.
- Erros de acesso distinguem conexão/timeout/5xx, credencial rejeitada, acesso403, limite429, seleção/troca/convite expirados. Não orientar senha para indisponibilidade. Login somente erro inline vermelho, sem toast duplicado, sem detalhes internos.

### Procedimento e precedência

FIFO, relatórios atuais e futuros seguem sessão15/11: numeração reinicia em /INICIAR TRABALHOS, histórico separado; novas demandas mostram andamento/pendências, acumulado a cada5/pedido/final, coluna única e ícones apenas nos separadores. Sanitização somente por solicitação, nunca por pergunta automática; quando solicitada fica por último, após relatório e regras, preserva dados e não implica deploy. O retorno de preparação HML inclui o comando completo de renovação de acesso revisado, quando esse contexto for solicitado, sem executar automaticamente. Autorizações históricas de reset/publicação/recuperação não viram padrão permanente de atuação sobre ambientes.

## Arredondamento de Salvar — atividade12,15/11/2026

Em todo o sistema, telas atuais e futuras, os botões Salvar/Salvar alterações dos cadastros novos, duplicados e em edição devem usar o mesmo arredondamento rounded-lg (token --radius, atualmente12px) do botão Excluir do modal de exclusão. Aplicar no componente compartilhado, incluindo estado Salvando e usos legados save-action-button. Preservar cores, tamanho pequeno, fonte, labels por modo, hover, validações e operações; esta decisão altera somente o raio das bordas, sem tornar o botão uma pílula.

## Comando REGPAD — atividade13,15/11/2026

Quando o usuário escrever REGPAD (sem distinção de maiúsculas/minúsculas), interpretar como: “Aplicar essa regra a todas as telas do sistema que sejam compatíveis com a regra e armazená-la permanentemente para telas atuais e futuras.” Vincular REGPAD à regra indicada no pedido/contexto, implementar nas telas existentes compatíveis e registrar em AGENTS.md e no catálogo permanente para futuras telas. Preservar exceções contextuais, acessibilidade, permissões, isolamento e operações; não aplicar indiscriminadamente a elementos de outra natureza. Registrar não equivale a implementar ou verificar; comunicar evidências e limitações reais. O comando não autoriza deploy, sanitização, limpeza de dados ou ações fora do escopo da regra.

## Comando TELAPAD — atividade14,15/11/2026 (REGPAD)

Quando o usuário escrever TELAPAD (sem distinção de maiúsculas/minúsculas), entender “aplicar a configuração padrão de layout de tela” à tela/contexto indicado. Reutilizar os padrões vigentes de título, largura/recuos, cabeçalho/subtítulo ou contador, botões e sua ordem, painel de filtros e limpeza, Filtro de Data, apresentação lista/cards, ações padrão, exportação, tabela, cards, rodapé/paginação, estados, hover/foco e responsividade, somente onde compatíveis com a natureza da tela. Em listagens de cadastro, incluir o combo Layout da Listagem de Cadastros já aprovado. Não criar funcionalidades fictícias para completar o visual, impor tabela a dashboards, modificar contratos/fluxos/dados ou esticar modais; preservar permissões, acessibilidade e exceções contextuais. Usar a última versão das regras, não padrões históricos revogados. A aplicação desta definição via REGPAD torna o vocabulário e os padrões permanentes para telas atuais e futuras; não implica executar uma varredura de todas as telas sem um alvo solicitado nem afirmar conformidade sem verificar.

## Produtos — TELAPAD e proporção de Busca, atividades15–16,15/11/2026

Produtos usa TELAPAD com Cards como apresentação inicial, alternância Lista/Cards, Exportar Excel da página autorizada, paginação/rodapé padrão, título de card text-base e ações reais preservadas (inclusive Arquivar conforme contrato existente, sem convertê-lo em exclusão destrutiva). Na tela Produtos, quando existirem exatamente2 campos de filtro e um for Busca, distribuir largura útil em70% Busca/30% outro no desktop e60%/40% no tablet, descontando o intervalo entre campos. Trata-se de exceção contextual à grade tablet de4 colunas; mobile continua com a regra vigente. Botão limpar não conta como campo. Manter esse contexto nas telas/versões futuras de Produtos, sem estender indiscriminadamente a painéis de outra natureza.

## Controles de listagem mobile — atividade17,15/11/2026

No mobile (até767px), ocultar o botão Configuração de grade. Desabilitar a ordenação de registros quando não houver registros exibidos ou a listagem estiver carregando/em erro, sem apagar preferência de ordenação. Preservar comportamento desktop/tablet, demais ações e critérios salvos. Aplicar aos controles compatíveis de telas atuais e futuras; referência implementada na listagem Contatos. Não confundir com configurações de dashboard ou ações de coluna em outras tabelas.

## Alinhamento das ações do cabeçalho — atividade18,15/11/2026

Em todas as telas atuais e futuras, Novo e os botões textuais auxiliares à sua esquerda formam um conjunto alinhado à direita da área de conteúdo, inclusive mobile e tablet. Se quebrar para linha abaixo do título ou entre ações por falta de largura, manter alinhamento à direita das linhas. Novo continua por último, preservando ordem de teclado, labels, dimensões e operações. Aplicar ao marcador compartilhado data-section-header-actions; não modificar alinhamento dos rodapés de formulários/modais nem menus suspensos. Agendamentos é a referência do caso corrigido.

## Grades de cards — atividade19,15/11/2026

Cards de indicadores de dashboards e cards de registros de telas atuais e futuras são apresentados2por linha no mobile (até767px) e4por linha no tablet (768–1023px). Desktop preserva a grade própria. Usar data-card-grid nas grades específicas; cada card ocupa1coluna nesses intervalos, incluindo skeletons correspondentes. Permitir quebra das ações para caber, sem cortar dados/ações ou alterar permissões. Grades externas mistas de widgets mantêm gráficos/tabelas em largura adequada; agrupamentos de indicadores internos seguem2/4. Não aplicar a formulários, modais, filtros, anexos ou painéis de detalhe simplesmente porque usam Card. Esta decisão substitui a distribuição responsiva anterior das grades de indicadores/registros, preservando o caso mobile de Lista/Cards ocultos.

Complemento da atividade17/20,15/11/2026: Configuração de grade usa marcador data-grid-configuration e display:none prioritário no mobile até767px, inclusive quando classes de Button definem inline-flex. Manter disponível a partir de768px, respeitando permissões. Não ocultar o restante da barra de ações.

## Correção imediata do escopo da demanda19 — 15/11/2026

O usuário esclareceu explicitamente:2cards por linha no mobile e4no tablet aplica-se SOMENTE aos cards de DASHBOARDS, não aos cards de registros. Esta decisão substitui integralmente a extensão incorreta anterior às listagens. Reverter essa distribuição em Contatos, Clientes, Produtos, Planos, Tenants, Campanhas, Veículos e demais cards de registros; preservar seus layouts de listagem anteriores e todas as demais melhorias aprovadas. Manter2/4nas grades de indicadores de dashboards e seu exemplo no dicionário, com desktop preservado; gráficos/tabelas e formulários mantêm dimensões próprias. Não inferir extensão a registros em telas futuras.

## Nova conversa no cabeçalho Chat — atividade21,15/11/2026

Somente na tela Chat, o botão Nova conversa do cabeçalho ao lado de Atualizar usa o mesmo arredondamento deste (rounded-lg/token --radius,12px), em desktop, mobile e tablet. Preservar dimensão36px, fundo, ícone, permissões e abertura explícita do modal; não estender a outros botões Nova conversa de cadastros/modais sem pedido.

## Layout mobile dos cards de indicadores — atividade22,15/11/2026 (REGPAD)

Cards de dashboards e indicadores/resumos de telas, EXCETO cards de registros, usam no mobile a organização do Dashboard Chat: título ocupando a linha inteira; valor abaixo à esquerda e ícone no final à direita dessa linha; legenda, se houver, abaixo do valor. Preservar desenho, cores e fundos do ícone, fontes/dados e operações existentes. Aplicar via marcadores de indicador nos componentes compartilhados e indicadores legados compatíveis, para telas atuais e futuras. Não aplicar a registros, gráficos, tabelas, formulários ou modais por semelhança visual; desktop/tablet mantêm sua composição. Esta regra de organização mobile não reintroduz2/4nas listagens revogadas na correção19.

## Substituição da atividade21 — atividade23,15/11/2026

O usuário revogou a alteração de Nova conversa: restaurar seu arredondamento original8px. Somente no Chat, Atualizar e o disparador Ações em massa/Ações das conversas adotam o mesmo raio8px do botão Nova conversa, em desktop/mobile/tablet. Substitui integralmente a referência12px da atividade21; preservar alturas36px, cores, ícones, foco, carregamento, permissões e operações. Não alterar Atualizar em outras telas nem os itens internos do menu.

## Ensaio de densidade mobile — Dashboard Chamados, atividade24,15/11/2026

Primeira aplicação solicitada SOMENTE nos indicadores do Dashboard Chamados no mobile: padding10px nos cards,8px em eventual wrapper de indicadores, intervalo título/valor8px, ícone16px em área24px, preservando desenho/cores/fundos. Remover altura mínima de gráfico indevidamente herdada no conteúdo de visualização cards para compactar indicadores. Não aplicar a gráficos/tabelas, registros, desktop/tablet ou demais dashboards sem nova solicitação; usuário pediu avaliar primeiro este contexto. Preservar título linha inteira, valor/ícone e legenda aprovados na22.

## Dimensões fixas da barra do Chat — atividade25,15/11/2026

Na tela Chat, Atualizar e Ações em massa/Ações das conversas têm dimensões fixas iguais Nova conversa:36×36px, sem encolhimento flex, em desktop/mobile/tablet. O espaço necessário deve ser cedido pelo campo Busca, com largura flexível e min-width0; preservar os controles internos da Busca, ícones, raio8px, cores, permissões e operação. Não reduzir os botões nem ampliar esta exceção aos cabeçalhos textuais de outras telas.

## Valores dos contadores Dashboard Chat mobile — atividade26,15/11/2026

Somente no mobile (até767px), reduzir levemente a fonte dos valores dos cards contadores do Dashboard Chat de30px para26px, linha32px. Preservar fontes dos títulos/legendas, ícones, cores, valores e estrutura. Não aplicar a desktop/tablet, outros dashboards ou cards de registros.

## Abreviações Dashboard Chamados mobile — atividade27,15/11/2026

Somente nos títulos dos indicadores do Dashboard Chamados até767px, apresentar “Ag. validação” no lugar de “Aguardando validação” e “DEV ag. aprovação” no lugar de “DEV aguardando aprovação”. Preservar rótulos completos no desktop/tablet e demais contextos, inclusive legendas explicativas, status, filtros, dados e configurações persistidas. Usar apresentação responsiva, sem renomear estados ou alterar API.

## Padding Dashboard Chat mobile — atividade28,15/11/2026

No contexto mobile dos ajustes em curso, reduzir15% o padding interno dos indicadores do Dashboard Chat:16px para13,6px em todos os lados. Manter o escopo até767px; desktop/tablet, demais dashboards, registros, fontes e ícones preservados. Não generalizar esta densidade contextual sem nova solicitação.

## Zero sem traço nos indicadores — atividade29,15/11/2026

Quando o valor de um card indicador for zero, apresentar zero sem corte/traço interno. Usar glifo simples da fonte sans do sistema somente nesse valor (inclusive0,00/0%), mantendo tamanho, peso, cor e alinhamento. Valores não zero conservam a tipografia existente; não modificar dados, formatadores ou registros. Não afirmar que desativar OpenType zero sozinho remove um traço que faça parte do desenho padrão da fonte monoespaçada.

## Redução adicional de fonte Dashboard Chat mobile — atividade30,15/11/2026

Por solicitação explícita de redução adicional10% e confirmação mobile, os valores dos contadores Dashboard Chat passam de26px para23,4px (26×0,90), mantendo linha32px. Substitui o tamanho26px da atividade26 somente no mobile. Preservar títulos, legendas, padding13,6px, ícones, dados,desktop/tablet eoutrosdashboards.

## Espaço título/valor Dashboard Chat mobile — atividade31,15/11/2026

Reduzir15% o intervalo entre título e valor dos indicadores do Dashboard Chat no mobile até767px:12px para10,2px. Acompanhar o ícone na mesma linha para manter alinhamento. Preservar padding13,6px, fonte23,4px, legenda, desenho/cores dos ícones, desktop/tablet eoutrosdashboards.

## Padding vigente Dashboard Chat mobile — atividade32,15/11/2026

Aumentar5% o padding entre conteúdo e borda dos indicadores Dashboard Chat no mobile, sobre o valor vigente13,6px: novo14,28px em todos os lados. Substitui somente o padding da atividade28; manter intervalo título/valor10,2px, fonte23,4px, ícones, legendas e demais contextos. Desktop/tablet nãoalterados.

## Intervalo vigente Dashboard Chat mobile — atividade34,15/11/2026

Redução adicional15% sobre intervalo vigente10,2px entre título e valor: novo8,67px(10,2×0,85). Somente indicadores DashboardChat mobileaté767px, mantendoíconealinhadonamesmalinha. Substitui10,2pxda31; preservar padding14,28px,fonte23,4px,legendas,ícones,desktop/tablet eoutroscontextos. Atividade33degeneralizaçãofoicancelada,nãoaplicar estaregraaoutrosdashboards.

Complemento da atividade34,15/11/2026: o usuário fixou o intervalo título/valor em8px exatos, substituindo8,67px, somente nos indicadores do DashboardChat mobile. Ícone acompanha a linha; demais configurações preservadas.

## Padding Dashboard Chat mobile fixado em12px — atividade35,15/11/2026

Por decisão explícita, padding conteúdo/borda dos indicadores DashboardChat mobile passa a12px nos quatro lados, substituindo14,28px da32. Preservar intervalo título/valor8px,fonte23,4px,ícones eoutroscontextos. Semextensãoautomáticaaoutrosdashboards;33continua cancelada.

## REGPAD vigente — densidade mobile dos indicadores, atividade36,15/11/2026

O usuário autorizou novamente a aplicação geral da configuração final do Dashboard Chat, incluindo tamanho do ícone. Aplicar aos cards de indicadores de TODOS os dashboards e resumos de telas compatíveis (Chamados, Assinaturas, Tenants, Financeiro etc.), atuais e futuros, SOMENTE no mobile até767px: padding12px nos quatro lados; título na linha inteira; valor abaixo à esquerda em23,4px/linha32px; ícone24×24px à direita da linha, sem padding extra em seu contêiner; intervalo título/valor8px, ícone alinhado; legenda abaixo do valor com4px. Preservar desenho/cores/fundos dos ícones, dados, semântica e ações; valoreszero mantêmglifosemtraço. Desktop/tablet preservados. Cards de REGISTROS, formulários, gráficos e tabelas não recebem esta densidade. Esta decisão substitui as densidades contextuais anteriores da24/26/28/30/31/32/34/35 nos indicadores abrangidos; não altera o cancelamento histórico da33, pois a autorização vigente é36. Não restaurar a distribuição2/4para registros revogada na19.

Atividade37,15/11/2026: título padrão do indicador total de Telemetria é “Total ocorrências”. Atualizar também apresentação de configuração salva com o título padrão antigo “Total de ocorrências”, preservando títulos personalizados, dados e identificador do indicador; sem gravação automática da preferência.

Atividade38,15/11/2026: título padrão do indicador activeVehicles de Telemetria é “Veículos ativos”, substituindo “Veículos cadastrados ativos”, inclusive na apresentação de preferências com o padrão antigo. Preservar títulos personalizados, contagem e identificador, sem gravação automática.

Atividade39,15/11/2026: título padrão do indicador monitoredCustomers de Telemetria é “Monitorados”, substituindo “Clientes monitorados”, inclusive na apresentação de configurações com o padrão antigo. Preservar títulos personalizados, contagem de clientes monitorados e identificador, sem gravação automática.

## Ícones dos indicadores Telemetria — atividade40,15/11/2026

No Dashboard Telemetria, preservar desenhos e usar cores distintas:Total ocorrências azul;Novas ocorrências roxo;Em tratamento amarelo/âmbar;Aguardando cliente laranja;Concluídas verde;Monitorados ciano;Veículos ativos índigo. Incluir variantes de contraste dark, sem alterar fundos,tamanhos,contagens ououtrosdashboards.

Atividade41,15/11/2026: remover do Dashboard Chamados, em desktop/mobile/tablet, a frase “Indicadores dos chamados criados no período selecionado.” e seu elemento de apresentação, sem manter espaço reservado; preservar filtro Período e consultas.

Atividade42,15/11/2026: Dashboard Chamados substitui seletor mensal pelo Filtro de Data padrão Período/Dt.Inicial/Dt.Final, Hoje inicial, máscara mobile/tablet, datas protegidas fora dePersonalizado e limparrestauraHoje. Consulta usa createdFrom/createdTo reais, último inclusivo atéfimdodia;intervalosincompletos/invertidosnãofazemconsulta semlimite. Não alterar autorizações/configurações/KPIs nem backend. Substitui a exceção mensal anterior deste dashboard.

## Ajustes de filtros — 15/11/2026, atividades 43–45

- Dashboard Telemetria: Plataforma e Cliente antes do Filtro de Data, usando seletores e escopo existentes. Os indicadores de inventário continuam representando o inventário ativo da tenant; os filtros da consulta existente afetam ocorrências.
- Limpar filtros compartilha a célula do último filtro, ao final da última linha, sem gerar uma linha exclusiva. Reservar espaço para não sobrepor o campo; aplicar aos painéis compartilhados atuais e futuros.
- Dashboard Admin: ordem Cliente, Tenant e Filtro de Data; preservar vínculo e validação das seleções.

## Formato de atividades — 15/11/2026

Apresentar cada atividade como `N. CONTEXTO - Descrição.`, usando MOBILE, TABLET, DESKTOP ou GERAL conforme o alcance real. Manter numeração original, uma coluna, separadores por status e ícones somente nos separadores. Aplicar nos próximos relatórios.

## Produtos — apresentação em Cards, 15/11/2026

Por solicitação do usuário, desabilitar a opção Lista da tela de Produtos, mantendo Cards como apresentação inicial. Esta exceção é específica de Produtos e não desabilita Lista nos demais cadastros.

## Apresentação de status — complemento REGPAD, 15/11/2026

Títulos de status devem ficar sozinhos na linha: `🔄 **Em andamento:**` e `⏳ **Pendentes:**`, seguidos de linha em branco e atividades abaixo no formato `N. CONTEXTO - Descrição.` Nunca colocar atividades na mesma linha do título nem em sequência separada por ponto e vírgula. Manter esse formato nos próximos relatos.

## Clareza das atividades — complemento REGPAD, 15/11/2026

Descrever cada atividade com contexto, tela/componente, alteração solicitada e comportamento esperado, incluindo exceções relevantes. Evitar rótulos vagos como Avatar, Largura do BI ou Texto de Assinaturas. A descrição precisa permitir compreender posteriormente o pedido sem reler o chat. Aplicar aos próximos registros e relatórios.

## Regras e ajustes aprovados — atividades 47–60, 15/11/2026

- Dashboard Admin: Volumetria exclui a raiz oficial registrada, nunca inferida por nome; o filtro Tenant não lista a raiz. Demais indicadores não foram excluídos por essa decisão.
- Volumetria por cliente: padrão de uma coluna; tabela compactada para conter Cliente, Logins, Instâncias, Atendentes e Campos Adicionais nessa largura, sem rolagem horizontal. Remover a legenda de coleta local; preservar avisos reais de indisponibilidade.
- Mobile: avatar do cabeçalho sem campo/fundo/contorno externo; manter o avatar e a abertura do perfil.
- Dashboard Chamados: filtros Tipo, Cliente, Filial e Departamento antes do Filtro de Data; trocar Cliente limpa a Filial; catálogos e consultas mantêm escopo da sessão.
- Dashboard Assinaturas: filtros Produto, Plano e Filtro de Data, Hoje por padrão. Datas financeiras usam competência nominal da fatura, sem mudar para fluxo de caixa. Plano selecionado usa sua moeda; sem Plano, preservar BRL, sem somar moedas diferentes. Filtro financeiro de Plano/Produto usa snapshot histórico da fatura, preservando classificação histórica após alterações do contrato ou plano.
- Dashboard Telemetria: seletores fechados mostram Todas para Plataforma e Todos para Cliente; pesquisa aparece ao abrir. Ícone Novas ocorrências verde; fundos dos ícones em tom claro da própria cor.
- Veículos Telemetria: cabeçalho, rodapé e seletor 10/25/50 por página usam o mesmo cinza secundário do botão Exportar Excel em estado normal; preservar fundo dos registros.

## Cinza de tabelas — REGPAD, atividade61, 15/11/2026

Em todas as tabelas atuais e futuras, usar o mesmo cinza do botão Exportar Excel em estado normal (token secondary) no cabeçalho, rodapé e seletor de quantidade por página (10/25/50 e demais opções). Preservar fundo dos registros e cores dos indicadores de status. Usar GridPaginationFooter/data-listing-footer para novos rodapés. Esta regra substitui o cinza surface-2 anterior nesses elementos.

## Veículos — ajuste de cinza, atividade62, 15/11/2026

Por nova solicitação do usuário, somente na tabela de Veículos Telemetria, cabeçalho, rodapé e seletor de quantidade usam surface-1, igual ao fundo visível da Busca e das ações no estado normal. Esta decisão substitui secondary nesse contexto; o padrão global das demais tabelas permanece vigente. Preservar fundo dos registros.

## REGPAD — atividades65–67, 15/11/2026

- Cabeçalho Ações deve ficar centralizado sobre o conjunto real de botões visíveis, sem mover os botões nem alterar larguras de colunas. Considerar permissões, redimensionamento e colunas fixas/sticky. Nas tabelas novas usar RecordActionsHeader; sem registros, centralizar na célula. Cabeçalhos intencionalmente vazios continuam sem título.
- Nova referência global de cor para cabeçalhos, rodapés de tabelas e seletores de quantidade: surface-1, igual ao fundo da Busca e das ações em estado normal. Esta decisão substitui a referência secondary/Exportar Excel da atividade61 e generaliza o ajuste62 para todas as tabelas compatíveis atuais e futuras. Preservar fundo dos registros.
- Botões de ordenação, configuração de grade, Exportar Excel e Card/Lista: fundo surface-1 em estado normal não selecionado. Preservar o azul/gradiente do selecionado, hovers, foco, comportamento e permissões. Aplicar a telas atuais e futuras.

## REGPAD — atividade68, 15/11/2026

Atualizar, Config. Menu e Config. Dashboard em todas as telas, além de Nova Conversa e Ações em massa da barra do Chat, usam surface-1 em estado normal. Preservar hovers, estado pressionado, tamanhos e comportamento de atualização. Nova Conversa do Chat deve manter ícone legível em foreground e borda normal, em vez de ícone branco sobre superfície clara. Aplicar também a futuras telas compatíveis.

## Nova conversa em destaque — atividade69, 15/11/2026

Exceção explícita à cor normal cinza da atividade68: Nova Conversa da barra do Chat e Nova conversa do Histórico de Conversas devem manter o visual de hover também em repouso. Chat conserva gradiente com brilho do hover; Histórico conserva fundo/borda primary e texto primary-foreground. Preservar ações e tamanhos.

## Chat — ícones de ações em massa, atividade70, 15/11/2026

No menu de ações em massa do Chat, usar verde para Iniciar em Massa, azul para Transferência em Massa e vermelho para Encerrar Conversas em Massa, com tons legíveis em tema escuro. Preservar textos, permissões e ações.

## Estado vazio de listagens — esclarecimento da atividade73, 15/11/2026

Usar a referência visual de Chamados quando não houver registros: EmptyState com ícone, título e orientação centralizados, sem cabeçalho de tabela nem rodapé/paginação. Ação de criação somente onde o contexto e as permissões permitirem; histórico não oferece criação de execução. Preservar distinção entre carregamento, erro e ausência de registros.

## REGPAD — estado vazio de cadastros e históricos, 15/11/2026

Aplicar a todas as listagens atuais e futuras compatíveis o painel EmptyState da tela de Chamados: ícone, título e orientação centralizados; sem cabeçalho de tabela e sem rodapé/paginação quando não houver registros. Manter filtros e controles de apresentação. Botão de criação somente quando permitido e pertinente; nunca criar ações fictícias em históricos. Carregamento e erro devem continuar distintos do estado vazio.

## TABPAD — atividade75, 15/11/2026

TABPAD significa aplicar o padrão de apresentação de tabelas/listagens: cabeçalho e rodapé surface-1, Ações centralizado nos botões, ações de registro uniformes, hover, paginação GridPaginationFooter, exportação Excel e alternância Card/Lista quando suportada (oculta no mobile). Sem registros, EmptyState sem tabela ou rodapé. Preservar permissões e contratos; não inventar operações backend ausentes. Aplicar às telas atuais e futuras compatíveis. Eventos Telemetria preserva Visualizar/Editar e permite Duplicar abrindo um formulário novo com sufixo - cópia e código de origem vazio, sem salvar automaticamente. Exclusão de eventos não existe no contrato atual e não deve ser simulada.

## Integrações de Telemetria — atividade76, 15/11/2026

Carregar os dados na primeira abertura; com cache, não recarregar automaticamente ao montar a aba, focar a janela, reconectar ou por intervalo. Atualizar explicitamente pelo botão e após gravação; falhas não causam tentativas automáticas repetidas. Manter escopo por tenant/sessão.

## REGPAD — carregamento contextual do Atualizar, atividade79, 15/11/2026

Durante atualização manual, ocultar visualmente conteúdo e apresentar blocos cinza de carregamento compatíveis com os componentes reais da própria tela: quantidade, posição, largura, altura e responsividade. Nunca usar os três cards genéricos para todas as telas nem deixar dados legíveis sob efeito de opacidade. Reutilizar a geometria dos componentes montados, mascarando-os por skeletons; preservar rascunhos, seleção, estado vazio e contexto. Usar RefreshContent para conteúdo atualizável e Card/data-ui-card para blocos; no Chat usar linhas de conversa correspondentes, não cards de dashboard. Manter status acessível fora da região oculta, impedir interação durante atualização e respeitar redução de movimento. Feedback mínimo da página continua500ms; atualização de um card permanece local e sem atraso artificial. Aplicar às telas atuais e futuras compatíveis.

## Dashboard Admin — atividade85, 15/11/2026

Todos os indicadores e BIs administrativos excluem os dados da tenant raiz oficial registrada. Usar identidade oficial, nunca nome. Não apagar dados nem desativar coleta operacional; a exclusão pertence às consultas do dashboard. Preservar dados das tenants clientes, inclusive perfis comerciais compartilhados, e contratos/faturas ainda sem tenant.

## REGPAD — título do navegador, atividade86, 15/11/2026

O título da aba é imutável: Trixus | App. Todas as rotas atuais e futuras, incluindo carregamento e erro, devem usar exatamente esse texto, sem nome da tela nem contadores de conversas. Não alterar títulos visuais das páginas por esta regra.

## REGPAD — Atualizar antes de Novo, atividades87/88, 15/11/2026

Toda tela de listagem/cadastro com cards abaixo dos filtros deve oferecer Atualizar antes de Novo cadastro, disponível pela permissão de leitura e independente de criação. Aguardar as consultas reais que alimentam indicadores e registros; preservar filtros, página, seleção e formulários. Usar RefreshButton/useManualRefresh e skeleton contextual RefreshContent, com500ms de feedback mínimo e falhas reais. Atalhos existentes imediatamente antes de Novo podem permanecer entre Atualizar e Novo. Atualização de card isolado mantém sua exceção local. Aplicar a telas atuais e futuras compatíveis.

## REGPAD — fundo normal de Atualizar, 15/11/2026, atividade99

Todo RefreshButton deve marcar data-normal-surface-control e usar surface-1 em repouso, inclusive com título contextual como Atualizar grupos. Não depender do texto exato do tooltip para aplicar a cor. Preservar hover, foco, carregamento e a exceção de atualização local de cards. Aplicar às telas atuais e futuras compatíveis.

## REGPAD — caixas de alerta, atividade102, 15/11/2026

Caixas vermelhas de alerta, amarelas de atenção e azuis informativas usam texto alinhado à esquerda e ícone de 30×30 px (aproximadamente uma linha e meia), centralizado verticalmente em relação ao bloco de texto, sem encolher. Preservar cores semânticas, textos, acessibilidade e ações. Usar Alert/data-standard-alert nas telas novas; aplicar também às caixas existentes compatíveis. Não aplicar a indicadores, badges, toasts compactos, ícones de campos ou mensagens sem caixa.

## REGPAD — tipografia dos alertas, complemento103, 15/11/2026

Mensagens em caixas azuis informativas e amarelas de atenção usam a mesma tipografia do aviso vermelho de restauração: fonte do sistema, 14 px, entrelinha 20 px e peso normal, alinhada à esquerda. Preservar cores semânticas, links, ações e destaques explícitos de nomes/dados (strong). Aplicar às caixas atuais e futuras compatíveis, sem alterar títulos de páginas, indicadores ou badges. Complemento autorizado para execução imediata; dimensionamento por linhas dos ícones da atividade103 continua na fila.

### Complemento103 — cor do texto dos alertas

O texto das mensagens azuis e amarelas usa foreground, igual ao texto do aviso vermelho: escuro no tema claro e legível no escuro. A cor semântica permanece na caixa e no ícone; preservar cores próprias de links e ações. Esta correção integra o REGPAD103.

## REGPAD — editores de horário no mobile, 15/11/2026

Nos editores tabulares de horário compatíveis (Jornada de Trabalho, Instâncias e futuros), campos Início/Fim têm altura de 36 px, igual às ações. No mobile usar 80% da largura disponível de sua coluna, centralizados, preservando leitura HH:mm; reservar espaço para três ações de 36×36 px, espaçamento entre elas e recuo direito de 8 px. Desktop mantém larguras próprias. Copiar e adicionar usam fundo normal surface-1; Novo horário tem hover do botão Novo (gradiente azul e ícone branco). Preservar validação, seleção e ações; não alterar outras entradas de data/hora indiscriminadamente.

## Restauração de fábrica por tenant — esclarecimento93, 15/11/2026

A restauração é executável pelo cliente autorizado na própria tenant da sessão, incluindo a raiz apenas sobre si mesma. Nunca restaurar outras tenants ou parâmetros globais da plataforma por esse botão. Preservar dados, cadastros, históricos, permissões/perfis, módulos/licenças, credenciais e próximo sequencial; exigir conferência e confirmação explícita. Não confundir preferências locais do navegador ou cadastros operacionais com configurações compartilhadas restauráveis.

## Relatório acumulado — atividades canceladas, 15/11/2026

Omitir atividades canceladas dos relatórios apresentados ao usuário. Manter histórico interno e numeração original das demais, sem renumerar para preencher lacunas. Apresentar concluídas, em andamento e pendentes no formato aprovado.

## Relatório acumulado — separador, 15/11/2026

Usar hífen simples (-), não travessão (—) nem meia-risca (–), entre o contexto e a descrição das atividades. Exemplo: 94. GERAL - Centralizar a quantidade selecionada por página.

## REGPAD — seleção pesquisável de Cliente, 15/11/2026

Campos de seleção de Cliente compatíveis usam SearchableSelect: um único campo visível com pesquisa e opções no popup, sem busca empilhada com select. Mostrar nome escolhido em repouso, pesquisar nomes sem diferenciar acentos/caixa, preservar vínculo/tenant/permissões/obrigatoriedade e dependências como filial/departamento. Em filtro, preservar opção Todos e sem obrigatoriedade; cadastro usa Buscar cliente... e validação existente. Portal com cliente fixado permanece protegido. Aplicar a telas atuais compatíveis e futuras, respeitando a fila de implementação.

## Seletor de quantidade mobile - 16/11/2026

Em todos os rodapés de listagem atuais e futuros, o seletor de quantidade por página no mobile segue o seletor de Contatos (GridPaginationFooter): 64 × 24 px e fonte de 12 px, inclusive Clientes. Esta exceção de paginação prevalece sobre a fonte mobile de campos de formulário, preservando opções, seleção, paginação e apresentação desktop/tablet.

## REGPAD - alinhamento da quantidade por página - 16/11/2026

Em todos os seletores de quantidade por página atuais e futuros, centralizar o valor selecionado no campo fechado em todas as visões. Manter as opções do menu aberto alinhadas à esquerda. Preservar tamanho compacto mobile, opções e comportamento de paginação.

## Biblioteca central de componentes - decisão de 16/11/2026

O usuário autorizou levantar e consolidar todos os elementos e comportamentos reutilizáveis do Trixus, além dos exemplos solicitados, começando por botões e seguindo tabelas, rodapés, filtros, cards, dashboards, modais e telas. A biblioteca em src/components/trixus-library é a entrada para componentes compartilhados existentes; o catálogo em docs/biblioteca-trixus documenta origem, cobertura e pendências. REGPAD continua a solicitar aplicação do padrão; suas regras devem ser implementadas na origem compartilhada, preservando decisões e exceções no AGENTS.md. Não considerar mera reexportação como migração concluída. Preservar contratos, callbacks, rascunhos, acessibilidade, permissões e isolamento ao migrar consumidores; diferenças de negócio não são automaticamente duplicações visuais. O Dicionário de Elementos deverá demonstrar a mesma origem real, com dados fictícios isolados.

A biblioteca deve contemplar obrigatoriamente desktop, tablet e mobile em cada família, incluindo interação e estados. Conferência em uma visão não certifica as outras; registrar cobertura separada. Preservar as regras diferentes de cards de registros e cards de indicadores.

## Evidências visuais por atividade - 16/11/2026

Nos relatórios de atividades visuais, apresentar a captura Depois com atalho para consulta. Apresentar Antes somente se o usuário tiver enviado print de referência, identificando-o como referência do usuário; não reconstruir uma captura anterior e apresentá-la como histórica. Identificar desktop, tablet ou mobile conforme a captura efetivamente realizada, sem alegar as três visões quando não verificadas. Usar o painel lateral direito para exibir evidências quando disponível.
Quando houver captura Antes enviada pelo usuário e captura Depois, apresentar lado a lado quando houver largura disponível (Antes à esquerda, Depois à direita); em espaço menor, empilhar Antes acima e Depois abaixo. Sem referência enviada, apresentar somente Depois.

## Cor neutra da biblioteca - 16/11/2026

Por autorização imediata do usuário, o fundo neutro normal de campos e botões compartilha --control-background, definido como --surface-1 (referência Atualizar). Reutilizar bg-control nas bases da biblioteca; Exportar e Importar/Exportar seguem o mesmo tom. Preservar regras específicas aprovadas, incluindo o destaque normal de Nova conversa, ações primárias Novo/Salvar, confirmações destrutivas, estados selecionados e cores semânticas. Hovers e desabilitados mantêm seu comportamento; não substituir cores de indicadores/status ou balões do Chat por cinza. Válido em desktop, tablet e mobile.

## Revisão de evidências visuais - 16/11/2026

O usuário descartou o pedido de gerar/apresentar a imagem Depois em cada atividade. Fica revogada essa obrigatoriedade e a comparação automática Antes/Depois da regra anterior. Não gerar capturas como entrega por padrão. Evidências existentes permanecem preservadas; capturas necessárias à verificação ou solicitadas explicitamente podem ser utilizadas, sem torná-las obrigação do relatório.

## Biblioteca - separação entre indicadores e painel, 16/11/2026

Manter 12 px entre o conjunto de cards de indicadores e o painel independente seguinte, inclusive estado vazio/carregando, usando PANEL_SECTION_GAP da biblioteca. Preservar partes integradas de uma tabela.

## Intervalo geral entre componentes - 16/11/2026

Intervalo padrão de 12 px entre blocos independentes de tela, em desktop, tablet e mobile. A origem compartilhada é --trixus-section-gap/PANEL_SECTION_GAP. Aplicar a painéis, conjuntos de indicadores, listagens e rodapés separados; preservar espaçamento interno de controles, ícones/textos e partes integradas de tabelas. Novos componentes devem reutilizar esse token.

### Complemento - filtros, indicadores, registros e BIs

O intervalo padrão de 12 px abrange painel de filtros → conjunto de cards, filtros → registros, entre cards independentes e entre BIs. Usar --trixus-section-gap e PANEL_GRID_GAP/PANEL_SECTION_GAP na origem compartilhada; manter o mesmo valor nas três visões. Não alterar espaçamento interno nem separar partes integradas da mesma tabela.

## Campo Data compartilhado - 16/11/2026

DateInput da biblioteca reutiliza DashboardDateInput com entrada textual dd/mm/aaaa nas três visões, máscara numérica, atalho H para hoje, calendário e contrato ISO yyyy-mm-dd. Datas protegidas continuam somente leitura. O formulário de Assinaturas mantém início/fim e regras de período indeterminado; evitar apresentação nativa diferente no desktop.

## Reutilização de Data e Data e hora - 16/11/2026

Input date/datetime-local usa MaskedDateControl na origem: dd/mm/aaaa e dd/mm/aaaa hh:mm em desktop/tablet/mobile, calendário, atalho H, validação de calendário/horário e callbacks ISO existentes. DateInput e DateTimeInput são entradas da biblioteca; filtros e Campos Adicionais reutilizam essa origem. Preservar fuso/conversões de cada domínio, limites min/max e campos protegidos. Pickers nativos auxiliares ocultos não são campos visuais duplicados; competência month e hora isolada mantêm contratos próprios.

## REGPAD - intervalos de 16 para 12 px, 16/11/2026

Entre componentes/blocos compatíveis, substituir gap/space e margens verticais de 16 px por 12 px nas três visões, reutilizando --trixus-section-gap e SectionStack. Não alterar fontes de 16 px, dimensões de ícones/controles, paddings internos com regras próprias ou offsets negativos de alinhamento. Não acumular margem de um bloco com gap do contêiner. Aplicar a telas atuais e futuras; migração de classes documentada em .task-backups/spacing-16-to-12-20261116/manifest.json.

## Exportar Excel sem registros - 16/11/2026

Ocultar Exportar Excel quando não houver registros na página exportável; não apresentar ícone vazio/desabilitado nesse caso. Com registros, preservar bloqueios de acesso/carregamento e a exportação apenas dos dados autorizados. Regra na origem ExportExcelButton.

## REGPAD - intervalo da barra de apresentação - 16/11/2026

Manter 12 px entre os cards/indicadores e a barra Exportar/Card/Lista, e 12 px entre essa barra e os registros/painel seguinte, em todas as visões. Identificar o contêiner com data-listing-toolbar; dentro de SectionStack, o gap do contêiner define o intervalo sem acumular margens. Barra sem controles visíveis não deve reservar uma linha vazia no mobile. Regra para telas atuais e futuras.

## Exceção aprovada - espaçamento da tela de Chat, 16/11/2026

A tela operacional de Chat (lista/conversa e componentes próprios) conserva os espaçamentos anteriores à migração geral de 16 para 12 px. Marcar data-chat-spacing-exempt para excluir as regras globais de intervalo desse contexto. A exceção não abrange Histórico, Campanhas, Agendamentos, dashboards ou demais telas do módulo. Preservar demais correções e padrões aprovados.

## Regra permanente aprovada — filtros desktop com até oito campos por linha, 16/11/2026

Por solicitação explícita do usuário, o padrão desktop passa de sete para oito filtros visíveis por linha em todos os painéis de telas e dashboards compatíveis, atuais e futuros. O nono campo inicia a segunda linha, e assim sucessivamente. Esta decisão substitui a regra anterior de sete campos. Usar o padrão central de FilterGrid; ações de limpar e controles auxiliares não contam como filtros. Manter Filtro de Data ao final (Período, Dt. Inicial e Dt. Final), regras mobile/tablet, permissões e consultas. Agendamentos passa a seguir esse padrão geral, sem exceção local.

## REGPAD — execução e comprovação obrigatórias, 16/11/2026

REGPAD exige inventariar as telas/componentes compatíveis, fazer a varredura dos consumidores e exceções, aplicar efetivamente a regra nas telas atuais compatíveis e centralizá-la para telas futuras. Alterar somente documentação ou o valor padrão sem conferir os consumidores não conclui a solicitação. Preservar exceções explícitas e distinguir código atualizado de comportamento conferido no navegador; não alegar validação visual de dispositivos não medidos.

## Consolidação das regras reutilizáveis — 16/11/2026

- Agendamentos: no mobile/tablet, manter ações superiores na mesma linha, alinhadas à direita, com Novo por último; abas pequenas em uma linha horizontal acessível.
- Sidebar padrão do Chat: Chat, Contatos, Grupos de WhatsApp, depois os demais itens; preservar personalização explícita salva pela tenant e permissões.
- Alertas semânticos vermelhos, amarelos e azuis: ícone centralizado verticalmente e dimensionado pelas linhas reais (1=15 px, 2=25 px, 3 ou mais=30 px), recalculando ao redimensionar e alterar texto. Esta regra substitui o tamanho fixo anterior.
- Mobile: campos mantêm foco funcional, teclado, validação e seleção, sem destaque decorativo de foco, inclusive editor HTML. Não ocultar erros de validação.
- Telefone: Tab entra diretamente no número, sem parada no DDI. Manter seleção do país por clique e Alt+Seta para baixo no campo do número.
- Menus de variáveis: Saudação, Instância, Nome, Cliente, Departamento e Perfil quando suportados; depois os demais campos e adicionais em sua sequência configurada. Preservar identificadores e resolução; não oferecer variáveis inexistentes.
- Campos locais de Cliente compatíveis usam CustomerSearchSelect/SearchableSelect; preservar catálogo autorizado, obrigatoriedade real, cliente fixado no Portal, Todos nos filtros e contratos dos callbacks.
- A biblioteca é a origem das ações padrão, inclusive Dicionário e Grupos: preservar eventos, bloqueios de acesso e callbacks especializados ao reutilizar.

## Validação agregada de cadastros - 16/11/2026

Ao salvar criação/edição, apresentar de uma vez todos os campos obrigatórios ausentes aplicáveis, em popup padrão no canto superior direito, e destacar os campos sem apagar o rascunho. Seletores devem validar a escolha efetiva, não somente o texto pesquisado. Respeitar condições, campos protegidos/desabilitados e o contrato de cada domínio; não transformar campos opcionais em obrigatórios para preencher a lista. Anexos de Chamados permanecem opcionais enquanto não houver política explícita que os exija. Formulários nativos com Button submit reutilizam guardNativeRequiredSave; formulários com noValidate/onClick próprio mantêm sua lista explícita via showRequiredFieldsToast. Autenticação preserva sua apresentação de validação própria e não recebe toast de obrigatórios. Datas e datas/horas com rascunho inválido bloqueiam o salvamento por guardMaskedDateSave, inclusive quando o campo é opcional; o rascunho inválido não pode ser salvo como vazio silenciosamente. Aplicar aos formulários atuais compatíveis e futuros; novas condições devem integrar o resumo do mesmo formulário.

## REGPAD — cards de registros e controles de apresentação, 16/11/2026

Cards de registros compatíveis atuais e futuros usam RecordCard com 12 px entre conteúdo e bordas nos quatro lados, nas três visões. Cards seccionados mantêm bordas integradas: raiz sem padding, RecordCardSection com 12 px e RecordCardFooter com recuo de 12 px. Esta regra não muda indicadores, modais, formulários nem a lista operacional do Chat. O manifesto de migração está em .task-backups/record-card-padding-20261116/manifest.json.

Card/Lista usa PresentationToggleButton da biblioteca, tamanho36×36px, ícone16×16px e arredondamento do token --radius (12px), incluindo Assinaturas. Preservar estado selecionado, hover, callbacks e ocultação mobile aprovada. Não basta importar: conferir os consumidores atuais e medir as telas afetadas.

Intervalo entre painel/indicadores, barra de apresentação e registros: usar SectionStack para evitar soma de margens de20px/12px. A varredura dos14pontos de barra está em .task-backups/listing-spacing-full-audit-20261116/inventory.json.

Exceção atual do Chat: painel superior usa10px de recuo externo nos quatro lados e10px entre busca/filtros/filas/filtros rápidos, por solicitação explícita posterior; a faixa de filtros rápidos não recebeu padding extra. Conversas mantêm8px verticais/10px laterais, avatar centralizado no texto e seleção até a divisória.

## Botões da barra de listagem - 16/11/2026

Ordenar, configurar grade, Exportar Excel e Card/Lista são os botões da barra de listagem. Todos usam arredondamento de 8px, igual a RecordAction/Visualizar, nas três visões, preservando estado selecionado, cores, hover, permissões e comportamento. Esta decisão substitui o arredondamento de 12px anteriormente definido para Card/Lista. Aplicar aos consumidores atuais compatíveis e futuros pela biblioteca compartilhada. Antes da sanitização, conferir cada atividade e executar as lacunas; REGPAD exige inventário e conferência das telas compatíveis, não apenas documentação.

### Complemento REGPAD - arredondamento da barra de listagem, 16/11/2026

Card/Lista, inclusive selecionado, usa exatamente 8px de border-radius como Visualizar. A origem reutilizável é PresentationToggleButton e os seletores compartilhados em styles.css; nenhuma regra contextual pode elevar esse raio a 12px. Abranger ordenar, grade e exportar na mesma barra, sem alterar hover, cores, permissões ou callbacks. Conferência visual dos consumidores deve preceder a declaração de varredura concluída.

Complemento de conferência em16/11/2026: a ausência de destaque decorativo de foco no mobile também abrange contêineres compostos (telefone, seletores e editor HTML) com focus-within, preservando a borda normal e os erros destrutivos. Foco funcional e teclado não são removidos.

## Modelo compartilhado de confirmação Warning - 16/11/2026, nova sessão

Por solicitação explícita de REGPAD, o modal de exclusão de Contatos é referência para confirmações compatíveis nas telas atuais e futuras: título e fechar no cabeçalho; aviso com ícone à esquerda, centralizado com o texto; identificação do registro; dependências com ícones dos módulos e contagens, quando fornecidas pelo domínio; consequências destacadas; Cancelar cinza e confirmação destrutiva vermelha no rodapé. Usar `ConfirmDialog` ou `DeletionConfirmDialog` pela biblioteca e `ConfirmationWarning` para a apresentação do aviso, evitando novas cópias de markup. Variantes de advertência mantêm o tom amarelo e ações não destrutivas não passam a ser exclusões. Preservar confirmação digitada, checkbox, permissões, isolamento, cancelamento, erros, consulta de impacto e snapshot/revalidação antes de excluir. Não inventar dependências ou consequências para preencher o modelo. Em Contatos, abrir diretamente o conteúdo principal após obter o impacto inicial; em falha, permitir tentar novamente ou cancelar, sem habilitar exclusão. Registrar cobertura real da varredura e limitações; teste de componente não certifica aparência em todos os dispositivos.

Complemento aprovado - confirmações de exclusão, 16/11/2026: após confirmar e excluir com sucesso, fechar e atualizar a listagem sem aviso intermediário nem notificação adicional de sucesso. Preservar erros reais, revalidação de impacto e proteções. Em Contatos, apresentar Conversa ativa antes de Históricos de conversas. O fechamento não deve renderizar um modal genérico durante a saída.

REGPAD aprovado - ícones de dependências em Warning, 16/11/2026: cada dependência usa o ícone da tela/módulo afetado (Contatos/Users, Chat/MessagesSquare, Histórico/History, etc.), nunca o ícone do registro excluído por contexto do título. Resolver reutilizável `deletionDependencyIcon` na biblioteca; consumidores atuais de `DeletionConfirmDialog` herdam a regra e futuros devem reutilizá-la. Preservar ícones de alerta e consequências destrutivas.

Decisões de Meu Perfil aprovadas em16/11/2026: conter largura dos cards na viewport; abas roláveis, sem cortar a página. Notificações reúne novas mensagens, abas e etiquetas no mesmo painel. Todos liga/desliga todas as opções, inclusive etiquetas, sem desabilitar a escolha individual quando desmarcado; estado Todos exige todas selecionadas. Preservar preferências e isolamento por identidade. Aparência usa3paletas por linha no mobile e6em uma linha no desktop; no mobile ações de salvar/restaurar ficam após o preview. ColorInput reutilizável combina amostra e hexadecimal; desktop mostra cliente à esquerda e mensagens próprias à direita com campos de cor lado a lado; mobile conserva campos lado a lado.

Complementos de Aparência aprovados em16/11/2026: ChoiceIndicator reutilizável no canto superior direito das paletas e opções de plano de fundo; cartões de paletas com12pxde padding e amostras de24pxde altura. Plano de fundo divide Imagem padrão/Cor sólida igualmente; preview desktop alinha a borda inferior com a seção vizinha. ColorInput mantém amostra compacta no mobile e largura48pxno desktop, com hexadecimal ao lado. Painel de dados Meu Perfil tem altura própria, sem título interno duplicado.

Complemento de Meu Perfil - 16/11/2026: mensagens do cliente precedem mensagens próprias em todas as visões, inclusive na ordem do documento. A grade de cores ocupa toda a largura disponível e se adapta ao recolhimento do menu. Alterar Manter menu recolhido não apresenta toast de sucesso; preservar erro real. Notificações usa rascunho com Cancelar e Salvar alterações, sem persistir ao alternar cada opção.

Preferência de menu - 16/11/2026: F7 alterna e persiste Manter menu recolhido, sem toast de sucesso; informar o atalho na legenda. Preservar erros e impedir requisições repetidas durante gravação.

## REGPAD - Header fixo e rolagem do conteúdo, 16/11/2026

No mobile e tablet, manter a barra superior (Header com logo, menu e avatar) visível durante rolagem e após abrir/cancelar/fechar modais. Reutilizar os tokens shell-layout da biblioteca: coluna com min-height:0 e overflow:clip, conteúdo flexível com min-height:0 e rolagem própria. Header fica fora do main rolável; não confundir com fixação da sidebar lateral. AppShell, AppShellFull e AdminShell compartilham essa origem. Telas futuras compatíveis devem reutilizar o shell; preservar banners, modais, teclado e foco funcional. Conferência realizada nas três variantes; ciclo abrir/cancelar Registrar ocorrência verificado no DEV desktop, sem afirmar certificação mobile ainda não reproduzida.

## Padrão aprovado - hover de registros em tabela, 16/11/2026

O hover das linhas de registros no modo lista deve usar o mesmo cinza da sidebar (--surface-2). Reutilizar DataTable e a regra compartilhada da biblioteca para telas atuais e futuras compatíveis, sem alterar cores de hover dos botões de ação.

## Biblioteca de wizards aprovada - 16/11/2026

Wizards possuem biblioteca própria, usando o wizard do Chat como referência visual para desktop, tablet e mobile. Reutilizar WizardFrame/WizardScope/WizardButton em src/components/wizard-library. A padronização automática das telas de cadastro não pode alterar dimensões explícitas, botões, espaçamentos ou aparência dos wizards. Preservar validações e fluxos funcionais; novas regras visuais para wizards pertencem à sua biblioteca. Tokens globais de layout, como --trixus-section-gap, permanecem no nível global e não podem ser movidos para escopos que os tornem indisponíveis às telas.

## Decisão aprovada - Financeiro ampliado, 16/11/2026

O usuário autorizou receitas/despesas, categorias, centros de custo, formas de pagamento, juros/multa e anexos persistidos, preservando assinaturas e faturas existentes. Reutilizar os componentes da biblioteca; duplicar abre rascunho, nunca salva no clique. Preservar snapshots e vínculos comerciais; não converter moedas implicitamente nem somar moedas distintas. Padrão de período por emissão com alternativa por vencimento. Novas permissões financeiras exigem concessão explícita a perfis comuns da raiz. Marcação de recorrência não comprova executor de cobrança e não autoriza envios ou pagamentos externos.

## Reinício automático da sequência de atividades - 16/11/2026

Por determinação do usuário, corrigida explicitamente em 16/11/2026, somente cada deploy constitui marco de reinício automático da sessão e da sequência numerada de atividades, dispensando /INICIAR TRABALHOS. Sanitização não reinicia a sessão nem a numeração. A sequência da nova sessão começa em 1; os relatórios acumulados passam a abranger somente essa sessão. Preservar os relatórios anteriores como histórico e transportar pendências reais para a nova fila, sem declará-las concluídas ou descartá-las. Esta regra de organização não autoriza sanitização ou deploy por si só nem altera o escopo e as proteções dessas operações.

## Complementos do Financeiro - 16/11/2026, após deploy

O usuário determinou concluir primeiro os ajustes das telas financeiras (novo/editar, visualizar e listagem em tabela/cards), nas visões desktop, tablet e mobile. A modularização do Financeiro como produto fica por último e exige nova autorização explícita antes de executar; esta revisão de telas não autoriza criar esse módulo comercial. Receita, Despesa e Status do formulário usam8pxde arredondamento, como Visualizar em Contatos, substituindo a indicação intermediária de12px. Em formulário/consulta, Status tem texto neutro e cor somente na bolinha; na listagem, o selo mantém fundo semântico inteiro. Preservar os contratos diferentes de lançamentos próprios e faturas de assinatura, vínculos, moedas, permissões e bloqueios de edição. Não inventar valores/atores históricos ou informações sem suporte para preencher a referência.

### Ajuste posterior do formulário financeiro - 16/11/2026

O usuário restaurou o arredondamento anterior do Status para 12px, em todas as visões. Receita e Despesa permanecem com 8px. No mobile, ampliar o espaço conjunto de Receita/Despesa em relação ao Status (proporção 60/40), mantendo folga interna para ícones e textos. Esta decisão substitui somente esses pontos do complemento anterior.

### Financeiro - seleção de cliente/fornecedor - 16/11/2026

O usuário autorizou lançamentos de Receita e Despesa para qualquer cadastro válido da própria empresa, independentemente das marcações Cliente e Fornecedor (inclusive ambas desligadas). Essas marcações são classificações cadastrais e não bloqueiam a seleção nem a gravação financeira. Preservar o escopo da empresa, exclusão de arquivados, permissões, compatibilidade da categoria e regras específicas de vínculo com assinatura.

### REGPAD - separação entre registros em tabelas - 16/11/2026

Tabelas de registros devem apresentar uma linha divisória horizontal de 1px na cor border entre registros consecutivos, em todas as visões em que a tabela estiver disponível. Usar DataTableBody da biblioteca como origem reutilizável; preservar cabeçalho, rodapé, hover, seleção e estado vazio. A regra se aplica às telas atuais e futuras compatíveis; a revisão deve conferir consumidores e tabelas legadas, sem confundir componentes de gráficos ou wizards com listagens de cadastros.

## Decisão aprovada - cards sem símbolo monetário - 16/11/2026

Nos cards, apresentar valores monetários sem o prefixo R$ e usar zero sem traço interno. Aplicar na biblioteca reutilizável e nas telas atuais e futuras compatíveis. Preservar a formatação monetária dos formulários e tabelas.

## Variante compacta exclusiva do Financeiro - 16/11/2026

Por solicitação explícita, a tabela de FinancialWorkspace usa CompactFinancialTable da biblioteca, com fonte de conteúdo de 12px, cabeçalho de 10px, linhas de 32px e ações de 26px. Esta variante busca a densidade da referência financeira aprovada e é opt-in, exclusiva desta tela; não alterar tabelas, cards ou modais das demais telas. Preservar ações, permissões, separadores, hover e paginação.

## Decisão aprovada - liberação financeira da assinatura, 17/11/2026

O usuário definiu que uma fatura vinculada com status PAID (Paga) ou RELEASED (Liberada) satisfaz o critério financeiro de ativação da assinatura. Conferir o status efetivo, não somente o booleano legado released nem a classificação por vencimento. Revalidar dentro da transação de ativação; manter as demais validações de tenant, cliente, plano, identidade, limite e auditoria. Preservar os fluxos existentes de reativação e recriação e não alterar automaticamente o estado operacional de assinaturas ativas por uma simples edição financeira. No formulário financeiro, Valor baixa é preenchido com o líquido quando Paga é selecionado. A listagem mantém o status gravado, sem substituir Pendente por Vencida automaticamente; vencimento é indicador separado. Os status financeiros são apresentados com bolinha laranja para Pendente, verde para Paga e azul para Liberada, texto neutro e sem fundo no selo, alinhados à esquerda na tabela.

## Precedência do Financeiro aprovada - 17/11/2026

A versão mais recente da tela e das regras financeiras solicitadas pelo usuário prevalece sobre solicitações financeiras anteriores conflitantes. Preservar regras anteriores compatíveis, isolamento, auditoria e vínculos. Não reintroduzir layouts substituídos durante a conferência acumulada. A modularização comercial do Financeiro permanece por último, dependente de autorização explícita específica.

Complemento explícito em17/11/2026: modularização do Financeiro como produto suspensa pelo usuário. Não executar nem tratar como pendência de código autorizada nesta conferência; prosseguir apenas nas telas/funcionalidades financeiras existentes.

## Decisão aprovada — aba única de dashboard, 17/11/2026

Quando somente um dashboard estiver disponível para a tenant e o perfil atual, ocultar a faixa de abas de módulos e apresentar diretamente seu conteúdo. Com duas ou mais opções autorizadas, manter as abas. Não ampliar permissões nem habilitar módulos por essa apresentação. Aplicável a desktop, tablet e mobile.

## Autorização permanente - consultas técnicas no DEV, 17/11/2026

O usuário autorizou permanentemente consultas técnicas somente de leitura no DEV identificado: estado dos serviços/containers, imagens, saúde, migrações e controles de execução, inclusive leitura do cofre local exclusivamente em memória quando necessária à consulta. Não exibir nem registrar segredos, credenciais ou conteúdo do cofre. Não exigir nova confirmação do usuário para essas consultas dentro desse alcance. Esta autorização não permite testes mutáveis no banco corrente, alteração de dados, migrações, reinício/ativação de serviços ou deploy; essas ações continuam sujeitas às autorizações e controles próprios. HML, produção e GLPI não estão incluídos nesta autorização permanente. Preservar isolamento e usar consultas transacionais somente de leitura quando houver acesso ao banco.

## REGPAD - incorporação durante a conferência, 17/11/2026

O usuário reforçou que melhorias compatíveis desta conferência devem integrar o padrão permanente em AGENTS.md e, quando compartilháveis, a biblioteca reutilizável. Aplicar às telas atuais e futuras compatíveis; não generalizar exceções explicitamente restritas, como a densidade da tabela financeira. Registrar consumidores conferidos, testes executados e limites, distinguindo fonte alterada de ativação comprovada. No relatório final, antes da sanitização, apresentar a relação de regras efetivamente incorporadas. Registrar a regra não substitui implementar e conferir os consumidores compatíveis.

## REGPAD - filtros compartilhados e avisos adaptativos, 17/11/2026

Etiquetas integra a seleção inicial e a restauração dos filtros compartilhados de Chat, Histórico de Conversas e Contatos. Preservar escolhas explícitas já salvas, inclusive lista vazia; não sobrescrever silenciosamente a preferência da tenant. Reutilizar a origem compartilhada e conferir seus três consumidores.

Avisos informativos, amarelos e vermelhos reutilizáveis devem dimensionar e centralizar o ícone conforme as linhas reais de texto, inclusive quando o ícone estiver aninhado em outro elemento. Preservar desenho, cor e semântica do aviso. Testar conteúdo de uma, duas e múltiplas linhas e redimensionamento; não atribuir conformidade visual a dispositivo real sem conferência nesse dispositivo.

## Título da aba com Chat habilitado - 17/11/2026

Por solicitação explícita, restaurar o prefixo dinâmico de mensagens não lidas no título: `(29) Trixus | App`. Com Chat habilitado e acesso autorizado, consultar a contagem agregada existente, respeitando tenant, usuário e escopos. Sem mensagens não lidas, sem acesso ao Chat ou fora de sessão, usar `Trixus | App`. Esta decisão substitui somente a proibição anterior de contadores; manter o nome-base sem títulos das rotas. Não usar contagem de outra identidade nem ampliar permissões.

## Decisão aprovada - contador no título do navegador, 17/11/2026

O usuário restaurou o prefixo de mensagens não lidas no título quando Chat estiver habilitado e o perfil tiver acesso: `(29) Trixus | App`, com número dinâmico fornecido pela consulta autorizada unread-total. Sem mensagens não lidas, sem Chat ou sem acesso, usar `Trixus | App`. Esta decisão substitui somente a proibição de contadores da atividade86; não usar nomes das telas no título. Manter o contador entre rotas, atualizar após eventos/consulta e não reutilizar contagem entre identidades/tenants. Preservar escopos e permissões backend; não inventar contagem nem ampliar acesso.

## REGPAD - apresentação de data e hora sem segundos, 17/11/2026

Nas telas atuais e futuras compatíveis, exibir data e hora no formato `dd/MM/aaaa HH:mm`, por exemplo `17/11/2026 01:41`, sem segundos. Reutilizar `displayDateTime` da biblioteca, cujo padrão tem precisão de minutos. Preservar fuso, timestamps persistidos, contratos e máscaras de entrada; apresentações somente de data ou hora e durações mantêm sua finalidade. Não usar `toLocaleString` sem opções para exibir timestamps. A regra inclui rodapés de auditoria e histórico financeiro.

## Regras aprovadas - login e acompanhamento visual, 17/11/2026

1. Ao iniciar uma sessão de trabalhos, antes das execuções, exigir que o usuário faça login no navegador integrado no ambiente de trabalho correto. Conferir a sessão autenticada; se já estiver autenticado, não exigir login repetido. Se não estiver, fornecer o endereço e aguardar o usuário entrar, sem solicitar credenciais no chat.
2. Durante trabalho em telas, manter aberta e visível no painel direito do navegador integrado a tela efetivamente trabalhada, na visão correspondente (mobile, desktop ou tablet). Informar a visão em uso e atualizar a apresentação ao trocar de tela/visão, permitindo acompanhamento sem navegador externo. Usar controles suportados para viewport e visibilidade; se indisponíveis, informar a limitação sem alegar que a visão foi exibida. Não substituir a conferência na visão solicitada por mera inspeção de código.

## Regra permanente aprovada - continuidade da fila, 17/11/2026

Novas demandas, perguntas e pedidos de atualização não interrompem a execução autorizada em andamento. Responder brevemente e continuar a atividade atual até sua conclusão, mantendo uma atividade por vez e as demais na fila. Incorporar complementos à atividade correspondente. Somente parar ou alterar a prioridade quando o usuário pedir explicitamente, ou quando um impedimento real exigir sua intervenção; nesse caso, explicar o impedimento sem alegar execução em segundo plano inexistente.

Uma mudança de prioridade é temporária: após concluir integralmente a demanda prioritária, retomar automaticamente a fila anterior, sem exigir novo comando de continuidade. Preservar o estado da atividade interrompida e a ordem restante. Pedido explícito de parar ou cancelar continua sendo respeitado.

Complemento do usuário: não interromper a fila por novas mensagens; a interrupção solicitada deve ser explícita (PARE). Impedimentos reais e limites das ferramentas devem ser comunicados com transparência, sem afirmar continuidade quando ela não for possível.

## REGPAD - cores dos toggles, 17/11/2026

Restaurar e reutilizar as cores da referência aprovada: trilha azul quando ligado, cinza quando desligado e marcador branco, pelos tokens `--toggle-track-on` e `--toggle-track-off` da biblioteca. Preservar o tratamento original de desabilitado com opacidade reduzida e o bloqueio existente dos dependentes quando Ver estiver desligado, sem criar regra nova; preservar permissões, medidas e estado. Aplicar a todos os toggles compatíveis atuais e futuros, incluindo variantes com texto externo e campos adicionais.

REGPAD - dependência de Ver, 17/11/2026: reutilizar `permissionControlDisabled` da biblioteca em todos os controles de permissões. Nos grupos dependentes, Ver desligado desabilita Criar, Editar, Excluir e demais filhos, com a aparência disabled original. Preservar grupos explicitamente independentes e os limites de concessão do editor. Esta consolidação resgata a regra existente, sem criar nova política de autorização.

REGPAD aprovado em 17/11/2026 - Ações de cadastro: remover Atualizar adjacente a Novo cadastro quando apenas recarrega a listagem. Preservar Financeiro e atualizações com operação própria, sincronização ou integração, incluindo Grupos de WhatsApp e Telemetria; preservar dashboards e ações de atualização fora desse contexto. Conferir a função do botão antes de removê-lo.

Regra operacional aprovada em 17/11/2026 - Painel visual: manter aberta no painel lateral a tela e visão relacionadas à atividade em execução. Se o usuário navegar para outra tela, voltar à tela da atividade ao retomar a próxima etapa de trabalho. Não perder rascunhos nem salvar alterações do usuário nessa navegação; preservar telas com preenchimento pendente e usar outra aba quando necessário.

## Continuidade após relatórios e atalhos — 17/11/2026

Decisão explícita do usuário: pedidos de relatório, novas demandas e confirmações não encerram a execução autorizada. Após apresentar atualização, continuar a atividade em andamento e a fila, uma atividade por vez, sem aguardar novo comando. `eee` significa retomar de onde parou; `aaa` significa relatório acumulado completo. Se uma demanda depender de resposta, marcá-la aguardando resposta e continuar a próxima independente, sem presumir aprovação. Finalizar operações técnicas em curso de forma segura antes de trocar de demanda. Parada solicitada pelo usuário exige comando explícito PARE; impedimentos reais/limites devem ser comunicados, nunca alegar execução sem processo real.

## Administrador original — edição própria, 17/11/2026

Decisão do usuário: o administrador original pode editar e duplicar o próprio cadastro em Atendentes/Usuários. A apresentação depende da capacidade validada no servidor e do alvo próprio; validar novamente sessão, identidade original e tenant dentro da transação. Preservar impedimento de remover o próprio perfil Administrador, desativar ou excluir esse acesso. Duplicar inicia criação independente, sem copiar identificadores ou senha, mantendo validação de e-mail/credenciais e limites. Não liberar edição de outros administradores nem enfraquecer proteção de identidades globais ou isolamento.

## Manutenção administrativa consolidada — 17/11/2026

A antiga seção de credenciais administrativas de Empresa deve ser retirada, sem criar ou apagar identidades de autenticação. Atendentes/Usuários mantém a identidade e o vínculo canônicos; User continua responsável por autenticação e TenantMembership pelo nome por empresa e perfil. Para o administrador original editar suas próprias credenciais globais, revalidar sua autoridade e senha atual antes e dentro da transação; nome local não exige senha. Alteração de senha ou e-mail revoga todas as sessões da identidade. Outros administradores não recebem autoridade sobre identidades globais compartilhadas. Preservar e-mail técnico da empresa e fluxo próprio de Meu Perfil. Não remover a operação Central de credenciais de outra tenant por confundi-la com a seção antiga de Empresa.

## Decisão aprovada — Campos Adicionais, 17/11/2026

A tenant cliente mantém a criação e gestão de campos adicionais de Contatos conforme seu Perfil de Acesso. Somente a criação/duplicação de definições da tabela Cliente fica provisoriamente restrita à tenant raiz registrada; quando somente Chat estiver habilitado, não oferecer criação de campos de Cliente. Preservar leitura, valores e manutenção de definições existentes, isolamento por tenant e permissões. A tela de Campos Adicionais inicia em cards em todas as visões. Esta correção expressa substitui a interpretação anterior de ocultar toda a tela das tenants clientes.

## Decisões aprovadas — configuração por seção e Meu Perfil, 17/11/2026

Empresa e Financeiro da própria tenant devem ser abas de Meu Perfil, visíveis somente ao perfil Administrador, retiradas das abas de Configurações. Preservar conteúdo, vínculos e isolamento. Rotas antigas encaminham ao destino correspondente. Na separação de configurações por módulo, o usuário confirmou que os perfis comuns existentes mantêm somente Geral; novos acessos a módulos exigem marcação explícita. O Administrador mantém o catálogo integral dos módulos disponíveis. Essa divisão ainda depende de implementação própria; não conceder os novos escopos automaticamente.

## Decisão aprovada — configurações por seção, 17/11/2026

O Perfil de Acesso deve separar Configurações Gerais e Configuração do módulo [nome]. Perfis comuns existentes mantêm somente Geral quando possuíam o acesso geral legado; não copiar/conceder os novos acessos de módulos automaticamente. Novas tenants seguem a mesma atribuição explícita por perfil. Administrador conserva catálogo integral dos módulos liberados. Preservar isolamento, vínculo/sessão ativos, licenças e autoridade de delegação. Configuração do módulo não concede CRUD operacional; especialmente Telemetria deve separar configurações de alteração de veículos. Leituras mistas e restauração geral devem respeitar cada escopo. Central mantém exclusivamente a raiz e seus grants próprios.

## Decisão aprovada — ordenação de cabeçalhos / REGPAD, 17/11/2026

O usuário solicitou estender o comportamento do Financeiro às tabelas compatíveis: primeiro clique crescente, segundo decrescente e terceiro restaura a ordem padrão da tela; indicar a coluna ativa com seta sem aumentar a largura nem deslocar ações. Reutilizar o componente de ordenação da biblioteca. Ordenar o conjunto filtrado antes da paginação: tabelas paginadas no servidor exigem implementação na API com campos permitidos e preservação integral dos predicados de acesso/tenant; nunca simular ordenação geral ordenando apenas a página recebida. Não aplicar a matrizes de horários, tabelas de edição ou ordem manual funcional sem análise específica. REGPAD exige inventário, aplicação e verificação tela por tela; registrar exceções técnicas e pendências, não declarar varredura concluída pela existência do componente.

## Priorização autorizada — atividades longas, 17/11/2026

REGRA REVOGADA em18/11/2026 por solicitação explícita do usuário. Não adiar ou reposicionar atividades por estimativa de duração, nem por serem criação de módulo. Seguir a ordem explicitamente definida pelo usuário; a atividade28 permanece no final por instrução específica, independente de duração. O texto anterior é histórico e não constitui orientação vigente.

## Distribuição e último acesso — decisões confirmadas em 17/11/2026

Após pedir pausa e repetir as perguntas, o usuário substituiu as respostas anteriores: a definição/troca do atendente preferencial pode afetar a conversa atual se ela ainda não tiver sido iniciada OU não tiver atendente vinculado; preservar conversas já iniciadas com atendente vinculado. Ao terminar as férias do titular, as conversas abertas com o suplente ficam disponíveis para ambos, preservando autoria real, histórico e isolamento; não presumir transferência automática nem dupla atribuição operacional. Implementar a autorização efetiva no backend.

O usuário autorizou especificamente aplicar a mudança preparada de Último acesso no DEV isolado: campo por vínculo usuário/empresa, recuperação de logins auditados e ativação necessária do Identity, com backup e retorno. Não autoriza reset, dados demonstrativos, HML, produção, GLPI ou mensagens externas. Validar alvo, pacote e recursos antes de aplicar; testes de migração permanecem em recursos descartáveis.

## REGPAD — proporções dos filtros, 17/11/2026

Em painéis compatíveis com Busca, desktop/tablet (a partir de768px):2campos=80/20;3campos=60/20/20;4campos=40/20/20/20, descontando os intervalos de12px. Com5oumaiscampos, preservar a distribuição existente da biblioteca, inclusive limites/exceções explicitamente aprovados de colunas. Ações Limpar não contam como campos. Reutilizar FilterGrid e detectar somente campos visíveis; não aplicar ao painel compacto do Chat, a formulários ou wizards. Mobile preserva suas regras existentes. Esta regra substitui proporções locais anteriores de Produtos/Contatos somente no desktop/tablet; manter isolamento, filtros e consultas. REGPAD exige inventário de consumidores e registro das verificações efetivamente executadas, sem alegar conferência visual de todas as telas pela simples centralização.

## Saneamento — autorização revogada em 17/11/2026

O usuário revogou expressamente a autorização de saneamento desta fila. Não executá-lo automaticamente ao concluir as atividades funcionais; aguardar nova autorização explícita. Testes específicos necessários às atividades continuam autorizados. Esta decisão não autoriza deploy.

## REGPAD — proporções revisadas dos filtros, 18/11/2026

O usuário substituiu as proporções anteriores por 15% para cada filtro além da Busca em painéis compatíveis com 2 a 5 campos no desktop/tablet (>=768px): 85/15;70/15/15;55/15/15/15;40/15/15/15/15. Descontar os intervalos antes da distribuição. Após validação local em Campos Adicionais, autorizou generalizar no final da fila. Reutilizar FilterGrid, ignorar campos ocultos e ações Limpar; preservar mobile, painel compacto do Chat e distribuição existente a partir de6campos, incluindo regras específicas de Financeiro. Não altera consultas, permissões ou dados. Registrar consumidores e provas específicas; centralização não certifica visualmente todas as telas. Esta decisão substitui somente os percentuais e faixa de aplicação do REGPAD17/11.

## REGPAD — Limpar filtros compartilhado, 18/11/2026

Por solicitação explícita do usuário, iniciar a adoção pelos painéis do módulo Chat. Reutilizar ClearFiltersButton da biblioteca, sem criar versões locais. FilterGrid aceita clearFilters {active,onClear}; a tela informa o estado ativo e a restauração dos seus padrões, incluindo paginação/seleção quando sua regra existente exigir. Exibir a ação somente com filtros aplicados. Nos painéis proporcionais2–5campos, o espaço da ação deve sair da Busca, preservando os demais campos. No mobile, reservar na Busca antes de medir a posição; preservar layout específico do Chat compacto/Financeiro. Painéis6+campos exigem adaptação que preserve Busca utilizável antes de substituir o layout existente.

REGPAD complemento aprovado18/11/2026: sempre que houver Busca, Limpar filtros consome exclusivamente espaço horizontal da Busca, inclusive6+campos; não criar faixa vertical extra. SemBusca, distribuir a reserva igualmente entre todos os filtros. Esta instrução substitui a ressalva6+anterior. Preservar X interno daBusca e exceçãoChat: Busca isolada não ativaLimpar.

## Decisões aprovadas —18/11/2026, Agendamentos/Distribuição/Bot

O usuário autorizou ativar avisos automáticos exclusivamente no DEV depois de conferir agendamentos existentes e validar a entrega. Agendamentos usará popup, sino, WhatsApp e e-mail como canais de aviso; remover apresentação de gestão de tarefas, seguindo imagens e biblioteca. Não enviar mensagens artificiais de teste sem autorização específica. Na distribuição, permitir intervenção manual do administrador em vínculo preferencial com registro no histórico, preservando isolamento e escopos. Fluxo de Bot terá editor visual dentro do Trixus, sem dependência de n8n externo. Saneamento autorizado somente após concluir pendências.

18/11 complementoAgendamentos: liberdade visual específica autorizada somente no cadastro/lançamento e seu layout; painéis e controles de filtros reutilizam biblioteca, semgrids próprios. Limpar filtros noúltimolugar, consumindoBusca conformeREGPAD.

## REGPAD — alinhamento de Limpar filtros,18/11/2026

A pedido do usuário, FilterGrid centraliza verticalmente a açãoLimpar filtros pelo centro do controle(input/select/combobox) da última célula em desktop/tablet>=768px, e não pela caixa que inclui o label. Não exigir marcador/configuração específica por tela. Preservar posição final e reserva de largura naBusca; semBusca reservaigualitária. Mobile mantém regraexistente.

## REGPAD — consolidação das seções17–18/11/2026

Solicitação explícita: incorporar padrões reutilizáveis à biblioteca e registrar REGPAD. Reutilizar RecordAuditFooter nos rodapés Criado/Editado de registros existentes (sem segundos, preservar omissão em novos); DateInput independente de domínio e reexportação compatível DashboardDateInput; RecordStatusFilter com rótulos opcionais, preservando valores/API por adaptador; QUEUE_ICON_COLOR público só para ícones de filas. Painéis usam FilterGrid, SearchInput, ClearFiltersButton e FilterPeriodDateFields, observando a decisão final15%/2–5campos e alinhamento dos controles. Não generalizar autorização, estados comerciais, cores da sidebar ou layout exclusivo de Agendamentos. Referência executável e matriz vigente em docs/biblioteca-trixus/README.md; decisões antigas permanecem como histórico.

18/11 decisão posteriorAgendamentos: novo/editar continua emmodal; organizar cadastro porabas ouwizard, pois formulárioúnico nãofoiintuitivo. Adotado wizardDados gerais→Destinatários→Periodicidade→Notificações, preservando rascunho aovoltar egravandosomentenofinal. Substitui apresentação dasquatroseções simultâneas; filtros continuamoriginais/biblioteca.

## REGPAD — drill-down dos BIs, 18/11/2026

A pedido do usuário, aplicar drill-down somente aos gráficos agregados com correspondência definida. Excluir indicadores em cards, gráficos temporais (como Tráfego de mensagens) e listas simples dos próprios registros (como Atividades recentes). Ranking de Contatos é agregado elegível; manter todas as conversas no total, inclusive as que ainda não receberam protocolo, conforme resposta explícita. No BI expandido, abrir o detalhe dentro do próprio espaço e permitir voltar ao gráfico sem desfazer a expansão.
Preservar o predicado e os filtros da métrica, seus períodos e sua unidade; não transformar uma métrica corrente em temporal nem usar o Histórico de encerradas para detalhar abertas. Usar identificadores estáveis ou rótulo exato tipado quando a própria agregação for por rótulo. Não criar ação fictícia para Outros sem contrato de correspondência. A autorização do indicador não concede acesso aos registros: exigir os grants de leitura correspondentes, revalidar tenant/escopos e invalidar/ocultar o cache do detalhe após mudança de autorização. A Central não deve abrir automaticamente o Chat de outra tenant. Reutilizar o renderer e o contexto de expansão da biblioteca; os adaptadores de domínio conservam as regras de consulta e acesso. Esta regra não autoriza publicação em HML/produção nem atualização de serviços não aprovada pelo usuário.

## REGPAD — rolagem do detalhamento BI, 18/11/2026

Decisão explícita do usuário: substituir Anterior/Próximo por rolagem vertical no drill-down. Limitar a apresentação a 70% da altura da tela, sem forçar essa altura quando houver poucos registros. Reutilizar DashboardDrillScroll e useDashboardDrillPages: páginas limitadas no servidor, carregadas conforme rolagem, preservando escopo/grants e os registros já carregados em falha transitória. Não truncar silenciosamente na primeira página.

## REGPAD — distribuição responsiva de BIs, 18/11/2026

Decisão do usuário: em tablets/monitores pequenos, a distribuição dos BIs não apresentados como cards fica limitada a três colunas, sem alterar a quantidade de colunas configurada de cada BI. Reutilizar DashboardGrid da biblioteca e os marcadores data-dashboard-columns/visualization. A capacidade responde ao espaço disponível: abaixo de640px uma posição,640–899px duas,900–1279px três e a partir de1280px quatro; em mobile abaixo de768px os BIs mantêm largura inteira. Indicadores/cards conservam suas grades anteriores e não recebem essa limitação. Não persistir nova largura nem reorganizar a ordem dos componentes como efeito de redimensionamento.

## Revisão de processo aprovada — 18/11/2026

O usuário revisou expressamente o custo/benefício das orientações de execução:

- Mapear e auditar a área na primeira abordagem; reutilizar o levantamento quando a área já for conhecida. Repetir somente quando alterações relevantes, novas evidências ou riscos tornarem o levantamento anterior insuficiente. Não refazer inventário completo a cada incremento.
- Preservar a obrigação de backup e caminho de retorno.
- Usar o navegador somente quando necessário à execução/verificação. Fica dispensado o acompanhamento/conferência visual contínuos e a navegação compulsória para cada etapa; não alegar verificação visual que não tenha ocorrido. Preservar rascunhos do usuário.
- REGPAD e varreduras de consumidores somente mediante pedido explícito do usuário. Continuar reutilizando componentes e regras já existentes; não transformar uma alteração localizada em padronização global por iniciativa própria.
- O item de entrega com objetivo, justificativa, evidências, verificações, limitações e recuperação permanece vigente: o usuário solicitou explicação, mas ainda não aprovou sua simplificação.

Esta revisão substitui as exigências anteriores conflitantes apenas nos pontos acima. Preservar permissões, isolamento, testes adequados ao risco, restrições de ambiente e saneamento suspenso. Não altera as decisões funcionais nem a ordem da fila. A regra de subagentes não foi revogada por esta revisão; não inferir uma revogação do trecho sobre mapeamento citado pelo usuário.

## Entrega proporcional ao risco aprovada — 18/11/2026

Após receber explicação do item de entrega, o usuário aprovou a sugestão: registro curto para ajustes pequenos e documentação detalhada para mudanças de maior risco. Para texto, posição, espaçamento ou outra alteração localizada de baixo impacto, resumir o que mudou, a verificação pertinente e a recuperação preservada, podendo agrupar ajustes da mesma atividade. Não produzir um relatório extenso por incremento nem repetir justificativas já registradas. Para banco, autenticação, permissões, concorrência, migrações, serviços e outras mudanças de maior risco, manter objetivo, justificativa, evidências, verificações efetivamente executadas, limitações e recuperação em detalhe suficiente para revisão. Nunca inventar provas nem alegar conclusão/teste aprovado sem execução. Esta decisão substitui a aplicação indiscriminada da exigência de relatório completo a todo ajuste; não reduz proteções ou verificações necessárias.

## Atalhos de atualização aprovados — 18/11/2026

- `aat` (inclusive maiúsculas): relatório geral completo, com a numeração das atividades e seus estados. Substitui o antigo atalho `aaa` para esse relatório.
- `aaa` (inclusive maiúsculas): resumo de demandas conforme referência do usuário: Em andamento; Próximas atividades, na ordem atual; Concluídas recentemente. Preservar os números das atividades e informar apenas resultados comprovados e pendências reais.
- A solicitação de atualização não interrompe a execução da atividade em andamento.

## Edição de atendente sem senha atual — 18/11/2026

O usuário autorizou remover a exigência e o campo Senha atual do formulário de atendentes, inclusive para alterar e-mail, foto ou senha do próprio administrador original. Preservar autenticação, autorização, verificação do administrador original, isolamento, proteção contra edição de outros administradores e reutilização da mesma senha. A alteração não se estende aos demais fluxos de troca de senha.

## Separação entre campos e painéis de formulário — 18/11/2026

Regra solicitada pelo usuário após recorrência: manter 16 px de separação vertical entre o bloco de campos e o painel/seção seguinte dentro de cadastros e modais, incluindo Modo férias e cobertura. Reutilizar o espaçamento do contêiner (`gap-4`/`space-y-4`) ou `mt-4` quando não houver separação existente, sem somar margens e duplicar o espaço. Não deixar a borda do painel encostada nos campos anteriores. Aplicar em novas alterações de formulário; não iniciar varredura geral sem solicitação.

## Apresentação do resumo `aaa` — 18/11/2026

O usuário solicitou ícones nos títulos do resumo: 📋 Resumo de demandas, 🔄 Em andamento, ⏭️ Próximas atividades, ✅ Concluídas recentemente e ⏸️ Suspensa, quando aplicáveis. Manter números e estados reais das atividades.

## Encaminhamento implícito nas férias/ausências — 18/11/2026

O usuário removeu o toggle Encaminhar novas conversas para o suplente: modo férias/ausências ativo, período vigente e suplente definido já habilitam esse encaminhamento. O flag legado não pode impedir a cobertura. Preservar elegibilidade, permissões, isolamento, regras de preferencial e atendimentos já iniciados. Não remover a opção separada de preservar assinatura.

## Toggle de assinatura do suplente — 18/11/2026

No modo férias/ausências, o usuário alterou o rótulo para Assinar mensagens com assinatura do suplente? e inverteu a regra visual: ligado usa a assinatura do suplente; desligado mantém a assinatura do atendente preferencial. O campo técnico legado preservePreferredSignature é o inverso desse toggle; preservar configurações já salvas e autoria real, sem inverter registros em lote.

18/11/2026 — complemento do rótulo de assinatura: remover o ponto de interrogação; texto final Assinar mensagens com assinatura do suplente. A inversão do toggle permanece aprovada.

## Regra final de assinatura em férias/ausências — 18/11/2026

O usuário substituiu o rótulo e a inversão anteriores. Texto final: Manter assinatura do atendente preferencial. Marcado corresponde a preservePreferredSignature=true: mensagens enviadas pelo suplente devem chegar assinadas pelo atendente preferencial. Desmarcado usa a assinatura do suplente. Preservar autoria real interna, permissões e escopos. Não inverter dados já salvos. Esta decisão substitui os complementos anteriores conflitantes do toggle de assinatura.

## Comando ADBIB — aprovado em 18/11/2026

Quando o usuário escrever “ADBIB”, interpretar como instrução para adicionar a funcionalidade/regra em contexto à biblioteca Trixus, incorporando implementação reutilizável quando aplicável e documentando o REGPAD correspondente. Preservar o escopo, comportamento e permissões aprovados; não ampliar a alteração para funcionalidades sem relação com a solicitação. Registrar o que foi efetivamente incorporado, sem tratar documentação isolada como implementação concluída.

## Decisões de18/11/2026 — Campanhas e regra de duração

O usuário reforçou explicitamente que Campanhas não é produto/módulo independente: é tela do Chat e deve estar disponível na tenant cliente conforme Chat e grants `campaigns.*`. Flags e produtos históricos permanecem armazenados para compatibilidade financeira, mas não exigem habilitação ou alocação adicional de Campanhas; usar a alocação Chat existente. Não conceder grants a perfis comuns, não ampliar escopos nem alterar cotas/dados automaticamente.

Decisão substituída no mesmo dia: o usuário determinou remover a regra de duração imediatamente, sem aguardar a28. Não usar estimativa de tempo para alterar a fila. A28 segue explicitamente no final da fila.

##18/11/2026 — reautorização de sanitização

O usuário reautorizou explicitamente a atividade29 (sanitização) após as entregas funcionais, mantendo o escopo já definido dessa atividade e seus controles de preservação/retorno. Esta decisão substitui a suspensão anterior; não constitui autorização genérica de reset de banco, remoção de cadastros ou alteração HML/produção/GLPI. A atividade corrente de Campanhas continua antes dela.

##18/11/2026 — comando eee

O usuário explicitou: `eee` significa continuar executando até concluir a fila, sem parar entre atividades. Avançar autonomamente dentro do escopo autorizado; interromper apenas diante de bloqueio real que exija decisão/autorização ou instrução explícita de pausa. Atualizações de progresso não encerram a execução.

##18/11/2026 — assinaturas das duas identidades HML e autorização futura de produção

O usuário solicitou, para os casos FLOWID e Natã Rabelo identificados na HML, criar uma assinatura de R$300 em plano disponível, gerar seu financeiro, liberá-lo e vincular a tenant correspondente à assinatura. Identificar explicitamente cliente/tenant antes de escrever; não inferir vínculo nem conceder acesso somente por coincidência de e-mail. Reutilizar operações oficiais, histórico e proteções de duplicidade; liberação financeira não equivale a registrar pagamento fictício. Não apagar identidades nem alterar senhas.

Para produção, o usuário restringiu expressamente nesta etapa: apenas armazenar o comando/procedimento e a autorização; não consultar, preparar alvo remoto ou executar nada na produção agora. A instrução fica pendente para execução futura com destino e identificadores confirmados. Esta decisão não autoriza antecipar publicação, mudanças de serviços/GLPI ou arquivar nomes das duas identidades sem decisão explícita. HML permanece a única execução corrente autorizada, sujeita à identificação inequívoca dos vínculos.

Complemento18/11/2026: usuário atualizou o comando comercial para cadastrar produto CHAT, vinculá-lo a um plano disponível, criar assinaturaR$300 com esse plano, gerar/liberar seu financeiro e vincular a tenant correspondente. Continua execução HML e apenas armazenamento para produção, sem consultar produção nesta etapa. Não interpretar liberação como pagamento. Preservar snapshots de contratos existentes e evitar duplicação do produto canônico por módulo.

Complemento18/11/2026 — licença somente Chat: nas tenants clientes abrangidas pela atualização comercial acima, usuário autorizou retirar da licença os módulos antigos diferentes de Chat, preservando dados e histórico. A tenant raiz fica fora dessa retirada. Produção permanece apenas como autorização/comando armazenados, sem consulta ou execução agora; não ampliar a alteração a outros clientes ou mudar plano-base compartilhado sem avaliar os contratos afetados.

##18/11/2026 — confirmação do compilado comercial HML

Após receber o compilado em tópicos, o usuário determinou “armazene e execute”: produtoChat reutilizado se existente, plano disponível, duas assinaturasR$300, geração/liberação financeira sem pagamento fictício, criação/vínculo das tenants correspondentes, Chat exclusivo nas clientes e preservação de contas/senhas/dados/histórico; raiz excluída. Na HML foram identificados explicitamente os cadastros Gerais FLOWID TECNOLOGIA e Natã Rabelo e as identidades órfãs previamente apresentadas. O vínculo administrativo autorizado deve preservar as credenciais dessas identidades e registrar histórico/auditoria; não alterar o guard geral de ativação nem simular cancelamento para contorná-lo. Testar o procedimento em cópia isolada e preparar retorno antes da aplicação. Produção continua somente armazenada, sem consulta ou execução agora.

Correção18/11/2026 — somente tenants existentes: usuário determinou que o procedimento comercial NÃO gere tenants novas, apenas vincule as existentes. Esta decisão substitui a autorização de criar tenants do compilado anterior. Suspender qualquer candidata com tenant.create e confirmar os identificadores reais das tenants correspondentes antes de escrever. Não usar a tenant raiz como substituta de uma cliente ausente. Produção permanece sem consulta/execução.

Confirmação18/11/2026: a restrição de SOMENTE vincular tenants existentes aplica-se igualmente ao procedimento futuro de produção. Consolidado em docs/operacao/assinaturas-chat-tenants-existentes.md. Produção continua apenas armazenada, sem consulta ou execução. A candidata HML com criação de tenants foi desabilitada e não foi aplicada.

Condição18/11/2026 — sem tenant, não executar: usuário determinou que, inexistindo a tenant correspondente, não é necessário fazer nada para esse caso. Omitir toda a operação comercial, sem criar produto/plano/assinatura/financeiro/vínculo ou tenant por causa dele. Na HML consultada só existe a raiz, logo FLOWID e NatãRabelo permanecem intactos e a demanda comercial é dispensada por ausência de destino. Produção continua apenas armazenada e sujeita à mesma condição. Não interpretar como aprovação de arquivamento/remoção dos nomes legados ou como publicação HML concluída.

18/11/2026 — remoção de tenants clientes HML e publicação: usuário solicitou remover as tenants clientes da homologação e avançar com a publicação. Preservar a raiz registrada e produção/GLPI. Nova consulta identificou somente a raizTrixus; há zero tenants clientes para remover. As duas identidades órfãs são registros de usuários, não tenants; esta autorização não é interpretada como exclusão/alteração dessas identidades ou arquivamento de seus nomes. O bloqueio da migração permanece até decisão específica. Nenhum reset geral autorizado por esta instrução.

18/11/2026 — exclusão de logins órfãos e exclusivos: usuário autorizou excluir as duas contas HML comprovadamente sem vínculo e determinou que a exclusão de uma tenant exclua também seus logins exclusivos. Preservar qualquer identidade com membership ou vínculo Portal remanescente, inclusive inativo/revogado, bem como contas administrativas da plataforma e a raiz registrada. Exclusão deve ser transacional e auditável; preparar cópia cifrada e testar recuperação antes de aplicar na HML. A regra não autoriza limpeza indiscriminada de outras identidades nem consulta/execução em produção nesta etapa. Substitui a preservação das duas identidades órfãs nas decisões comerciais anteriores; não cria tenants ou assinaturas.

18/11/2026 — ativação HML da exclusão de logins exclusivos: publicação0.0.163 concluída na HML,24 serviços/32 lanes/140 migrações, com backup cifrado autenticado e restauração de banco em clone. Regra de exclusão de login exclusivo ativa; vínculos remanescentes internos/Portal e contas de plataforma preservados. Duas identidades órfãs autorizadas removidas. Uso posterior da HML criou novos cadastros/tenant/financeiro; preservar essas gravações, sem repetir limpeza por causa da autorização anterior. Produção/GLPI e DEV ativo não alterados. Não declarar testes funcionais manuais ou retorno integral de software executados. Evidências em docs/biblioteca-trixus/publicacao-hml-20261118.md.

18/11/2026 — limpeza de backups da VPS autorizada: usuário autorizou remover TODOS os backups HML e manter somente o último conjunto completo de produção Trixus, excluindo anteriores. Esta decisão substitui a preservação dos backups HML nesta limpeza e autoriza inventariar/remover apenas backups de produção, sem alterar dados/serviços ativos nem GLPI. Preservar cofre/configuração ativos, bancos, arquivos e volumes em uso. Não usar prune geral nem confundir backup com diretório de dados. Rotina geral de publicação/limites não foi enfraquecida para aplicar esta limpeza específica. Metadados/evidências permanecem; a recuperação HML baseada nas cópias removidas deixa de estar disponível por autorização do usuário.

19/11/2026 — publicação em produção autorizada: usuário aprovou seguir o deploy com cuidado para preservar os dados reais. Autoriza preparação, inventário, backup, ensaio descartável, migrações e publicação necessários, sem reset, limpeza, importação de dados de HML/DEV ou alteração do GLPI. A produção conhecida é monolítica; confirmar estado real e ensaiar caminho completo antes da passagem modular. Não reutilizar install/bootstrap/reset HML nem confundir comprovação HML133→140 com validação de produção. Operações comerciais permanecem separadas da migração de software e exigem os vínculos explicitamente identificados do procedimento aprovado. Acesso temporário expirado; renovação preparada sem mudanças de serviços. Evidências em docs/operacao/publicacao-producao-20261119.md.

19/11/2026 — reconciliação de produção confirmada: usuário autorizou consulta mínima de nomes/IDs de tenants e clientes; confirmou Trixus existente (6550ba7d-a2c8-4e64-af00-eeff4eb837fd) como raiz, preservando dados/acesso administrativo; migração dos9 cadastros Central para Geral da raiz, preservando IDs comerciais, assinaturas e financeiros, sem criar tenants nem misturar clientes FLOWID. Autorizou aplicar a regra de contas obsoletas às9 candidatas comuns somente após verificar convites/dependências, preservando administrador da plataforma e vínculos pendentes. Aplicação depende de backup/restauração e ensaio isolado; autorização não representa execução concluída.

19/11/2026 — após revisão, usuário autorizou perfil exclusivo da Central para o administrador antigo, vinculado somente à raiz Trixus, preservando conta/senha e administrador atual da raiz, sem grants operacionais do Chat. Não reutilizar tenant_admin para essa identidade nem alterar perfis existentes. Ensaiar antes da aplicação.

19/11/2026 — registro factual de publicação em produção: versão 0.0.163 ativa, 24 serviços prontos, 32/32 lanes e 140 migrações. Diretório /var/lib/trixus-production/modular-20261119; banco ativo trixus_production_modular_20261119; supervisor trixus-production-modular.service ativo e recuperação do probe comprovada sem reinício de serviços de negócio. Banco original trixus preservado, inativo e sem as novas gravações; não o reutilizar como banco corrente nem restaurá-lo automaticamente após admissão de consumidores. Não reiniciar a composição monolítica antiga. Preservar .env.vps e docker-compose.vps.yml legados como referências e fonte da chave do cofre, sem confundi-los com a configuração ativa. Último backup coordenado cifrado autenticado e preservado; backups anteriores específicos removidos conforme retenção autorizada. HML e GLPI preservados. Reconciliações de raiz, nove clientes, nove contas obsoletas e perfil exclusivo Central aplicadas conforme autorizações acima; senhas, vínculos originais e financeiros preservados. Nenhuma operação comercial R$300 ou mensagem externa de teste executada. Evidências, limitações e recuperação em docs/operacao/publicacao-producao-20261119.md.

19/11/2026 — correção urgente de envio em produção solicitada pelo usuário: erro500 real de Chat devido à coluna customer_custom_field_values.id implicitamente selecionada pelo Prisma. Adicionada somente leitura dessa coluna aos três perfis técnicos consumidores Chat, Chat Schedules e Evolution Ingress; sem permissões de usuário, dados, limites ou reinícios alterados. Manifesto local e teste refletem seis colunas explícitas. Prova SQL real antes/depois aprovada sem retornar registros; envio externo não simulado. Detalhes/ACL original e retorno em docs/operacao/publicacao-producao-20261119.md.

19/11/2026 — nova fila DEV: usuário inicialmente restringiu a registrar/agrupar/organizar e depois autorizou executar as14 demandas. Complementos15 (exclusão financeiro não baixado/liberado mesmo vinculado) e16 (migração interna de instância mesma tenant, conversas separadas, sem reenvio, sob acesso Editar instância) incorporados. Somente DEV; HML/produção não autorizados nesta fila. Demanda1 bloqueia exclusão enquanto houver vínculos de tenant/financeiro, conforme resposta específica. Lista e andamento em docs/operacao/demandas-dev-20261119.md.

19/11/2026 — complementos aprovados da fila DEV: demanda16 transfere os acessos dos perfis da origem para a instância de destino, inclusive seus registros preexistentes, preservando tenant e demais controles. Demanda17 deve ficar no final: um controle de configuração por seção/módulo; usuário confirmou converter o acesso legado menu.configure para Configurações Gerais (settings.manage). Não promover automaticamente perfis de consulta/auditoria da Central a edição administrativa. A origem da migração deve estar inativa; Bot só executa em instância ativa. Aprovação não representa ativação concluída.

19/11/2026 — demanda17, restauração por módulo: usuário confirmou restaurar somente os parâmetros da seção, preservando dashboards. A restauração com escopo explícito deve exigir o grant da respectiva seção, sem conceder permissões operacionais de dashboard. Esta decisão não altera automaticamente a restauração geral sem escopo.

19/11/2026 — protocolo para novas seções de trabalho: a partir da próxima seção, não implementar demandas ao recebê-las. Primeiro analisar, formular dúvidas necessárias, organizar e agrupar por tela, módulo e contexto. Somente após o usuário encerrar o envio de demandas, emitir relatório final consolidado e aguardar autorização explícita para executar o conjunto. A fila DEV já autorizada em andamento não é interrompida por esta decisão.

19/11/2026 — complemento do protocolo para próximas seções: aplicar análise aprofundada às demandas complexas, concentrando todas as perguntas previsíveis antes do relatório final e da autorização de execução. Revisar as dúvidas restantes no fechamento da análise; não deixar escolhas conhecidas para depois de executar. Ajustes simples de frontend podem seguir o fluxo padrão. Decisões indispensáveis e imprevisíveis descobertas por evidência durante a execução devem ser explicadas, sem presumir autorização ou comprometer dados. A fila atual permanece autorizada.

19/11/2026 — nova orientação para saneamento remoto: sempre que o usuário solicitar saneamento/sanitização de HML ou produção, incluir no retorno, em conjunto, o comando revisado de liberação/renovação de acesso à VPS ou um atalho clicável para o arquivo correspondente ao ambiente. Esta orientação amplia a entrega anterior restrita à HML e permite comando ou atalho conforme solicitado agora. Conferir a referência existente de host/chave antes de fornecer; nunca incluir chave privada ou executar a renovação automaticamente. O pedido de saneamento e o fornecimento do comando não autorizam deploy, reset ou alteração de serviços fora do escopo aprovado.

19/11/2026 — ambiente padrão de saneamento: quando o usuário pedir saneamento/sanitização sem especificar ambiente, interpretar exclusivamente como preparação para HML. Produção somente quando o usuário indicar explicitamente esse ambiente no pedido. Incluir o comando revisado ou atalho do arquivo de liberação da VPS correspondente, conforme a orientação anterior. Este padrão de destino não amplia o escopo do saneamento de código/pacote, não autoriza limpeza de dados e não implica publicação/deploy automático.

19/11/2026 — complemento explícito para saneamento de produção: quando o usuário solicitar saneamento para produção, incluir a conferência da tenant existente denominada Trixus e de seu vínculo canônico de raiz da plataforma. Se essa tenant não estiver registrada como raiz, regularizar o registro de raiz e, na sequência, habilitar todos os módulos e funcionalidades disponíveis para ela, respeitando o mecanismo canônico de módulos/licenciamento e acesso administrativo da raiz. Identificar o registro existente por consulta mínima e confirmar unicidade; nome é referência de identificação inicial, não critério permanente de autorização no código. Não criar/recriar tenant, apagar dados, trocar senhas, promover perfis comuns ou ampliar acessos de tenants clientes. Havendo homônimos ou conflito com outra raiz registrada, não adivinhar nem substituir silenciosamente; resolver a identificação antes da alteração. Esta autorização é condicionada ao pedido explícito de saneamento de produção e amplia somente esse procedimento; saneamento padrão continua HML, sem executar agora qualquer consulta/alteração em produção ou inferir deploy automático. Incluir prova do registro de raiz e das liberações no relatório, com retorno preparado para as configurações anteriores.

19/11/2026 — procedimento comercial reafirmado pelo usuário para HML e produção:

1. Identificar somente tenants clientes existentes. Se não houver tenant correspondente, não realizar operação comercial nesse caso.
2. Cadastrar o produto Chat, reutilizando o existente quando disponível, e vinculá-lo a um plano disponível.
3. Criar assinatura de R$300 por cliente envolvido com esse plano; gerar e liberar seu financeiro sem registrar pagamento.
4. Vincular somente a tenant existente à assinatura correspondente; nunca criar/recriar tenants por esse procedimento.
5. Manter somente Chat na licença das tenants clientes, preservando os dados dos módulos desabilitados; não retirar módulos da raiz.
6. Remover logins obsoletos apenas após confirmar ausência de qualquer vínculo interno ou Portal; preservar contas administrativas da plataforma.
7. Na exclusão de tenant, excluir apenas seus logins exclusivos; qualquer outro vínculo, inclusive inativo ou revogado, obriga preservar a identidade.
8. Preservar senhas, cadastros e históricos das contas mantidas e registrar operações em auditoria.
   Produção: procedimento e autorização histórica permanecem documentados, mas a execução comercial NÃO está autorizada nesta etapa. A autorização de limpeza citada pelo usuário limita-se aos backups. O complemento anterior de liberação da raiz Trixus é condicionado ao futuro pedido explícito de saneamento de produção e não concede autorização comercial para clientes. Não executar agora consultas, alterações comerciais ou limpeza de contas em HML/produção por este lembrete. Antes de eventual aplicação autorizada, conferir o que já foi realizado para não repetir operações comerciais inadvertidamente.

19/11/2026 — simplificação explícita do procedimento de publicação HML: o usuário dispensou a comparação integral de cadastros, históricos e vínculos antes/depois das migrações em cópia e base corrente na homologação. Não aguardar nem repetir esse levantamento exaustivo como gate HML. Preservar backup cifrado autenticado, alvo/isolamento, migrações/checksums, verificações de permissões técnicas e da conversão explicitamente aprovada, prontidão e proteção de produção/GLPI. Não apresentar a comparação dispensada como executada/aprovada. Esta exceção é exclusiva da HML e não altera a proteção de dados em produção, não autoriza reset/limpeza de cadastros nem retorno automático de banco sobre gravações posteriores.

19/11/2026 — publicação HML concluída: coorte modular com 24 serviços prontos, 32 leases ativos e 143 migrações (delta exato de três). Área `/opt/trixus-hml/release-20261119`, mantendo projeto/banco HML existentes. Backup cifrado autenticado, imagens/contêineres e cofre anteriores preservados; sem reset/limpeza de contas/operação comercial. Comparação integral dispensada pelo usuário e não aplicada como gate na base corrente. Prontidão pública, autenticação negativa, permissões técnicas e proteção de produção/GLPI verificadas; publicação não certifica capacidade nem integrações externas. Retorno automático de banco bloqueado após readmissão de consumidores/publicação. Somente transportes redundantes desta versão removidos após hashes/cópias locais conferidos, liberando ~3,4GB. Evidências e limitações em docs/operacao/publicacao-hml-20261119.md. Este deploy inicia nova sessão de acompanhamento conforme a regra vigente, sem apagar histórico ou descartar pendências reais.

19/11/2026 — hotfix HML autorizado e aplicado: removido o bloqueio integral “Preparando ambiente...” do AuthenticatedWorkspaceWarmup. Pré-carregamento passa a ser opcional em segundo plano e aguarda hidratação da sessão; guards de autenticação/permissão preservados. Saneamento e troca exclusiva da presentation concluídos, sem banco/backend/produção/GLPI. Evidências e retorno: `docs/operacao/hotfix-preparando-ambiente-hml-20261119.md`. Não interpretar como certificação autenticada de todos os fluxos.

19/11/2026 — complemento do procedimento HML após renovação de acesso: quando o usuário devolver a liberação da VPS para um deploy HML já autorizado, retomar do checkpoint preparado, sem repetir comparação dos dados, cadastros, históricos ou vínculos. A renovação do acesso não reinicia essa análise. Manter apenas as verificações técnicas pertinentes ao alvo HML, integridade do pacote, acesso, backup/retorno e prontidão. Esta orientação não dispensa as proteções de produção e não amplia autorização de limpeza ou alteração de dados.

19/11/2026 — nova atualização de produção explicitamente autorizada pelo usuário: sanear fontes/pacote e publicar a versão validada em HML preservando todos os dados atuais. A dispensa de comparação vale somente para HML; manter ensaio isolado, backup coordenado cifrado/autenticado, preservação dos dados e retorno para produção. Não repetir a conversão monolítica já concluída nem procedimentos de limpeza/comerciais. Incluir conferência/liberação canônica de todos os módulos somente da raiz Trixus existente conforme orientação de saneamento de produção; não criar tenants ou alterar licenças de clientes. Preparação e provas em docs/operacao/atualizacao-producao-20261119.md.

19/11/2026 — atualização modular de produção concluída: 140→143 migrações, 24 serviços prontos, 23 prontidões HTTP, 32/32 lanes, 48 identidades técnicas verificadas e supervisor estável sem reinícios. Banco atual permanece trixus_production_modular_20261119. Comparação integral de dados passou antes de reabrir consumidores; backups novos coordenados cifrados/autenticados e restauração comprovada. Raiz Trixus existente recebeu política canônica completa (13 recursos, incluindo Telemetria), preservando limites/compatibilidade, com auditoria; licenças das tenants clientes, credenciais e registros preservados. Não houve limpeza, reset, operação comercial, migração efetiva de instâncias ou mensagem externa de teste. HML/GLPI protegidos e HTTP200. Operador e retorno desta atualização: /var/lib/trixus-production/update-20261119; supervisor e state ativos continuam em /var/lib/trixus-production/modular-20261119, apontando para novo cofre cifrado. Não repetir conversão monolítica nem restaurar banco automaticamente após novas gravações. Provas, limites e instruções atuais em docs/operacao/atualizacao-producao-20261119.md.

19/11/2026 — acesso a arquivos antes do atendimento: usuário autorizou retirar a exigência de iniciar atendimento/protocolo para visualizar e baixar arquivos de uma conversa já visível ao usuário, incluindo recuperação de documento existente. Preservar sessão, módulo, conversations.read, isolamento da tenant, visibilidade/escopos, identidade original da mensagem/instância, validação de MIME/tamanho e armazenamento. Não conceder envio, edição, reenvio ou encaminhamento sem os controles próprios. A ausência de protocolo deixa de ser um critério de autorização de mídia.

19/11/2026 — acesso a arquivos antes do atendimento publicado em produção por autorização explícita: somente Chat e interface atualizados, sem migração de dados. 122 testes focados, TypeScript frontend e build isolado do Chat aprovados; 23 serviços prontos e 32 leases ativas depois da troca. Outras 123 identidades de contêiner preservadas. Retorno, evidências e limites em docs/operacao/arquivos-sem-iniciar-atendimento-20261119.md. Esta publicação não recupera a mensagem histórica ausente da Sankhya nem certifica todos os formatos de template WhatsApp.

19/11/2026 — correção de recebimento de templates WhatsApp com opções publicada em produção por solicitação explícita e renovação do acesso: tratamento compartilhado de hydratedTemplate/hydratedFourRowTemplate, interactiveMessageTemplate e textos legados efetivamente hidratados, sem inventar conteúdo de parâmetros opacos. Preservados tenant, instância, identidade/deduplicação, permissões e históricos. 46 testes aprovados; artefatos e configurações validados com a identidade real 1000:1000, sem rede e sem iniciar aplicação. Troca somente Chat, Chat Maintenance e Evolution Ingress; 23 serviços prontos, 32 leases ativas, 125 outros contêineres preservados. Primeira tentativa retornou de forma protegida após falha de permissões de diretórios de código; R2 corrigiu somente o empacotamento, sem alterar credenciais ou afrouxar verificações. Estado/retorno atuais e limitações em docs/operacao/whatsapp-mensagens-escolha-20261119.md e /var/lib/trixus-production/whatsapp-choice-20261119-r2. A correção não recuperou a mensagem histórica Sankhya ausente nem comprova entrega externa integral sem mensagem real.

19/11/2026 — manutenção de identidades de produção explicitamente autorizada e concluída: a identidade existente admin@trixus.com.br passou ao perfil tenant_admin da raiz Trixus já registrada, com marcador canônico de administrador original atualizado e senha/globalUser preservados. A conta anterior indicada foi excluída somente após confirmar ausência de outro vínculo interno/Portal e preservar autoria histórica, auditoria e recursos. Zero outras contas órfãs encontradas; zero contas órfãs após a operação. Slug da tenant cliente FLOWID alterado de flowid-tecnologia para flowid mantendo o mesmo ID e dados, sem renomear o nome empresarial. Produção permaneceu com 23 serviços prontos e 32 leases ativas; sem deploy/reinício. Provas, backup cifrado, pós-condições e limites em docs/operacao/manutencao-identidades-producao-20261119.md. Não restaurar banco ou reativar sessões antigas automaticamente. Esta decisão substitui somente a identidade administrativa anterior da raiz; o registro de tenant raiz e os demais vínculos/licenças permanecem inalterados.

19/11/2026 — correção urgente de Gerenciar credenciais publicada somente na interface de produção por solicitação do usuário. O detalhe de tenant entrega nome no vínculo presentationName, sem user.name; a leitura anterior atribuía undefined e provocava erro em trim. Modal e indicação do vínculo de suporte corrigidos, contrato tipado ajustado; 15 testes focados e TypeScript frontend aprovados, incluindo regressão que reproduz a queda no código anterior. Sem alteração de banco, contas ou senhas, sem reinício de serviços de negócio; 130 outros contêineres preservados. Evidências e retorno: docs/operacao/hotfix-credenciais-tenants-20261119.md; operador remoto /var/lib/trixus-production/tenant-credentials-20261119. Não alegar teste autenticado no navegador de produção nem certificação integral.

23/11/2026 — limpeza de armazenamento da VPS, primeiro lote expressamente aprovado após inventário: excluídos somente nove arquivos images.tar.gz antigos (7.803.813.394 bytes) e cache Docker não utilizado com mais de 24h (383,8 MB reportados). Disco passou de 86% para 78%, com ganho observado de 7,599 GiB. Imagens, volumes, 132 contêineres/estados/montagens, backups/cofres cifrados, bancos, mensagens e GLPI preservados; nenhum reinício por esta limpeza. Produção: 23 HTTP prontos e 32 leases ativas; entradas PROD/HML/GLPI HTTP200. HML já tinha 17 contêineres atuais parados e scanner PROD já estava unhealthy; não foram corrigidos nem tratados como lixo. Backup antigo de produção continua protegido e não foi autorizado para exclusão neste lote. Manifesto/recibos em /var/lib/trixus-maintenance/storage-cleanup-20261123 e docs/operacao/plano-limpeza-vps-20261123.md. Não inferir política automática de descarte a partir desta aprovação pontual.

23/11/2026 — limpeza ampliada da VPS explicitamente autorizada e concluída por lotes: último conjunto completo de produção de update-20261119 autenticado (database/configuration/storage) e preservado; removidos final-database/final-storage anteriores, cinco contêineres monolíticos já parados e quatro imagens b6f2c575, além de 39 arquivos de backup HML de outubro. O operador instalado passou a aceitar a ausência das aplicações aposentadas somente com marcador legacyApplicationRetirement ligado ao banco alvo e identidades/nome/imagem exatos, rejeitando execução/recriação inesperada; guards de alvo, admissão, leases e barreira de retorno de banco preservados. Doze testes passaram, retomada real comprovada, sem reiniciar contêineres de negócio atuais. Código atual: .task-temp/vps-storage-20261123/phase2/production-operator.after.py; SHA256 1818de78066f7a0c972bda403184e8bc0de3471a88965f95d64c0541686257c8. Não restaurar o operador anterior exigindo IDs já aposentados.

23/11/2026 — após bloqueios da revisão automática por risco de perda histórica/transferência, usuário autorizou especificamente preservar 37 volumes desconectados (32 clusters PG15/16, três arquivos/Redis antigos e dois iniciais vazios) e quatro contextos antigos fora da VPS, verificar recuperação e só então remover originais. Fluxo cumprido: arquivo cifrado/autenticado 1.590.600.816 bytes, cópia no workspace com SHA256 bd6e72fba47e021af2aedb5b4c194c74769073bd3ea531d02b001fe668059437, fsync, leitura/decifragem e comparação dos arquivos com as fontes; 56.010 membros e 42 raízes esperadas, sem plaintext em disco ou start dos bancos. Originais e cópia temporária VPS removidos; cópia externa/recibos/procedimento em .task-backups/vps-storage-20261123-offsite. Chave original de produção continua necessária e não foi copiada em texto aberto. Não alegar restore/start individual dos 32 clusters nem classificar todos como dados de demonstração. Contexto R2 atual, cofres, dados ativos, credenciais, GLPI, backup completo e recursos do sistema preservados. Registro remoto /var/lib/trixus-maintenance/storage-cleanup-20261123; companheiro de recuperação retirement-configuration-20261123.encrypted em modular-20261119. Esta aprovação não cria política automática de descartar volumes futuros.

23/11/2026 — fechamento da limpeza: ocupação 86%→78%→55%, 44G disponíveis; ganho observado acumulado 29,292 GiB, incluindo o primeiro lote. Inventário final: 127 contêineres, 47 em execução, 67 imagens e 14 volumes. Produção com 23 HTTP prontos e 32 leases ativas; entradas PROD/HML/GLPI HTTP200, Apache/MariaDB ativos. Dezessete contêineres atuais HML parados e scanner PROD unhealthy eram condições anteriores e permanecem; não houve correção nem certificação desses fluxos nesta limpeza. Swapfile de 4 GiB é recurso do sistema e foi preservado. Provas/recuperação/limites em docs/operacao/limpeza-ampliada-vps-20261123.md; não repetir os inventários históricos como lista de exclusão atual.

23/11/2026 — varredura final somente de leitura: disco permanece 55%/44G disponíveis. Restam candidatos pequenos (transportes ~234MiB, versões UI intermediárias/R1, ensaios ~67MiB, parte de backups antigos Trixus/HML e ZIP GLPI duplicado), com potencial da ordem de1GB condicionado a fechamento de referências e retenção por componente. Não houve nova exclusão nesta análise. ZIPs /root/glpi.zip e /var/www/html/glpi.zip são cópias exatas, SHA256 6ab3a49e1d7a46c80492ddfc61c9c7fe6fbed636171b69b9a28461b03fae69b1, mas isso não autoriza limpar instalação/backups GLPI indiscriminadamente. Cache Docker de3,15GB tem0B recuperáveis e não deve ser anunciado como ganho. Atenção: backup principal Trixus (banco principal/arquivos/configuração) não comprova cobertura do banco Evolution; preservar a última cópia de cada componente sem substituto validado. O arquivo web antigo www-2026-08-14-1830.tar.gz em backups-before-nexos falhou gzip -t por unexpected end of file e não é backup íntegro; mantido para eventual recuperação parcial, distinto do conjunto principal Trixus validado. Provas e limites em docs/operacao/varredura-final-vps-20261123.md. Esses achados não autorizam novas exclusões nesta solicitação de análise.

24/11/2026 — fila DEV autorizada integralmente pelo usuário, com prioridade aos ajustes de frontend. A ação Visualizar/Ver de registros passa a usar hover azul claro #38bdf8, substituindo o verde da D-024 apenas nessa ação; controles de foto e senha conservam seu estilo. Demais decisões e limites da fila estão em docs/operacao/fila-dev-20261124.md. Não inferir autorização HML/produção/saneamento da execução desta fila. A preparação Meta é direta e usa aplicativo próprio por tenant, cadastro manual e login; testes externos dependem do App/número/HTTPS ainda não fornecidos. Não enviar mensagens reais nem conectar números por inferência.

24/11/2026 — fechamento da fila DEV: demandas1–17 e19 ativas com evidências/limites documentados;18 Meta disponibilizada internamente, sem App/número/HTTPS para validação externa. Migrações testadas em clone e aplicadas sem reset, fingerprints comerciais preservadas; novos perfis somente técnicos. Smoke autenticado confirmou Kanban, Histórico com ID e formulário Meta. Falha SQL de separação de parâmetros encontrada no smoke, corrigida e validada nas26 consultas com PREPARE e EXPLAIN sem execução; três serviços corrigidos prontos. Relatório e recuperação em docs/operacao/fila-dev-20261124.md. Não alegar integração externa certificada, saneamento ou publicação remota.

24/11/2026 — usuário pediu escurecer um pouco o azul do olhinho Visualizar. Tom ajustado de #38bdf8 para #0ea5e9, preservando a abrangência exclusiva das ações de registro e os controles de foto/senha. Mudança somente DEV.

24/11/2026 — usuário definiu o hover de Visualizar como #0000FF. Na criação de instância, QR Code e API Oficial devem permanecer visíveis nas duas apresentações, com alternância direta pelos cards, sem botão Voltar. Somente DEV.

24/11/2026 — tom final solicitado para hover Visualizar: #2e80ea, substituindo #0000FF. Toggle desligado de Modo férias e ausência mostra “Ativar” no editor; estado consultivo continua “Desativado”. Somente DEV.

24/11/2026 — exceção visual solicitada para Instâncias: ações autorizadas dos cards ficam sempre expostas, com quebra de linha quando necessário, sem recolher no menu de três pontos. Permissões e disponibilidade por estado continuam preservadas. Somente DEV.

24/11/2026 — usuário revogou a dispensa pontual de comparação integral dos dados para HML. A partir desta publicação, conferir cadastros, históricos e vínculos antes/depois das migrações e registrar evidências; a liberação de acesso não dispensa essa conferência. Preservar isolamento, checksums, permissões, backup/retorno e dados correntes. Esta decisão substitui a simplificação de19/11 apenas quanto à comparação integral.

24/11/2026 — durante a publicação HML, o usuário autorizou especificamente publicar o hotfix do proxy somente na interface de produção, mantendo a versão da tela, serviços de negócio e dados. Logs comprovaram ERR_INVALID_CHAR em content-disposition, encerrando o processo da apresentação; a hipótese de outra publicação não foi confirmada. Correção limitada a capturar falha de serialização e responder 502 genérico sem derrubar o processo, sem migração/restauração ou mudança de permissões. Sete testes isolados aprovados e regressão repetida na imagem candidata. Os demais 150 contêineres conferidos permaneceram inalterados. Não confundir esse hotfix com autorização geral para outras publicações de produção. Evidências em docs/operacao/hotfix-proxy-arquivos-20261124.md.

24/11/2026 — publicação HML concluída com24 serviços/32 lanes e145 migrações conferidas. Comparação integral dos dados preexistentes aprovada antes de readmitir consumidores; nenhuma migração repetida ou restauração na retomada. Hotfix de proxy também incorporado à HML como emenda rastreada. Limpeza pós-publicação delimitada a temporários/recursos aposentados comprovados e cache de construção, sem volumes nem backup de produção; cópias temporárias de banco HML removidas conforme política aprovada. Disco observado52% (47G disponíveis). Meta externa e aprovação funcional manual permanecem pendentes; não alegar certificação integral. Relatório docs/operacao/publicacao-hml-20261124.md.

## 24/11/2026 — compartilhamento de orientações e alçadas com Trixus - Dev

O usuário autorizou expressamente este chat a consultar todos os chats do projeto Trixus e solicitou armazenar e consolidar todas as autorizações, regras e orientações permanentes desses chats, com as mesmas alçadas. Aplicar decisões comprovadas independentemente do chat de origem, preservando escopo, alvo, condições, revogações e substituições; não exigir novamente autorização já comprovada e aplicável. Isso não transforma autorizações pontuais concluídas em permissão irrestrita para repetir operações. Registrar fontes e lacunas sem alegar acesso técnico inexistente ou consolidação integral sem leitura. Registro e cobertura: `docs/operacao/orientacoes-compartilhadas-trixus-dev-20261124.md`. A consulta direta aos chats falhou nesta sessão; o histórico completo permanece pendente de acesso.

## 24/11/2026 — continuidade dos chats DEV e relatório de demandas

O usuário definiu este chat exclusivamente para desenvolvimento. Trixus - Dev 3.0, 4.0, 5.0 e seguintes são continuações cumulativas: recuperar decisões, orientações, autorizações aplicáveis e pendências anteriores nas fontes persistentes, respeitando escopo e substituições, sem exigir novo treinamento ou renovação de autorização comprovada. Não presumir acesso técnico automático aos chats ou serviços. Autorizações históricas de operação remota não ampliam o escopo deste chat.

O usuário reiterou armazenar as demandas recebidas e apresentar relatório numerado conforme o modelo visual enviado, aplicando a D-030: registrar fila, preservar ordem, informar concluídas, em andamento, pendentes e bloqueadas, verificações executadas, evidências, limitações e recuperação. Não confundir implementação com disponibilidade no DEV. Registro corrente: docs/operacao/fila-chat-dev-20261124.md.

## 24/11/2026 — demandas DEV somente armazenadas até autorização explícita

O usuário corrigiu expressamente o fluxo deste chat: não executar demandas recebidas; somente armazenar e listar. Iniciar execução somente quando o usuário autorizar explicitamente. Esta decisão substitui a execução automática/continuidade da fila no que conflitar com a espera de autorização. /INICIAR TRABALHOS abre o ciclo de registro, sem autorizar por si só a implementação das demandas. Não interpretar aaa/aat, envio de novas demandas ou silêncio como autorização de execução. Após uma autorização, respeitar seu alcance; não estendê-la a outras demandas automaticamente.

## 24/11/2026 — correção de origem da regra de autorização das demandas

O usuário esclareceu expressamente que a regra de somente armazenar/listar demandas e executar somente após autorização explícita já existia nos chats Trixus - Desenvolvimento e Trixus - DevOps. Corrigir a interpretação anterior: trata-se de orientação histórica omitida na recuperação deste chat, não de regra criada agora. Aplicá-la ao ciclo desde sua abertura. O usuário é a fonte desta confirmação histórica; a consulta direta aos chats continua indisponível, portanto não alegar leitura independente deles.

Receber demandas, /INICIAR TRABALHOS e consultas aaa/aat não autorizam implementação. A continuidade automática aplica-se exclusivamente ao trabalho cuja execução foi explicitamente autorizada e dentro desse alcance. Novas demandas não entram automaticamente no alcance de uma autorização anterior. Todas as três demandas do ciclo aguardam autorização; o rascunho antecipado do login não constitui execução autorizada nem conclusão da demanda.

## 24/11/2026 — requisito aprovado para migração de instâncias, demanda DEV 5

O usuário determinou que a transferência de histórico e vínculos seja permitida com destino ativo, sem os bloqueios de origem com atendimento desativado/desconectada, mensagens aguardando envio ou com resultado indefinido, e eventos pendentes de envio/recebimento. Esta decisão substitui requisitos anteriores conflitantes nesses pontos; não autoriza reenviar mensagens, descartar dados/filas/eventos ou retirar autorização e isolamento entre tenants. Demanda somente armazenada: execução permanece aguardando autorização explícita conforme regra do ciclo; não implica migração real ou publicação remota. Detalhes em docs/operacao/fila-chat-dev-20261124.md.

## Regra permanente — atalho de acesso após saneamento HML, 24/11/2026

Por determinação explícita do usuário, ao concluir qualquer saneamento de código/pacote para envio à homologação, incluir obrigatoriamente na mesma resposta final o atalho clicável para o código de liberação/renovação de acesso à VPS na Hostinger: `docs/operacao/renovar-acesso-vps-hml.sh`. Não esperar nova cobrança do usuário. O atalho deve apontar ao arquivo real disponível, usando o caminho absoluto sandbox no ambiente atual. Antes de apresentar, conferir a existência e o conteúdo atual do script; não inventar ou substituir host, fingerprint ou chave. Orientar abrir o arquivo, copiar o bloco completo e executar como root no terminal da Hostinger. Informar o prazo de renovação realmente definido pelo script (atualmente duas horas). O fornecimento do atalho não executa o código, não publica e não autoriza deploy ou operações remotas. A regra vale nas continuações dos chats de desenvolvimento que recuperarem os registros do projeto.

## Autorização específica de execução DEV e publicação HML — 24/11/2026

O usuário determinou: “Aplique as demandas na base de DEV, sanetize e suba para a HML”. Esta ordem autoriza concluir as demandas 1–6 do ciclo corrente e seus complementos na base/runtime DEV, sanitizar a candidata atualizada e publicá-la exclusivamente na HML, cumprindo os backups, validações, comparação integral de dados, retorno e limpeza pós-deploy já exigidos. Não amplia escopo para produção, GLPI, Site, outros pedidos posteriores, dados de demonstração ou mensagens externas.

Antes de qualquer escrita no banco/serviços DEV, obter backup autenticado e restauração descartável comprovada. O helper preparado para isso não conseguiu ler o vault root-only neste ambiente; `sudo` solicita senha. A execução autorizada não elimina esse gate: sem prova de backup, não aplicar migração, ativar DEV ou publicar HML. Seguir com trabalho local independente enquanto o impedimento persistir.

Complemento técnico de 24/11/2026: o usuário executou o helper como root. As tentativas iniciais diagnosticaram `FileNotFoundError` do executável `node`; o helper foi ajustado para chamar diretamente o Node validado em `/home/trixus/.nvm/versions/node/v22.23.4/bin/node`, sem alterar o módulo compartilhado. O JSON final informado pelo usuário registra backup cifrado autenticado e restauração descartável em tmpfs aprovados, privilégios restaurados e migração ainda não aplicada. O recibo sem segredos foi arquivado em `.task-temp/dev-demands6-20261124/backup-proof-received.json`; backup e prova root-only não foram relidos pelo executor, portanto registrar a origem como saída colada pelo usuário. O gate de backup foi atendido segundo esse recibo; prosseguir com as demais verificações antes da migração.

### Complemento vigente da demanda 5 — origem ativa permitida

Em 24/11/2026, o usuário esclareceu que a transferência deve permitir destino ativo mesmo com origem ativa/conectada, e removeu do fluxo o botão e aviso de desativação manual da origem. Esta decisão substitui a exigência anterior conflitante de origem inativa. Preservar eventos, mensagens e histórico, sem reenviar nem descartar; conflitos de integridade independentes seguem bloqueados até existir reconciliação segura aprovada.

## D-031 — estabilização do supervisor modular para publicação HML, 25/11/2026

O usuário autorizou explicitamente diagnosticar e corrigir o supervisor `trixus-production-modular.service`, exclusivamente na medida necessária para estabilizar o guard e permitir os gates/publicação da candidata HML R5. Preservar integralmente a base de produção (sem migrações, escritas SQL, reset, restauração, alteração de credenciais ou dados) e o GLPI (serviços, dados e configurações). Não afrouxar nem contornar o guard. Qualquer ação deve ser limitada e reversível, preservar as referências/artefatos atuais e ter prova antes/depois. Depois de estabilizar, capturar baseline novo e executar todos os gates R5 e a comparação integral de dados antes do deploy. Se a correção exigir alterar dados, credenciais, volumes ou serviços GLPI, interromper essa ação e manter o guard estrito; a autorização não cobre essas mudanças.

## D-033 — recuperação urgente da Produção, 25/11/2026

O usuário autorizou explicitamente investigar a indisponibilidade atual, corrigir as causas comprovadas e restabelecer a Produção. Escopo limitado ao stack Trixus de Produção e à sua interface/serviços, usando o operador oficial e artefatos da própria Produção. Preservar integralmente o banco e todos os dados/arquivos de negócio: não resetar, restaurar sobre gravações correntes, apagar volumes nem executar migrações sem necessidade comprovada e plano compatível. GLPI, HML e DEV ficam intactos. Manter guards e gates estritos; não mascarar falhas de prontidão nem reduzir verificações. Antes/depois, preservar backup/cofre e caminho exato de retorno; mudanças de limites/configuração devem ser específicas, comprovadas, reversíveis e sem atingir outros ambientes. Concluir com verificação operacional e relatório de causas, mudanças, evidências e pendências.

### Registro de execução de D-033 — 25/11/2026

Produção recuperada sem publicar nova imagem ou alterar dados de negócio. Corrigidos os oito limites PostgreSQL com recusas comprovadas (2→4) e reconciliada pelo `processor_drain` oficial a posse expirada do `evolution-ingress`, após confirmar contêineres/processos encerrados e identidade correspondente. Resultado: API e login HTTP200, 23/23 prontidões, 24 serviços e 32/32 leases; supervisor ativo; GLPI HTTP200. Provas, retorno e limitação do healthcheck separado do scanner em `docs/operacao/recuperacao-producao-20261125.md`.

## D-034 — opções clicáveis em mensagens WhatsApp, 25/11/2026

O usuário solicitou corrigir no Trixus as opções de resposta rápida recebidas do WhatsApp para que possam ser selecionadas na conversa, enviando a opção escolhida como resposta no fluxo e na conversa atuais, sujeita às permissões, sessão, atribuição e estado normal de envio. Implementar e validar localmente/DEV, preservando o texto de fallback e sem alterar envio para URL/chamada ou respostas automáticas. O usuário pediu também verificar somente na Produção se mensagens desse modelo e as mensagens subsequentes estão chegando; esta parte é estritamente de leitura, delimitada ao formato e histórico existente. Não enviar mensagens de teste, fazer replay, alterar Produção/GLPI/dados, nem publicar a correção remotamente sem nova autorização explícita.

### Complemento aprovado — publicação HML, 25/11/2026

O usuário autorizou explicitamente publicar esta correção D-034 somente na HML para validação funcional. Esta autorização cobre pacote novo e restrito à mudança de resposta rápida, backend Chat e interface Chat, gates oficiais, backup/retorno, deploy modular e verificações HML necessárias; não cobre alterações da base HML, migrações, replay, mensagens externas de teste, Produção, GLPI ou Site. Não reutilizar pacote amplo R5 anterior como se contivesse esta correção. Preservar guards e dados; publicação exige baseline protegido novo e estável, pacote sanitizado e ligado por hashes, retorno imediato e validação funcional autenticada. Uma validação clicável ponta a ponta precisa de mensagem inbound nova com payload de resposta rápida após a publicação, pois mensagens históricas persistidas só como texto não se tornam clicáveis por atualização do frontend.

### Complemento aprovado — correção visual retroativa de uma conversa HML, 25/11/2026

O usuário solicitou corrigir visualmente também a conversa HML específica fornecida nesta sessão. Fica autorizada a retificação somente dos metadados `interactive_data` da mensagem inbound que comprovadamente contém as opções quick-reply indicadas nessa conversa, sem alterar conteúdo, autor, horário, status, citações, demais mensagens, outras conversas ou qualquer outro dado. Antes da escrita, confirmar inequivocamente conversa e mensagem, registrar backup exato do valor anterior, usar atualização transacional com condição/hash de valor esperado e reler prova pós-escrita. Se a mensagem não puder ser identificada sem ambiguidade ou se o estado tiver mudado, não escrever. A autorização não inclui replay, envio, exclusão, migração, Produção, GLPI ou Site.

## D-035 — isolamento entre ambientes em pedidos de replicação, 25/11/2026

Quando o usuário pedir para replicar ou aplicar funcionalidade, módulo ou correção em uma base/ambiente, somente o ambiente explicitamente indicado é alvo da execução. As demais bases e ambientes devem permanecer intactos: não publicar, ativar, reiniciar, alterar dados, integrações, configurações ou recursos neles. Preparar e validar artefato próprio do alvo a partir do código-fonte autorizado; não reutilizar artefato de publicação de outro ambiente como pacote da nova ativação. A inspeção de outro ambiente só é permitida quando indispensável para comparar compatibilidade, sem mutação, e deve ser claramente separada da publicação. Se o alvo não estiver claro, continuar o trabalho local que não dependa dessa decisão e pedir esclarecimento antes de qualquer alteração de ambiente. Esta decisão é permanente e aplica-se a todas as futuras solicitações de replicação.

## D-036 — formato permanente de data e hora sem vírgula, 26/11/2026

O usuário determinou que apresentações de data e hora usem espaço entre a data e o horário, sem vírgula (exemplo: `26/11/2026 16:11`, não `26/11/2026, 16:11`). Aplicar esse padrão em todas as interfaces, relatórios, impressões e demais apresentações do Trixus onde data e hora aparecem juntas, incluindo telas futuras. Datas sem horário, valores numéricos e contratos de dados não devem ser alterados por esta regra. Reutilizar formatadores compartilhados e manter fuso horário e precisão existentes.

## Continuação de publicação HML e produção — 27/11/2026

O usuário autorizou concluir a correção dos bloqueios, sanitização, montagem e publicação de todas as alterações do chat “Trixus - Desenvolvimento 2” na HML e, somente após sua conclusão/validação, publicar pacote próprio em produção preservando integralmente os dados. Manter gates, comparação integral, retorno e retenção; não elevar limites de erro nem enfraquecer verificações. Operações Git ficam autorizadas em branches exclusivas de publicação, sem alterar main. A recuperação HML foi limitada aos três budgets técnicos comprovados e à retomada das duas identidades existentes. Produção não recebe mutações antes da validação HML. Testes físicos externos ficam aguardando liberação posterior do usuário; a autorização de deploy não autoriza mensagens externas de teste. Se o acesso temporário expirar, avisar e solicitar nova execução do arquivo de renovação correspondente; continuar apenas o trabalho independente do acesso.

27/11/2026 — confirmação da versão efetivamente ativa: o usuário reforçou que correções não devem ser aplicadas ou declaradas concluídas em versões diferentes da tela em uso. Antes da ativação, identificar por imagem/snapshot o DEV corrente e preservar suas demais alterações; após a ativação, conferir a versão realmente servida e o resultado na tela solicitada antes de informar conclusão. Alterar e testar apenas os fontes não comprova disponibilização no DEV. Se o workspace divergir da versão ativa, reconstruir a candidata delimitada com fontes verificadas, sem transportar mudanças alheias nem enfraquecer contratos de compatibilidade.

## Complementos aprovados — DEV Chat, 27/11/2026

Restauração geral do Chat deve incluir Apresentação dos Cards (Cliente do Contato, Departamento do Contato e Perfil do Contato) e Impressão de Logs, todos desmarcados no padrão. Dados corporativos na impressão também permanecem desligados por padrão. Preservar escolhas explícitas até a restauração. Os painéis Apresentação dos Filtros e Apresentação dos Cards têm gravações independentes; Filas do Chat pertence à mesma aba Apresentação do Chat.

Departamento usa Geral e Configuração, com Distribuição e Encerramento como seções. O controle de departamentos por instância é do Perfil de Acesso e também rege visibilidade; preservar restrições existentes na migração. Favoritos são individuais em Meu Perfil e começam vazios; nunca iniciar atendimento automaticamente por favorito. Empresa e Faturas em Meu Perfil ficam exclusivamente com o master original da tenant, com validação no servidor e sessão própria. Evidências desta execução: `.task-backups/departments-instance-policy-20261127/fechamento-dev-20261127.md`. Estas decisões não autorizam publicação remota.
