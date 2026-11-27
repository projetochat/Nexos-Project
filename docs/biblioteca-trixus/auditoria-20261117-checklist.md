# Auditoria independente da sessão pós-deploy - 17/11/2026

## Alcance e interpretação

Reconciliação dos pedidos vigentes de Financeiro, Produtos, Planos, Assinaturas e filtro de Etiquetas, com dependências de wizard/assento do administrador. Este checklist não atribui números oficiais: o histórico contém renumerações e pedidos cancelados. Regras posteriores substituem as intermediárias (por exemplo, Financeiro separado como produto está suspenso pelo usuário).

**Fonte observada não significa recurso ativo.** Os itens abaixo distinguem código, testes com mocks e verificação operacional. O relatório `relatorio-sessao-20261116-exclusoes-chat-perfil.md` preserva o histórico; suas marcações antigas de pendência/conclusão não foram usadas como prova do estado atual. Backups de ajustes visuais sucessivos são recuperação e histórico, não comprovação de que todas as telas foram verificadas no navegador.

## Financeiro

### Comportamento localizado no código

- [x] Formulário unificado para novo/edição de lançamento e edição da fatura legada: `src/modules/financial-ledger/workspace.tsx`, `financialLedgerApi.saveInvoice` em `src/lib/financial-ledger.ts`, `updateInvoice` em `backend/src/control/financial-ledger.service.ts`. Campos Natureza, Centro de custo, Forma de pagamento, Nº Doc, assinatura, emissão/vencimento/competência, recorrência, valores e anexos têm consumidores reais.
- [x] Nº Doc separado da identidade técnica; validado no servidor. Duplicação usa o formulário, não grava diretamente. Backend mantém revisão e idempotência; conflito real de revisão continua bloqueado, sem desativar proteção para permitir salvar.
- [x] Status de apresentação Pendente/Paga/Liberada; cor na bolinha da grade; Liberada azul. Backend permite edição de Paga/Liberada, mas mantém bloqueio de encerrado. Exclusão impede vínculo com assinatura e status Paga/Liberada (`financial-ledger.service.ts`, método remove).
- [x] Valor Baixa calculado ao selecionar Paga; campo do formulário é leitura, coerente com o pedido de preenchimento automático. Despesas recebem sinal negativo na grade/somas; zero sem sinal (`table-totals.ts`).
- [x] Colunas Forma de pagamento após Natureza, Emissão antes de Vencimento, Juro/Multa após Desconto, Valor Baixa e somatórios têm implementação em `workspace.tsx`. Exportação inclui todas as colunas financeiras explícitas, independente de ocultação visual.
- [x] Configuração de grade: campos pesquisáveis, até dez linhas na área rolável, restauração fecha o popover. Ordenação no cabeçalho tem ciclo crescente/decrescente/padrão e seta sem ocupar largura adicional. Rolagem horizontal pertence ao contêiner da tabela (`financial-table-scroll`).
- [x] Memória de filtros por usuário e tenant no navegador, com período relativo recalculado ao retornar; datas personalizadas preservadas (`filter-memory.ts`). Isto não é sincronização entre dispositivos.
- [x] Catálogos de Natureza/Centro de custo/Forma de pagamento com listagem/edição e seleção aplicável a Receita/Despesa/Ambos, setas coloridas e rodapé de inclusão fixo. PIX possui implementação própria; transferência usa ícone bancário. Ver `workspace.tsx`, `backend/src/control/financial-ledger.service.ts` e provas históricas `financial-catalog-edit-20261116`/`financial-transfer-icon-20261116`.
- [x] Visualização compacta em seções de pares label/valor: juros e multa ausentes viram zero; valor pago usa dado normalizado da fonte (lançamento ou fatura); sem anexos na visualização; histórico ordenado por data crescente (`detail-view.tsx`). Correção recente em `.task-backups/financial-detail-audit-20261117/RESULTADO.md`.

### Evidência e pendência

