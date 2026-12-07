# The End III · indicações no Portal
Fluxo da edição 2026, separado da votação dos vencedores. O endereço no Portal é `/melhores-do-ano.html`, com atalho em Premiações.
- Login oficial do Portal, com retorno à página quando ainda não há sessão. Não há códigos, login paralelo, nem formulário de senha aqui.
- A rodada começa **fechada**. Somente Diretoria ativa pode abrir, fechar e consultar apuração nominal.
- Cada conta ativa tem uma cédula editável. Várias indicações por categoria e autoindicação valem. As 11 categorias e a pergunta final são obrigatórias nas novas cédulas. Revelação filtra pela data de entrada no Portal em 2026. Tales não é indicado nas categorias da premiação; a pergunta final tem opções próprias, Tales e T4, e não dá prêmio. em Momento do Ano e Melhor Meme o título é obrigatório. Contexto, créditos e anexo do meme são opcionais. Um nome indicado entra na lista; contagem não determina vencedores.
- Um anexo opcional por meme, até 20 MiB. O bucket é privado; o painel gera link temporário para visualizar/baixar. Nenhum dado da prévia Sites entra no Portal.
- O repositório não contém lista real de membros, credenciais de serviço ou anexos de indicações.

## Validação antes de liberar
1. Aplicar `supabase/migrations/20261207040207_the_end_nominations.sql` **primeiro em ambiente de teste**, usando duas contas fictícias ativas, uma inativa e uma de Diretoria. Não aplicar em produção só para testar.
2. Abrir `melhores-do-ano.html` sem login e conferir o retorno da autenticação. A rodada fechada é só leitura. Abrir com diretoria no ambiente de teste.
3. Em um telefone, marcar a própria conta e duas outras na mesma categoria, voltar, confirmar que não é possível avançar sem resposta, selecionar uma imagem e em outro teste um vídeo MOV, revisar, enviar, atualizar a página e editar. Verificar a resposta única no banco.
4. Confirmar que a outra conta não consegue obter nem a cédula nem o arquivo. Como Diretoria, acessar a lista, gerar link de 2 minutos, verificar o download e fechar a rodada. A conta inativa não participa. Não usar anexos reais nestes testes.
5. Depois de validar app e banco, a Diretoria decide quando abrir em produção e compartilha o endereço do Portal. Reconfirme o ambiente antes de qualquer migração.

Teste isolado da migração: `node scripts/test-the-end-nominations.mjs` com `@electric-sql/pglite` disponível. O teste usa um banco Postgres local em memória e arquivos fictícios representados por metadados, não uma rede ou contas reais.
