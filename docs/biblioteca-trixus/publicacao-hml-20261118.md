# Publicação HML —18/11/2026: preparação, ainda não publicada

Usuário solicitou HML e renovou a chave administrativa até20261119023245Z. Consulta SSH somente leitura confirmou marcador HML,133 migrações completas/checksums iguais aos locais,32 lanes ativas,14 containers protegidos e Apache/MariaDB ativos, nenhum container em execução unhealthy. Espaço livre6337802240 bytes no instante da consulta.

Preparação local em .task-temp/hml-publication-20261118-prep: snapshot sem .env, gerado Prisma atual/engine musl verificados,24 compilações backend aprovadas e sete domínios UI+host/servidor construídos como candidata0.0.163. Plano exato133→139 por nome/checksum, seis novas migrações. Nada transportado, migrado, reiniciado ou publicado na HML nesta etapa.

Bloqueio real: pré-condição da migração20261117160000_tenant_canonical_attendant_name encontrou2 identidades platformRole USER com nome não vazio e nenhuma membership. A migração recusa remover users.name sem destino para esses nomes. Não criar membership, apagar identidades, remover a trava ou alterar checksum de histórico automaticamente. Necessária decisão explícita para reconciliar esses nomes, proposta: arquivo cifrado recuperável dos valores legados e posterior retirada apenas do campo antigo das duas identidades identificadas, sem mudar contas, credenciais ou conceder acessos. Proposta ainda NÃO executada.

SMTP:0 contas e0 divergências username/fromAddress na consulta atual. Revalidar antes de qualquer mutação. Prova conjunta descartável ainda pendente; deve cobrir transformações esperadas de nome/SMTP, schemas privados Waiting/Bot, perfis técnicos atuais, grants/constraints, restauração autenticada e flags Bot nos consumidores. Não reutilizar operador/plano133 de17/11 cegamente. Divergência declarativa do default SQL preservePreferredSignature=true não é alcançada por nenhum INSERT atual: DTO/participant exigem boolean explícito e UI/GET padrãofalse. Não reescrever migração aplicada.

Retorno remoto anterior permanece em /opt/trixus-hml/release-20261117, sem alteração. Produção/GLPI e DEV ativo preservados. Build local não comprova publicação. Logs /tmp/trixus-hml18-build.log e /tmp/trixus-hml18-ui.log; plano e pré-condições somente contagens no estágio novo.

### Decisão comercial posterior
Usuário autorizou fluxo comercial para vincular somente tenants existentes e depois dispensou qualquer operação quando a tenant não existir. A HML só possui a raiz; nenhum cadastro comercial real foi alterado. O ensaio de criação foi interrompido e a candidata desabilitada, sem recibo de aplicação e sem containers descartáveis remanescentes. As duas identidades órfãs permanecem intactas; a proteção da migração canônica continua bloqueando a publicação. Não há autorização para arquivar seus nomes. A atualização HML ainda não foi publicada.

### Solicitação de remoção de tenants clientes HML
Usuário solicitou retirar tenants clientes HML e publicar. Inventário novo confirmou registro de raiz apontando para a única tenantTrixus existente; zero clientes para remover. Nenhuma exclusão executada por ausência de alvos. Persistem duas identidades de usuário sem membership que bloqueiam a migração de nome canônico. Remover tenants não resolve esses registros e não autoriza implicitamente apagar usuários/nomes; necessária autorização específica de reconciliação. Produção/GLPI preservados.


### Exclusão de contas órfãs autorizada —18/11

Prova concluída em cópia isolada: duas contas elegíveis; rollback, repetição idempotente e restauração real aprovados. Raiz, demais identidades e assinaturas preservadas. Cópia cifrada permanece na HML; nenhum envio externo. A aplicação está em execução e ainda exige leitura do comprovante final.

Regra futura preparada em código: exclusão transacional somente dos logins exclusivos da tenant removida, preservando vínculos remanescentes internos/Portal e administradores da plataforma.45 testes focados passaram. Migração e publicação dessa regra ainda pendentes; não apresentada como ativa.


### Aplicação confirmada — contas órfãs

A operação `hml_orphan_removal_20261118` removeu exatamente as duas identidades autorizadas. Comprovante remoto: `/opt/trixus-hml/orphan-removal-20261118/apply-result.json`. Cópia cifrada autenticada anterior: `before-apply.encrypted.json`, mesmo diretório; restauração real comprovada na cópia isolada antes da aplicação. Raiz, outras identidades e assinaturas preservadas; nenhum envio externo. Não houve alteração de produção/GLPI.

Regra futura:45 testes unitários focados passaram; prova PostgreSQL descartável passou para proteção da raiz, ausência de EXECUTE público, ausência de DELETE direto de users, rollback integral, exclusão exclusiva, preservação de membership compartilhada/Portal/admin e atribuição de auditoria. O recurso descartável foi removido; nenhum banco corrente foi usado nesses testes. Revisão independente não encontrou novo bloqueador; concorrência real e publicação da migração ainda pendentes.


### Retomada da publicação

24 builds e24 imagens candidatas verificadas sem banco; helper musl e apresentação local também passaram. Candidata UI0.0.163, bundle `a37c795813bbb23b125d0ea5ece43c9ae17c437c8b2375a923c3a39ec6f07964`,461 rotas. Plano atualizado133→140 migrações, com hashes individuais.

