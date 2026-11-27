# Distribuição de conversas — implementação em andamento,18/11/2026

## Decisões do usuário

- Referências: TXT funcional e imagens fornecidas; seguir biblioteca e telas existentes.
- Preferencial vale na conversa atual quando não iniciada OU sem atendente; preservar iniciada e atribuída.
- Após férias, titular e suplente podem acessar a conversa existente até encerramento, com revalidação de vínculo, grants, conexão/departamento.
- Administrador pode intervir expressamente, com motivo e antes/depois auditados; não conceder autoridade geral por esta funcionalidade.
- Preservar assinatura pública conforme opção, mantendo autoria real do operador.

## Observado em código

- Criação/reuso: ConversationsController.create e MessagingInboundService.
- Atribuição individual/em massa e transferência: ConversationsController.assign/transferDepartment/bulkStart/bulkTransfer.
- Visibilidade: conversationVisibilityWhere, filas/contagens, outbound, mídia, notificações e RealtimeService.
- Department, Contact e TenantMembership não possuem metadados próprios para distribuição/férias. Role.metadata e groupMetadataJson não podem ser reutilizados para isso.
- departmentId operacional do Chat difere de contactDepartmentId e customerDepartmentId.

## Incremento executado

Política pura em conversation-routing-policy.ts: precedência, férias, espera do preferencial offline, seleção sequencial, menor carga, elegibilidade e operadores da conversa após férias. Testes específicos incluem revogação, outra tenant, cobertura circular e preservação do atendimento iniciado.

**Limite:** não está ligada a API, ingressos ou autorização. Não comprova persistência, rodízio concorrente ou entrega real e não altera o DEV.

## Integração necessária, na mesma atividade

1. Persistência tenant-scoped de configuração do departamento, participantes ordenados/cursor, preferência do contato, férias por vínculo e autorização por conversa.
2. Restrições referenciais compostas por tenant; não ampliar grants/escopos existentes.
3. Rodízio protegido por lock na transação da atribuição e histórico atômico.
4. Uma autorização reutilizada em lista, contagem, detalhe, resposta, mídia, notificações e realtime; reaplicar os escopos atuais.
5. Intervenção administrativa explícita e auditada, sem bypass automático em toda operação.
6. Formulários reais/persistidos conforme imagens, sem controles fictícios.
7. Migrações e cenários concorrentes em recursos descartáveis; ativação somente no DEV identificado, com pacote e retorno preparados. HML/PROD/GLPI fora desta execução.

Backup/retorno do incremento: .task-backups/conversation-routing-20261118/RECUPERACAO.md.

## Persistência candidata —18/11

Adicionadas cinco tabelas sidecar no schema e migração candidata transacional, sem modificar dados existentes. Schema Prisma validado. A migração e dez restrições referenciais/checagens passaram em PostgreSQL16 descartável, sem rede/portas/volume persistente; recurso removido ao final. As primeiras tentativas do harness falharam por verificar prontidão durante init temporário do PostgreSQL; corrigida espera pela escutaTCP interna final, sem alterar testes de integridade.

A revisão independente confirmou FKs compostas e cascatas limitadas. Writer ainda deve validar cursor participante, ciclos e reordenação sem colisão de posição; tratar bloqueio referencial de exclusão de membership antes de ativar. Snapshot com motivo inválido, operadores iguais ou cobertura incompleta é recusado; leitura da política não concede acesso para motivos desconhecidos. Sem integração/API/DDL no DEV ainda.

## Integração e ativação parcial no DEV — 18/11/2026

- Persistência candidata consolidada em seis tabelas, incluindo histórico user/system com autoria automática separada. Migração aditiva renomeada para `20261118150000_conversation_routing_policies` para preservar a ordem do executor oficial após SMTP; aplicada com executor temporário aposentado, sem reset.
- Backup cifrado autenticado e restauração em PostgreSQL descartável aprovados: `.task-backups/conversation-routing-20261118/recovery-before-activation/proof.json`.
- Identity ativado com plano/epoch próprios e retorno de software preparado; outros containers preservados. Inclui endpoints de férias e retirada da exigência de senha atual de Atendentes. Resultado: `.task-backups/conversation-routing-20261118/activation/runtime/identity/result.json`.
- Descoberto segundo ponto de integração: gateway de apresentação tinha mapa fechado com441rotas, sem GET/PATCH de férias. Preparação aditiva dessas2rotas em andamento; não apresentar o painel como funcional antes de conferir a UI.
- Chat/Directory/Ingress têm builds candidatos aprovados sem conexão ao banco; ainda não ativados. Novos caminhos de criação, titular/suplente e detalhes têm39testes direcionados aprovados; coordenador tem4testes. Interface passou checagem de tipos após correção de nulidade.
- Revisão independente detectou que FOR SHARE exige UPDATE em pelo menos uma coluna: perfis candidatos usam apenas timestamp técnico, sem conceder escrita em credenciais/grants; isso ainda precisa prova e ativação coordenada dos demais consumidores.
- Saneamento suspenso. Nenhuma ativação em HML/produção/GLPI.

