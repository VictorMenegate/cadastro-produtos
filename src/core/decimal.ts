import { certo, errado, type Resultado } from './campos.ts'

/** "129,90" ou "1.234,56" para inteiro com `casas` decimais, sem passar por ponto flutuante. */
export function decimalBr(texto: string, casas: number, milhar = true): Resultado<number> {
  const t = texto.trim().replace(/^R\$\s*/, '')
  const br = /^([1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d+))?$/.exec(t)
  // "1.250" em quilo pode ser 1,25 ou 1250: na dúvida, pergunta.
  if (br && !milhar && !br[2]) return errado(`“${t}” é ambíguo, use vírgula para decimal`)
  const m = br ?? /^(\d+)(?:[.,](\d+))?$/.exec(t)
  if (!m) return errado(`“${t}” não é número`)
  const frac = (m[2] ?? '').replace(/0+$/, '')
  if (frac.length > casas) return errado(`“${t}” tem casas decimais demais`)
  return certo(Number(m[1]!.replaceAll('.', '') + frac.padEnd(casas, '0')))
}

export function inteiroParaDecimal(n: number, casas: number, separador = '.'): string {
  const s = String(n).padStart(casas + 1, '0')
  return `${s.slice(0, -casas)}${separador}${s.slice(-casas)}`
}
