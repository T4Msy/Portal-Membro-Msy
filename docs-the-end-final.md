# Melhores do Ano III · votação final

A rota `melhores-do-ano-final.html` é separada de `melhores-do-ano.html`. Nenhum código da rodada de indicações é alterado. O fragmento `#demo` carrega somente dados fictícios, inclusive a conclusão, sem chamar a API do Portal. Sem esse fragmento, exige a conta do Portal e uma conta ativa.

## Validação

1. Testar localmente as três migrações de indicação e as duas migrações da etapa final com `node scripts/test-the-end-final.cjs` e PGlite instalado no ambiente de teste.
2. Verificar a prévia Vercel sem misturar com produção. Aplicar a migração primeiro no ambiente autorizado para revisão. Instalar a migração cria apenas um rascunho, sem abrir a votação ou alterar indicações.
3. Abrir a rota com uma conta ativa da Diretoria: deve mostrar os finalistas elegíveis obtidos das indicações, por ordem alfabética e sem informar a quantidade recebida. Em Meme e Momento, só capitalização e espaços são normalizados; nomes alternativos para uma mesma obra exigem revisão. O bônus Tales/T4 fica separado. A simulação da cédula da Diretoria permanece sem envio.
4. Conferir como membro que o rascunho não revela finalistas nem aceita cédula. A apuração não é disponível aos membros. O Portal não incorpora anexos privados das indicações na cédula final.
5. Só depois de aprovação e do fechamento separado das indicações, a operação autorizada chama `select public.the_end_final_launch();` no banco do Portal. Isso abre somente a lista já revisada e validada no banco, e aborta se faltar finalista ou houver mudança de elegibilidade. A operação de revisão recebe a lista validada pela organização; não preencha a lista com nomes de teste em produção. Nenhuma função de abertura é exposta ao navegador.
6. Na votação aberta, a conta ativa escolhe um finalista em cada categoria, revisa e confirma uma única cédula. As cédulas são armazenadas separadamente. Empates permanecem empates na contagem; o app não inventa desempate ou vencedor. A apuração (totais agregados por finalista) só aparece para quem tem nível `votes` em `the_end_access`.
7. Encerrar por operação autorizada, alterando o estado de `open` para `closed` no banco, sem alterar a lista ou apagar votos. Não reabrir nem alterar o snapshot após votação sem decisão da organização.

## Quem vê o quê (migração `20261217140000_the_end_vote_access.sql`)

- A tabela `the_end_access` define o acesso; ninguém a lê pelo app, só as funções do banco.
- Nível `votes` (Tales e Naíra): apuração da final, lista de quem já votou e as indicações nominais (`the_end_nom_admin`, anexos de meme de outras pessoas).
- Nível `turnout` (Hariany): só a lista de quem já votou (`the_end_final_turnout`), sem escolhas nem contagem.
- Sem nível, inclusive o resto da Diretoria: nenhuma dessas consultas. A Diretoria segue vendo a prévia dos finalistas enquanto a votação está em rascunho.
- Ninguém vê em quem cada pessoa votou: o app só expõe totais.
- Para trocar quem tem acesso, edite as linhas de `the_end_access` no SQL Editor.
