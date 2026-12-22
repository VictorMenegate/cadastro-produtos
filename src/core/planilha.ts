import { DEFINICAO, normalizar, type Campo, type Resultado, type Valores, type ValorCampo } from './campos.ts'
import type { Ficha, Tipo } from './catalogo.ts'
import { lerCsv } from './csv.ts'
import { decimalBr } from './decimal.ts'
import { chaveVariacao } from './matriz.ts'
import { chave } from './texto.ts'

type Papel = Campo | 'sku' | 'sku_pai' | 'cor' | 'tamanho' | 'tipo'
interface Coluna { papel: Papel; casas?: number }
const TITULOS: Record<string, Coluna> = {
  sku: { papel: 'sku' }, codigo: { papel: 'sku' }, sku_pai: { papel: 'sku_pai' }, pai: { papel: 'sku_pai' }, cor: { papel: 'cor' }, tamanho: { papel: 'tamanho' }, tipo: { papel: 'tipo' },
  nome: { papel: 'nome' }, produto: { papel: 'nome' }, marca: { papel: 'marca' }, categoria: { papel: 'categoria' }, descricao: { papel: 'descricao' },
  gtin: { papel: 'gtin' }, ean: { papel: 'gtin' }, codigo_de_barras: { papel: 'gtin' }, ncm: { papel: 'ncm' },
  preco: { papel: 'preco', casas: 2 }, custo: { papel: 'custo', casas: 2 },
  peso_g: { papel: 'peso', casas: 0 }, peso_kg: { papel: 'peso', casas: 3 },
  comprimento_cm: { papel: 'comprimento', casas: 1 }, largura_cm: { papel: 'largura', casas: 1 }, altura_cm: { papel: 'altura', casas: 1 },
}

export interface Mudanca { campo: Campo; de: ValorCampo; para: ValorCampo }
export interface LinhaPlano {
  linha: number; sku: string; nome: string; acao: 'criar' | 'alterar' | 'igual' | 'erro'
  id: number | null; versao: number | null; mudancas: Mudanca[]; avisos: string[]; erros: string[]
  novo: { tipo: Exclude<Tipo, 'kit'>; paiSku: string | null; cor: string; tamanho: string } | null
}
export interface PlanoPlanilha { erro: string | null; ignoradas: string[]; linhas: LinhaPlano[] }
export interface Existente { id: number; tipo: Tipo; versao: number; ficha: Ficha }
export interface ContextoPlanilha {
  porSku: (sku: string) => Existente | undefined
  gtins: ReadonlyMap<string, string>
  /** chave cor|tamanho das variações que o pai já tem */
  variacoesDo: (skuPai: string) => string[]
  donos: Record<Campo, 'aqui' | 'erp'>
}
export const MAX_LINHAS = 2000

