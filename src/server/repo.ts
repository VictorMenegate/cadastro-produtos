import { CAMPOS, DEFINICAO, normalizar, porCampo, type Campo, type Donos, type Lado, type Valores, type ValorCampo } from '../core/campos.ts'
import { montarCatalogo, type Catalogo, type Produto, type Tipo } from '../core/catalogo.ts'
import { explodir } from '../core/kit.ts'
import type { Motivo } from '../core/mescla.ts'
import { avaliar, type Avaliacao } from '../core/pendencias.ts'
import type { Db } from './db.ts'
import { ErroDeRegra } from './erros.ts'

export type Via = 'ficha' | 'planilha' | 'erp' | 'conflito' | 'criacao'
interface LinhaProduto extends Record<Campo, ValorCampo> { id: number; tipo: Tipo; sku: string; pai_id: number | null; cor: string; tamanho: string; arquivado: number; versao: number }

export interface Ajustes { padraoProduto: string; padraoVariacao: string; padraoKit: string; fator: number; erpFora: boolean }
export const AJUSTES_PADRAO: Ajustes = { padraoProduto: '{CAT:3}-{NOME:4}-{SEQ:3}', padraoVariacao: '{PAI}-{COR:3}-{TAM}', padraoKit: 'KIT-{NOME:4}-{SEQ:2}', fator: 6000, erpFora: false }
export function lerAjustes(db: Db): Ajustes {
  const salvos = Object.fromEntries(db.all<{ chave: string; valor: string }>('SELECT * FROM ajuste').map((a) => [a.chave, JSON.parse(a.valor) as unknown]))
  return { ...AJUSTES_PADRAO, ...salvos }
}
export function gravarAjustes(db: Db, a: Partial<Ajustes>) {
  for (const [chave, valor] of Object.entries(a)) if (valor !== undefined) db.run('INSERT INTO ajuste VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor', chave, JSON.stringify(valor))
}

export function lerDonos(db: Db): Donos {
  const m = new Map(db.all<{ campo: Campo; dono: Lado }>('SELECT * FROM dono_padrao').map((d) => [d.campo, d.dono]))
  return porCampo((c) => m.get(c) ?? 'aqui')
}

export function carregar(db: Db): Catalogo {
  return montarCatalogo({
    produtos: db.all<LinhaProduto>('SELECT * FROM produto ORDER BY id').map((l): Produto => ({
      id: l.id, tipo: l.tipo, sku: l.sku, paiId: l.pai_id, cor: l.cor, tamanho: l.tamanho, arquivado: l.arquivado === 1, versao: l.versao, valores: porCampo((c) => l[c]),
    })),
    itens: db.all('SELECT kit_id AS kitId, item_id AS itemId, qtd FROM kit_item ORDER BY kit_id, item_id'),
    donos: lerDonos(db),
    excecoes: db.all('SELECT produto_id AS produtoId, campo, dono FROM dono_excecao'),
  })
}

export function achar(cat: Catalogo, id: number): Produto {
  if (!cat.tem(id)) throw new ErroDeRegra('Produto não encontrado', 404)
  return cat.produto(id)
}

export function avaliarProduto(cat: Catalogo, id: number): Avaliacao {
  const p = cat.produto(id)
  const unidadesKit = [...explodir(id, cat.itens).values()].reduce((a, b) => a + b, 0)
  return avaliar({
    tipo: p.tipo, ficha: cat.ficha(id), unidadesKit,
    variacoes: cat.variacoes(id).filter((v) => !v.arquivado).length,
    itemArquivado: cat.itens(id).find((i) => cat.produto(i.itemId).arquivado)?.itemId ?? null,
  })
}

export function registrar(db: Db, produtoId: number, campo: string, de: unknown, para: unknown, via: Via, em: string) {
  db.run('INSERT INTO historico (produto_id, campo, de, para, via, em) VALUES (?, ?, ?, ?, ?, ?)', produtoId, campo, JSON.stringify(de), JSON.stringify(para), via, em)
}

/** Único caminho que escreve campo de produto. Não confere dono: quem chama sabe por que pode. Devolve se algo mudou. */
export function gravarCampos(db: Db, p: Produto, novos: Partial<Valores>, via: Via, em: string): boolean {
  const mudam = CAMPOS.filter((c) => novos[c] !== undefined && novos[c] !== p.valores[c])
  if (!mudam.length) return false
  if (novos.gtin) {
    const outro = db.get<{ sku: string }>('SELECT sku FROM produto WHERE gtin = ? AND id <> ?', novos.gtin, p.id)
    if (outro) throw new ErroDeRegra(`GTIN já é do ${outro.sku}`, 409)
  }
  if (novos.nome === null && p.tipo !== 'variacao') throw new ErroDeRegra('Nome não pode ficar vazio')
  // Os nomes de coluna vêm de CAMPOS, nunca da requisição.
  const r = db.run(`UPDATE produto SET ${mudam.map((c) => `${c} = ?`).join(', ')}, versao = versao + 1 WHERE id = ? AND versao = ?`, ...mudam.map((c) => novos[c]!), p.id, p.versao)
  if (!r.mudou) throw new ErroDeRegra('Outra pessoa mudou este produto. Recarregue a ficha.', 409)
  for (const c of mudam) registrar(db, p.id, c, p.valores[c], novos[c], via, em)
  return true
}

