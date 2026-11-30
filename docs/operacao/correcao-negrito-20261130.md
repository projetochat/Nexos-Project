# Correção de formatação — 30/11/2026

Objetivo: reconhecer *1* e negrito dentro de itálico nas mensagens, preservando links e formatos existentes. Consumidores: texto do Chat e histórico via MessageBubble. Alteração permitida: formatador compartilhado e testes, workflow da branch exclusiva e esta documentação; nenhum backend, banco ou experimento DEV. Artefatos: Chat e dependências compartilhadas necessárias; demais módulos devem manter seus hashes.

HELP: orientar que *texto* produz negrito, inclusive *1*, também dentro de itálico. O catálogo HELP em construção no DEV recebe essa orientação; não promover o restante da construção pausada com este hotfix.

Validação local: 16 testes focados passaram. Exemplo original conferido em HML sem enviar/repetir mensagens. Recuperação: apresentação anterior retida até validação, sem retroceder dados.