/** Só calcula. Célula vazia não apaga nada: planilha parcial é o caso comum. */
export function planejarPlanilha(texto: string, ctx: ContextoPlanilha): PlanoPlanilha {
  const { registros, erro } = lerCsv(texto)
  const falha = (e: string): PlanoPlanilha => ({ erro: e, ignoradas: [], linhas: [] })
  if (erro) return falha(erro)
  const [titulo, ...corpo] = registros
  if (!titulo || !corpo.length) return falha('Planilha sem linhas')
  if (corpo.length > MAX_LINHAS) return falha(`Até ${MAX_LINHAS} linhas por vez`)
  const colunas = titulo.celulas.map((t) => TITULOS[chave(t).replace(/[()]/g, '').replace(/[^a-z0-9]+/g, '_')])
  const papeis = colunas.flatMap((c) => c?.papel ?? [])
  if (!papeis.includes('sku')) return falha('Falta a coluna sku')
  const repetida = papeis.find((p, i) => papeis.indexOf(p) !== i)
  if (repetida) return falha(`Mais de uma coluna para ${repetida}`)

  const gtins = new Map(ctx.gtins)
  const vistos = new Map<string, number>()
  const paisNovos = new Set<string>()
  const combinacoes = new Map<string, Set<string>>()

  const linhas = corpo.map(({ linha, celulas }): LinhaPlano => {
    const cru: Partial<Record<Papel, string>> = {}
    const erros: string[] = []
    const avisos: string[] = []
    colunas.forEach((c, i) => { if (c && celulas[i]) cru[c.papel] = celulas[i] })
    const sku = (cru.sku ?? '').toUpperCase()
    const saida = (acao: LinhaPlano['acao'], r: Partial<LinhaPlano> = {}): LinhaPlano =>
      ({ linha, sku, nome: cru.nome ?? '', id: null, versao: null, mudancas: [], avisos, erros, novo: null, ...r, acao: erros.length ? 'erro' : acao })
    if (celulas.length > colunas.length) erros.push('Mais células que colunas')
    if (!sku) { erros.push('Sem SKU'); return saida('erro') }
    if (!/^[A-Z0-9][A-Z0-9._/-]{0,39}$/.test(sku)) { erros.push('SKU com caractere inválido'); return saida('erro') }
    if (vistos.has(sku)) { erros.push(`SKU repetido, já está na linha ${vistos.get(sku)}`); return saida('erro') }
    vistos.set(sku, linha)

    const lidos: Partial<Valores> = {}
    colunas.forEach((c, i) => {
      const bruto = celulas[i]
      if (!c || !bruto || !(c.papel in DEFINICAO)) return
      const campo = c.papel as Campo
      const { rotulo } = DEFINICAO[campo]
      let r: Resultado<ValorCampo>
      if (c.casas === undefined) r = normalizar(campo, bruto)
      else {
        const n = decimalBr(bruto, c.casas, campo === 'preco' || campo === 'custo')
        r = n.ok ? normalizar(campo, n.valor) : { ok: false, erro: `${rotulo}: ${n.erro}` }
      }
      if (r.ok) lidos[campo] = r.valor
      else erros.push(r.erro)
    })

    const atual = ctx.porSku(sku)
    const mudancas: Mudanca[] = []
    for (const [campo, para] of Object.entries(lidos) as [Campo, ValorCampo][]) {
      const f = atual?.ficha[campo]
      if (f ? f.valor === para : para === null) continue
      const { rotulo } = DEFINICAO[campo]
      if (atual?.tipo === 'pai' && campo === 'gtin') { avisos.push('GTIN fica nas variações'); continue }
      if (f?.origem === 'calculado') { avisos.push(`${rotulo} é calculado`); continue }
      if ((f?.dono ?? ctx.donos[campo]) === 'erp') { avisos.push(`${rotulo} é do ERP`); continue }
      if (campo === 'gtin') {
        const outro = gtins.get(para as string)
        if (outro && outro !== sku) { erros.push(`GTIN já é do ${outro}`); continue }
        gtins.set(para as string, sku)
      }
      mudancas.push({ campo, de: f?.valor ?? null, para })
    }
    if (atual) return saida(mudancas.length ? 'alterar' : 'igual', { id: atual.id, versao: atual.versao, nome: String(atual.ficha.nome.valor ?? ''), mudancas })

    const paiSku = cru.sku_pai?.toUpperCase() ?? null
    const tipoCru = chave(cru.tipo ?? '')
    if (tipoCru && !['simples', 'pai', 'variacao'].includes(tipoCru)) erros.push(tipoCru === 'kit' ? 'Kit não entra por planilha' : `Tipo “${cru.tipo}” não existe`)
    const cor = cru.cor ?? ''
    const tamanho = cru.tamanho ?? ''
    if (paiSku) {
      const pai = ctx.porSku(paiSku)
      if (pai ? pai.tipo !== 'pai' : !paisNovos.has(paiSku)) erros.push(`Pai ${paiSku} não existe`)
      if (!cor && !tamanho) erros.push('Variação sem cor nem tamanho')
      const usadas = combinacoes.get(paiSku) ?? new Set(ctx.variacoesDo(paiSku))
      const c = chaveVariacao(cor, tamanho)
      if (usadas.has(c)) erros.push('Já existe variação com essa cor e tamanho')
      usadas.add(c)
      combinacoes.set(paiSku, usadas)
    } else {
      if (tipoCru === 'variacao') erros.push('Variação sem sku_pai')
      if (!lidos.nome && !erros.some((e) => e.startsWith('Nome'))) erros.push('Produto novo sem nome')
      if (tipoCru === 'pai' && !erros.length) paisNovos.add(sku)
    }
    const tipo = paiSku ? 'variacao' : tipoCru === 'pai' ? 'pai' : 'simples'
    return saida('criar', { mudancas: tipo === 'pai' ? mudancas.filter((m) => m.campo !== 'gtin') : mudancas, novo: { tipo, paiSku, cor: paiSku ? cor : '', tamanho: paiSku ? tamanho : '' } })
  })
  return { erro: null, ignoradas: titulo.celulas.filter((t, i) => t && !colunas[i]), linhas }
}