- [x] Executados nesta revisão: testes de workspace, somatórios, visualização, memória de filtro e status; junto aos testes de Planos, 7 arquivos/25 testes aprovados. Esses testes não fazem gravação em banco nem comprovam CSS computado no iPhone.
- [ ] Validar no runtime candidato a edição da fatura legada, catálogo editado de Ambos, gravação de lançamento, reabertura e preservação dos dados. Os erros de salvar relatados não podem ser declarados eliminados apenas por mocks.
- [ ] Conferir desktop/tablet/mobile reais após ativação: densidade específica do Financeiro, todas as ações visíveis, cabeçalho/rodapé e hover com a última cor aprovada. Vários backups intermediários têm cores superadas; não reaplicar pela ordem dos nomes.
- [x] Escopo respeitado: não gerar o módulo/produto Financeiro. A modularização foi suspensa e não integra as pendências autorizadas desta auditoria.

## Produtos

- [x] Fonte `src/routes/admin.produtos.tsx`: apresentação card por padrão; criação/edição/duplicação compartilham formulário; módulo e Tipo da Licença só exigidos quando Configurações avançadas estiver habilitada.
- [x] Módulos atuais da escolha: Chat, Chamados e Telemetria. Financeiro, Assinaturas, Agendamentos e Somente catálogo não são opções visíveis. Chat usa Usuário + Instância; demais usam Por usuário/Licença geral na tenant. Ícone KeyRound na licença; tipo bloqueado enquanto módulo não escolhido; largura do menu atrelada ao trigger; mobile uma linha por campo.
- [x] Persistência passa por ProductCatalogService; módulo Campanhas normalizado ao Chat. Não foi feita migração física destrutiva dos dados legados. A unificação funcional não deve ser confundida com remoção das identidades comerciais históricas.
- [ ] Validar visual e autorização efetiva da seção avançada no contexto raiz e em tenant cliente após disponibilização. Só a presença de um `can` no frontend não certifica acesso pelo backend.

## Planos

- [x] `admin.planos.tsx` mantém Status e Nome na mesma linha, com largura relativa 30/70 em telas maiores, datas compartilhadas, cabeçalho de status com bolinhas; total/preço no rodapé e ícones de dólar.
- [x] `plan-composition-editor.tsx` filtra catálogo ativo com módulo configurado; seleção fica pendente até Adicionar selecionados; clicar novamente retira a escolha; descrição oculta no mobile. Quantidade e referência são inputs reais, não dados decorativos.
- [x] Composição de Chat inclui Instâncias dentro do produto selecionado; campo avulso de instâncias não é renderizado acima da composição. Referências/totais preservam snapshots comerciais existentes.
- [x] Consulta de Planos deixava apenas a primeira página de 50 registros. Corrigida nesta revisão para seguir páginas reais de maneira atômica (`load-platform-pages.ts`), preservando permissões.
- [x] Testes `plan-composition-editor.test.tsx` e `-admin-plan-composition.test.tsx` executados nesta revisão sem falhas.
- [ ] Conferir fidelidade no Safari/iPhone 14 Pro Max e tablet: proporção ícone/texto, separador vertical, largura dos campos, data de vigor abrindo seletor, modal mobile integral e edição por toque. Testes de DOM não certificam aparência ou seletor nativo real.

## Assinaturas

