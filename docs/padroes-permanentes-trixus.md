# Padrões permanentes Trixus

Consolidação autorizada pelo usuário em 14/11/2026. Aplicável às telas existentes e futuras. Preserva o histórico do `AGENTS.md`; uma correção explícita posterior substitui o ponto conflitante, sem revogar outras decisões. Este documento registra requisitos, não certifica que todas as telas já tenham sido revisadas. A fila e o relatório acumulado registram implementação e verificação.

## Trabalho e entrega

- Executar a fila na ordem, sem abandonar a atividade atual pela última mensagem. Acrescentar novas demandas ao final; correções esclarecem o requisito correspondente. Continuar autonomamente quando não houver impedimento real.
- A cada nova demanda, apresentar somente em andamento + pendências. A cada cinco novas demandas, ou ao solicitar “me atualize”/atualização de status, apresentar o acumulado completo: concluídas, em andamento e pendentes. Ao final da execução/sessão e ao fechar trabalhos, apresentar obrigatoriamente o acumulado completo, mesmo antes de cinco demandas. Manter o registro integral atualizado. `/iniciar trabalhos` e `/fechar trabalhos` delimitam o ciclo.
- Sanitização fica sempre por último, mesmo após novas demandas. Escopo padrão: código/pacote, resíduos de teste e verificação de segredos; preservar dados. Não inferir publicação remota. Exigir autorização prévia em todas as sessões. Exceção: instrução explícita para executar diretamente após concluir a lista autoriza essa execução final. Neste ciclo o usuário pediu aguardar; não sanitizar.
- Preservar backup, retorno, permissões, isolamento e dados. Testes que alteram estado usam recursos descartáveis. Alterações de backend exigem validação e reinicialização/ativação local dos serviços afetados antes de serem apresentadas como disponíveis.
- “Armazene permanentemente esta regra” significa registrar **e aplicar às telas atuais e futuras**. Registro documental não equivale a aplicação concluída.

## Telas e navegação

- Títulos principais seguem Dashboards: `text-xl font-semibold tracking-tight sm:text-2xl`. Não aplicar esse tamanho a cards, seções ou modais internos.
- Telas operacionais usam a largura disponível e os recuos compartilhados de `PAGE_WIDTH_CLASS`: 12/16/24/32/40/48px por breakpoint. Preservar modais, composição de autenticação e os painéis próprios do Chat.
- Adaptar a celular, tablet e notebooks menores sem transbordamento de página; tabelas/painéis podem ter rolagem própria. Não sacrificar acessibilidade ou cortar conteúdo para forçar dimensões.
- Rotas de telas/contextos usam caminhos legíveis por agrupador, sem `/admin` e sem repetir o nome do módulo. Evitar `?` e `=` para escolher contextos; parâmetros técnicos de busca, filtros e APIs continuam permitidos.
- Ao abrir pela sidebar, ocultar o retorno ao agrupador. Ao abrir por Cadastros/Configurações, apresentar o respectivo retorno, mesmo se a tela também estiver na sidebar. Guardar a origem na entrada de histórico e preservá-la entre abas do contexto. Isso não concede acesso.
- Configuração de Menu é compartilhada por tenant, protegida por perfil, com árvore, preview, ordenação e restauração. Não é preferência individual. Remover da sidebar não elimina o cadastro dos atalhos autorizados.

## Listagem de Cadastros

“Layout da Listagem de Cadastros”, “configuração de listagem” e equivalentes significam o conjunto: cabeçalho, filtros, tabela, cards, estados, ações, alternância, exportação, rodapé e paginação.

