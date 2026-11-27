# Conferência e preparação - 17/11/2026

Este documento complementa o relatório acumulado da sessão e o checklist detalhado. Não transforma provas históricas em certificação atual de todas as telas.

## Concluídas nesta auditoria

1. GERAL - Corrigir os erros de tipagem de Financeiro, composição de Planos e critério de ativação de Assinaturas, preservando a decisão do servidor.
2. GERAL - Corrigir a coluna de Natureza após ocultar colunas anteriores: larguras usam identidade da coluna, não posição variável; Emissão e Vencimento mantêm alinhamento central.
3. GERAL - Corrigir juros/multa dos cards de faturas e baixa na visualização dos lançamentos pagos.
4. GERAL - Etiquetas como configuração padrão em Chat, Histórico e Contatos, preservando preferência explícita vazia.
5. GERAL - Nova Assinatura com seleção explícita de plano, Tipo Mensal/Anual e identificador da base da tenant, com validação/reserva e preservação dos contratos legados.
6. GERAL - Período da listagem de Assinaturas por criação; indicadores/contador/lista com os mesmos filtros, preservando datas contratuais exibidas.
7. GERAL - Carregar todas as páginas de Assinaturas e Planos, rejeitando truncamento, repetição e falha parcial.
8. GERAL - Preparar números sequenciais de Clientes por tenant e Produtos no catálogo global, preservando UUIDs. Migração testada em PostgreSQL descartável; perfis dos serviços revisados com privilégios mínimos. Migração aplicada e quatro serviços DEV ativados em etapa posterior, com recibos operacionais próprios.
9. GERAL - Ajustar o aviso reutilizável para medir o ícone aninhado conforme as linhas do texto, preservando cores e desenho.
10. GERAL - Ocultar faixa de abas do dashboard quando houver somente uma opção autorizada; manter conteúdo e abas para múltiplas opções.
11. GERAL - Separar contrato puro de licenciamento compartilhado com Identity da implementação de Platform, mantendo exportação compatível.
12. GERAL - Atualizar expectativas de testes que contrariavam decisões vigentes, preservando asserções de autorização, vínculos, seleção e restauração.
13. GERAL - Conferir no DEV formulário financeiro e visualização de lançamento pago sem gravar dados de teste; baixa exibida de 5.000,00 confirmada.

## Verificações executadas

- Frontend typecheck sem erros.
- Regressão final: 7 arquivos, 47 testes aprovados.
- Backend financeiro/sequenciais/contratos: 9 arquivos, 53 testes aprovados; contrato compartilhado: 4 testes aprovados.
- PlatformService e opções de criação: 57 testes com mocks aprovados.
- Ensaio PostgreSQL descartável: backfill e 35 criações concorrentes, unicidade/isolamento/rollback/UUIDs preservados. Sem rede/portas/volumes correntes.
- Builds Control, Directory, Chat e Identity com schema e Prisma atuais, em snapshot isolado, sem conexão de banco.
- Build frontend final aprovado; resultado em /tmp/trixus-ui-final-build-20261117.log.
- Recorte funcional ampliado: 20 arquivos, 122 testes aprovados; modal de exclusão: 19 testes aprovados; fronteiras compartilhadas: quatro verificações aprovadas; projeção canônica de cliente: três testes aprovados, sem conceder acesso às tabelas antigas removidas.
- Execução geral anterior do frontend não passou: 69 arquivos com falhas, incluindo expectativas históricas e mocks. Não foi declarada aprovada nem teve proteções removidas para fazê-la passar. Ajustes focados posteriores estão documentados nos backups.

## Pendências operacionais e limites