- [x] Nova Assinatura abre sem plano automático; seleciona plano explicitamente e atualiza resumo/valor. Cliente operacional canônico não exige CNPJ/CPF. Há regressões de criação em `-subscription-canonical-customer.test.tsx`.
- [x] Lacunas localizadas e corrigidas nesta revisão: Tipo Mensal/Anual e Nome da base da tenant. Frontend/API/DTO/serviço/snapshot/ativação possuem contrato real. Slug validado e reservado contra colisão; IDs e contratos antigos preservados. Prova `.task-backups/subscription-create-options-20261117/RESULTADO.md`.
- [x] A listagem filtrava pela data contratual de início e os indicadores por todos os registros. Isto podia ocultar um cadastro feito hoje com início futuro e mostrar contagem incoerente. Corrigida para período por `createdAt`, fallback legado somente sem criação; indicadores/contador/lista recebem o mesmo conjunto filtrado. Datas contratuais exibidas não foram alteradas.
- [x] Listagem e seleção de planos carregavam apenas os primeiros cem registros. Corrigidas para ler todas as páginas reais; página repetida, metadados divergentes ou falha intermediária retornam erro, sem sucesso parcial silencioso. Prova `.task-backups/subscription-listing-filter-20261117/RESULTADO.md`.
- [x] Testes novos: cadastro hoje/início futuro, fora do período, combinação de status/cidade/UF/busca, fallback legado; paginação de 205 itens, repetição/falha/mudança de total/vazio. Com regressões de criação e composição: 4 arquivos/21 testes aprovados. Typecheck frontend executado novamente após a paginação, concluído sem erro.
- [x] Critério de ativação PAID/RELEASED está no servidor (`platform.service.ts:2514`), não só no botão. Fixture antiga foi corrigida para apresentar financeiro válido, mantendo asserções de isolamento/admin. Suite PlatformService + helper de criação: 57 testes com mocks aprovados na verificação anterior desta revisão.
- [ ] Disponibilizar o backend candidato que contém o helper novo de snapshot/slug e verificar chamada real criação/reconsulta antes de afirmar conclusão operacional. Não criar assinaturas extras no DEV como teste de auditoria.
- [ ] Fidelidade visual das seções Dados/Resumo/Responsável/Plano e valores/Período precisa de revisão visual pós-ativação. Campos existentes não significam que o layout já seja idêntico às referências.

## Etiquetas como filtro padrão

- [x] `CHAT_FILTER_DEFAULT_CONTACT_FIELDS = ["tags"]` separado dos booleanos fixos no backend e frontend. Resposta sem configuração e Restaurar padrão incluem Etiquetas. Consumidores Contatos/Chat/Histórico usam o mesmo fallback.
- [x] Configuração explícita vazia (`contactFields: []`) é preservada: não reativar preferências já desmarcadas por simples abertura. Campos dinâmicos não foram adicionados a ChatFilterId nem usados como chave booleana.
- [x] Testes backend: 33 aprovados; consumidores/filtros frontend: 16 aprovados na correção. Prova `.task-backups/audit-tags-default-20261117/RESULTADO.md`.
- [ ] Validar resposta ativa e visualização das três telas depois de ativar a candidata; sem substituir preferências explícitas de tenants existentes.

## Dependências de entrega: wizard, assento e sequenciais

- [x] AuthService chama reserva transacional para o administrador original; participante verifica marcador, vínculo, limite e trava antes de gravar. Oito specs com mocks aprovados em `backend/src/auth/provisioning/original-administrator-products.spec.ts` na revisão. Isto não concede assentos extras.
- [x] Biblioteca de wizard possui consumidores reais no boundary do onboarding, TaskWizard e Campanhas. Teste de fonte/DOM não comprova geração externa do QR nem autorização do provedor.
- [x] Sequenciais de Cliente por tenant e Produto global preparados em schema, allocator, serviços/API/cards, mantendo UUIDs. 34 testes e ensaio PostgreSQL isolado aprovados conforme prova `registration-sequential-20261117/RESULTADO.md` e `isolated-sql-result.json`.
- [ ] **P1 operacional:** sequenciais exigem migração, Prisma gerado e admissão dos perfis DB antes de ativar Directory/Control. Código que seleciona a nova coluna contra schema antigo pode falhar. O ensaio descartável não aplicou a migração no DEV corrente.
- [ ] **P1 operacional:** ativação deve usar fonte e geração Prisma consistentes, incluindo helpers novos; não copiar só PlatformService para artefato antigo. O agente principal executou builds Control, Directory, Chat e Identity aprovados no snapshot novo com schema/Prisma atuais, sem DB; isso resolve a preparação de build, não comprova runtime nem migração corrente.

## Limites e recuperação

Nenhum deploy, ativação de runtime, migração de banco corrente ou integração externa foi executado pelo auditor. Nenhuma mensagem enviada. Os testes listados foram realmente executados, mas usam mocks/DOM quando especificado. Provas SQL descartáveis pertencem ao ensaio isolado executado pelo agente principal.

