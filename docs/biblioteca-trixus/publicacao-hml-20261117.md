# Publicação HML - 17/11/2026

Objetivo: publicar as correções sanitizadas no ambiente de homologação existente, preservando seus dados e mantendo produção/GLPI fora da alteração. Financeiro não foi transformado em módulo comercial.

## Concluído

1. Conferência do acesso SSH, identidade da VPS e marcador exclusivo da HML.
2. Construção dos 24 serviços modulares e verificação offline das imagens, incluindo carregamento do engine Prisma sem conexão com banco.
3. Construção dos sete domínios da interface, versão técnica 0.0.162, com 444 rotas e 23 destinos HTTP. A versão visual não foi alterada.
4. Prova descartável das três migrações, dos 24 perfis de banco e da restauração autenticada. Campos e relações originais preservados; recursos descartáveis removidos.
5. Correção exclusiva da sondagem de saúde do scanner: mesma imagem/configuração/proteções, consulta IPv4 exigindo PONG. Scanner anterior retido; demais serviços preservados. Não representa ensaio integral de antivírus.
6. Publicação coordenada: 24 serviços prontos, 32 lanes ativas e 133 migrações aplicadas. Backup cifrado autenticado e imagens anteriores preservados. Sem reset/bootstrap, deploy de produção ou mensagens externas de teste.

## Conferência final

O primeiro comparador estrito detectou alterações após a retomada em `login_metric_nonces` e `login_metric_source_states`. O resultado original foi preservado. A revisão de esquema e código identificou apenas estado técnico de proteção contra repetição e contato dos processadores; não são os registros de login ou dados cadastrais. A conferência complementar exige os mesmos hashes em todas as demais tabelas originais e valida o escopo exato dessas duas tabelas.

Estado da conferência complementar: aprovada. Todas as demais tabelas originais mantiveram seus hashes. As diferenças das duas tabelas técnicas foram registradas explicitamente; não foi comprovada igualdade individual de seus valores anteriores.

Também conferidos: respostas públicas da interface e prontidão HTTP 200, autenticação sem sessão 401, CORS 204, 48 papéis de execução, 16 concessões críticas, encerramento do executor de migração, guarda concluída, numeração sequencial válida e scanner saudável. Permaneceram 6,17 GiB de disco e 3,04 GiB de memória disponíveis no instante da consulta; isso não certifica capacidade.

## Evidências

Diretório local: `.task-temp/hml-publication-20261117-prep`.

- `remote-baseline.json`, `migration-delta.json`, `runtime-baseline.json`.
- `build-results.json`, `candidate-backends.json`, `operator-image.json`, `presentation-proof.json`.
- `profiles-proof-result.json`, `proof-client-reconciliation.json`.
- `publication-journal.json`, `post-business-diagnostics.json`, `integrity-reconciled-result.json`.
- `operator/REVIEW.md` e os 12 testes offline do operador.

A prova remota concluiu e removeu os recursos descartáveis; somente o canal SSH local ficou aguardando e foi encerrado após conferir executor ausente, recibo aprovado e limpeza completa. O recibo foi recolhido por nova consulta somente leitura. Não houve repetição da migração.

## Limitações e recuperação

Não foram realizados testes autenticados que gravem dados de negócio nem validação em aparelho físico/Safari. A prontidão técnica não equivale à aprovação integral de todos os fluxos ou certificação de capacidade da VPS.

Retorno preservado em `/opt/trixus-hml/release-20261117`: backup cifrado autenticado, referências das imagens e estado anterior. Após novas gravações públicas, não executar restauração automática de snapshot nem voltar escritores antigos incompatíveis com a numeração sequencial. Usar correção compatível ou recuperação explícita que preserve novas gravações.

A cópia remota do arquivo de transporte foi removida apenas após conferir seu hash e as 26 imagens carregadas, recuperando espaço. A cópia local verificada e todas as imagens necessárias foram mantidas.

O deploy concluído inicia nova sessão/numeração de demandas conforme regra permanente. Relatórios anteriores permanecem históricos e pendências reais não são declaradas concluídas pelo deploy.
