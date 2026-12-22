import { certo, errado, type Resultado } from './campos.ts'
import { gerarSku } from './sku.ts'
import { chave } from './texto.ts'

const ORDEM = ['pp', 'p', 'm', 'g', 'gg', 'xg', 'xgg']
export function compararTamanhos(a: string, b: string): number {
  const [ia, ib] = [ORDEM.indexOf(chave(a)), ORDEM.indexOf(chave(b))]
  if (ia >= 0 && ib >= 0) return ia - ib
  if (ia >= 0 !== ib >= 0) return ia >= 0 ? -1 : 1
  return a.localeCompare(b, 'pt-BR', { numeric: true })
}
export const chaveVariacao = (cor: string, tamanho: string) => `${chave(cor)}|${chave(tamanho)}`

function limpar(l: string[]) {
  const vistos = new Map<string, string>()
  for (const v of l) { const t = v.replace(/\s+/g, ' ').trim(); if (t && !vistos.has(chave(t))) vistos.set(chave(t), t) }
  return [...vistos.values()]
}

export interface Celula { cor: string; tamanho: string; sku: string; id: number | null }
export const MAX_CELULAS = 200

/** Cruza cor e tamanho. O que já existe volta com o próprio SKU; um eixo pode ficar vazio, os dois não. */
export function cruzar(p: { cores: string[]; tamanhos: string[]; existentes: { id: number; cor: string; tamanho: string; sku: string }[]; padrao: string; paiSku: string; ocupados: Iterable<string> }): Resultado<Celula[]> {
  const cores = limpar(p.cores)
  const tamanhos = limpar(p.tamanhos).sort(compararTamanhos)
  if (!cores.length && !tamanhos.length) return errado('Informe ao menos uma cor ou um tamanho')
  const linhas = cores.length ? cores : ['']
  const colunas = tamanhos.length ? tamanhos : ['']
  if (linhas.length * colunas.length > MAX_CELULAS) return errado(`Até ${MAX_CELULAS} variações por vez`)
  const ha = new Map(p.existentes.map((e) => [chaveVariacao(e.cor, e.tamanho), e]))
  const ocupados = new Set(p.ocupados)
  return certo(linhas.flatMap((cor) => colunas.map((tamanho) => {
    const e = ha.get(chaveVariacao(cor, tamanho))
    if (e) return { cor: e.cor, tamanho: e.tamanho, sku: e.sku, id: e.id }
    const sku = gerarSku(p.padrao, { pai: p.paiSku, cor, tamanho }, ocupados)
    ocupados.add(sku)
    return { cor, tamanho, sku, id: null }
  })))
}
