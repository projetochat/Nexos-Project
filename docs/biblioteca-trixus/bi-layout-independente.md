# BIs — padrão reutilizável de apresentação

Decisões aprovadas em 28/11/2026. Aplicar aos BIs novos e existentes pelos componentes compartilhados, sem criar variantes locais dos mesmos cálculos. Não alterar dados, filtros, permissões ou configurações persistidas para corrigir apresentação.

## Cards e conteúdo

- Cards da mesma linha têm a mesma altura externa. `DashboardGrid` usa alinhamento stretch; preservar larguras configuradas e adaptação responsiva.
- A independência é do conteúdo: colunas, barras, linhas, pizza, donut, gauge, tabela e indicadores organizam seu próprio gráfico, rótulos e legenda. Não copiar a reserva interna de outro tipo de BI.
- Margem interna de 12px até a borda. Não adicionar uma segunda reserva inferior vazia. O espaço liberado deve ampliar o conteúdo responsivo, mantendo a altura externa do card.
- Pizza/donut distribuem gráfico e legenda em áreas próprias; legenda junto à margem inferior. Gauge, tabelas e grades de indicadores aproveitam o painel disponível.
- Colunas calculam a altura do eixo pela projeção do texto efetivamente exibido. Barras horizontais usam 18px para o eixo numérico, removendo os 12px excedentes do padrão anterior.

## Rótulos

- Usar todo o espaço disponível antes de abreviar. Não impor limite fixo arbitrário nem reservar duas vezes a separação entre linhas.
- Preservar palavras completas quando couberem, como “Em Atendimento”. Se não couber, abreviar somente o final com reticências; não cortar o início.
- Em rótulos inclinados, os extremos das palavras chegam à mesma linha de referência paralela ao eixo, conforme a referência visual aprovada. Não desenhar a linha vermelha de exemplo na interface.
- Manter 2px após o marcador do eixo e centralizá-lo entre as palavras pelo ângulo real, inclusive nas inclinações negativas/positivas. Usar o mesmo renderer no dashboard e no preview.
- Medidas de glifos e bordas podem ser fracionárias; o padding de projeto é12px, sem reservas adicionais.

## Editor e preview

- Desktop: duas metades; controles à esquerda, preview à direita com a mesma altura do conjunto de campos. Preservar adaptação mobile.
- “Visível” acima do toggle; espaço restante destinado ao campo de título. Tipos de visualização em quatro opções por linha; campos de configuração em duas colunas.
- O SVG deve receber a altura disponível, não apenas a caixa branca. Barras devem renderizar como os demais gráficos. Indicadores em cards no preview usam duas colunas, sem alterar a largura configurada do dashboard.
- Inclinação dentro do preview, título e barra centralizados. Barra com metade da largura, marcações −90/−45/0/45/90°, valor visível e atração de 4° aos pontos durante arraste; teclado mantém ajuste de 1°.
- Faixa informativa ao final, com espaçamento compacto e simétrico antes do rodapé. Preservar salvar/cancelar, validação e filtros existentes.

## Origem executável

A entrada pública `src/components/trixus-library/index.ts` já exporta os componentes compartilhados abaixo, sem cópias:

| Origem | Responsabilidade |
| --- | --- |
| `src/components/trixus-library/dashboard-grid.tsx` | Grade e alturas externas iguais por linha |
| `src/components/dashboard-component-renderer.tsx` | Visualizações, preenchimento, eixos, palavras inclinadas e legendas |
| `src/lib/dashboard-chart-layout.ts` | Espaço disponível, agrupamento, abreviação e projeção dos rótulos |
| `src/components/dashboard-editor-modal.tsx` | Organização do editor e preview |
| `src/lib/dashboard-angle.ts` | Limites e atração aos graus principais |
| `src/components/dashboard-maximize-frame.tsx` | Maximização compartilhada |

Reutilizar `DashboardGrid` e `DashboardComponentRenderer` pela entrada pública. Nos auxiliares, importar a implementação acima; não duplicar fórmulas em telas. Uma mudança na origem deve refletir nos consumidores que usam esses componentes, inclusive BIs com configurações já persistidas; não requer regravar cadastros de BIs.

## Evidências e retorno

Conferências no navegador DEV e testes direcionados estão registrados em `docs/operacao/aat-demandas-dev-20261128.md`, com os backups por ciclo. Foram conferidos cards alinhados, conteúdo independente, legendas, textos completos, alinhamento das palavras e margens inferiores. Isso não representa certificação integral de todos os dados ou combinações possíveis. Publicação em HML/produção continua dependendo de autorização própria.

Histórico: a interpretação inicial de alturas externas independentes foi substituída pelo esclarecimento de cards com alturas iguais e conteúdo interno independente.

### Complemento aprovado — 28/11/2026

- Restaurar os componentes nativos repõe ordem, visibilidade, visualização, fonte/agrupamento e largura original em colunas; preserva os componentes personalizados.
- Toda visualização com configuração de inclinação inicia em 0°. Alterações explícitas salvas são preservadas. Preview e dashboard usam a mesma regra.
- Distribuição de conversas usa as abas Ativas, Stand By, Fila e Leads, nessa ordem. As cores são compartilhadas em `QUEUE_CHART_COLOR`: verde, vermelho, amarelo e roxo, correspondentes aos controles do Chat.
- Tráfego de mensagens ocupa a altura disponível do card com seu gráfico, mantendo o resumo abaixo e 12 px de preenchimento externo. Não reservar uma faixa vazia após os totais. A configuração de inclinação também se aplica ao widget especializado.
- A revisão 7 da configuração é aceita e persistida pelo backend. Revisões futuras desconhecidas continuam rejeitadas; não ignorar validação para resolver divergência entre interface e servidor.

### Rótulos de colunas no mobile — 29/11/2026

Os cards do tipo coluna usam 6 px entre o eixo horizontal e seus rótulos em telas abaixo de 768 px; desktop/tablet mantêm 2 px. O eixo reserva os 4 px adicionais para preservar o texto e o preenchimento externo do card. A regra executável é `dashboardColumnLabelGap` em `src/lib/dashboard-chart-layout.ts`, consumida pelo `DashboardComponentRenderer` tanto no dashboard quanto no preview. Não se aplica a barras, linhas, pizza, donut ou tabelas e não altera a inclinação salva.