Backups de cada correção estão em `.task-backups`, com RESULTADO e arquivos anteriores. Retorno exige reaplicar somente os trechos da correção, pois há outros agentes editando arquivos compartilhados. Não sobrescrever arquivo inteiro sobre alterações concorrentes. Após emitir sequenciais, preservar identidades e UUIDs; não renumerar para retorno.

A primeira invocação de Vitest por caminho também encontrou cópias históricas em backups/artefatos e falhou. A validação foi repetida com exclusões explícitas dessas árvores e aprovou os fontes atuais. Isso não representa alteração de limites ou enfraquecimento das asserções.

## Revisão das falhas da suíte frontend geral

Log geral examinado: `/tmp/trixus-frontend-audit-20261117.log` (313 arquivos, 69 com falha nessa execução histórica da revisão). Não foi declarado verde nem tratado como validação integral. Falhas fora do recorte permanecem no log e precisam de triagem própria; o timeout Socket.IO com `listen EPERM 127.0.0.1` é limitação ambiental observada, não prova de comportamento aprovado.

Reexecução atual pertinente com a configuração `vitest.frontend.config.ts` (que usa inventário e exclui cópias): **20 arquivos/122 testes aprovados**. Inclui Financeiro workspace/status/visualização/somas/memória; módulo Assinaturas API/página/workspace/dashboard; criação canônica; escolha e composição de Planos; workflow real de Produto; filtros Contatos/Histórico/configuração; novos testes de listagem/paginação. Log `/tmp/trixus-current-scope-audit-20261117.log`. Não houve DB, runtime ou alteração de asserções.

Reexecução separada das suítes antigas de contrato textual (`/tmp/trixus-focused-financial-audit-20261117.log`): 4 arquivos falharam, 13 asserções, enquanto outros 4 arquivos passaram. Classificação:

- `-admin-assinaturas.test.ts`: espera indicadores **antes** dos filtros, contrariando pedido posterior de filtros primeiro; espera literal de badge REGISTERING substituído pelo status com bolinha; procura expressão interna exata da contagem anterior, embora a contagem atual derive do conjunto filtrado.
- `-admin-planos.test.ts`: espera campo Instâncias avulso e placeholder de código automático removidos explicitamente; procura classes e títulos antigos de botões agora fornecidos pelo componente compartilhado. As asserções do arquivo não equivalem a um teste de interação do componente atual.
- `-admin-financeiro-column-widths.test.ts`: lê o arquivo antigo `admin.financeiro.tsx` e exige células/colgroup anteriores, em vez do `workspace.tsx` atual e da nova grade compacta solicitada.
- `-admin-financeiro-view-mode.test.ts`: espera strings `mt-4`, `bg-surface-2` e formatação local do Financeiro antigo, superadas pela biblioteca e workspace atual. Não comprova regressão de máscara ou modo mobile.

As quatro suítes de contrato textual precisam de atualização deliberada para as regras vigentes, preservando as verificações funcionais. Não foram excluídas do inventário geral, relaxadas ou editadas nesta auditoria. A passagem das 122 verificações atuais não apaga as falhas gerais nem certifica a fidelidade visual/runtimes. Não foi demonstrado novo defeito funcional pequeno no recorte dessa reexecução que justificasse alterar código adicionalmente.

### Atualização posterior autorizada dos quatro contratos antigos

Após a classificação anterior, o coordenador autorizou atualizar deliberadamente as quatro suítes. Elas agora verificam as regras vigentes e os componentes reais, mantendo contratos de dados, ações, permissões, paginação e datas. As expectativas revogadas (indicadores antes dos filtros, Instâncias avulsas, Código no formulário e proibição de seleção múltipla) foram substituídas pelos requisitos posteriores explícitos; não foram apenas apagadas. Foi acrescentado teste DOM de seleção geral/individual sem gravação; ordenação e restauração já têm testes DOM preservados.

