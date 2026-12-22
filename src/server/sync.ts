import type { Campo, Valores, ValorCampo } from '../core/campos.ts'
import { porCampo } from '../core/campos.ts'
import { vendavel, type Catalogo } from '../core/catalogo.ts'
import { deErp, paraErp } from '../core/erp.ts'
import { mesclar, type Decisao } from '../core/mescla.ts'
import type { Db } from './db.ts'
import { ErroErp, type Erp, type RegistroErp } from './erp-simulado.ts'
import { ErroDeRegra } from './erros.ts'
import { achar, carregar, criar, gravarCampos, gravarVinculo, lerConflitos, lerVinculos, type Vinculo } from './repo.ts'

export interface ItemPlano {
  id: number; sku: string; nome: string; versao: number; kit: boolean
  situacao: 'novo' | 'vinculado' | 'sumiu'
  remoto: RegistroErp | null
  decisoes: Decisao[]
  recusados: { campo: Campo; bruto: string; erro: string }[]
}
export interface Plano { itens: ItemPlano[]; soNoErp: { id: number; sku: string; nome: string }[] }

export function planejar(cat: Catalogo, vinculos: Map<number, Vinculo>, registros: RegistroErp[]): Plano {
  const porId = new Map(registros.map((r) => [r.id, r]))
  const porSku = new Map(registros.map((r) => [r.sku.toUpperCase(), r]))
  const conhecidos = new Set([...vinculos.values()].map((v) => v.erpId))
  const itens = cat.lista.filter((p) => vendavel(p) && !p.arquivado).map((p): ItemPlano => {
    const vinculo = vinculos.get(p.id)
    const valores = cat.valores(p.id)
    const comum = { id: p.id, sku: p.sku, nome: String(valores.nome ?? ''), versao: p.versao, kit: p.tipo === 'kit' }
    const remoto = (vinculo ? porId.get(vinculo.erpId) : porSku.get(p.sku)) ?? null
    if (!remoto) return { ...comum, situacao: vinculo ? 'sumiu' : 'novo', remoto, decisoes: [], recusados: [] }
    const { valores: la, recusados } = deErp(remoto.corpo)
    const ficha = cat.ficha(p.id)
    return { ...comum, situacao: 'vinculado', remoto, recusados, decisoes: mesclar({ base: vinculo?.base ?? {}, local: valores, remoto: la, dono: porCampo((c) => ficha[c].dono) }) }
  })
  const locais = new Set(cat.lista.map((p) => p.sku))
  return { itens, soNoErp: registros.filter((r) => !conhecidos.has(r.id) && !locais.has(r.sku.toUpperCase())).map((r) => ({ id: r.id, sku: r.sku, nome: r.corpo.descricao_item ?? '' })) }
}

export function guardarConflitos(db: Db, i: ItemPlano, em: string) {
  const antes = new Map(lerConflitos(db, i.id).map((c) => [c.campo, c]))
  db.run('DELETE FROM conflito WHERE produto_id = ?', i.id)
  for (const d of i.decisoes) {
    if (d.acao !== 'conflito') continue
    const velho = antes.get(d.campo)
    db.run('INSERT INTO conflito (produto_id, campo, motivo, remoto, em) VALUES (?, ?, ?, ?, ?)', i.id, d.campo, d.motivo, JSON.stringify(d.remoto), velho && velho.remoto === d.remoto ? velho.em : em)
  }
}

const valoresDe = (ds: Decisao[], acao: Decisao['acao'], lado: 'local' | 'remoto') =>
  Object.fromEntries(ds.filter((d) => d.acao === acao).map((d) => [d.campo, d[lado]])) as Partial<Valores>

async function listar(erp: Erp) {
  try { return await erp.listar() } catch (e) {
    if (e instanceof ErroErp) throw new ErroDeRegra(`${e.message}. Nada mudou.`, 409)
    throw e
  }
}

/** Relê os dois lados e calcula o que falta, sem gravar. */
export const verPlano = async (db: Db, erp: Erp) => { const r = await listar(erp); return planejar(carregar(db), lerVinculos(db), r) }

/**
 * Escreve primeiro no ERP e só depois aqui. Se cair no meio, a próxima rodada encontra os dois lados
 * iguais, reconhece a convergência e apenas anota a base: repetir é sempre seguro.
 */
