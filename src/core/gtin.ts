import type { Resultado } from './campos.ts'

/** Dígito GS1: pesos 3 e 1 alternados a partir da direita do corpo. */
export function digitoGtin(corpo: string): number {
  let soma = 0
  for (let i = 0; i < corpo.length; i++) soma += Number(corpo[corpo.length - 1 - i]) * (i % 2 === 0 ? 3 : 1)
  return (10 - (soma % 10)) % 10
}

/** GTIN-12 e GTIN-14 com zero à esquerda são o mesmo número de um GTIN-13: guarda sempre a forma de 13. */
export function normalizarGtin(texto: string): Resultado<string> {
  const d = texto.replace(/[\s.-]/g, '')
  if (!/^\d+$/.test(d)) return { ok: false, erro: 'GTIN: só números' }
  if (![8, 12, 13, 14].includes(d.length)) return { ok: false, erro: 'GTIN: são 8, 12, 13 ou 14 dígitos' }
  if (/^0+$/.test(d)) return { ok: false, erro: 'GTIN: número zerado' }
  const esperado = digitoGtin(d.slice(0, -1))
  if (esperado !== Number(d.at(-1))) return { ok: false, erro: `GTIN: dígito final não confere, seria ${esperado}` }
  if (d.length === 12) return { ok: true, valor: `0${d}` }
  if (d.length === 14 && d[0] === '0') return { ok: true, valor: d.slice(1) }
  return { ok: true, valor: d }
}

/** Faixas que a GS1 reserva para circulação interna: não identificam o produto fora da empresa. */
export function gtinInterno(gtin: string): boolean {
  if (gtin.length === 8) return /^[02]/.test(gtin)
  return /^(2|0[24])/.test(gtin.length === 14 ? gtin.slice(1) : gtin)
}

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const PARIDADE = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']
const inverter = (s: string) => s.replace(/[01]/g, (b) => (b === '0' ? '1' : '0'))
const DIR = L.map(inverter)
const G = DIR.map((s) => [...s].reverse().join(''))

/** Os 95 módulos do EAN-13 (ou 67 do EAN-8), "1" é barra. GTIN-14 não tem EAN: devolve null. */
export function barras(gtin: string): string | null {
  const d = [...gtin].map(Number)
  if (d.length === 8) return `101${d.slice(0, 4).map((n) => L[n]).join('')}01010${d.slice(4).map((n) => DIR[n]).join('')}101`
  if (d.length !== 13) return null
  const p = PARIDADE[d[0]!]!
  return `101${d.slice(1, 7).map((n, i) => (p[i] === 'L' ? L : G)[n]).join('')}01010${d.slice(7).map((n) => DIR[n]).join('')}101`
}