**Resultado atual: 24 arquivos/155 testes aprovados**, incluindo as quatro suítes corrigidas e os vinte arquivos funcionais pertinentes. Log `/tmp/trixus-contracts-and-scope-20261117.log`; recuperação e justificativa em `.task-backups/frontend-contract-refresh-20261117/RESULTADO.md`. Nenhuma exclusão de inventário, mudança de limite ou produção alterada. A classificação anterior permanece como histórico da investigação, substituída por este resultado para essas quatro suítes. A suíte geral não foi reexecutada integralmente pelo auditor.

### Contextos de Empresa, Chat e autenticação

Triagem do segundo log geral `/tmp/trixus-frontend-final-audit-20261117.log`: snapshot de 315 arquivos, 52 falhas/95 testes falhos, com erro ambiental de socket. Corrigidos somente contratos/mocks obsoletos delimitados: Empresa/Plataforma (contextos e caminhos próprios, grants), Dashboard locate (filtros fixos preservados e filtros configuráveis limpos), Shell Chat (QueryClientProvider da fixture e fallback por grants/módulos) e dois caminhos legados da Central. Proteção antes de resolver entitlements, erro fail-closed e ausência de conteúdo restrito foram mantidas; acrescentada prova de destino seguro quando não existe dashboard permitido.

**8 arquivos/75 testes aprovados** incluindo filtros, navegação e quatro suítes atualizadas; log `/tmp/trixus-context-contracts-20261117.log`. Backup/justificativa em `.task-backups/frontend-context-contracts-20261117/RESULTADO.md`. Nenhum código de produção alterado. Suíte geral ainda precisa de nova execução para consolidar todos os trabalhos concorrentes; não somar este resultado aos anteriores como se fossem testes exclusivos.

### Remanescentes comportamentais do consolidado

Corrigidas fixtures/contratos antigos em Atendentes (label de edição), PACK12 (validação extraída), piloto Directory (rota /chat/etiquetas) e host Control (TenantPolicyManager real substitui página antiga que agora redireciona). Mantidas verificações de permissões, sessões, cache alheio, descarte e obrigatórios. Executadas também suítes funcionais de ticketRequiredFields e manager, sem alterar fontes de produção: **6 arquivos/42 testes aprovados**. Log `/tmp/trixus-behavior-contracts-20261117.log`; retorno em `.task-backups/frontend-behavior-contracts-20261117/RESULTADO.md`. Suíte geral ainda pendente de consolidação concorrente.

### Contratos finais de shell, portal e Chat opcional

Atualizados testes com caminhos canônicos, origem de navegação sidebar, constantes reais do scroller/Header, label de edição Salvar alterações, espaçamento de descrição do Portal e caminho do módulo Inbox que substituiu wrapper removido. Sem alterações de produção; permanecem provas de Chat opcional, ausência de chamadas externas, separação Portal/interno, Header e navegação. **6 arquivos/53 testes aprovados**, log `/tmp/trixus-shell-contracts-20261117.log`, recuperação `.task-backups/frontend-shell-contracts-20261117/RESULTADO.md`. Resultado não equivale à suíte geral consolidada.

### Últimos contratos de Dashboard/Chamados

Atualizados três contratos obsoletos: callbacks onSearch da CentralDashboard, label AG. APROVAÇÃO e ação Salvar/Salvar alterações de Chamados, aria-label parametrizado da configuração de dashboard. Preservadas verificações funcionais e de proteção; **6 suítes/27 testes aprovados** com refresh e campos obrigatórios. Log `/tmp/trixus-last-contracts-20261117.log`; backups `.task-backups/frontend-last-contracts-20261117/RESULTADO.md`. Nenhuma fonte de produção modificada.

## Estado posterior comprovado - ativação e continuação

Substitui as pendências operacionais de preparação acima, sem apagar o histórico: migração de sequenciais aplicada, privilégios mínimos verificados e quatro candidatas DEV ativas. Trinta e duas lanes ativas, sem migrações pendentes/checksum divergente. Scanner corrigido e saudável por healthcheck IPv4; configurações/limites e demais containers preservados. Produtos e Financeiro carregaram no navegador autenticado; duplicação financeira abriu com Nº Doc preenchido e foi cancelada sem gravação. Mantêm-se os limites de gravação real e dispositivos físicos descritos acima; não marcar tais itens como aprovados apenas por essas provas de leitura.
