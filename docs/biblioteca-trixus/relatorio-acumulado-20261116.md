# Relatório acumulado - 16/11/2026

✅ **Implementadas e conferidas nas fontes/evidências:**

Conferência individual dos157itens ativos, com limitações visuais descritas abaixo. Nenhuma atividade cancelada foi incluída.

1. Painéis de filtros mobile/tablet e datas padrão; revisão tablet sempre4.
2. Ocultar controles Card/Lista no mobile.
3. Ocultar subtítulos descritivos no mobile; preservar contadores.
4. Acesso localhost:3000 restabelecido após reiniciar somente Vite local; HTTP200 e dashboard confirmado no navegador.
5. Regra permanente: sanitização somente por solicitação, sem pergunta automática.
6. Contadores padronizados em Campanhas, Agendamentos, Integrações/Eventos Telemetria e Tenants; visíveis no mobile.
7. Ações de Eventos/Integrações movidas ao cabeçalho Telemetria; rótulos e handlers da aba preservados.
8. Sair removido somente da sidebar mobile; saída no perfil e desktop preservadas.
9. Desktop até7 filtros por linha; Filtro de Data sempre por último nos painéis compartilhados atuais/futuros.
10. Regras vigentes da sessão consolidadas permanentemente para telas atuais e futuras em AGENTS e padrões.
11. Conferência e consolidação permanente das regras vigentes da sessão anterior, preservando exceções e revisões posteriores.
12. Salvar/Salvar alterações com raio12px igual Excluir modal, compartilhado e permanente.
13. REGPAD registrado como aplicar regra a todas as telas compatíveis e armazenar permanentemente para atuais/futuras.
14. TELAPAD registrado permanentemente como configuração padrão de layout de tela, compatível com contexto.
15. TELAPAD Produtos: Cards padrão, alternância lista/cards, Excel, paginação e ações reais preservadas.
16. Produtos com2 filtros: Busca70%desktop/60%tablet; exceção contextual registrada.
17. Mobile: Configuração de grade oculta; Ordenação desabilitada sem registros, carregando ou erro.
18. Ações de cabeçalho alinhadas à direita inclusive ao quebrar linha; Agendamentos conferido.
19. Corrigido:2mobile/4tablet somente cards de dashboards; distribuição dos registros restaurada.
20. Configuração de grade Contatos explicitamente oculta mobile com display:none prioritário.
22. REGPAD layout mobile dos indicadores: título linha inteira, valor/ícone abaixo, legenda sob valor; ícones/cores e cards de registros preservados.
23. 21 desfeita; Nova conversa original8px, Atualizar/Ações em massa8px somenteChat, altura36px.
24. Dashboard Chamados mobile: padding10px, ícones16px/área24px, intervalo8px; escopo inicial preservado.
25. Chat Atualizar/Nova conversa/Ações em massa36×36px fixos; Busca cede largura, medido no navegador.
26. Valores dos contadores DashboardChat26px somente mobile; demais contextos preservados.
27. DashboardChamados mobile: Ag. validação e DEV ag. aprovação; nomes completos em desktop/tablet.
28. Padding indicadores DashboardChat mobile reduzido15% para13,6px.
29. Valoreszero semtraçointerno, tipografia dosnãozeros preservada;23testes,tipos eDOMconferidos.
30. DashboardChat mobile fontevalores reduzida10%:26para23,4px; demaiscontextospreservados.
31. DashboardChat mobile espaço título/valor reduzido15%:12para10,2px, ícone alinhado.
32. DashboardChat mobile padding conteúdo/borda aumentado5%:13,6para14,28px.
34. DashboardChat mobile intervalo título/valor fixado em8px, conforme complemento aprovado.
35. DashboardChat mobile paddingconteúdo/borda fixado12pxnosquatrolados; intervalo8pxpreservado.
36. REGPAD indicadores mobile global:padding12px,gap8px,valor23,4px,ícones24px; registros/desktop/tablet preservados.
37. Total ocorrências em Telemetria, preservando customizações e contagens.
38. IndicadorTelemetria comlabelVeículos ativos, contagempreservada.
39. IndicadorTelemetria comlabelMonitorados,contagemdeclientesmonitoriadospreservada.
40. ÍconesTelemetria coloridosporindicador,desenhos/tamanhos/contagenspreservados.
41. Removida frase Indicadoresdoschamadoscriadosnoperíodoselecionado eelemento, todasvisões.
42. Dashboard Chamados com Filtro de Data e consulta por intervalo; testes e tipos aprovados.
43. DashboardTelemetria filtrosPlataforma eCliente.
44. Manter Limpar filtros ao final da última linha de filtros, sem linha exclusiva.
45. Dashboard Admin: inverter filtros para Cliente antes de Tenant.
46. Remover sete colunas de Volumetria por cliente: Contatos, Perfil de Acesso, Departamentos, Etiquetas, Mensagens Rápidas, Agendamentos e Campanhas.
47. Excluir tenant raiz das contagens e linhas de Volumetria por cliente e das opções do filtro Tenant no Dashboard Admin.
48. Volumetria por cliente: largura padrão de uma coluna.
49. GERAL - Relatórios com número, contexto MOBILE/TABLET/DESKTOP/GERAL e descrição; preservar separadores por status.
50. GERAL - Desabilitar apresentação Lista em Produtos, mantendo Cards.
51. MOBILE - Remover contorno e fundo ao redor do avatar do usuário no cabeçalho, preservando acesso ao perfil.
52. GERAL - Acrescentar Tipo, Cliente, Filial e Departamento ao Dashboard Chamados antes do Filtro de Data.
53. GERAL - Remover texto explicativo do Dashboard Assinaturas em todas as visões.
54. GERAL - Dashboard Assinaturas: substituir filtros atuais por Plano e Filtro de Data.
55. GERAL - Dashboard Telemetria: Plataforma fechada mostra Todas e Cliente mostra Todos; pesquisa somente após abrir o seletor.
56. GERAL - Dashboard Telemetria: ícone Novas ocorrências verde e fundo de cada ícone em tom claro da sua própria cor.
57. GERAL - Dashboard Assinaturas: acrescentar Produto ao painel e filtrar indicadores pela composição dos planos, preservando escopo da tenant.
58. GERAL - Compactar as cinco colunas restantes de Volumetria por cliente para caber na largura de uma coluna do dashboard, sem rolagem horizontal.
59. GERAL - Remover da Volumetria a legenda sobre logins locais concluídos e início da coleta, sem deixar espaço vazio.
60. GERAL - Veículos Telemetria: cabeçalho e rodapé da tabela com o mesmo cinza do botão Exportar Excel em estado normal, sem alterar fundo dos registros.
61. GERAL - Aplicar a todas as tabelas o mesmo cinza do botão Exportar Excel em cabeçalhos, rodapés e seletores de quantidade por página; preservar fundo dos registros e armazenar como padrão atual/futuro.
62. GERAL - Veículos Telemetria: cabeçalho, rodapé e seletor de quantidade com o fundo surface-1 da Busca e ações em estado normal, substituindo o cinza secundário somente nessa tabela.
63. GERAL - Somente Veículos Telemetria: centralizar o valor selecionado 10/25/50 no seletor de quantidade por página e manter as opções da lista aberta alinhadas à esquerda.
64. GERAL - Veículos Telemetria: centralizar o título Ações sobre o conjunto de botões visíveis, preservando a posição dos botões e considerando as permissões.
65. GERAL - Centralizar o título Ações sobre os botões realmente visíveis em tabelas compatíveis, considerando permissões e larguras sem mover as ações; armazenar REGPAD.
66. GERAL - Padronizar cabeçalhos, rodapés e seletores de quantidade de todas as tabelas com surface-1, igual à Busca/ações normais, substituindo secondary; armazenar REGPAD.
67. GERAL - Padronizar fundo normal de Ordenação, Configuração de grade, Exportar Excel e Card/Lista com surface-1; preservar selecionados azuis e hovers; armazenar REGPAD.
68. GERAL - Atualizar, Config. Menu e Config. Dashboard, Nova Conversa e Ações em massa do Chat com fundo surface-1 normal; preservar hover/pressionado/tamanho/atualização e legibilidade; armazenar REGPAD.
69. GERAL - Nova conversa da barra Chat e do Histórico devem manter o visual de hover em estado normal, como exceção ao cinza68, preservando ações e tamanhos.
70. GERAL - Colorir os ícones do menu de ações em massa do Chat: iniciar verde, transferência azul e encerrar vermelho, preservando textos e comportamento.
71. GERAL - Inserir ícone de pesquisa à esquerda dentro de Buscar nesta conversa, com espaço para digitação e preservação das ações de busca.
72. MOBILE - Compactar para 56×28 px e fonte de 12 px o seletor de quantidade por página de Agendamentos/Histórico de execuções, preservando desktop e opções.
73. GERAL - TABPAD no Histórico de Agendamentos: tabela, Visualizar e alternância Card/Lista; estado vazio igual à referência Chamados, com ícone/mensagem centralizados e sem cabeçalho ou paginação; rodapé padrão quando houver registros.
74. GERAL - Padronizar estados vazios das listagens ativas revisadas: EmptyState com ícone, título e orientação, sem tabela/cabeçalho/paginação vazios; preservar erro, carregamento e permissões.
75. GERAL - TABPAD em Eventos de Telemetria: exportação Excel, Card/Lista, paginação compartilhada integrada à tabela, ações uniformes e duplicação em formulário sem salvar; exclusão indisponível no backend preservada.
76. GERAL - Integrações Telemetria: carregar inicialmente, preservar cache ao voltar/focar/reconectar e atualizar somente pelo botão ou após salvar, sem consultas automáticas repetidas.
77. GERAL - Conferir card de Produtos contra backup: altura, espaçamentos e ícone32px dos registros permaneceram inalterados; apenas estado vazio foi modificado.
78. GERAL - Restaurar o ícone tipográfico Aa no atalho Padrão de Cadastros de Configurações, usando fonte do sistema e mantendo dimensões, texto e destino.
79. GERAL - Atualizar mostra skeletons cinza na geometria real dos componentes de cada tela, ocultando conteúdo; preserva cards/linhas, responsividade, seleção e rascunhos, com500ms de feedback. REGPAD registrado.
80. GERAL - Dashboard Admin sem Mensagens no período, Campanhas no período e Usuários ativos; cards restantes com ícones e cores contextuais, preservando consultas e dados.
81. GERAL - Volumetria por cliente com12px de padding interno no card e tabela contida em borda arredondada, preservando dados e ordenação.
82. DESKTOP - Os cinco indicadores restantes do Dashboard Admin em uma linha; preservadas2colunas mobile e4tablet. Nenhum indicador adicional foi excluído.
83. GERAL - Recuo esquerdo de12px no cabeçalho Cliente e nos nomes da Volumetria, alinhado ao Total, afastando conteúdo da borda da tabela.
84. MOBILE - Volumetria por cliente: padding8px no card compacto, colunaCliente24% para ampliar métricas e cabeçalhos sem quebra dentro das palavras; Campos Adicionais mantém duas linhas completas.
85. GERAL - Excluir raiz oficial de todos KPIs/BIs do Dashboard Admin nas consultas; backup cifrado recuperado em descartável,14testes backend,buildControl e ativaçãoDEV24serviços/32lanes comdadospreservados.
86. GERAL - REGPAD título fixo Trixus | App em todas as rotas, carregamento e erro, sem contadores; remover consulta exclusiva do contador do título.
87. GERAL - Chamados com Atualizar antes de Novo chamado, recarregando lista e indicadores juntos e exibindo skeletoncontextual.
88. GERAL - REGPAD Atualizar antes de Novo nas listagens comcards identificadas; conexão às consultas reais, feedback500ms e preservação de filtros/formulários; fontes e backups documentados.
89. GERAL - Ajustar formulárioProdutos fielreferência, obedecendoAGENTS, mantendo contratosavançados.
90. MOBILE - FormulárioProdutos e seletor deícones conformereferência, comAGENTSprecedência.
91. GERAL - CatálogocompletoLucide instalado, categorias, busca em inglês e português comconfirmaçãoexplícita da seleção.
92. GERAL - ÍconeLeads DashboardChat emroxoescuro; demaiscores/dimensõespreservadas.
93. GERAL - Disponibilizar Restaurar Configuração Geral por tenant com confirmação e preservação dos dados, credenciais, permissões, módulos e próximo sequencial. Rotas ativadas no DEV; preparação de12etapas conferida, restauração cancelada sem alterar configurações.
94. GERAL - Centralizar o valor selecionado da quantidade por página em todos os rodapés compatíveis, mantendo opções abertas à esquerda; registrar REGPAD.
95. GERAL - Exportar Excel no cadastro compartilhado de Clientes: botão e dados da página conectados ao componente real; presença conferida no navegador.
96. MOBILE/TABLET - Alinhar Atualizar, Agendamentos anteriores e Novo agendamento em uma linha, preservando ações e ordem.
97. MOBILE/TABLET - Manter Dashboard, Tarefas, Calendário, Histórico e Configurações em uma única linha em Agendamentos.
98. GERAL - Reordenar a sidebar: Contatos imediatamente após Chat e Grupos de WhatsApp após Contatos, preservando permissões e demais itens.
99. GERAL - Corrigir fundo normal do Atualizar de Grupos de WhatsApp e de todos os RefreshButton com título contextual, usando surface-1 e preservando hover/comportamento; REGPAD registrado.
100. MOBILE - Em /cadastros/contatos, remover a caixa externa que envolve Selecionar registros, mantendo o controle de seleção e seu comportamento. Concluída por correção imediata solicitada; usuário referencia esta descrição como99, manter rastreabilidade sem renumerar demais.
101. GERAL - Fundo normal de Importar/Exportar unificado ao de Atualizar na origem compartilhada dos botões; incluídos Exportar e Exportar Excel. Token neutro único da biblioteca preserva exceções aprovadas, hovers e funções.
102. GERAL - REGPAD para caixas de alerta vermelho, amarelo e azul informativo: texto alinhado à esquerda e ícone de 30 px, aproximadamente uma linha e meia, centralizado verticalmente com o bloco de texto. Preservar cores semânticas, conteúdo, acessibilidade e comportamento; aplicar às telas atuais e futuras compatíveis e registrar permanentemente ao executar. Executada antecipadamente por autorização explícita; componentes compartilhados e caixas compatíveis padronizados, cinco testes aprovados.
103. GERAL - Alertas vermelhos, amarelos e azuis com ícones adaptativos conforme linhas reais (15/25/30px), centralização vertical e tipografia uniforme. Implementação e testes focados concluídos.
104. MOBILE - Remover o destaque visual de foco de todos os campos do Trixus, incluindo inputs, listas, textareas e editores HTML/contenteditable, preservando foco funcional, teclado, digitação, seleção e validação. Não alterar apresentação desktop/tablet.
105. MOBILE - Em /chat/agendamentos, reduzir Dashboard, Tarefas, Calendário, Histórico e Configurações para o tamanho pequeno de botões textuais definido no AGENTS.md, preservando navegação e complementando a linha única da atividade97.
106. MOBILE - Corrigir o hover do botão Nova conversa nos cards de Contatos para o padrão vigente dessa ação; preservar fundo normal, permissões, estado desabilitado e abertura da conversa.
107. MOBILE/TABLET - Fixar a barra superior durante a rolagem, mantendo menu, notificações e perfil acessíveis, respeitando a área segura e sem sobrepor o conteúdo das telas.
108. GERAL - Aplicar REGPAD do seletor pesquisável de Cliente às demais telas compatíveis atuais: único campo com pesquisa/lista no popup; preservar Todos nos filtros, vínculos, tenant, permissões, validação e campos protegidos do Portal. Já aplicado no cadastro de Chamados; regra permanente registrada.
109. GERAL - Campos de telefone reutilizam CountryCodeSelect com Tab direto no número e DDI acessível por clique/Alt+Seta para baixo. Regra aplicada na origem compartilhada e conferida nas fontes dos consumidores.
110. GERAL - Em todos os seletores de variáveis compatíveis, apresentar Saudação, Instância, Nome, Cliente, Departamento e Perfil nessa ordem, seguidos dos campos adicionais na sequência configurada; preservar identificadores e substituição das variáveis.
111. GERAL - Fazer varredura em TODOS os formulários de cadastro que salvam, tanto criação quanto edição. O resumo de validação deve listar de uma vez todos os campos obrigatórios ausentes aplicáveis, incluindo seletores, anexos quando exigidos e regras condicionais; destacar os campos, preservar preenchimento e validação backend. Corrigir o caso observado em Chamados e registrar REGPAD para formulários atuais e futuros.
112. MOBILE - Padronizar imediatamente todos os seletores de quantidade por página pela referência Contatos: 64 × 24 px, fonte de 12 px e espaçamento compacto; preservar desktop/tablet e opções. Regra registrada no AGENTS.md.
113. GERAL - Consolidar a biblioteca reutilizável para desktop, tablet e mobile: ações, cards de registros, tabela, paginação, datas, seletores, espaçamento e apresentação. Inventários e testes executados; conferência visual abrangente limitada pela indisponibilidade atual do navegador.
114. MOBILE - Cadastro de Veículos: Ativo e Veículo sem placa na mesma linha; Placa/Cliente e demais campos em duas colunas, preservando foto, comportamento sem placa e origem protegida. Antecipada por solicitação explícita.
115. GERAL - Separar o rodapé dos cards de Veículos por12px nas três visões, preservando rodapé integrado à tabela; variante central placement=cards criada e conferida no desktop.
117. GERAL - No seletor de ícones, remover somente a versão do texto de contagem: apresentar “162 de1688 ícones · Lucide” com números dinâmicos, preservando catálogo, versão instalada, busca e seleção.
118. GERAL - Criar a aba Outras preferências em Meu Perfil e mover Manter menu recolhido para ela, preservando o valor salvo e o handler de persistência. Abas com rolagem horizontal nas telas estreitas. Executada imediatamente por solicitação explícita.
119. GERAL - Remover a aba Dados pessoais e reunir Nome, Perfil, E-mail e Empresa uma única vez na seção Meu Perfil, preservando edição de nome exclusiva do administrador original. Alterar senha abre modal com senha atual/nova/confirmação e validações existentes; cancelar limpa o rascunho. Conferido no navegador sem alterar credenciais.
120. GERAL - Em Meu Perfil, apresentar Nome, Perfil, E-mail e Empresa como lista de informações no padrão original, sem campos nem duplicidade. Remover a contagem Permissões124. Preservar alteração autorizada do nome em modal próprio e Alterar senha em seu modal. Executada imediatamente por solicitação explícita. Refinamentos: Empresa primeiro; edição do nome por lápis discreto ao lado do valor Nome, disponível somente ao administrador autorizado; botão Alterar senha separado abaixo.
121. GERAL - Unificar visualmente Aviso sonoro de novas mensagens e as opções Lead/Fila/Stand by/Ativo em um único bloco de Notificações no perfil, preservando o controle geral, seleção por aba e persistência existentes; aviso sonoro de etiquetas permanece independente. Refinamentos: remover descrição de salvamento automático e título/descrição visíveis de Notificações; seção principal sem fundo, opções com cinza padrão e ícones correspondentes às filas do Chat.
122. MOBILE - Apresentar dois campos por linha nos formulários de Assinaturas, preservando campos extensos e a apresentação desktop/tablet.
123. MOBILE - Apresentar dois campos por linha nos formulários de Planos de Assinaturas, preservando campos extensos e a apresentação desktop/tablet.
124. MOBILE - Apresentar dois campos por linha nos formulários de Financeiro de Assinaturas, preservando campos extensos e a apresentação desktop/tablet.
125. GERAL - Separar os indicadores do Financeiro do painel seguinte por 12 px, inclusive vazio/carregando, e registrar PANEL_SECTION_GAP na biblioteca. Tipos frontend verificados.
126. GERAL - Aplicar espaço de 12 px entre indicadores e painel vazio/carregando de Assinaturas pela biblioteca compartilhada.
127. GERAL - Padronizar na biblioteca o intervalo de 12 px entre filtros e cards/registros, entre conjuntos de indicadores e entre BIs nas três visões, preservando espaçamentos internos.
128. GERAL - Corrigir identificação dos campos compostos de data no FilterGrid: manter rótulo e controles juntos, duas colunas mobile e datas ao final em Assinaturas e demais consumidores compatíveis. Regressão coberta; 12 testes aprovados.
129. MOBILE - Manter a aba selecionada do Dashboard visível após navegar para Assinaturas, ajustando somente a rolagem horizontal da barra, sem deslocar a página verticalmente.
130. GERAL - Corrigir na origem compartilhada o fundo normal dos atalhos de cabeçalho, incluindo Agendamentos anteriores e Gestão de Tarefas, para o mesmo cinza de Atualizar; preservar hover e ações.
131. GERAL - Manter o contador de registros em uma única linha nos cabeçalhos compartilhados, inclusive mobile.
132. MOBILE - Preservar título Agendamentos e contador ao abrir Agendamentos anteriores, com ações em linha própria alinhadas à direita, sem comprimir o título.
133. MOBILE - Cadastro de Planos: Dias de trial ao lado de Status; limites Instâncias/Usuários/Campanhas um por linha; módulos com largura contida e descrição quebrando por palavras para caber no modal. Layout maior preservado.
134. GERAL - Cadastro de Veículos: mover Categoria para ao lado de Placa em todas as visões; Cliente ocupa linha inteira apenas no mobile, preservando vínculo e regras do formulário.
135. GERAL - Cadastro de Planos: igualar largura dos blocos Chat, Campanhas do Chat e Chamados removendo recuo lateral de Campanhas.
136. MOBILE - Cadastro de Planos: Periodicidade no início da seção de preços, ocupando linha inteira; valores permanecem lado a lado.
137. GERAL - Remover campo Código do formulário de criação/edição de Planos, preservando identificadores automáticos, consulta e busca existentes.
138. GERAL - Remover link Abrir cadastro de Clientes do formulário Gerenciar Assinatura, mantendo seleção e pesquisa de clientes.
139. GERAL - Nova Fatura: Cliente e Plano usam SearchableSelect como Chamados, pesquisa sem distinção de acentos/caixa, mantendo plano filtrado pelo cliente e bloqueio na edição.
140. GERAL - Nova Fatura: remover orientação Informe o valor e o desconto para gerar a fatura da seção Valores.
141. GERAL - Centralizar máscara e comportamento de Data e Data e hora na biblioteca e Input compartilhado, incluindo filtros, Assinaturas, Financeiro, Planos, Agendamentos, Campanhas, Telemetria e Campos Adicionais; preservar ISO, calendários, H e contratos de fuso.
142. GERAL - Apresentar Visualizar Contato em lista de rótulos e valores como Visualizar Cliente, com dados gerais e adicionais autorizados, preservando foto, vínculos e auditoria; extrair ReadonlySection compartilhada na biblioteca.
143. MOBILE - Editor de descrição compacto em uma linha: Tamanho da fonte, Cor do texto, Negrito, Itálico, Sublinhado, Marcadores e Expandir; sem três pontinhos e sem Desfazer/Refazer. Desktop/tablet preservados.
144. GERAL - Formulário de Chamados: Tipo do Chamado primeiro e Prioridade segundo; mover blocos sem alterar opções, seleção ou dependências dos demais campos.
145. GERAL - Corrigir intervalos da listagem de Chamados: remover acúmulo de margens de 16 px entre filtros, indicadores e conteúdo; SectionStack compartilhado determina 12 px entre blocos independentes.
146. GERAL - Aplicar intervalos de 12 px em todas as telas compatíveis: varredura de 99 arquivos substituiu gap/space e margens verticais de 16 px, mantendo fontes, dimensões, padding e offsets negativos; REGPAD incorporado à biblioteca. Tipos aprovados e auditoria confirmou ausência de alterações funcionais nos 97 arquivos JSX.
147. GERAL - Ocultar Exportar Excel quando a página não tiver registros, na origem compartilhada e no botão especializado de Contatos; manter bloqueios de acesso/carregamento quando houver registros.
148. GERAL - Garantir 12 px antes e depois da barra de apresentação: identificar 14 barras na origem compartilhada e aplicar SectionStack na Central de Alertas; medição desktop confirmou os intervalos, sem exportação quando vazia.
149. GERAL - Excluir somente a tela operacional de Chat da regra geral de 12 px: restaurar classes anteriores em lista/conversa e componentes próprios a partir de backup, preservar demais mudanças e registrar exceção permanente.
150. GERAL - Revisar todos os pedidos de REGPAD feitos em 16/11/2026: relacionar cada regra aprovada, fazer nova varredura de telas e componentes compatíveis, comparar implementação com AGENTS.md e biblioteca, corrigir onde não foi aplicado, preservar exceções explícitas e registrar evidências e limitações. Executar após as atividades anteriores da fila.
151. MOBILE - No formulário de criação/edição de Veículos, reduzir Cliente de linha inteira para uma coluna da grade de duas colunas, conforme imagem enviada em 16/11/2026; preservar pesquisa, seleção, vínculo, obrigatoriedade e disposição desktop/tablet. Substitui a orientação anterior de Cliente ocupar linha inteira no mobile.
152. GERAL - No cadastro de Veículos, apresentar erros de gravação, incluindo placa ou identificador já cadastrado na integração, pelo popup padrão no canto superior direito, retirando a mensagem duplicada no corpo do modal; manter o formulário aberto, dados preenchidos, validação backend e regras de unicidade. Referência: imagem de Editar veículo enviada em 16/11/2026.
153. GERAL - Em /telemetria/relatorios, remover o texto “Contagens do período filtrado. Clientes e veículos cadastrados referem-se ao inventário atual. Envios e respostas automáticos não estão disponíveis nesta etapa.” em todas as visões, sem alterar indicadores, filtros, consultas ou disponibilidade das integrações.
154. MOBILE - Em /assinaturas/clientes, disponibilizar o botão de baixar Excel pelo componente compartilhado, com ícone e tooltip “Exportar Excel”, preservando permissões, filtros e escopo dos registros exportados; ocultar quando não houver registros, conforme regra vigente. Conferir eventual ocultação indevida junto aos controles Card/Lista no mobile.
155. GERAL - Aplicar 12 px de padding entre conteúdo e bordas nos cards de registros, incluindo Mensagens Rápidas e demais telas compatíveis; fazer varredura, centralizar variante de card de registro na biblioteca e registrar REGPAD para telas atuais e futuras. Preservar indicadores, modais, áreas de ações e exceção da lista operacional do Chat.
156. GERAL - Corrigir o intervalo entre filtros/indicadores e barra Card/Lista; varredura AST em14pontos e medição real de11telas confirmaram12px, incluindo Veículos e Eventos.
157. GERAL - Reutilizar Card/Lista em Assinaturas e demais consumidores com36×36px e ícone16px. Raio final8px explícito conforme159, substituindo12px.
158. GERAL - Ajustar painel superior do Chat para10px entre componentes e10px nas bordas laterais, superior e inferior; conferir no navegador. Preservar exceções anteriores da lista de conversas.
159. GERAL - Igualar Ordenação, Grade, Excel e Card/Lista ao raio8px de Visualizar. Contatos usa PresentationToggleButton com8px explícitos e CSS compartilhado; documentação atualizada. Conferência visual nova indisponível nesta etapa.

