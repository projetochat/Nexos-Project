# Biblioteca Trixus - inventário e consolidação

Estado em 16/11/2026: levantamento inicial de código e entrada pública criada. Não representa migração concluída nem conformidade visual certificada. Componentes existentes são reutilizados; nenhuma função de negócio foi substituída.

## Origem e alcance

Entrada pública: `src/components/trixus-library/index.ts`. A entrada referencia as implementações existentes, sem copiá-las. Importações antigas permanecem válidas durante a migração. Há duas bases de botão (`ui-kit` e `ui/button`) e versões locais de rodapés/ações; sua unificação exige comparar contratos, refs, asChild, estilos, estados e consumidores.

A biblioteca é a origem executável do padrão. AGENTS.md conserva decisões, exceções e procedimento; REGPAD continua sendo o comando para aplicar o padrão às telas compatíveis. Não apagar o histórico de decisões nem afirmar que uma exportação central já eliminou duplicações.

## Toggles - cores restauradas em 17/11/2026

Todas as trilhas de toggle usam os tokens compartilhados `--toggle-track-on` (azul `#4654d6`) e `--toggle-track-off` (cinza `#d9dade`), com marcador branco. O atributo `data-toggle-track` identifica a trilha, inclusive quando o botão envolve também o texto. Preservar o tratamento original de `disabled`: bloqueio efetivo, cursor próprio e opacidade reduzida, que deixa os dependentes de Ver em cinza mais claro. Não criar nova dependência: a regra existente do Perfil de Acesso permanece. Não herdar a superfície de campos comuns. A regra alcança Switch, campos adicionais, recorrência, formato de cadastros e seletores de tema; preserva dimensões, permissões e comportamento.

## Botões - cada ação separada

As representações abaixo identificam a ação; não são prévias visuais renderizadas.

