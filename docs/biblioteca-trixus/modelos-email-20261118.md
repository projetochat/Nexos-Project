# 66 — Modelos de e-mail

Implementação reutilizável, sem registro REGPAD por decisão do usuário em18/11/2026.

## Alteração

`backend/src/email/branded-email.ts` compõe fundo azul-claro, logo, faixa azul, painel branco, categoria, título, conteúdo e rodapé conforme o teste SMTP aprovado. Conteúdo variável escapado; links de ação somente HTTP(S). Texto alternativo, assunto, destinatários, tokens, idempotência e gatilhos preservados.

Consumidores inventariados e adaptados:
- Ativação do administrador da tenant.
- Convite de acesso ao Portal do Cliente.
- Instância desconectada.
- Teste SMTP (mantém CID existente).
- Avisos de e-mail de Agendamentos (mesmo texto, agora com alternativa HTML e CID).

Não foi encontrado um modelo/disparo de desativação de conta no código atual. Não foi criado um envio novo por causa desta alteração visual.

## Verificações

68 testes focados:32 de modelos/convites/transporte SMTP e36 de Tasks. Logs: `/tmp/email-models-final-tests.log`, `/tmp/email-models-task-worker-tests.log`. Uma primeira execução na raiz também encontrou cópias históricas de testes; foi descartada como prova desta entrega. A execução focada usa a configuração do backend e somente os arquivos correntes.

Compilação dos seis pacotes sem conexão ao banco: Chat, Control, Tickets, Tickets-processor, Tasks e Tasks-processor. Evidências em `.task-temp/email-models-20261118/validation-proof.json`. Nenhum e-mail externo de teste foi enviado.

## Ativação e retorno

Autorização explícita recebida para atualização sequencial dos seis serviços exclusivamente DEV. Sem migração, saneamento, HML, produção ou GLPI. Operador e imagens em `.task-temp/email-models-20261118`; cada serviço mantém manifesto, software anterior e plano cifrado próprio em `.task-backups/email-models-20261118/runtime`.

A confirmação final de ativação requer `result.json` ativo dos seis serviços; um pacote compilado não prova ativação. O retorno usa o operador no modo `rollback`, após rever estado atual e alterações posteriores — não aplicar cegamente manifestos antigos depois de outras trocas. Backups de fontes em `.task-backups/email-models-20261118`.

## Resultado da ativação

Os seis operadores terminaram com `WIZARD_RUNTIME_READY` e recibo individual `ready=true`, `phase=active`, sem migrações. Conferência final somente leitura em `.task-temp/email-models-20261118/final-proof.json`: imagem candidata e manifesto de artefato de cada serviço, mais comparação dos demais containers com o início da operação. O envio real não foi exercitado; testes de transporte usaram simulação/SMTP sintético.