- Usar Clientes como referência de cabeçalho/rodapé, tipografia, dimensões, bordas, campos, hover, foco e estados desabilitados.
- Cards soltos em grade de três colunas no desktop, reduzindo conforme a largura. Paginação separada abaixo dos cards; no modo lista, rodapé integrado ao contorno da tabela.
- Contagem e seletor de quantidade permanecem na mesma linha; fonte conforme Clientes e fundo do seletor igual ao rodapé. Cabeçalho Ações centralizado na área dos botões.
- “Ações padrão” / “Botões de ações”: Visualizar, Duplicar, Editar e Excluir, nessa ordem. Usar ações reais, autorização individual e confirmação apropriada, sem operações fictícias.
- Botões de registro: 36×36px, mesmo fundo normal `surface-1`; hover Visualizar azul claro, Duplicar azul, Editar atenção e Excluir vermelho. A regra azul clara é de Visualizar registro, não do menu de foto nem de Lista/Cards.
- Lista/Cards mantém o estado ativo e hover próprios dos controles de apresentação.
- Toda listagem com Lista/Cards oferece Exportar Excel por ícone antes de Cards, tooltip/nome acessível exatamente “Exportar Excel”. Exportar somente a página exibida, filtrada, ordenada e autorizada; não buscar registros extras nem incluir segredos/ações. Desabilitar sem registros, durante carregamento ou falha.

## Botões e formulários

- Botões textuais contextuais são pequenos: 32px e fonte 12px. Inclui Novo, Cancelar, Excluir, Salvar e seus sufixos, Atualizar, Config. Dashboard/Menu e Importar/Exportar. Controles de ícone, paginação e abas mantêm padrões próprios.
- Novo/Nova/Criar/Registrar fica por último no conjunto de ações do cabeçalho, na ordem real de teclado. Não resolver somente por CSS.
- Novo e duplicação usam **Salvar**; edição usa **Salvar alterações**. Usar `registrationSaveLabel` com o modo real, não inferir edição pela presença de dados copiados.
- Duplicar abre formulário novo preenchido com dados permitidos e nome “ - Cópia”. Nunca grava ao clicar. Cancelar não persiste. Não copiar identidade, credenciais, histórico ou valores únicos que precisem ser redefinidos.
- Novos cadastros não mostram rodapé vazio de criação/alteração; consulta e edição conservam a informação existente.
- Campos de lista pesquisáveis aparecem como um único controle com opções dentro, sem busca e lista empilhadas como dois campos.
- Manter comportamento de fotos/avatares do cadastro de atendentes: mostrar, tirar/carregar e remover conforme disponibilidade, sem confundir com o hover verde das ações de registro.
- Confirmações de exclusão identificam o registro entre aspas e em negrito.

## Busca e limpar filtros — decisão final confirmada

“Limpar filtro padrão” e “Limpar filtro” abrangem os dois controles:

1. X dentro da busca: visível com texto, limpa somente a busca e tem nome acessível.
2. Botão do painel: aparência, ícone, tamanho e hover do Dashboard Chat.

**Tela somente com busca:** nunca mostrar o botão do painel. **Tela com outros filtros:** mostrar o botão do painel quando qualquer filtro estiver aplicado, inclusive somente texto na busca. Sem filtros aplicados, ocultar. O X continua disponível com texto. Esta decisão substitui a interpretação intermediária que excluía a busca da condição do painel.

Placeholder aprovado para a busca principal do Chat: **Buscar conversas...**. A versão singular anterior foi corrigida pelo usuário; a aplicação é acompanhada na fila.

## Indicadores e dashboards

- Referências: Dashboard Chat, Dashboard Chamados e resumo Chamados, com as correções posteriores aprovadas. Não confundir KPI com card de cadastro ou painel de formulário.
- Todo indicador possui ícone lateral semântico; componente compartilhado oferece fallback.
- Margens internas 16px; título→valor 12px; legenda 4px após valor. Preservar fontes, cores e dados da variante. Permitir crescimento para conteúdo/acessibilidade; não cortar para forçar altura fixa.
- Dashboard exige módulo habilitado e grant correspondente; a raiz mantém sua política própria. Grupos de permissão Dashboard ficam no início da subaba do módulo.
- Config. Dashboard permanece label do botão; título do modal identifica a aba. Manter Atualizar antes dele e o padrão de componentes com inclusão, arrastar, ações e restauração, conforme suporte real.
- A raiz `/` abre o primeiro dashboard autorizado na ordem visual, sem mostrar dados de abas não autorizadas.

## Configurações, dados compartilhados e segurança

