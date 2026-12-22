import type { Db } from './db.ts'

export { semear } from './semente.ts'

const CAMPO = `campo TEXT NOT NULL CHECK (campo IN ('nome','marca','categoria','descricao','gtin','ncm','preco','custo','peso','comprimento','largura','altura'))`

export function criarTabelas(db: Db) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS produto (
    id INTEGER PRIMARY KEY,
    tipo TEXT NOT NULL CHECK (tipo IN ('simples','pai','variacao','kit')),
    sku TEXT NOT NULL UNIQUE COLLATE NOCASE,
    pai_id INTEGER REFERENCES produto(id),
    cor TEXT NOT NULL DEFAULT '', tamanho TEXT NOT NULL DEFAULT '',
    nome TEXT, marca TEXT, categoria TEXT, descricao TEXT,
    gtin TEXT UNIQUE, ncm TEXT CHECK (ncm IS NULL OR length(ncm) = 8),
    preco INTEGER CHECK (preco >= 0), custo INTEGER CHECK (custo >= 0), peso INTEGER CHECK (peso > 0),
    comprimento INTEGER CHECK (comprimento > 0), largura INTEGER CHECK (largura > 0), altura INTEGER CHECK (altura > 0),
    arquivado INTEGER NOT NULL DEFAULT 0 CHECK (arquivado IN (0, 1)),
    versao INTEGER NOT NULL DEFAULT 1,
    CHECK ((tipo = 'variacao') = (pai_id IS NOT NULL)),
    CHECK (tipo <> 'variacao' OR cor <> '' OR tamanho <> ''),
    CHECK (tipo = 'variacao' OR nome IS NOT NULL)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS variacao_unica ON produto (pai_id, lower(cor), lower(tamanho)) WHERE pai_id IS NOT NULL;
  CREATE TABLE IF NOT EXISTS kit_item (
    kit_id INTEGER NOT NULL REFERENCES produto(id), item_id INTEGER NOT NULL REFERENCES produto(id),
    qtd INTEGER NOT NULL CHECK (qtd BETWEEN 1 AND 999),
    PRIMARY KEY (kit_id, item_id), CHECK (kit_id <> item_id)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS kit_item_uso ON kit_item (item_id);
  CREATE TABLE IF NOT EXISTS dono_padrao (${CAMPO} PRIMARY KEY, dono TEXT NOT NULL CHECK (dono IN ('aqui','erp')));
  CREATE TABLE IF NOT EXISTS dono_excecao (
    produto_id INTEGER NOT NULL REFERENCES produto(id), ${CAMPO}, dono TEXT NOT NULL CHECK (dono IN ('aqui','erp')),
    PRIMARY KEY (produto_id, campo)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS vinculo (
    produto_id INTEGER PRIMARY KEY REFERENCES produto(id), erp_id INTEGER NOT NULL UNIQUE,
    base TEXT NOT NULL, em TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS conflito (
    produto_id INTEGER NOT NULL REFERENCES produto(id), ${CAMPO},
    motivo TEXT NOT NULL CHECK (motivo IN ('dois_lados','fora_do_dono','sem_base')),
    remoto TEXT NOT NULL, em TEXT NOT NULL,
    PRIMARY KEY (produto_id, campo)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS historico (
    id INTEGER PRIMARY KEY, produto_id INTEGER NOT NULL REFERENCES produto(id), campo TEXT NOT NULL,
    de TEXT NOT NULL, para TEXT NOT NULL, via TEXT NOT NULL CHECK (via IN ('ficha','planilha','erp','conflito','criacao')), em TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS historico_produto ON historico (produto_id, id DESC);
  CREATE TABLE IF NOT EXISTS rodada (
    id INTEGER PRIMARY KEY, em TEXT NOT NULL, criados INTEGER NOT NULL, enviados INTEGER NOT NULL,
    recebidos INTEGER NOT NULL, conflitos INTEGER NOT NULL, falhas INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ajuste (chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS erp_item (
    id INTEGER PRIMARY KEY, sku TEXT NOT NULL UNIQUE COLLATE NOCASE, corpo TEXT NOT NULL, versao INTEGER NOT NULL DEFAULT 1
  );`)
}
