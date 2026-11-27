# 69 — Visualizar no Chat

Apresentação de leitura reutiliza ReadonlySection e ReadonlyRecordModal em Atendentes, Perfis, Departamentos, Etiquetas, Instâncias, Mensagens Rápidas e Grupos sem gestão de participantes. Contatos já era a referência. Preservados metadados, seções, anexos e ação autorizada Abrir conversa de Grupos. Senhas e controles de edição não são montados em Visualizar.

Verificação: 29 testes focados em cinco arquivos, incluindo regressões de criar/editar, passaram; TypeScript sem erros. Sem gravação de cadastros, envio externo, migração ou atualização de serviços. Não representa conferência visual de todos os registros reais.

Retorno: arquivos anteriores em `.task-backups/chat-readonly-20261118/`; reavaliar alterações posteriores antes de repor. Componentes novos readonly-record-modal e readonly-attachment estão exportados na biblioteca. Testes antigos atualizados para coluna Modo férias e Agente de IA já aprovados anteriormente.
