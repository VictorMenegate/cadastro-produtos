import { porCampo, type Campo, type Donos, type Lado, type Valores, type ValorCampo } from './campos.ts'
import { somar, type ItemKit } from './kit.ts'

export type Tipo = 'simples' | 'pai' | 'variacao' | 'kit'
export interface Produto { id: number; tipo: Tipo; sku: string; paiId: number | null; cor: string; tamanho: string; arquivado: boolean; versao: number; valores: Valores }
export type Origem = Lado | 'herdado' | 'calculado'
export interface CampoFicha { valor: ValorCampo; origem: Origem; dono: Lado | 'calculado'; excecao: boolean; editavel: boolean; faltam?: number[] }
export type Ficha = Record<Campo, CampoFicha>
export interface DadosCatalogo { produtos: Produto[]; itens: (ItemKit & { kitId: number })[]; donos: Donos; excecoes: { produtoId: number; campo: Campo; dono: Lado }[] }

const CALCULADOS: Campo[] = ['custo', 'peso']
export const NAO_HERDA: Campo[] = ['gtin']
/** O produto pai não é vendido: é só o padrão das variações. */
export const vendavel = (p: Pick<Produto, 'tipo'>) => p.tipo !== 'pai'

function agrupar<T>(lista: T[], por: (t: T) => number): Map<number, T[]> {
  const m = new Map<number, T[]>()
  for (const t of lista) { const g = m.get(por(t)); if (g) g.push(t); else m.set(por(t), [t]) }
  return m
}

export function montarCatalogo(d: DadosCatalogo) {
  const produtos = new Map(d.produtos.map((p) => [p.id, p]))
  const itens = agrupar(d.itens, (i) => i.kitId)
  const usos = agrupar(d.itens, (i) => i.itemId)
  const filhos = agrupar(d.produtos.filter((p) => p.paiId !== null), (p) => p.paiId!)
  const excecoes = new Map(d.excecoes.map((e) => [`${e.produtoId}:${e.campo}`, e.dono]))
  const prontas = new Map<number, Ficha>()

  const produto = (id: number) => {
    const p = produtos.get(id)
    if (!p) throw new Error(`Produto ${id} fora do catálogo`)
    return p
  }
  function ficha(id: number): Ficha {
    const pronta = prontas.get(id)
    if (pronta) return pronta
    const p = produto(id)
    const pai = p.paiId === null ? null : ficha(p.paiId)
    const f = porCampo((campo): CampoFicha => {
      if (p.tipo === 'kit' && CALCULADOS.includes(campo)) {
        const { total, faltam } = somar(itens.get(id) ?? [], (i) => ficha(i)[campo].valor as number | null)
        return { valor: total, origem: 'calculado', dono: 'calculado', excecao: false, editavel: false, faltam }
      }
      const excecao = excecoes.get(`${id}:${campo}`)
      const dono = excecao ?? d.donos[campo]
      const comum = { dono, excecao: excecao !== undefined, editavel: dono === 'aqui' && !(p.tipo === 'pai' && campo === 'gtin') }
      const proprio = p.valores[campo]
      if (proprio === null && pai && !NAO_HERDA.includes(campo) && pai[campo].valor !== null) {
        const valor = campo === 'nome' ? [pai.nome.valor, p.cor, p.tamanho].filter(Boolean).join(' ') : pai[campo].valor
        return { valor, origem: 'herdado', ...comum }
      }
      return { valor: proprio, origem: dono, ...comum }
    })
    prontas.set(id, f)
    return f
  }
  return {
    lista: d.produtos,
    produto,
    tem: (id: number) => produtos.has(id),
    ficha,
    valores: (id: number): Valores => { const f = ficha(id); return porCampo((c) => f[c].valor) },
    itens: (id: number): ItemKit[] => itens.get(id) ?? [],
    kitsCom: (id: number) => (usos.get(id) ?? []).map((i) => i.kitId),
    variacoes: (id: number) => filhos.get(id) ?? [],
  }
}
export type Catalogo = ReturnType<typeof montarCatalogo>
