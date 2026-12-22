# Cadastro de Produtos

Cadastro de produtos, variações e kits em que cada campo tem um dono, e a sincronização com o ERP pergunta em vez de sobrescrever.

![Ficha de uma variação: a cor de cada campo mostra a origem, com dois conflitos abertos, a embalagem desenhada e as pendências ao lado](docs/inicio.png)

A loja, os produtos, as marcas, os códigos de barras e as pessoas são fictícios. O ERP é um simulador local, com tela própria para provocar divergências.

## O que faz

- **Ficha** com a origem de cada campo (daqui, do ERP, herdado do pai ou calculado), edição no lugar, código de barras desenhado a partir do GTIN e a embalagem nas proporções reais, com peso cúbico.
- **Variações**: matriz cor × tamanho que mostra o que existe, o que falta e quão completo está. A variação herda do pai o que não tem valor próprio.
- **Kits**, inclusive kit dentro de kit, com custo e peso derivados da composição.
- **Sincronização em três vias** campo a campo, com conflitos resolvidos um a um ou pelo dono, itens que só existem de um lado e valores recusados.
- **Pendências** por tipo e por quem resolve, com percentual de completude.
- **Planilha CSV** com prévia linha a linha do que muda, do que é ignorado e do que está errado. Também exporta.
- **SKU por padrão** configurável, **histórico** por campo e **busca** por nome, SKU ou GTIN.

![Sincronização: o que vai, o que vem e os conflitos com o valor de antes no meio](docs/sincronizacao.png)

## Como rodar

Precisa de Node 22.18 ou mais novo e pnpm.

```sh
pnpm install
pnpm build
pnpm start      # http://localhost:3000
```

Para desenvolver, `pnpm dev` abre a interface em http://localhost:5173 com a API na porta 3000. O banco é um arquivo SQLite (`app.db`), criado com dados de exemplo na primeira vez.

### Demo no navegador

`pnpm build:demo` gera `dist-demo/`, uma página estática em que a mesma API roda dentro da página, sobre SQLite em WebAssembly. Recarregar volta aos dados de exemplo. Precisa ser servida por HTTP.

## Decisões técnicas

**A base é guardada por campo.** Comparar só os dois lados diz que são diferentes, não quem mudou. O vínculo com o ERP guarda o último valor em que os dois concordaram, campo a campo. Se só o dono mudou, o valor anda sozinho. Se o outro lado mudou, ou os dois, vira conflito com o valor antigo à vista. Um conflito aberto não segura os outros campos do mesmo produto.

**Primeiro o ERP, depois aqui.** Não há transação entre dois sistemas. A rodada escreve no ERP com a versão lida e só então grava a base. Se cair no meio, a próxima encontra os lados iguais, reconhece a convergência e apenas anota. Um teste percorre combinações de base, valores e dono para conferir que aplicar a decisão e mesclar de novo não acha mais nada.

**Comparação só depois de normalizar.** O ERP simulado fala em reais, quilos e centímetros, em texto; aqui tudo é inteiro (centavos, gramas, milímetros). A conversão arredonda sempre do mesmo jeito e a base guarda o valor já convertido, para que uma casa decimal a mais não vire diferença eterna. GTIN de 12 dígitos e o mesmo número com zero à esquerda são um só. O que não passa na validação fica fora da mesclagem e aparece como recusado.

**Total parcial de kit não existe.** Se um componente não tem custo, o kit fica sem custo e a pendência leva ao componente. O ciclo é barrado ao salvar, e a mensagem mostra o caminho. Os kits são sincronizados depois das unidades, porque um custo recebido muda o deles.

**A prévia da planilha é assinada.** Aplicar refaz o plano e compara com o que a pessoa viu; se o catálogo mudou no intervalo, recusa. Célula vazia não apaga nada, e a exportação deixa vazio o que é herdado, para que reimportar não transforme herança em valor próprio.

O que ele não resolve:

- A integração só foi exercitada contra o simulador. Um ERP real traria limite de requisições, paginação e webhooks.
- A sincronização é manual: não há agendamento.
- Só duas dimensões de variação, cor e tamanho. SKU, cor e tamanho não mudam depois de criados.
- Kits não entram pela planilha, e o CSV só foi testado com arquivos sintéticos.
- O catálogo inteiro é lido a cada consulta. Simples e suficiente para um catálogo pequeno; não foi medido com dezenas de milhares de produtos.
- Não há login, então o histórico registra o quê, quando e por onde, mas não quem.

## Estrutura

```
src/core/     regras puras: mesclagem, herança, kits, GTIN, SKU, cubagem, pendências, CSV
src/server/   esquema, sincronização, ERP simulado e rotas (Hono + SQLite)
src/web/      telas em React
src/demo/     adaptador de banco para o navegador
tests/        regras e API
```

## Testes

`pnpm check` roda tipos, testes e build. `CHROMIUM=/caminho/do/chromium pnpm captura` refaz as imagens de `docs/` e falha se houver erro no console ou rolagem lateral.

## Licença

MIT
