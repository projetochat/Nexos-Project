# Recuperação de mensagens interativas preexistentes

Decisão do usuário de 27/11/2026: os próximos deploys autorizados de HML e produção devem incluir a correção retroativa de conversas em andamento **e encerradas**, além do tratamento automático de novos recebimentos. Não limitar a recuperação aos IDs usados na conferência visual. Esta instrução não autoriza publicação remota por si só.

## Procedimento do operador

1. Identificar explicitamente ambiente, banco, tenants e referências originais das mensagens. Preservar backup autenticado antes de cada escrita e a versão anterior do software até validar.
2. Publicar os tradutores e a interface compatíveis com templates hidratados, respostas rápidas e `cta_url`. Preservar as respostas nativas do provedor. Para nomes Business, incluir a extensão local revisada de certificado em `scripts/integrations/evolution/business-name.cjs`, o patch de compilação `scripts/integrations/evolution/patch-business-name.mjs` (revisão obrigatória se os anchors da versão divergirem) e o enriquecimento do Chat; não preencher nomes a partir das imagens enviadas pelo usuário.
3. Executar `scripts/maintenance/recover-interactive-messages.cjs` pelo operador do ambiente, com os adaptadores de banco/provedor/tradutor/armazenamento da versão publicada. Fornecer explicitamente `tenantIds`, `apply` e callback de backup cifrado autenticado que só retorna depois de verificar a recuperação da cópia. Credenciais permanecem em memória/tmpfs. Não executar seeds/reset nem transportar dados DEV.
4. A rotina percorre todas as mensagens recebidas das tenants selecionadas, sem filtrar status da conversa. Consulta a referência original do provedor, confere ID da mensagem e chat de origem e recupera somente apresentação interativa e mídia ausente. Não chama processamento de entrada, automações, envio, início/encerramento ou migração de conversa.
5. Comparação semântica torna a repetição idempotente; a escrita usa versão/tenant/identidade como condição. Conflitos posteriores ficam preservados. Não reconstruir URL, opção ou imagem por suposição se o original estiver indisponível.
6. Registrar inspecionadas, recuperadas, já corretas, não interativas, originais indisponíveis e conflitos. Conferir exemplos abertos e encerrados, links sem envio e botões nativos. Não declarar recuperação integral quando houver indisponíveis. Depois, cumprir a retenção pós-deploy vigente.

O adaptador DEV usado em 27/11 está em `.task-temp/interactive-recovery-general-20261127/full.py` e `full-current.cjs`; ele contém guards exclusivos DEV e **não deve ser reaproveitado mecanicamente em HML/produção**. O núcleo reutilizável acima não contém alvos, segredos nem IDs pessoais fixos. Testes: `backend/scripts/maintenance/interactive-recovery.spec.mjs`.

## Retorno

Usar a cópia cifrada por mensagem com comparação do estado atual para preservar alterações posteriores. Retornar somente os campos de apresentação escritos pela rotina; nunca restaurar banco inteiro sobre novas mensagens. Não remover arquivos de mídia ainda referenciados. Os históricos e identidades não são reescritos pela recuperação.

## Apresentação compartilhada nos próximos pacotes

Incluir também `InteractiveMessageFooter`, sua exportação pública e o renderizador `MessageBubble` atualizado. Chat em andamento e Histórico devem usar a mesma implementação, com horário antes das opções e ações no final, separadas por linhas. Conferir os dois contextos após cada publicação autorizada. A mudança visual por si só não exige escrever nas mensagens existentes; recuperação retroativa de dados e atualização da apresentação são verificações distintas.