Operador18 usa projeção explícita dos nomes por membership e SMTP/email, inclui schemas privados existentes e verifica as15 tabelas novas vazias. A prova registra hashes de seus próprios verificadores e perfis, comparados aos arquivos da publicação. Bot é habilitado somente em Chat, ingresso e saída, dentro do plano de runtime assinado.14 verificações offline e11 verificações de troca/32 lanes passaram. A projeção foi exercitada com SQL real descartável, incluindo nomes legados, fallback para e-mail, nomes próprios da empresa, SMTP e detecção de mutação privada.

Transferência de imagens por fluxo autenticado de hash, sem armazenar novo arquivo3GB na VPS. Ensaio remoto de migrações/perfis/restore em andamento; nenhum serviço corrente trocado nesta etapa. Não reaproveitar comprovantes da publicação17.


### Prova remota e transporte aprovados

Ensaio remoto confirmou133→140 migrações,24 perfis de serviço e restauração real do dump cifrado autenticado. Schemas privados, projeções canônicas e dados originais conferidos; recursos descartáveis removidos. Os cinco hashes dos verificadores/perfis usados na prova coincidem com os arquivos vinculados à publicação.

26 imagens carregadas e verificadas por identidade; SHA256 do fluxo de transporte confirmado, sem guardar o arquivo3GB na VPS. Operador18 preparado remotamente,16 arquivos, sem troca de runtime nessa preparação. Próxima etapa: aplicação coordenada exclusivamente HML.


### Proteção de capacidade antes da aplicação

Primeira tentativa parou em `HOST_DISK_PRESSURE`, antes de criar estado de runtime ou alterar serviços/banco. Mantida a exigência de4GiB livres. Foram removidas somente duas cópias regeneráveis de `operator-image.tar.gz` dos estágios17/18,732.967.690bytes, após conferir SHA256 das cópias locais e existência das imagens correspondentes no destino. Dumps cifrados, referências de retorno, dados e demais artefatos foram preservados. Registro/lock da tentativa parada foram preservados com nomes próprios; proteção de recursos passou sem alteração. Publicação repetida sob o mesmo pacote verificado.


### Conferência com atividade após publicação

A HML recebeu operações de aplicação após ficar pública: novo cliente, assinatura e geração financeira, além de preferência de sidebar e arquivamento cadastral. Comparar o hash global atual com a fotografia pré-publicação como se ninguém pudesse usar o sistema gerou divergência esperada. Nenhum dado publicado foi restaurado ou sobrescrito.

Comparação independente com o backup autenticado, restaurado em PostgreSQL descartável em memória e sem rede:3 usuários originais e4 clientes originais continuam presentes; credenciais e demais campos dos usuários preservados, somente keep_sidebar_collapsed/updatedAt alterados; em um cliente apenas archivedAt/updatedAt mudaram e existe um novo cliente. O clone foi removido. Nonces/estado do coletor de métricas têm escritores técnicos existentes demonstrados em backend/src/login-metrics/index.ts.

O verificador final mantém estritos os controles de runtime, perfis, isolamento, migrações e endpoints. Registra as movimentações pós-publicação sem exigir imutabilidade do banco público; preservação das migrações foi exigida antes da readmissão, conforme código vinculado e fases confirmadas. Autoridade DELETE de users já existente no perfil Identity foi conferida contra o catálogo17, sem revogá-la ou ampliá-la; Control usa apenas a função restrita nova.


Após provisionamento de tenant pela aplicação pública, foram materializadas três permissões canônicas já presentes nas constantes aprovadas da versão18: chat.configure, tickets.configure e telemetry.settings.configure, com descrição igual ao ID, conforme seedInitialTenantRoles (update vazio; somente cria ausentes). Nenhuma permissão anterior foi removida ou teve descrição alterada. O verificador final distingue essa materialização do catálogo de um grant adicional executado por ele; não altera permissões e rejeita qualquer outra adição ou mudança anterior.


### Conclusão efetiva —18/11/2026,23h15BRT

HML0.0.163 publicada. Conferência final somente leitura aprovada:24 serviços prontos,32 lanes vivas e140 migrações com hashes exatos;48 papéis técnicos conferidos, função de limpeza exclusiva apenas no Control, DELETE global de users preservado somente no Identity conforme contrato anterior, flags e grants privados de Bot/Clientes em Espera ativos. Scanner saudável, migrador retirado. Login e saúde públicos HTTP200, sessão anônima HTTP401 e CORS HTTP204. Produção/GLPI preservados. Espaço livre4,23GiB; capacidade não certificada.

Regra de exclusão de logins exclusivos instalada na HML. Não foi criada/excluída uma tenant real para testar essa regra: testes unitários e SQL descartável documentados; as duas contas órfãs foram removidas anteriormente com restauração ensaiada. Preservar contas com qualquer outro vínculo interno/Portal e administradores da plataforma. Produção permanece apenas com autorização/procedimento armazenados, sem consulta ou execução. DEV ativo não foi alterado por esta publicação HML.

O ambiente recebeu uso após a publicação, inclusive nova tenant e seus cadastros/financeiro. Essas gravações foram preservadas; a orientação anterior de limpeza não foi interpretada como exclusão contínua de dados criados depois. Nenhum reset ou envio externo de teste pelo agente. Revisão funcional autenticada pelo usuário e validação física mobile/Safari não foram certificadas; retorno completo de software não foi apresentado como ensaiado.

Comprovantes locais: .task-temp/hml-publication-20261118-prep/integrity-result.json, profiles-proof-result.json e publication-journal.json. Remotos: /opt/trixus-hml/release-20261118/result.json, integrity-result.json, live-data-comparison.json e database-before.encrypted.json. Após published:true, retorno automático que sobrescreva novas gravações permanece bloqueado; preservar dados e selecionar correção compatível.
