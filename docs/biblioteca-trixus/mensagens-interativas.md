# Rodapé compartilhado de mensagens interativas

Decisão aprovada em 27/11/2026. A origem executável é `src/components/trixus-library/interactive-message-footer.tsx`, exportada pela entrada pública da Biblioteca Trixus. Não reproduzir o layout em cada tela ou modificar registros antigos para alterar apresentação.

## Regra

- Conteúdo e mídia da mensagem primeiro.
- Horário e indicação de entrega antes das ações.
- Ações clicáveis no final do balão, abaixo de uma linha separadora.
- Cada opção ocupa uma linha, com separação entre opções.
- Listas, respostas rápidas e links CTA, como Ler Termo, utilizam o mesmo rodapé.
- Usar `InteractiveMessageFooter` e `interactiveMessageActionClassName` para o layout e dimensões/estados comuns das ações. Preservar ícones e semântica próprios de link, opção e abertura de lista.

O renderizador de mensagens compartilhado pelo Chat e Histórico usa essa origem; mensagens antigas e novas recebem o mesmo layout na versão publicada, sem atualização de banco. Alterações futuras na biblioteca propagam aos consumidores após compilação/publicação normal da interface. Novos renderizadores devem consumir o componente, não copiar suas classes.

O componente trata apenas apresentação. Não inicia atendimento, não envia mensagens, não altera permissões, não reativa opções respondidas e não substitui botões nativos por texto. Os adaptadores existentes continuam responsáveis pela seleção, navegação segura dos links e confirmação do envio.

## Abrangência e publicação — confirmação de 27/11/2026

O usuário confirmou aplicar a todas as conversas em andamento e ao Histórico de Conversas. Ambos consomem `MessageBubble`, que usa o rodapé compartilhado; o Histórico importa esse renderizador de `src/modules/chat/conversation.tsx`. Não há cópia independente do layout de opções no Histórico.

Todo próximo deploy autorizado para HML ou produção que transporte estas alterações deve incluir o componente da biblioteca, a entrada pública e seus consumidores. Conferir após publicação uma conversa em andamento e uma encerrada, com horário antes das ações e separadores. O layout alcança os registros já existentes sem gravação retroativa; se a estrutura interativa original estiver ausente, executar separadamente a recuperação documentada em `docs/operacao/recuperacao-interativos.md`. Esta confirmação registra o conteúdo dos próximos pacotes e não executa publicação remota agora.