- Configurações centralizadas por módulo, com botões e abas do contexto. Não mostrar seção de módulo ausente. Preservar configurações gerais independentes e grants específicos.
- Dicionários de Elementos/Tabelas restritos à raiz e ao perfil autorizado. Demonstrações não alteram dados reais.
- Clientes compartilham cadastro/API/identidade entre contextos; não criar tabelas paralelas. Filiais, Departamentos e Contatos são abas somente do Cliente no contexto Chamados; nas demais rotas, suprimir Geral quando for a única aba.
- Campos adicionais identificam tabela CONTATOS/CLIENTES, têm filtro/coluna Tabela e namespaces `contato.campo` / `cliente.campo`. Nunca misturar valores ou grants entre os contextos.
- Filtros de listas de Contatos no Chat incluem nativos e adicionais autorizados; adicionais identificados por “adicional”; escolhidos acima e disponíveis abaixo. Aplicar à consulta do servidor, contagens e seleção em massa, preservando tenant, visibilidade e grants.
- Numeração permite ano de duas/quatro casas e avanço explícito para continuidade do legado, com aviso irreversível e rejeição de colisão/retrocesso. A sequência continua além da quantidade mínima de dígitos.
- Somente o administrador original da tenant atribui o perfil Administrador. Não confundir concessão desse perfil com autorização para concedê-lo novamente.
- Decisões D-009 e seguintes de autorização, sessão, módulos, Central/raiz e isolamento do `AGENTS.md` continuam obrigatórias. Regras visuais nunca ampliam acesso nem autorizam publicação, reset ou exposição de credenciais.

## Regras provisórias

Ocultação de Humano/Agente de IA continua provisória até nova orientação; não remover os recursos/dados por essa razão. A autorização prévia para sanitização tornou-se regra permanente por decisão posterior de14/11/2026.

## Complemento — subtítulos de contagem

Subtítulos de tela que apresentam quantidade de registros usam **1 registro.** no singular e **0 registros.**, **2 registros.** etc. no plural, sempre com ponto final, em todas as telas atuais e futuras. Preservar total/filtros; não alterar descrições sem contagem, indicadores ou rodapés por esta regra. Aplicação acompanhada na fila.

## Complemento — painéis BI

Painéis BI/gráficos existentes e futuros seguem os recuos internos e espaçamentos de título/conteúdo do Dashboard Chat. Corrigir especialmente os títulos encostados nas bordas em Telemetria. Reutilizar a referência medida, preservando séries, dados, filtros e autorizações; esta regra não é a de espaçamento de KPI.

## Complemento — intervalos de datas nos filtros

Todo painel de filtros com Data inicial e Data final inclui Período antes delas, com a lista e preenchimento automático usados em Dashboard Chat. Aplicar aos existentes e futuros, preservando fuso e limites inclusivos/exclusivos da API. A regra não transforma campos de datas de formulários em filtros.

## Complemento — Atualizar

Botões Atualizar de telas atuais e futuras seguem o comportamento de /dashboard-chat: hover/animação, carregamento, bloqueio de cliques repetidos e feedback de falha, preservando dados, filtros e autorização do próprio contexto. Não converter a ação em gravação, envio externo ou recarga global arbitrária.

Atualização manual rápida: quando terminar em menos de1segundo, manter o feedback visual até1segundo desde o clique, sem refazer requisições. Com duração de1segundo ou mais, manter a duração real. Preservar tratamento de falha; não aplicar espera ao polling automático.

Todos os botões Atualizar usam **ícone + texto**: Atualizar / Atualizando..., incluindo os atualmente somente ícone. Essa decisão substitui a variante somente ícone para Atualizar.

O grupo de datas fica **depois dos demais campos de filtro**, na ordem **Período → Data inicial → Data final**, em telas atuais e futuras.

Atualizar também recarrega visualmente o **conteúdo da tela**, com loading/skeleton pertinente e dados novos como Dashboard Chat; não se limita à animação do botão. Preservar filtros, contexto e edições, sem converter em reload global arbitrário.

Exceção: o **Atualizar do Chat** conserva somente ícone, com tooltip/nome acessível, mas participa de todo comportamento de atualização e feedback. Demais telas usam ícone+texto. Preservar conversa ativa e rascunhos.

Duração final confirmada da regra113: **1segundo**, substituindo1,5segundo e2segundos quando a atualização termina antes de1segundo.

## Complemento — volumetria de logins

