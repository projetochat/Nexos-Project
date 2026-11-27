# Sessão de ajustes financeiros - 17/11/2026

Implementação local, sem publicação HML e sem alteração de dados.

1. GERAL - Rodapé do novo/editar financeiro: apresentar Criado/Editado com timestamps persistidos somente ao editar; novo/duplicação não herdam datas da origem.
2. GERAL - Visualização, Status e histórico: datas de criação/edição e nomes dos responsáveis resolvidos dos eventos registrados; identidades ausentes são Não informado. Contempla lançamento próprio e Invoice, sem consultar o domínio distinto commercial_invoices, alterar permissões ou inventar autores.
3. GERAL - Visualização: prefixo Nro. Doc: em negrito, fonte maior, antes do documento.
4. MOBILE - Valor líquido e Valor Baixa dividem a mesma linha no formulário; desktop conserva seis colunas.
5. GERAL - Bordas externas e divisórias entre R$ e valor usam border-border como Multa; fundos semânticos preservados.
6. GERAL - Rótulos: Valor Original (R$) *, Desconto (-), Juros (+), Multa (+), Valor Líquido (=), Valor Baixa (R$). Somente sinais em negrito com menos vermelho, mais verde, igual preto, conforme pedido literal. Cálculo financeiro não alterado.

7. GERAL - Restaurar contador de mensagens não lidas no título `(N) Trixus | App` somente com Chat e permissão de leitura, preservando escopo de identidade/tenant e título-base nas demais condições. Decisão posterior registrada em AGENTS.md.

8. MOBILE - Nº Doc ocupa 35% do espaço útil da linha compartilhada com ID da assinatura (65%), descontado o intervalo de12px. Tablet/desktop preservam30/70.

9. GERAL - No formulário de edição financeira, usar Natureza / Categoria, preservando o asterisco obrigatório e a funcionalidade do seletor.

10. GERAL - Teste visual solicitado: sinais de Desconto (-), Juros (+) e Multa (+) passam a herdar a cor e o peso normais do label, sem negrito. Valor Líquido (=) permanece. Substitui somente a apresentação desses três sinais na atividade6.

11. GERAL - Remover também o negrito do sinal (=) de Valor Líquido, preservando sua cor preta.

## Verificações

- Frontend: dois arquivos direcionados, 12 testes aprovados; execução anterior incluindo testes arquivados identificou falhas de imports em cópias históricas; repetição excluindo arquivos históricos passou.
- Backend: quatro suítes direcionadas, 62 testes aprovados com mocks, incluindo auditoria e isolamento do lançamento.
- TypeScript frontend sem emissão: aprovado.
- Compilação control: aprovada, 138 fontes e 448 arquivos no manifesto; sem conexão ao banco.
- Prisma Client estava defasado: cópia anterior preservada e geração executada sem migração ou conexão ao banco.

## Limites

As alterações estão no código e artefato local. Não foi realizada substituição dos containers DEV/HML nesta atividade; nomes de auditoria dependem da ativação do backend atualizado. Não afirmar prova visual em Safari/celular físico nem gravação real de formulário.

## Recuperação

Backups em .task-backups/financial-audit-footer-20261117, incluindo serviços backend, arquivos frontend e cliente Prisma anterior. Repor somente arquivos desta alteração, preservando outras mudanças. Nenhuma migração ou reversão de banco necessária.

### Complementos mobile - atividades 12 a 14
- Indicadores financeiros: título reduzido de 11px para 10px; valor de 14px para 11px. Ícone reduzido em 30% (18px para 12,6px), somente mobile.
- Atualizar: primitivo Button apresenta apenas ícone em mobile nas telas fora dos dashboards; mantém nome acessível e comportamento de atualização. Dashboards e wizard preservados.
- Backup: `.task-backups/mobile-financial-refresh-20261117/`.

## Conferência DEV concluída - 17/11/2026

Control ativado pela operação `.task-temp/financial-audit-activation-20261117`, resultado em `.task-backups/financial-audit-activation-20261117/runtime/control/result.json`. Imagem anterior retida; demais containers e apresentação preservados conforme recibo. Sem migração ou alteração de grants de negócio. Nenhum lançamento salvo ou excluído na conferência.

Navegador autenticado confirmou rodapé Criado/Editado e detalhe com Criado por/Editado por Administrador Trixus, datas sem segundos.

16. Contatos: seção Dados Corporativo com toggle, campos Empresa, Departamento, Filial e Perfil. Novo contato inicia recolhido; vínculos existentes abrem a seção. Recolher preserva valores. Removidas duas legendas de cadastro de filial/departamento. Conferência na interface confirmou campos ocultos e revelados ao habilitar. Nenhum contato criado. Backup `.task-backups/contacts-corporate-20261117`. TypeScript aprovado.

17. Contatos: formulário nativo e adicional em coluna única, Etiquetas antes de Dados Corporativo. Modal desktop/tablet máximo576px, metade dos1152px anteriores; mobile mantém largura disponível. Conferido por DOM:576px e campos em posições verticais distintas.
18. Contatos: toggle Ativo abaixo da foto, antes do Nome. Backup incremental em `.task-backups/contact-single-column-20261117`.

## Fechamento da fila 4–30 — 17/11/2026
- Conferência no navegador DEV autenticado: valores Líquido/Baixa na mesma linha; documento com proporção 35/65 descontando o gap; auxiliares Empresa/Departamento/Perfil com largura 432px e coluna única; card de Contatos com alinhamento flex central; Busca/Etiquetas 60/40.
- Corrigida prioridade CSS que anulava fonte/ícones dos indicadores e texto oculto de Atualizar no mobile. Regra final posterior: valores 13,75px, ícone/círculo 15,75px no mobile (aumento de 25% sobre a redução anterior), títulos 10px. Desktop preservado.
- Sidebar: expansão local somente com ponteiro mouse, sem persistir preferência; saída recolhe novamente. Teste isolado cobre mouse, saída e preservação da preferência.
- Card financeiro: uma linha de quatro campos Dt. Emissão, Dt. Vencimento, Vlr Original e Vlr. Líquido; desconto e juro/multa removidos apenas do card. Prefixo Nro. Doc: antes do documento.
- Verificação: três arquivos de testes direcionados, 31 testes aprovados. A primeira chamada ampla atingiu backups por correspondência de caminho e foi interrompida; repetida com exclusão explícita de backups/artefatos. Sem testes mutáveis na base corrente.
- Backup/retorno das correções desta continuação: `.task-backups/queue-verification-20261117/`. Sem sanitização ou deploy nesta continuação.
- Limite: conferência responsiva em navegador integrado, não substitui Safari em aparelho físico. Sidebar validada por teste de componente; automação disponível não oferece movimento de hover para comprovação visual de mouse real.