export async function sincronizar(db: Db, erp: Erp, agora: () => Date) {
  const total = { criados: 0, enviados: 0, recebidos: 0, conflitos: 0, falhas: 0 }
  const erros: { id: number; sku: string; erro: string }[] = []
  async function aplicar(i: ItemPlano) {
    try {
      if (i.situacao === 'sumiu') { total.falhas++; erros.push({ id: i.id, sku: i.sku, erro: 'Sumiu do ERP' }); return }
      if (i.situacao === 'novo') {
        const cat = carregar(db)
        const valores = cat.valores(i.id)
        const r = await erp.criar(i.sku, paraErp(valores))
        gravarVinculo(db, { produtoId: i.id, erpId: r.id, base: valores, em: agora().toISOString() })
        total.criados++
        return
      }
      const enviar = valoresDe(i.decisoes, 'enviar', 'local')
      const receber = valoresDe(i.decisoes, 'receber', 'remoto')
      if (Object.keys(enviar).length) await erp.gravar(i.remoto!.id, i.remoto!.versao, paraErp(enviar))
      const em = agora().toISOString()
      db.tx(() => {
        // A versão é a de antes da ida ao ERP: edição feita nesse meio-tempo derruba o recebimento, não é sobrescrita.
        const p = { ...achar(carregar(db), i.id), versao: i.versao }
        const vinculo = lerVinculos(db).get(i.id)
        const acertados = { ...valoresDe(i.decisoes, 'convergiu', 'local'), ...enviar, ...receber }
        gravarCampos(db, p, receber, 'erp', em)
        if (!vinculo || Object.keys(acertados).length) gravarVinculo(db, { produtoId: i.id, erpId: i.remoto!.id, base: { ...vinculo?.base, ...acertados }, em })
        guardarConflitos(db, i, em)
      })
      total.enviados += Object.keys(enviar).length
      total.recebidos += Object.keys(receber).length
      total.conflitos += i.decisoes.filter((d) => d.acao === 'conflito').length
    } catch (e) {
      if (!(e instanceof ErroErp) && !(e instanceof ErroDeRegra)) throw e
      total.falhas++
      erros.push({ id: i.id, sku: i.sku, erro: e.message })
    }
    for (const r of i.recusados) erros.push({ id: i.id, sku: i.sku, erro: r.erro })
  }

  const unidades = (await verPlano(db, erp)).itens.filter((i) => !i.kit)
  for (const i of unidades) await aplicar(i)
  // Custo e peso recebidos acima mudam os kits: o plano deles só vale depois.
  try {
    const registros = await erp.listar()
    for (const i of planejar(carregar(db), lerVinculos(db), registros).itens) if (i.kit) await aplicar(i)
  } catch (e) {
    if (!(e instanceof ErroErp)) throw e
    total.falhas++
    erros.push({ id: 0, sku: 'Kits', erro: e.message })
  }
  db.run('INSERT INTO rodada (em, criados, enviados, recebidos, conflitos, falhas) VALUES (?, ?, ?, ?, ?, ?)', agora().toISOString(), total.criados, total.enviados, total.recebidos, total.conflitos, total.falhas)
  return { ...total, erros }
}

export interface Resolucao { produtoId: number; campo: Campo; escolha: 'aqui' | 'erp'; local: ValorCampo; remoto: ValorCampo }

/** `local` e `remoto` são os valores que a pessoa viu ao decidir. Se algum mudou, a decisão não vale mais. */
export async function resolver(db: Db, erp: Erp, r: Resolucao, agora: () => Date) {
  const i = (await verPlano(db, erp)).itens.find((x) => x.id === r.produtoId)
  const em = agora().toISOString()
  if (!i) throw new ErroDeRegra('Produto não encontrado', 404)
  const d = i.decisoes.find((x) => x.campo === r.campo)
  if (!d || d.acao !== 'conflito' || d.local !== r.local || d.remoto !== r.remoto) {
    db.tx(() => guardarConflitos(db, i, em))
    throw new ErroDeRegra('Os valores mudaram. Confira de novo.', 409)
  }
  if (r.escolha === 'aqui') {
    try { await erp.gravar(i.remoto!.id, i.remoto!.versao, paraErp({ [r.campo]: d.local })) } catch (e) {
      if (e instanceof ErroErp) throw new ErroDeRegra(e.message, 409)
      throw e
    }
  }
  db.tx(() => {
    if (r.escolha === 'erp') {
      gravarCampos(db, { ...achar(carregar(db), i.id), versao: i.versao }, { [r.campo]: d.remoto }, 'conflito', em)
      // Vazio em variação volta a herdar: o valor do pai continuaria diferente do ERP.
      if (carregar(db).ficha(i.id)[r.campo].valor !== d.remoto) throw new ErroDeRegra('O valor vem do produto pai. Limpe lá primeiro.', 409)
    }
    const vinculo = lerVinculos(db).get(i.id)
    gravarVinculo(db, { produtoId: i.id, erpId: i.remoto!.id, base: { ...vinculo?.base, [r.campo]: r.escolha === 'aqui' ? d.local : d.remoto }, em })
    db.run('DELETE FROM conflito WHERE produto_id = ? AND campo = ?', i.id, r.campo)
  })
}

/** Cria aqui um produto simples a partir do que só existe no ERP. */
export async function trazer(db: Db, erp: Erp, erpId: number, agora: () => Date): Promise<number> {
  const registros = await listar(erp)
  const plano = planejar(carregar(db), lerVinculos(db), registros)
  const r = registros.find((x) => x.id === erpId)
  if (!r || !plano.soNoErp.some((s) => s.id === erpId)) throw new ErroDeRegra('Item não está mais só no ERP', 409)
  const { valores } = deErp(r.corpo)
  const em = agora().toISOString()
  return db.tx(() => {
    const id = criar(db, { tipo: 'simples', sku: r.sku, valores }, 'erp', em)
    gravarVinculo(db, { produtoId: id, erpId, base: valores, em })
    return id
  })
}