Volumetria por Cliente conta cada login concluído de **todos os usuários da tenant** no período/ambiente:6usuários×3logins=18. Não restringir ao administrador, não usar contagem de usuários distintos, não contar refresh como login novo nem duplicar eventos reprocessados. Preservar tenant e não fabricar histórico ausente.


## Consolidação permanente ao encerrar cada sessão

Melhorias de interface solicitadas (telas, botões, dimensões, recuos, fontes e elementos relacionados) são, por padrão, evoluções do padrão do sistema. Registrar no AGENTS.md e neste catálogo o alcance aplicável às telas atuais e futuras. Ao final de cada sessão, revisar e consolidar as regras compatíveis com uso permanente; preservar exceções explicitamente temporárias/específicas, histórico e evidências. Registro não significa implementação concluída. Esta metodologia foi explicitamente aprovada em14/11/2026.


## Refinamentos de filtros aprovados em14/11/2026

- Busca e chips Todos/Privado/Grupos/Não lidas do Chat são fixos, fora das opções configuráveis. Cliente desmarcado por padrão/restauração, preservando escolhas já persistidas até ação explícita.
- Campos adicionais identificados na configuração, mas sem (adicional) nos filtros aplicados. Chat: grade única com dois seletores por linha, inclusive mobile, rótulos primeira maiúscula/demais minúsculas. Histórico: adicionais no padrão dos filtros nativos.
- Fundo normal de Limpar filtros igual a Nova conversa do padrão de ações; demais estados e condições preservados.
- Implementação desses refinamentos continua pendente conforme fila115/116; registro não certifica entrega.

No relatório final anterior à sanitização, apresentar abaixo do acumulado uma seção com as regras incorporadas ao padrão no AGENTS.md. Essa seção é exclusiva desse encerramento, sem repetição nas atualizações intermediárias. A apresentação não autoriza sanitizar.

Ao concluir cada sessão, oferecer proativamente a sanitização por uma pergunta, mesmo sem pedido prévio do usuário, após relatório final e seção de regras. Aguardar autorização; preservar dados/escopo de código e pacote. Não repetir a pergunta durante a fila. Autorização explícita já concedida para executar direto ao final continua válida.

Duração vigente de Atualizar (correção14/11/2026): mínimo **0,5segundo/500ms** desde o clique; operações mais demoradas mantêm duração real. Substitui1segundo/1,5segundo/2segundos e demais registros conflitantes, sem repetir chamadas nem atrasar polling.

Implementação de referência para Atualizar: `src/components/refresh-button.tsx` e `src/hooks/use-manual-refresh.ts`; usar o componente/controller nas telas novas. Preservar a operação real, aguardar consultas reais e manter o conteúdo/drafts conforme referência; feedback500ms, sem aplicar atraso ao polling.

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

Complemento15/11/2026: mobile ímpar com Busca e Período expande somente Busca; tablet sempre4 colunas com cada campo ocupando1, revogando spans de2 no tablet. Última linha pode ficar incompleta.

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

## Decisão — hover de Visualizar, 23/11/2026

O usuário substituiu o hover verde de Visualizar registro por azul claro (#38bdf8), no padrão compartilhado. Preservar os estados desabilitados e os controles de foto/senha. Esta decisão substitui a cor anterior somente para a ação Visualizar.


## Regra permanente — atalho de acesso após saneamento HML, 24/11/2026

Por determinação explícita do usuário, ao concluir qualquer saneamento de código/pacote para envio à homologação, incluir obrigatoriamente na mesma resposta final o atalho clicável para o código de liberação/renovação de acesso à VPS na Hostinger: `docs/operacao/renovar-acesso-vps-hml.sh`. Não esperar nova cobrança do usuário. O atalho deve apontar ao arquivo real disponível, usando o caminho absoluto sandbox no ambiente atual. Antes de apresentar, conferir a existência e o conteúdo atual do script; não inventar ou substituir host, fingerprint ou chave. Orientar abrir o arquivo, copiar o bloco completo e executar como root no terminal da Hostinger. Informar o prazo de renovação realmente definido pelo script (atualmente duas horas). O fornecimento do atalho não executa o código, não publica e não autoriza deploy ou operações remotas. A regra vale nas continuações dos chats de desenvolvimento que recuperarem os registros do projeto.
