# 71 — Restaurar por módulo

Botão no cabeçalho de Geral, Chat, Chamados, Telemetria e Assinaturas. Reutiliza o modal de confirmação, conferência prévia, revisões, revalidação de sessão/permissões e plano de uso único da restauração geral.

O escopo é aplicado antes das leituras: Chat não consulta nem restaura fuso/menu/padrões de cadastro ou configurações dos demais módulos. Geral conserva somente suas preferências. A confirmação lista as configurações cobertas pela regra existente; cadastros, integrações operacionais e credenciais ficam preservados. Não adiciona reset de dados.

20 testes da restauração passaram, incluindo escopo de cada módulo, ausência de leituras/escritas fora dele, módulo desativado e regressões do fluxo geral. TypeScript passou. Nenhuma restauração real foi acionada.

Retorno: `.task-backups/module-settings-restore-20261118/`, avaliando alterações posteriores. Novo lançador `src/components/module-settings-restore.tsx`.