export function normalizarCampos(brutos: Partial<Record<Campo, unknown>>): Partial<Valores> {
  const saida: Partial<Valores> = {}
  for (const c of CAMPOS) {
    if (brutos[c] === undefined) continue
    const r = normalizar(c, brutos[c])
    if (!r.ok) throw new ErroDeRegra(r.erro)
    saida[c] = r.valor
  }
  return saida
}

/** Edição feita por uma pessoa: aqui o dono do campo manda. */
export function editar(db: Db, id: number, versao: number, brutos: Partial<Record<Campo, unknown>>, via: Via, em: string) {
  const cat = carregar(db)
  const p = achar(cat, id)
  if (p.versao !== versao) throw new ErroDeRegra('Outra pessoa mudou este produto. Recarregue a ficha.', 409)
  const novos = normalizarCampos(brutos)
  for (const c of Object.keys(novos) as Campo[]) {
    const f = cat.ficha(id)[c]
    if (f.editavel) continue
    const { rotulo } = DEFINICAO[c]
    throw new ErroDeRegra(f.dono === 'calculado' ? `${rotulo} é calculado pela composição` : f.dono === 'erp' ? `${rotulo} é do ERP` : `${rotulo} fica nas variações`, 409)
  }
  gravarCampos(db, p, novos, via, em)
}

export interface NovoProduto { tipo: Tipo; sku: string; paiId?: number | null; cor?: string; tamanho?: string; valores: Partial<Valores> }
export function criar(db: Db, n: NovoProduto, via: Via, em: string): number {
  const sku = n.sku.trim().toUpperCase()
  if (!/^[A-Z0-9][A-Z0-9._/-]{0,39}$/.test(sku)) throw new ErroDeRegra('SKU: letras, números e - _ . / (até 40)')
  if (db.get('SELECT 1 FROM produto WHERE sku = ?', sku)) throw new ErroDeRegra(`SKU ${sku} já existe`, 409)
  if (n.tipo !== 'variacao' && !n.valores.nome) throw new ErroDeRegra('Informe o nome')
  if (n.valores.gtin) {
    const outro = db.get<{ sku: string }>('SELECT sku FROM produto WHERE gtin = ?', n.valores.gtin)
    if (outro) throw new ErroDeRegra(`GTIN já é do ${outro.sku}`, 409)
  }
  const { id } = db.run(
    `INSERT INTO produto (tipo, sku, pai_id, cor, tamanho, ${CAMPOS.join(', ')}) VALUES (?, ?, ?, ?, ?, ${CAMPOS.map(() => '?').join(', ')})`,
    n.tipo, sku, n.paiId ?? null, n.cor ?? '', n.tamanho ?? '', ...CAMPOS.map((c) => n.valores[c] ?? null))
  registrar(db, id, 'sku', null, sku, via, em)
  return id
}

export interface ConflitoSalvo { produtoId: number; campo: Campo; motivo: Motivo; remoto: ValorCampo; em: string }
export const lerConflitos = (db: Db, produtoId?: number): ConflitoSalvo[] =>
  db.all<Omit<ConflitoSalvo, 'remoto'> & { remoto: string }>(`SELECT produto_id AS produtoId, campo, motivo, remoto, em FROM conflito ${produtoId === undefined ? '' : 'WHERE produto_id = ?'} ORDER BY produto_id, campo`, ...(produtoId === undefined ? [] : [produtoId]))
    .map((c) => ({ ...c, remoto: JSON.parse(c.remoto) as ValorCampo }))

export interface Vinculo { produtoId: number; erpId: number; base: Partial<Valores>; em: string }
export const lerVinculos = (db: Db): Map<number, Vinculo> =>
  new Map(db.all<{ produto_id: number; erp_id: number; base: string; em: string }>('SELECT * FROM vinculo').map((v) => [v.produto_id, { produtoId: v.produto_id, erpId: v.erp_id, base: JSON.parse(v.base) as Partial<Valores>, em: v.em }]))
export function gravarVinculo(db: Db, v: Vinculo) {
  db.run('INSERT INTO vinculo VALUES (?, ?, ?, ?) ON CONFLICT (produto_id) DO UPDATE SET erp_id = excluded.erp_id, base = excluded.base, em = excluded.em', v.produtoId, v.erpId, JSON.stringify(v.base), v.em)
}
