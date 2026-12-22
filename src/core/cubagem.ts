import type { ValorCampo } from './campos.ts'

export const FATORES = [6000, 5000, 3333] as const
type Medidas = Record<'comprimento' | 'largura' | 'altura' | 'peso', ValorCampo>

/** O fator é em cm³ por kg; em mm³ e gramas os milhares se cancelam. Arredonda para cima, como na cobrança. */
export function cubagem(v: Medidas, fator: number) {
  const { comprimento: c, largura: l, altura: a, peso } = v as Record<keyof Medidas, number | null>
  const cubico = c && l && a ? Math.ceil((c * l * a) / fator) : null
  const cobrado = cubico !== null && peso ? Math.max(cubico, peso) : null
  return { cubico, cobrado, manda: cobrado === null ? null : cobrado === peso ? ('real' as const) : ('cubico' as const) }
}

/** Densidade fora do plausível quase sempre é unidade trocada (kg por g, cm por mm). */
export function densidadeEstranha(v: Medidas): boolean {
  const { comprimento: c, largura: l, altura: a, peso } = v as Record<keyof Medidas, number | null>
  if (!c || !l || !a || !peso) return false
  const gPorCm3 = peso / ((c * l * a) / 1000)
  return gPorCm3 > 12 || gPorCm3 < 0.005
}