18/11/2026 — refinamentos aprovados do cadastro: títuloModo férias e Ausências; mesmo tamanho do títuloEncerramento por inatividade, switch à direita comestado, campos ocultos ao desligar, avisoazul no rodapé. Suplente antes dasdatas. ToggleEncaminhar novas conversas removido: regra passa a ser derivada de ativação/período/suplente, flaglegado não bloqueia. ColunaModo férias antes deÚltimo acesso em implementação/ativaçãoIdentity, projetada junto à lista semN+1. Cenáriosdevalidação38testes no conjunto anterior+teste adicional de flaglegado; não declarar motorChatativado. ProvaSQLisolada19restrições/bloqueios passou.

### Continuação — 18/11/2026: admissão de mensagens e ordem de locks

- Observado/corrigido na candidata: a autorização do autor de mensagem em fila podia mudar entre a leitura e a fronteira anterior ao provedor. A admissão agora bloqueia, nesta ordem, registro da raiz (advisory compartilhado), tenant, usuário, vínculo e perfil; relê permissões, licença e escopos sob a mesma transação. Advisory convertido para text para leitura compatível com Prisma.
- Os caminhos de distribuição/configuração adquirem Tenant FOR SHARE antes dos locks de contato/departamento/conversa, alinhando a ordem com os escritores Identity. A edição do contato recebe o gate antes da primeira escrita quando houver configuração de roteamento.
- Capacidade técnica nova: somente UPDATE(updatedAt) nas quatro tabelas bloqueadas pelo chat-outbound e na tenant do ingress; nenhum campo de identidade, senha ou permissão passa a ser gravável por esses serviços. Perfis e recibos revisados.
- Verificado: 172 testes focados em 11 arquivos passaram (`/tmp/routing-lock-order-final-tests.log`). Pacotes Chat, Directory, Evolution Ingress e Chat Outbound construídos sem conexão com banco (`/tmp/routing-lock-order-*-build.log`). Perfis processing e directory-complete passaram. O teste de catálogo ainda esperava 115 tabelas; ajustado para exatamente 121, exigindo explicitamente as seis novas tabelas de roteamento com dono Chat; as quatro verificações desse arquivo passaram (`/tmp/routing-data-boundary-direct.log`).
- Limitação: esta etapa preparou código/pacotes e revisou contratos; não publicou estes quatro serviços nem reconciliou seus grants no DEV corrente. A ativação anterior de Identity permanece uma prova separada. Não confundir build ou mocks com integração operacional concluída.
- Retorno de fonte: cópias em `.task-backups/routing-author-locks-20261118` e `.task-backups/routing-tenant-locks-20261118`; não sobrescrever outras mudanças posteriores ao restaurar. Nenhum reset/saneamento, envio externo, HML ou produção executado.

### Autorização adicional e preparação operacional — 18/11/2026

A revisão automática bloqueou o primeiro aplicador porque o plano abrangia 14 serviços. Nenhum grant foi executado nessa tentativa. O usuário autorizou explicitamente somente leituras dos campos de roteamento nos dez consumidores adicionais do DEV: Tasks, processador Tasks, Chamados, Realtime, processador Realtime, Campanhas, processador Campanhas, manutenção, inatividade e agendamentos do Chat. O aplicador agora impõe SELECT para essas dez entradas; capacidades de escrita permanecem limitadas aos quatro serviços da entrega e aos perfis técnicos já revisados. O plano total contém 269 adições; 207 pertencem aos quatro serviços e 62 são leituras dos demais. Não altera permissões de usuários nem autoriza HML/produção.

A recuperação do novo operador foi corrigida antes de uso: se o journal cifrado tiver avançado mas o cofre base não, é proibido iniciar com o item antigo. Reconciliação exige comprovação do commit idempotente de ownership e releitura da projeção persistida nova antes do boot. Foram executadas 12 verificações com falha simulada, incluindo interrupção entre journal/base. A revisão independente somente leitura não encontrou novo bloqueador nesse delta. Esta prova é de recuperação do operador, não substitui a validação operacional de cada serviço.

### Ativação dos serviços da 24 no DEV — 18/11/2026