160. GERAL - Publicar a candidata final na HML após autorização: compilar24serviços/sete módulos, corrigir pins de esquema sem ampliar permissões, provar migração/restauração e24perfis em clone, aplicar com backup cifrado, preservar dados/produção/GLPI e verificar HTTPS/login/CORS/24serviços/32processadores. Publicada0.0.161; revisão funcional autenticada permanece pendente.

---

🔄 **Em andamento:**

- Nenhuma implementação restante da fila.

⏳ **Pendências de conferência visual:**

- Nova medição das telas autenticadas nos três dispositivos não foi possível: ferramenta do navegador indisponível. Não declarar certificação visual completa.

## Evidências e recuperação

- Auditoria individual: três matrizes nesta pasta auditoria-final-20261116,156IDs ativos, nenhum omitido.
- Frontend: tipos aprovados;8arquivos/44testes e4arquivos/26testes aprovados, com sobreposição; Volumetria6testes aprovados.
- Build final aprovado em cópia descartável, sem .env/banco; frontend local respondeHTTP200, títuloTrixus | App, sem fallback de erro.
- Directory Cliente/Fornecedor ativo/RUNNING, clientes e demais containers preservados; sem repetir migração.
- Backups em .task-backups preservados; retorno do Directory documentado em customer-classification-directory-20261116/REVIEW.md.