| Representação                | Nome                              | Origem / consolidação                                                           |
| ---------------------------- | --------------------------------- | ------------------------------------------------------------------------------- |
| + Novo                       | Novo registro                     | Button; unificar intenção explícita, preservar nome do cadastro e posição final |
| Salvar                       | Salvar novo cadastro              | Button; preservar submit e validação                                            |
| Salvar alterações            | Salvar edição                     | Button; distinguir edição de criação                                            |
| Cancelar                     | Cancelar                          | Button; superfície neutra, não submeter                                         |
| Olho                         | Visualizar registro               | Ações locais; hover azul claro (#38bdf8), conforme decisão de 23/11/2026        |
| Duas folhas                  | Duplicar                          | Ações locais; formulário preenchido, sem gravação automática                    |
| Lápis                        | Editar                            | Ações locais; preservar autorização                                             |
| Lixeira                      | Excluir registro                  | Ações locais; abre confirmação, não exclui diretamente                          |
| Excluir                      | Confirmar exclusão                | DeletionConfirmDialog / ConfirmDialog; destrutivo vermelho                      |
| Seta de saída                | Sair / desconectar                | Contextual; não confundir sessão e registro                                     |
| Liga/desliga                 | Desligar                          | Contextual; confirmação conforme impacto                                        |
| Seta circular                | Atualizar página                  | RefreshButton; skeleton contextual e feedback vigente                           |
| Seta circular                | Atualizar card                    | RefreshButton context=card; não recarregar toda a tela                          |
| Filtro com X                 | Limpar filtros                    | ClearFiltersButton; visibilidade conforme filtros aplicados                     |
| X na busca                   | Limpar busca                      | SearchInput; somente com texto                                                  |
| Download                     | Exportar Excel                    | ExportExcelButton; tooltip Exportar Excel                                       |
| Importar / Exportar          | Importação e exportação           | Fluxo contextual; dados e permissões próprias                                   |
| Grade                        | Apresentar cards                  | Contextual; selecionado/disabled/mobile                                         |
| Lista                        | Apresentar lista                  | Contextual; selecionado/disabled/mobile                                         |
| Ajustes de colunas           | Configuração de grade             | Contextual; oculto mobile                                                       |
| Ordenação                    | Ordenar registros                 | Contextual; indisponível sem registros                                          |
| Engrenagem                   | Config. Dashboard                 | Editor de dashboard; contexto e permissões                                      |
| Engrenagem                   | Configuração de Menu              | Configuração compartilhada por tenant                                           |
| Mensagem +                   | Nova conversa                     | Chat/Histórico/Contatos; exceções de destaque preservadas                       |
| Três pontos                  | Ações em massa                    | Menu contextual com ações autorizadas                                           |
| QR                           | Gerar QR Code                     | Instância; não gerar automaticamente                                            |
| X                            | Fechar modal                      | CloseButton; comportamento de rascunho próprio                                  |
| Seta esquerda                | Voltar                            | Origem da navegação, não apenas presença na sidebar                             |
| Chevron esquerda             | Página anterior                   | GridPaginationFooter                                                            |
| Chevron direita              | Próxima página                    | GridPaginationFooter                                                            |
| +                            | Adicionar item / horário          | Contextual; não gravar cadastro antes da confirmação                            |
| Upload                       | Carregar arquivo / foto           | Validação de tipo, tamanho e prévia                                             |
| Câmera                       | Tirar foto                        | Permissão do dispositivo e cancelamento                                         |
| Olho na foto                 | Mostrar foto                      | Exceção ao hover de visualizar registros                                        |
| Lixeira na foto              | Remover foto                      | Preservar diferença entre rascunho e persistência                               |
| Lupa                         | Consultar documento / CEP         | Consulta explícita; preenchimento e mensagens próprias                          |
| Restaurar                    | Restaurar padrão                  | Confirmar alcance; não executar durante demonstrações                           |
| Restaurar Configuração Geral | Restaurar configurações da tenant | Confirmação destrutiva; preservar itens protegidos                              |
| Expandir                     | Expandir seção / todos            | Estado local e teclado                                                          |
| Recolher                     | Recolher seção / todos            | Estado local e teclado                                                          |
| Tentar novamente             | Repetir consulta que falhou       | Não repetir mutações com resultado ambíguo                                      |

## Famílias de elementos e comportamento a mapear

| Família                | Elementos                                                                | Comportamentos a preservar / verificar                                                   |
| ---------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Fundamentos            | Cores/tokens, fontes, raios, sombras, bordas, espaçamentos, camadas      | Tema, contraste, redução de movimento, exceções aprovadas                                |
| Estrutura de tela      | Largura, recuos, título, contador, ações superiores, breadcrumb, retorno | Mobile/tablet/desktop, origem de navegação, sem alterar dimensões de modais              |
| Navegação              | Sidebar, agrupadores, topo, perfil, notificações, abas, subabas          | Item ativo único, rolagem, permissões/módulos, área segura, configuração por tenant      |
| Formulário             | Label, obrigatório, ajuda, erro, input, textarea, senha, número, moeda   | Criar/editar/visualizar, disabled/readOnly, submit, rascunho, prevenção de duplo envio   |
| Seleção                | Select nativo, lista pesquisável, multi-select, checkbox, rádio, toggle  | Valor vs placeholder, popup, filtro, seleção vazia, teclado, largura, portal             |
| Campos especiais       | Telefone/DDI, documento, CEP, localização, placa, hora, data             | Máscara, blur, Tab direto, validação sem perda de conteúdo, normalização                 |
| Conteúdo rico          | Editor HTML, variáveis, emoji, anexos, áudio, colagem                    | Sanitização de HTML, permissões, seleção/cursor, upload explícito e limites              |
| Filtros                | Busca, X, limpar painel, seletores, período e datas                      | Contagem de campos, ordem final das datas, Hoje, personalizado, datas protegidas, reset  |
| Tabelas                | Caixa, cabeçalho, linhas, células, ações, seleção                        | Alinhamento, cores, hover, colunas, overflow, acessibilidade, permissões                 |
| Rodapé                 | Contagem, quantidade, páginas, anterior/próxima                          | Tamanho mobile, valor central/opções à esquerda, integração tabela/cards, sem vazio      |
| Cards de registros     | Cabeçalho, avatar, dados, status, divisória e ações                      | Grade responsiva própria; não herdar a grade de indicadores                              |
| Indicadores            | Título, valor, ícone, legenda                                            | Duas colunas mobile/quatro tablet, padding/gap/fonte, zero sem corte, cores semânticas   |
| Dashboards e BI        | Gráficos, tabelas BI, filtros, layout, editor, componentes               | Ordem, visibilidade, duplicar/configurar, autorização, dados reais e skeleton compatível |
| Modais                 | Novo, editar, visualizar, excluir, confirmar, seletor                    | Foco/retorno, Escape, fechamento, rolagem, altura natural, rodapé, confirmação           |
| Alertas                | Informativo azul, aviso amarelo, destrutivo vermelho                     | Tipografia comum, ícone por linhas, centralização, conteúdo e contraste                  |
| Feedback               | Toast, erro inline, progresso, skeleton, vazio, indisponível             | Distinguir rede/credencial/permissão; sem toast duplicado no login; não ocultar falhas   |
| Mídia                  | Avatar, foto, menu de foto, recorte, visualizador, documentos            | MIME/limite, remoção, acesso, URLs temporárias, liberação de recursos                    |
| Acessibilidade         | Nome acessível, label, tooltip, foco, teclado, live region               | Não depender só da cor/hover; ações disponíveis por teclado e toque                      |
| Dados assíncronos      | Consulta, refresh, cancelamento, corrida, cache                          | Manter contexto/tenant, estado de erro, skeleton real, sem repetição de envio            |
| Segurança de interface | Acesso por perfil, módulo, tenant e vínculo                              | Ocultar/desabilitar não substitui autorização backend; não ampliar permissões            |
| Internacionalização    | Datas, números, moeda, singular/plural, textos                           | pt-BR, fuso, rótulos aprovados, título fixo da aba                                       |

## Origens compartilhadas observadas

- Base visual: `src/components/ui-kit.tsx` e `src/components/ui/*` (coexistência a revisar).
- Paginação: `grid-pagination-footer.tsx`; Clientes/Veículos e outros ainda têm implementações próprias.
- Filtros: `filter-grid.tsx`, `clear-filters-button.tsx`, `filter-period-date-fields.tsx`, `lib/filter-date-ranges.ts`.
- Atualização: `refresh-button.tsx`, `hooks/use-manual-refresh.ts`.
- Indicadores: `indicator-card.tsx`; BI e gráficos têm renderizadores próprios.
- Modais: `modal.tsx`, `deletion-confirm-dialog.tsx`.
- Validação: `lib/required-fields.tsx` e validações locais; varredura completa pendente (atividade 111).
- Documentação viva: `components/element-dictionary`; deve usar os componentes reais, com dados fictícios isolados.

## Contrato obrigatório nas três visões

Cada família contempla desktop, tablet e mobile. Inventariar variantes por breakpoint, toque/hover/teclado, overflow, safe area, distribuição de campos, visibilidade, dimensões e estados. Não considerar validada uma família por funcionar apenas em desktop. Cards de registros e indicadores têm contratos responsivos distintos. Registrar evidências e pendências de cada visão, sem afirmar validação visual com base apenas em testes DOM ou tipos.

## Método de consolidação

1. Inventariar consumidores e divergências com evidências; não classificar diferença de negócio como bug visual.
2. Definir contrato semântico, estados e exceções da família.
3. Manter backup e retorno; extrair a origem compartilhada sem copiar implementações paralelas.
4. Migrar um consumidor de referência; verificar comportamento e aparência em mobile/tablet/desktop.
5. Migrar os demais consumidores da família, preservando eventos, dados e autorização.
6. Atualizar o Dicionário de Elementos e documentar cobertura, pendências e verificações reais.
7. Novas telas usam a biblioteca; diferenças exigem opção explícita ou decisão registrada, não CSS local acidental.

Não executar restauração, exclusão, envio externo, reset, sanitização ou deploy como parte da demonstração. O levantamento das famílias acima não comprova que todos os consumidores já foram auditados.

## Rodapé separado dos cards - correção de 16/11/2026

GridPaginationFooter possui placement=cards com margem superior de12px, borda arredondada e superfície independente em todas as visões. placement=integrated conserva a união com a tabela. Aplicação inicial: Veículos Telemetria. Conferência visual desktop realizada; regras CSS não dependem de breakpoint. Mobile/tablet ainda exigem conferência visual. Testes focados de paginação/Veículos:9 aprovados.

## Fundo neutro normal dos controles

Token único --control-background = --surface-1, exposto como bg-control. Bases de botão e campos reutilizam esse tom, inclusive Exportar e Importar/Exportar. Exceções aprovadas permanecem: Nova conversa enfatizada, ações primárias, confirmações destrutivas e estados selecionados/semânticos. Não altera comportamento de exportação nem cores de status. Desktop/tablet/mobile usam a mesma origem.

### Espaçamento entre indicadores e painel seguinte

Usar `PANEL_SECTION_GAP` (`mt-3`, 12 px) entre blocos independentes, inclusive painel vazio ou carregando após indicadores. Aplicado ao Financeiro nas três visões; não separar cabeçalho/corpo/rodapé integrados da mesma tabela.

## Intervalo geral entre componentes - 16/11/2026

Intervalo padrão de 12 px entre blocos independentes de tela, em desktop, tablet e mobile. A origem compartilhada é --trixus-section-gap/PANEL_SECTION_GAP. Aplicar a painéis, conjuntos de indicadores, listagens e rodapés separados; preservar espaçamento interno de controles, ícones/textos e partes integradas de tabelas. Novos componentes devem reutilizar esse token.

### Complemento - filtros, indicadores, registros e BIs

O intervalo padrão de 12 px abrange painel de filtros → conjunto de cards, filtros → registros, entre cards independentes e entre BIs. Usar --trixus-section-gap e PANEL_GRID_GAP/PANEL_SECTION_GAP na origem compartilhada; manter o mesmo valor nas três visões. Não alterar espaçamento interno nem separar partes integradas da mesma tabela.

## Campo Data compartilhado - 16/11/2026

DateInput da biblioteca reutiliza DashboardDateInput com entrada textual dd/mm/aaaa nas três visões, máscara numérica, atalho H para hoje, calendário e contrato ISO yyyy-mm-dd. Datas protegidas continuam somente leitura. O formulário de Assinaturas mantém início/fim e regras de período indeterminado; evitar apresentação nativa diferente no desktop.

## Reutilização de Data e Data e hora - 16/11/2026

Input date/datetime-local usa MaskedDateControl na origem: dd/mm/aaaa e dd/mm/aaaa hh:mm em desktop/tablet/mobile, calendário, atalho H, validação de calendário/horário e callbacks ISO existentes. DateInput e DateTimeInput são entradas da biblioteca; filtros e Campos Adicionais reutilizam essa origem. Preservar fuso/conversões de cada domínio, limites min/max e campos protegidos. Pickers nativos auxiliares ocultos não são campos visuais duplicados; competência month e hora isolada mantêm contratos próprios.

### SectionStack: intervalo exato

Agrupar blocos independentes em SectionStack para garantir gap de 12 px sem somar margens herdadas dos filhos. RefreshContent usa display:contents e participa do mesmo fluxo. Aplicado à listagem de Chamados.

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

## Modelo de modal Warning / confirmação - nova sessão de16/11/2026

- `ConfirmDialog`: confirmação simples; preserva callbacks e ações não destrutivas.
- `DeletionConfirmDialog`: exclusão com impacto, snapshot, nova verificação, bloqueios e consequências fornecidos pelo backend.
- `ConfirmationWarning`: origem compartilhada do aviso (ícone adaptado às linhas reais:15px em1linha,25px em2linhas,30px em3ou mais; alinhamento central, texto14px, variante com ícone destacado ou caixa de consequências, tons destrutivo/primário/advertência). Não executa ações.
- Cabeçalho com título/X; rodapé com Cancelar cinza e ação destrutiva vermelha quando aplicável; largura e rolagem responsivas existentes preservadas.
- Contatos usa `deferInitialOpen`: não apresentar confirmação genérica durante a leitura inicial; mostrar a confirmação principal ou erro recuperável. Nunca habilitar exclusão sem impacto válido.
- Ícones de dependências: `History` para histórico e `MessagesSquare` para conversa, correspondendo à navegação dos módulos.
- REGPAD aplicado nas origens dos17consumidores de DeletionConfirmDialog e30de ConfirmDialog; confirmação não destrutiva preservada. Avisos manuais de exclusão de Instância, restauração geral, catálogos vinculados de Contatos e inativação de Departamento usam o aviso compartilhado. Inventário/evidências em `.task-backups/contact-delete-dialog-20261116/coverage-warning.md`.
- Não remover confirmação digitada/checkbox, guardas, snapshots, permissões ou tratamento de falhas ao adotar o modelo. Não substituir exclusão com impacto por confirmação simples.

Complemento aprovado - confirmações de exclusão, 16/11/2026: após confirmar e excluir com sucesso, fechar e atualizar a listagem sem aviso intermediário nem notificação adicional de sucesso. Preservar erros reais, revalidação de impacto e proteções. Em Contatos, apresentar Conversa ativa antes de Históricos de conversas. O fechamento não deve renderizar um modal genérico durante a saída.

REGPAD aprovado - ícones de dependências em Warning, 16/11/2026: cada dependência usa o ícone da tela/módulo afetado (Contatos/Users, Chat/MessagesSquare, Histórico/History, etc.), nunca o ícone do registro excluído por contexto do título. Resolver reutilizável `deletionDependencyIcon` na biblioteca; consumidores atuais de `DeletionConfirmDialog` herdam a regra e futuros devem reutilizá-la. Preservar ícones de alerta e consequências destrutivas.

Decisões de Meu Perfil aprovadas em16/11/2026: conter largura dos cards na viewport; abas roláveis, sem cortar a página. Notificações reúne novas mensagens, abas e etiquetas no mesmo painel. Todos liga/desliga todas as opções, inclusive etiquetas, sem desabilitar a escolha individual quando desmarcado; estado Todos exige todas selecionadas. Preservar preferências e isolamento por identidade. Aparência usa3paletas por linha no mobile e6em uma linha no desktop; no mobile ações de salvar/restaurar ficam após o preview. ColorInput reutilizável combina amostra e hexadecimal; desktop mostra cliente à esquerda e mensagens próprias à direita com campos de cor lado a lado; mobile conserva campos lado a lado.

Complementos de Aparência aprovados em16/11/2026: ChoiceIndicator reutilizável no canto superior direito das paletas e opções de plano de fundo; cartões de paletas com12pxde padding e amostras de24pxde altura. Plano de fundo divide Imagem padrão/Cor sólida igualmente; preview desktop alinha a borda inferior com a seção vizinha. ColorInput mantém amostra compacta no mobile e largura48pxno desktop, com hexadecimal ao lado. Painel de dados Meu Perfil tem altura própria, sem título interno duplicado.

## REGPAD - Header fixo e rolagem do conteúdo, 16/11/2026

No mobile e tablet, manter a barra superior (Header com logo, menu e avatar) visível durante rolagem e após abrir/cancelar/fechar modais. Reutilizar os tokens shell-layout da biblioteca: coluna com min-height:0 e overflow:clip, conteúdo flexível com min-height:0 e rolagem própria. Header fica fora do main rolável; não confundir com fixação da sidebar lateral. AppShell, AppShellFull e AdminShell compartilham essa origem. Telas futuras compatíveis devem reutilizar o shell; preservar banners, modais, teclado e foco funcional. Conferência realizada nas três variantes; ciclo abrir/cancelar Registrar ocorrência verificado no DEV desktop, sem afirmar certificação mobile ainda não reproduzida.

Notificações no Meu Perfil - 16/11/2026: opções são rascunho até Salvar alterações; Cancelar restaura o estado salvo. A seção de cores coloca mensagens do cliente primeiro em todas as visões. V 1.0 fica após a mensagem azul, separado por borda superior.

Linhas de registros no modo lista: o hover de DataTable usa --surface-2, a mesma superfície da sidebar, incluindo células com fundo próprio. Aplica-se a dispositivos com hover; cabeçalho, rodapé e mensagens vazias com colspan não recebem esse efeito.

### Biblioteca de wizards

A biblioteca própria está em src/components/wizard-library. O wizard do Chat é a referência visual. WizardFrame cria o contexto visual e a fronteira CSS; WizardScope preserva o contexto em fluxos com modal portado; Modal propaga o marcador para a raiz portada. WizardButton usa os tamanhos explícitos e as variantes anteriores do wizard, sem classificação automática como ação pequena de cadastro. Os controles continuam com as proteções de validação compartilhadas. Integrações iniciais: onboarding do Chat, tarefas e criação de campanha. Não mover --trixus-section-gap para dentro de @scope: o token global de 12px precisa continuar disponível a todas as telas.

### Financeiro - lançamentos e faturas, 16/11/2026

`FinancialWorkspace` reutiliza DataTable, RecordCard, RecordAction, filtros de data, atualização, exportação e paginação. Duplicar abre rascunho revisável; Cancelar não grava. Faturas de assinaturas mantêm seus contratos existentes; receitas/despesas avulsas usam lançamento próprio, histórico transacional e anexos autenticados. Exibir e somar somente uma moeda por vez, sem converter valores por troca de rótulo. O período considera emissão por padrão, com vencimento opcional. Recorrência cadastrada não representa executor automático de cobrança. Permissões novas `platform.finance.read/update` são específicas da Central raiz e não são concedidas automaticamente a perfis comuns.

## Separadores de registros - REGPAD 16/11/2026

`DataTableBody` aplica borda superior de 1px na cor `border` às células de cada linha que sucede outra linha. Assim a linha divisória é centralizada na origem, sem depender de configuração individual da tela. Financeiro removido da configuração local e passa a herdar a biblioteca. Consumidores de DataTable herdam o padrão; listagens legadas de Tarefas, Histórico de tarefas e Contatos já declaram divisores. Não alterar as dimensões ou os contratos dos registros para acrescentar o separador.

### Dashboards - opção única, 17/11/2026

A navegação compartilhada DashboardHubView apresenta abas somente quando há duas ou mais opções efetivamente autorizadas para a tenant e o perfil. Uma única opção mostra diretamente o conteúdo, sem faixa vazia ou aba redundante. Não contar módulos desabilitados nem opções sem permissão. Preservar a seleção, rotas e configuração do dashboard. Regra válida nas três visões.

REGPAD - dependência de Ver, 17/11/2026: reutilizar `permissionControlDisabled` da biblioteca em todos os controles de permissões. Nos grupos dependentes, Ver desligado desabilita Criar, Editar, Excluir e demais filhos, com a aparência disabled original. Preservar grupos explicitamente independentes e os limites de concessão do editor. Esta consolidação resgata a regra existente, sem criar nova política de autorização.

REGPAD aprovado em 17/11/2026 - Ações de cadastro: remover Atualizar adjacente a Novo cadastro quando apenas recarrega a listagem. Preservar Financeiro e atualizações com operação própria, sincronização ou integração, incluindo Grupos de WhatsApp e Telemetria; preservar dashboards e ações de atualização fora desse contexto. Conferir a função do botão antes de removê-lo.

## Histórico — proporções de Busca, 17/11/2026 (substituídas em18/11)

Desktop/tablet: com Busca e2/3/4campos visíveis, distribuir80/20,60/20/20 ou40/20/20/20. `FilterGrid` identifica campos visíveis e usa frações reais após os intervalos de12px. Ações auxiliares não contam. Com5+campos mantém a distribuição existente (até8no padrão, exceções explícitas preservadas). Mobile e painel compacto do Chat permanecem com suas regras anteriores. Não usar esta grade para formularios/wizards. Inventário de consumidores: `.task-backups/filter-proportions-20261117/inventory.txt`; testes contagem/dinâmica em `src/components/filter-grid.test.tsx`. Conferência visual feita no desktop Atendentes; não representa inspeção visual de cada consumidor/tablet/mobile.

## REGPAD vigente — consolidação das seções17–18/11/2026

A solicitação de18/11 autoriza consolidar padrões compartilhados das duas seções, preservando exceções e contratos. Esta seção substitui as proporções históricas acima; não representa certificação de todas as telas.

| Padrão                | Implementação pública                            | Aplicação e limites                                                                                                                                                                                                                    |
| --------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Painel de filtros     | `FilterGrid`                                     | Desktop/tablet>=768px, Busca+1a4 filtros:15% por filtro secundário; restante na Busca. Total2–5 campos. Demais quantidades mantêm distribuição existente. Não usar em formulários.                                                     |
| Limpar filtros        | `FilterGrid.clearFilters` e `ClearFiltersButton` | Mostrar só com filtros aplicados; restaurar padrões próprios da tela. Ação no final. Reserva sai somente da largura da Busca; sem Busca, igualmente dos campos. Chat com Busca isolada mantém apenas X interno.                        |
| Alinhamento de Limpar | `FilterGrid`                                     | Desktop/tablet: centro do botão coincide com centro do controle da última célula, excluindo altura do label. Recalcular ao redimensionar painel/sidebar. Mobile mantém seu comportamento. Financeiro tem layout específico preservado. |
| Limpar busca          | `SearchInput`                                    | X aparece com texto e limpa somente Busca. Não remove os demais filtros.                                                                                                                                                               |
| Datas de filtro       | `DateInput`, `FilterPeriodDateFields`            | Primitivo independente de Dashboard. Import antigo `DashboardDateInput` continua válido. Preserva máscara, bloqueio fora de Personalizado e calendário.                                                                                |
| Datas de auditoria    | `RecordAuditFooter`, `displayDateTime`           | Criado/Editado, DD/MM/AAAA HH:mm sem segundos; não mostrar em novo registro. Fallback `-`; não inventar usuário ou data ausente. Contatos e Atendentes reutilizam o rodapé.                                                            |
| Situação booleana     | `RecordStatusFilter`, `matchesRecordStatus`      | Valores all/active/inactive; rótulos opcionais preservam plural e Todos/Todas de cada tela. Adaptar apenas na interface o legado vazio/all. Não converter estados comerciais ou Admin do Grupo em situação booleana.                   |
| Ordenação             | `ColumnSortButton`, helpers de ordenação         | Crescente→decrescente→normal, seta sem mudar larguras; conjunto filtrado antes da paginação. Preservar predicados de acesso.                                                                                                           |
| Cores de filas        | `QUEUE_ICON_COLOR`                               | Paleta já aprovada para ícones de Ativas/Stand By/Fila/Leads no Dashboard e configuração de filas. Não aplicar à sidebar ou às mensagens.                                                                                              |
| Toggles e permissões  | Tokens toggle + `permissionControlDisabled`      | Manter cores e dependência de Ver aprovadas; nenhuma mudança de autorização decorrente da consolidação visual.                                                                                                                         |

Agendamentos mantém somente as personalizações explicitamente autorizadas para cadastro/lançamento. Seu painel de filtros foi restaurado ao original; não aplicar aos filtros a liberdade de layout concedida ao formulário.

Provas desta consolidação: testes direcionados em `src/components/trixus-library/record-audit-footer.test.tsx`, `record-status-filter.test.tsx`, `dashboard-filters.test.tsx`, `filter-grid.test.tsx` e consumidores de Contatos/Atendentes. Resultados executados constam na fila. Backup `.task-backups/library-consolidation-20261118`; retorno por arquivo, sem reverter alterações de outras atividades.

## Drill-down de BI — regra aprovada em 18/11/2026

A biblioteca exporta `DashboardComponentRenderer`, `DashboardMaximizeFrame` e `DashboardVisualDatum`. O renderer recebe um callback opcional `onDrillDown(datum, { maximized })`; o domínio só o fornece quando consegue identificar o segmento e consultar o conjunto autorizado correspondente. `drillDown` permite apresentar o conteúdo dentro do componente expandido, com retorno pelo adaptador. `onDrillDownClose` limpa a seleção ao restaurar o tamanho. A ação também deve estar disponível por teclado e na legenda ou categoria agregada, preservando o layout.

Cards, séries de tempo e listas simples de registros ficam fora. Ranking de Contatos permanece elegível e inclui conversas sem protocolo. Não interpretar nomes como IDs: Telemetria usa igualdade exata do rótulo porque esse é o agrupamento do servidor; os demais adaptadores mantêm suas chaves. Não alterar o significado de status, período, moeda, competência ou snapshot para fazer o detalhe coincidir artificialmente.

Cada adaptador mantém os grants de registros além do grant de BI, a interseção dos filtros com o segmento, paginação, escopos atuais e isolamento do cache por autorização. Desabilitar a consulta não basta para esconder um detalhe já em cache: limpar e bloquear a renderização quando o acesso for removido. No Dashboard Admin, aprofundar agregados por tenant sem acessar automaticamente o Chat de outra empresa; a leitura de assinaturas individuais continua exigindo seu grant próprio.

Implementação e provas desta atividade ainda estão em conferência. O registro de estado e retorno está em `.task-backups/bi-drilldown-20261118/ESTADO.md`; não confundir o padrão aprovado com a ativação de todos os serviços.

### Detalhamento com rolagem — 18/11/2026

`DashboardDrillScroll` e `useDashboardDrillPages`, exportados pela biblioteca, substituem os controles Anterior/Próximo somente nos detalhes de BI. A região tem overflow vertical e limite 70dvh; os modais de detalhe também possuem limite total 70dvh. Páginas seguintes são consultadas sob demanda mantendo a chave de autorização do domínio. Em erro posterior, os resultados existentes permanecem e há tentativa explícita de recarregar a próxima página. Sem alteração da paginação dos cadastros ou limites do backend. Backup e retorno: `.task-backups/bi-scroll-20261118`; restaurar apenas arquivos desse ajuste, preservando demais atividades.

### DashboardGrid — distribuição sem alterar configuração

Usar `DashboardGrid` nos contêineres de BIs e marcar cada filho com `data-dashboard-columns={component.columns}` e `data-dashboard-visualization={component.visualization}`. Os valores persistidos e as propriedades passadas ao renderer permanecem iguais. A grade interna tem12trilhas e ajusta apenas a ocupação visual por container:1/2/3/4 posições conforme a largura disponível. BIs de2colunas continuam recebendo `columns=2`, ocupando2posições onde houver espaço. As larguras de3/4colunas são limitadas visualmente à área disponível, sem criar trilhas implícitas.

Cards usam o comportamento anterior, separado por `cardLayout`:wide paraChat/Admin;widgets-four paraChamados;widgets-two paraTelemetria/Assinaturas. Grades internas de indicadores não são modificadas. Estados de carregamento preservam role/aria-live/aria-busy. Fonte em `dashboard-grid.tsx` e bloco final de `src/styles.css`. Provas/retorno em `.task-backups/dashboard-bi-layout-20261118`. Não usar esta grade em cadastros ou filtros.

## REGPAD — feedback de restauração por aba — 18/11/2026

Reutilizar `settingsRestoredMessage(nomeDaAba)`, exportado pela biblioteca, nos avisos de restauração das configurações. Padrão aprovado: `Configuração "Nome da aba" restaurados para o padrão do sistema.` O nome da aba deve aparecer entre aspas e somente esse nome recebe negrito. Renderizar como conteúdo React (`strong`), sem inserir HTML ou marcadores Markdown literais no toast. O helper padroniza somente a apresentação; não altera gravação, confirmação, permissões ou o estado dos toggles de cada tela. Consumidores atuais: Numeração do Chat/Chamados, Filtros do Chat, Filas do Chat, Clientes em Espera e Aparência.

## Mensagens com ações clicáveis — 27/11/2026

Listas, respostas rápidas e links CTA compartilham `InteractiveMessageFooter` e `interactiveMessageActionClassName`, exportados na entrada pública. Horário antes das ações e opções no final do balão, separadas por linhas. Alterar a origem compartilhada para propagação às mensagens antigas/novas, sem reparação de banco por motivo visual. [Regra e uso](mensagens-interativas.md).
