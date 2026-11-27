# Campanhas é tela do Chat — correção da68

Decisão explícita do usuário em18/11/2026: não exigir habilitação nem produto/alocação independente de Campanhas. O acesso continua exigindo Chat habilitado, grants `campaigns.*` do perfil, vínculo/sessão válidos e os escopos atuais. A alocação utilizada para usuário e instância é a Chat existente. Limites, valores, produtos/snapshots legados e cadastros permanecem armazenados; não foi executada concessão de grants a perfis comuns nem alteração de cotas.

## Correção

- Disponibilidade efetiva de Campanhas acompanha Chat no backend e frontend, ignorando somente o flag independente legado como barreira de acesso.
- Administrador da tenant recebe seu catálogo conforme Chat; perfis comuns continuam limitados aos grants existentes.
- Contratos históricos que contêm chave campaigns usam alocação Chat para esta tela, sem exigir um vínculo adicional Campaigns e sem mesclar cotas financeiras.
- Guarda de navegação e processador seguem a mesma dependência Chat.
- Removidos os toggles separados de Campanhas do formulário principal de política e do modal antigo de configuração. Contrato legado preservado; flags antigas não removem grants dessa tela.
- Atalho autorizado permanece em Rotinas, acima de Agendamentos; personalizações ocultadas explicitamente continuam respeitadas.

## Verificação

103 testes focados aprovados:45 frontend e58 backend, incluindo bloqueio por Chat desligado, falta de grant/alocação Chat, preservação de snapshots e retomada/processador. Testes antigos de Automações/AI foram alinhados a decisões prévias já vigentes (Automações indisponível à tenant cliente; AI exige alocação Chamados), sem relaxar essas barreiras. TypeScript frontend aprovado. Sete pacotes compilados sem banco. Logs `/tmp/campaign-chat-resource-*` e manifesto em `.task-temp/campaigns-chat-resource-20261118/validation-proof.json`.

Revisão independente somente leitura não encontrou nova brecha de tenant/grants nos arquivos delimitados e apontou o toggle residual do formulário principal, corrigido antes do pacote. Não substitui testes nem validação operacional.

## Ativação e retorno

Escopo DEV: Identity, Directory, Chat, Control, Campaigns, Campaigns-processor e Chat-outbound. Sem migração/reset, mensagens externas de teste ou alteração HML/produção/GLPI. Operador sequencial para imediatamente se houver falha; cada serviço tem plano cifrado, manifesto e imagem anterior em `.task-backups/campaigns-chat-resource-20261118/runtime`. Não aplicar retorno antigo sem revisar estado atual/coorte. Fonte e decisões têm backup em `.task-backups/campaigns-chat-resource-20261118`.

Pacote compilado não prova ativação: resultado final exige recibos ativos dos sete serviços e prova conjunta `.task-temp/campaigns-chat-resource-20261118/final-proof.json`.

Conferência adicional:16 testes de formulário Control e organização de permissões passaram, totalizando119 testes focados. Atualizada a expectativa de quantidade de toggles e acrescentada ausência explícita de “Campanhas do Chat”; campos readonly/disabled continuam bloqueados. Prova adicional separada em `additional-validation.json`, preservando os manifests já preparados.

## Resultado operacional

Sete serviços ativados sequencialmente e conferidos em `final-proof.json`: todos prontos, imagem candidata e artefato verificados; demais containers preservados. Nenhuma migração ou envio externo de teste.

`customer-readonly-proof.json` executou o código da imagem Identity ativa dentro de transação PostgreSQL READ ONLY, validando marcador DEV e contexto real: um administrador de tenant cliente com acesso Chat também possui campaigns.read. Não criou sessão, não alterou grants e não exportou identificação/credenciais de clientes. As duas tentativas iniciais falharam antes da consulta por caminho de módulo; caminhos públicos corretos foram conferidos e a tentativa final foi aprovada.

Navegador disponível estava autenticado na raiz (Admin), não na sessão Chrome da tenant cliente. Conferido atalho Campanhas acima de Agendamentos e abertura /chat/campanhas, carregamento encerrado com “Nenhuma campanha encontrada”, sem criar/disparar campanha. Não apresentar isso como conferência visual da sessão cliente; autorização real da cliente foi verificada separadamente conforme prova READ ONLY.
