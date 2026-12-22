import { normalizar, type TipoValor, type ValorCampo, type Campo } from '../../core/campos.ts'
import { decimalBr, inteiroParaDecimal } from '../../core/decimal.ts'
import { dinheiro } from '../kit/formato.ts'

const curto = (n: number, casas: number) => inteiroParaDecimal(n, casas, ',').replace(/,?0+$/, '')
export const quilos = (g: number) => (g < 1000 ? `${g} g` : `${curto(g, 3)} kg`)
export const centimetros = (mm: number) => (mm < 10 ? `${mm} mm` : `${curto(mm, 1)} cm`)

export function formatar(tipo: TipoValor, v: ValorCampo): string {
  if (v === null) return 'vazio'
  if (tipo === 'dinheiro') return dinheiro(v as number)
  if (tipo === 'peso') return quilos(v as number)
  if (tipo === 'medida') return centimetros(v as number)
  if (tipo === 'ncm') return String(v).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3')
  return String(v)
}

/** O que aparece na caixa de edição. Peso em gramas e medida em centímetros. */
export function paraEdicao(tipo: TipoValor, v: ValorCampo): string {
  if (v === null) return ''
  if (tipo === 'dinheiro') return inteiroParaDecimal(v as number, 2, ',')
  if (tipo === 'medida') return inteiroParaDecimal(v as number, 1, ',').replace(/,0$/, '')
  return String(v)
}
export const UNIDADE: Partial<Record<TipoValor, string>> = { dinheiro: 'R$', peso: 'g', medida: 'cm' }

export function deEdicao(campo: Campo, tipo: TipoValor, texto: string) {
  const casas = tipo === 'dinheiro' ? 2 : tipo === 'medida' ? 1 : tipo === 'peso' ? 0 : null
  if (casas === null || !texto.trim()) return normalizar(campo, texto.trim() ? texto : null)
  const n = decimalBr(texto, casas, tipo !== 'medida')
  return n.ok ? normalizar(campo, n.valor) : n
}