- Os 269 grants técnicos revisados foram aplicados e conferidos após a autorização adicional; o aplicador recusaria escrita nos dez consumidores de leitura. Evidência: `.task-backups/routing-runtime-rollout-20261118/routing-grants-result.json`; retorno limitado às adições em `routing-grants-return.json`.
- Directory, Chat, Evolution Ingress e Chat Outbound foram trocados sequencialmente. Cada `runtime/<serviço>/result.json` registra `ready: true`, `phase: active`, preservação dos outros contêineres, gateway e Telemetria, sem migração ou restauração de configurações nessa troca. As imagens anteriores e planos de retorno cifrados permanecem preservados.
- A inativação de departamento também recebe a barreira Tenant FOR UPDATE antes do departamento, evitando inversão departamento/conversa com o runtime. Os 16 testes focados de Departamentos passaram; Directory foi reconstruído e reempacotado após a correção.
- Frontend: salvar atendente agora invalida também a consulta de férias, para a consulta não continuar exibindo uma versão anterior à gravação. Backup `.task-backups/vacation-cache-refresh-20261118`; TypeScript passou (`/tmp/routing-final-frontend-types.log`).
- Ainda nesta etapa: publicar as cinco rotas explícitas e conferir consultas integradas. Não houve mensagem externa de teste ou saneamento.

### Fechamento operacional DEV da 24 — 18/11/2026

Conferência final executada: quatro serviços rodando na imagem candidata exata, todas as lanes com ownership/epoch/versão esperados e RUNNING, gateway na imagem preparada com mapa exato de 448 rotas. Evidência consolidada: `.task-backups/routing-runtime-rollout-20261118/active-proof.json`; as cinco novas rotas devolveram 401 sem autenticação (`unauthenticated-route-proof.json`), preservando os guards.

No navegador, uma aba temporária da tenant cliente carregou Departamentos > Visualizar > Distribuição e Contatos > Editar > Regras de atendimento com suas opções, sem erros de consulta. Nenhum cadastro foi salvo por essa conferência. A aba temporária foi fechada; o formulário do usuário permaneceu intacto na aba original.

Entrega disponível no DEV, sem alegação de certificação integral: testes focados, construção dos pacotes, ativação e consultas integradas foram executados; não foi enviado teste externo nem criada massa demonstrativa para simular todos os fluxos reais de rodízio/férias. A integração com provedores reais continua sujeita ao uso normal/teste manual autorizado. Não houve HML, produção, GLPI, alteração de instâncias Evolution, reset ou saneamento.

Retorno: operadores `service-operator.py rollback <serviço>` e `presentation-reviewed.py rollback` exigem revisão do estado/pins atuais antes do uso, pois a atualização foi sequencial. Não executar cegamente com snapshots antigos de outros serviços; preparar nova conferência de preservação antes de retornar. Retorno de grants somente após software compatível, revogando exatamente as adições registradas; jamais restaurar banco de dados para desfazer estes grants. As imagens antigas, contêineres retidos e journals cifrados foram preservados.

Complemento de interface: o default desmarcado da assinatura é aplicado a drafts de versão zero; o fallback equivalente no fonte Identity foi ajustado depois da última ativação Identity, sem nova publicação desse serviço nesta rodada. Cadastros já salvos não foram invertidos ou saneados.

### Complemento: Distribuição no Novo Departamento — 18/11/2026

Disponibilizado no DEV: Novo Departamento reutiliza DepartmentRoutingFields do editor existente, com abas Geral/Distribuição/Encerramento e salvamento conjunto. A edição continua com seu botão de distribuição. O draft só é enviado se alterado; não há vínculo automático de atendentes nem cópia de participantes de outro departamento. A fila mostra os membros efetivamente vinculados; um departamento ainda novo não possui vínculos.

Backend: DTO aninhado validado, versão inicial zero, feature Chat obrigatória para payload de distribuição, mesma transação do cadastro e do histórico da regra. Reativação por nome usa a versão corrente protegida pela tenant para um override explícito; sem draft alterado, a regra anterior é preservada. Falhas propagam para cancelar a transação.

Verificado:2 testes frontend e28 backend passaram; TypeScript frontend e build isolado Directory passaram. Directory foi atualizado sozinho, sem migração ou grants adicionais; evidência `.task-backups/department-create-routing-20261118/runtime/directory/result.json`. Conferência somente leitura no navegador confirmou as três abas, quatro métodos, toggle online e Salvar no rodapé da criação. Não foi salvo Departamento demonstrativo; a atomicidade foi testada na fronteira transacional com mocks, sem alegar gravação real nesse teste.

Backup de fonte em `.task-backups/department-create-routing-20261118`; operador de retorno de software em `.task-temp/department-create-routing-20261118/run-reviewed.py` exige conferir alvo e pins antes de executar rollback. O pacote da24 continua preservado como imagem anterior; demais serviços e gateway ficaram intactos.