## Regras incorporadas à biblioteca e AGENTS.md

- Barra de listagem reutilizável: Ordenação, Grade, Excel e Card/Lista com8px explícitos de raio, inclusive selecionado.
- Cards de registros com12px internos e intervalos entre blocos12px; exceção do painel Chat10px e controles compactos internos preservados.
- Seletores pesquisáveis de Cliente; Tab direto no telefone; datas/horas mascaradas e rascunhos inválidos impedindo salvar.
- Validação agregada de obrigatórios aplicáveis, preservando autenticação e campos opcionais.
- Alertas adaptativos; regras responsivas; foco decorativo mobile suprimido também em contêineres compostos, sem ocultar erros.
- REGPAD exige varredura e aplicação aos consumidores compatíveis; evidência de código não substitui conferência visual.

---

**SANITIZAÇÃO - CONCLUÍDA**
*Abrange código/pacote, resíduos de teste e verificação de segredos, preservando os dados e sem deploy.*

Pacote local: .release-artifacts/sanitized-20261116/trixus-source-20261116.tar.gz.2018arquivos selecionados; assinaturas de chaves privadas/tokens verificadas sem achados. Ambiente, dados, dependências, backups e resultados gerados fora do pacote. A busca por assinaturas não certifica ausência de todo segredo possível. Essa sanitização não executou deploy. Publicação HML posterior autorizada e concluída conforme atividade160. Fonte final sanitizada e recibo em docs/operacao/publicacao-hml-20261116.md.