- Concluída a migração e admissão de privilégios mínimos; Control, Directory, Chat e Identity ativados no DEV. Recibos em .task-backups/audit-activation-20261117/runtime/*/result.json.
- Contratos de Assinaturas e padrão de Etiquetas incluídos nas candidatas ativadas; testes de build e recibos de prontidão separados das provas funcionais com mocks.
- Conferência real de gravações após ativação e visual no Safari/iPhone/tablet. Nenhuma fatura ou assinatura nova foi criada como teste no banco em uso.
- Suíte geral reconciliada e aprovada: 315 suítes Vitest, 1.972 testes aprovados e um ignorado; motor Node: 156 testes aprovados, zero falhas. Execução completa em /tmp/trixus-frontend-all-green-20261117.log. Isso não certifica integrações ou navegadores reais.
- Financeiro como produto/módulo está suspenso pelo usuário e não foi executado.

## Regras incorporadas ao padrão

- Financeiro mais recente prevalece sobre solicitações financeiras anteriores conflitantes.
- Não criar o módulo Financeiro sem nova autorização específica; ação atual suspensa.
- Abas do dashboard somente com duas ou mais opções efetivamente autorizadas, em todas as visões.
- Avisos compartilhados mantêm dimensionamento do ícone conforme linhas, inclusive quando aninhado.
- Etiquetas integra o padrão inicial/restauração dos filtros compartilhados, sem substituir escolhas explícitas existentes.
- Consulta técnica somente leitura ao DEV está permanentemente autorizada; cofre somente em memória, sem exposição de segredos. Não inclui migração, ativação ou deploy.

## Consulta técnica ao DEV

Consulta autorizada e executada em 17/11/2026 confirmou marcador/alvo, ausência de plano de atualização pendente, Telemetria ativa, 32 lanes de processamento com lease ativo e guard concluído sem detentor. Na consulta inicial, a única migração pendente era a de sequenciais; não havia divergência de checksum. Esse estado foi sucedido pela aplicação documentada abaixo. O scanner apresentou saúde degradada e está sob diagnóstico somente leitura. Esta consulta não aplicou migrações nem reiniciou serviços. O operador histórico de 31 lanes não corresponde ao estado atual e não pode ser executado sem adaptação.

## Recuperação

Arquivos anteriores por correção em .task-backups (audit-session-fixes, financial-column-hide-width-audit, financial-detail-audit, subscription-create-options, subscription-listing-filter, registration-sequential, warning-adaptive-audit, commercial-module-contract e commerce-contracts, todos 20261117). Restaurar trechos revisados, não sobrescrever alterações posteriores de arquivos compartilhados. Não houve deploy em HML/produção. A etapa operacional posterior aplicou a migração de sequenciais no DEV identificado, com backup cifrado autenticado e prova de preservação dos dados existentes; a ativação coordenada está registrada separadamente. Após emitir sequenciais, nunca renumerar ou apagar os números para retorno.

## Sanitização

Última etapa autorizada: cópia de código/pacote sem .env, credenciais de runtime, dependências, uploads, dumps, backups ou temporários. Resultado e hash devem constar no relatório de sanitização. Não equivale a migração, ativação ou deploy aprovado.

## Atualização operacional em andamento

Migração 20261117040000_registration_sequential_numbers aplicada no DEV; executor temporário aposentado pelo operador e 36 operações de privilégios mínimos verificadas. Readmissão dos quatro serviços concluída, com ready=true, phase=active e preservação dos demais containers/Telemetria em cada recibo. A verificação status-all posterior também passou. Não se usou frontend HTTP 200 como prova de prontidão backend. A primeira tentativa foi interrompida antes do DDL por engine incompatível; foi reconciliada e arquivada, sem apagar seu histórico.

## Estado final comprovado antes da sanitização

Consulta somente leitura após ativação confirmou 32 de 32 lanes ativas, nenhuma migração pendente, nenhum checksum divergente e guard DONE sem detentor. Os quatro serviços candidatos estão ativos; demais containers e Telemetria preservados. Na primeira conferência, o scanner ainda estava unhealthy; a continuação abaixo registra a correção posterior. Não declarar prontidão integral para produção/HML.

A sessão autenticada do navegador integrado expirou durante a retomada: conferências visuais anteriores permanecem limitadas ao momento em que foram feitas. Não houve gravações exploratórias no banco corrente nem validação em Safari/iPhone/tablet físico. Recibos de runtime e testes isolados não substituem essa homologação funcional.

## Continuação - conferência no DEV autenticado

Após o pedido CONTINUAR, o navegador integrado voltou a apresentar sessão válida. Produtos carregou quatro registros com números sequenciais e informações de módulo/licença na raiz. Financeiro carregou dez registros no filtro vigente, com colunas Natureza, Emissão, Vencimento, Juro/Multa, Valor Baixa e somatórios. A duplicação de registro foi aberta e cancelada: Nº Doc e demais dados disponíveis vieram preenchidos; nenhum registro foi salvo ou excluído. Essa prova de leitura não substitui o teste de gravação nem certifica dispositivos físicos.

Diagnóstico do scanner: daemon escuta IPv4 e responde PONG; healthcheck herdado usa localhost e falha ao resolver IPv6. Preparada substituição exclusiva do health-cmd por probe público IPv4 com resposta PONG obrigatória. Imagem, comando do daemon, tempos herdados, rede privada e restrições de segurança devem permanecer idênticos; container anterior preservado para retorno.

## Continuação concluída - scanner DEV

Healthcheck corrigido com IPv4 explícito e PONG obrigatório; scanner saudável com mesma imagem, mesmo comando/configuração ClamAV, mesmos tempos herdados, rede privada, memória/CPU, modo somente leitura e restrições. Outros containers preservados. Recibo: .task-backups/scanner-health-20261117/retry/result.json. Container anterior retido para retorno; nenhuma alteração em dados ou HML/produção. A primeira tentativa retornou automaticamente ao original por uma comparação de ID abreviado com completo no operador; a checagem posterior comprovou que só o próprio scanner havia sido reiniciado. Esse defeito do operador foi corrigido antes da tentativa aprovada.

A verificação PING/PONG comprova comunicação e saúde do daemon, não a eficácia de todos os mecanismos antivírus. Não foram enviados arquivos de teste nem mensagens externas. Probe reutilizável: scripts/architecture/clamav-healthcheck.sh.
