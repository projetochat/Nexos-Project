# Grupos no Chat somente após mensagem — 30/11/2026

## Decisão e objetivo

O usuário solicitou que atualizar/carregar a tela não coloque grupos sem mensagens no Chat. O cadastro sincronizado do grupo não representa uma nova conversa em atividade.

## Causa e consumidores

GroupsSyncService mantém os grupos e participantes em registros Conversation, usados também por Gerenciar Grupos. A consulta automática do Chat aceitava esses registros mesmo sem mensagens e os contava nas abas. Remover esses cadastros quebraria a administração dos grupos.

## Correção

Um predicado compartilhado limita a descoberta automática de grupos a registros com mensagem INBOUND ou OUTBOUND cujo tipo não seja SYSTEM. É aplicado à lista, fixadas, contadores, seleção em lote e Kanban. Prévia, data de atualização, unreadCount e log de sistema não substituem uma mensagem real.

Conversas diretas sem mensagens, cadastro de grupos, participantes e sincronização de metadados são preservados. O acesso manual por ID autorizado continua disponível, inclusive para enviar a primeira mensagem; essa exceção é interna ao servidor e não é uma opção aceita da consulta pública. Todos os caminhos preservam tenant, vínculo, visibilidade e permissões. Nenhum registro foi apagado ou reclassificado.

## Verificação e recuperação

12 testes focados, TypeScript e lint aprovados. Testes cobrem os consumidores do predicado e a exceção manual com isolamento; não representam mensagem real enviada ao WhatsApp. Sem teste externo, seed, reset ou migração. Backup dos arquivos anteriores, escopo e hashes em `.task-backups/group-chat-visibility-20261130`. HELP editorial atualizado em Gerenciar Grupos. A ativação DEV e os respectivos hashes são registrados separadamente no diretório do backend dessa alteração. Nenhuma publicação HML/produção autorizada por esta implementação local.

## Ativação DEV conferida

Ativado em 30/11/2026 às 21:16 UTC. Imagem `sha256:fd36a430a71b5a82a9f36436008304eb8453a464729618b78dc88dbc40d2fdbb`, manifesto `6434aaf9ce22af7bf80203e51ac2d6400a4d9182dc09f7aa1d58b04098381eff`. 721 checksums verificados, somente seis arquivos JS/maps dessa correção substituídos/adicionados; quatro arquivos do wizard anterior e demais arquivos do runtime preservados exatamente. Saúde pronta com 23 serviços; rota de conversas sem token mantém HTTP 401. Demais 30 contêineres preservados. Contêiner/imagem anterior e recuperação cifrada retidos. Não foi executada sincronização nem enviada mensagem externa para essa validação.
