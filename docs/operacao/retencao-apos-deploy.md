# Retenção e limpeza após cada deploy

Decisão permanente autorizada pelo usuário em 23/11/2026. Integra o encerramento de cada deploy autorizado de HML ou produção; não é autorização para iniciar deploy nem uma tarefa agendada independente.

## Recursos preservados

- GLPI e suas dependências, sem alteração por esta política.
- Trixus produção e HML atuais: programas, imagens/camadas efetivamente necessárias, bancos, volumes, anexos, mensagens, configurações, certificados, credenciais, cofres e processadores.
- Somente o último conjunto **completo e recuperável** de backup de produção entre os conjuntos substituídos: banco, arquivos e configuração, com recibos, chave disponível e recursos de software necessários à recuperação. Cofre ativo não é backup descartável.
- Evidências, manifestos e instruções pequenas necessárias à auditoria e recuperação.

## Sequência obrigatória

1. Conferir o alvo e o resultado do deploy: prontidão, processadores aplicáveis e integridade do pacote, sem apresentar falhas anteriores como aprovadas.
2. Até concluir a validação da nova versão, preservar o retorno imediato. Falha ou bloqueio mantém a versão anterior e seus recursos; não limpar para forçar aprovação.
3. Antes de substituir o backup retido de produção, autenticar o novo conjunto completo e comprovar sua recuperação conforme o procedimento de publicação. Não confundir um arquivo mais novo ou backup parcial de banco com conjunto completo. Deploy HML não substitui o backup de produção; manter o último conjunto já validado.
   Conferir também os componentes persistentes auxiliares, como o banco do Evolution/WhatsApp. O conjunto principal do Trixus não comprova automaticamente a cobertura desses bancos. Preservar a última cópia correspondente até comprovar que o conjunto substituto também cobre esse componente; não remover um diretório inteiro por conter um backup principal antigo.
4. Identificar as imagens, contêineres aposentados, transportes, contextos de build, arquivos temporários, cache não utilizado e backups anteriores efetivamente substituídos. Reutilizar o mapa conhecido e verificar apenas mudanças/referências pertinentes, sem repetir levantamento integral desnecessário.
5. Encerrar dependências de versões antigas nos operadores antes de remover seus contêineres/imagens. Preservar os controles de alvo, isolamento, identidade, admissão, leases e impedimento de retorno destrutivo sobre novas gravações. Testar a alteração pertinente e verificar retomada.
6. Se um artefato antigo ainda for necessário para recuperar o último backup, preservá-lo até existir substituto recuperável; quando compatível com o procedimento aprovado, arquivar fora da VPS com cifragem/autenticação, cópia verificada e instruções antes da remoção. Não deixar vários retornos antigos indefinidamente sob o rótulo de dependência.
7. Remover os itens identificados como obsoletos por manifesto exato, depois de conferir montagens, referências, arquivos abertos, identidade e mudanças concorrentes. Usar os gerenciadores Docker para seus recursos. Nunca apagar snapshots/blobs manualmente ou executar prune genérico com volumes.
8. Volumes, bancos, arquivos de usuários e recursos de origem incerta não são lixo por estarem parados/desconectados. Exigir prova de descarte seguro; quando houver dados históricos exclusivos ou destino de transferência não autorizado, preservar e pedir a decisão indispensável, explicando o motivo. A política de imagens/artefatos não concede autorização para limpar dados ativos ou fazer reset.
9. Conferir o último backup, recursos preservados, prontidão e continuidade dos ambientes após a limpeza. Registrar ocupação antes/depois, bytes liberados, itens removidos/mantidos e pendências.

A política aplica-se à limpeza de versões substituídas dos dois ambientes, sem mudar o ambiente padrão de saneamento (HML quando não especificado) ou as exigências de autorização para publicação em produção. Não reter backups antigos de produção apenas por antiguidade documental; tampouco excluir o único conjunto válido para cumprir uma quantidade.

## Comunicação e recuperação

O relatório de cada deploy deve informar também a limpeza e o espaço recuperado. Itens cuja remoção ficou bloqueada devem ser declarados; não apresentar o procedimento como concluído integralmente nesses casos. Não prometer recuperação de um arquivo apagado sem cópia validada, nem restauração automática de banco sobre gravações posteriores.

Manter o comando/atalho de renovação da VPS quando solicitado saneamento, conforme regra existente: [HML](/home/trixus/dev/Trixus/docs/operacao/renovar-acesso-vps-hml.sh) e [produção](/home/trixus/dev/Trixus/docs/operacao/renovar-acesso-vps-producao.sh).

## Complemento aprovado em 23/11/2026

Não é necessário reter backups de dados do Trixus HML após a validação/limpeza autorizada. Preservar dados em uso, cofres e configurações; durante o deploy, manter o retorno necessário até validar a publicação. A dispensa não abrange o último backup de produção ou de seus componentes auxiliares. Ao concluir, limpar caches descartáveis de pacotes e compilação por seus gerenciadores, sem apagar filas, sessões, Redis ou forçar descarte de memória do sistema.
