import { CAMPOS, DEFINICAO, normalizar, type Campo, type Valores, type ValorCampo } from './campos.ts'
import { inteiroParaDecimal } from './decimal.ts'

/** O ERP tem os próprios nomes e unidades: reais, quilos e centímetros, tudo em texto. */
export const COLUNA_ERP: Record<Campo, string> = {
  nome: 'descricao_item', marca: 'fabricante', categoria: 'grupo', descricao: 'observacao', gtin: 'cod_barras', ncm: 'classif_fiscal',
  preco: 'vlr_venda', custo: 'custo_medio', peso: 'peso_kg', comprimento: 'comp_cm', largura: 'larg_cm', altura: 'alt_cm',
}
export type CorpoErp = Record<string, string>
const CASAS: Partial<Record<string, number>> = { dinheiro: 2, peso: 3, medida: 1 }

export function paraErp(valores: Partial<Valores>): CorpoErp {
  const corpo: CorpoErp = {}
  for (const c of CAMPOS) {
    const v = valores[c]
    if (v === undefined) continue
    const casas = CASAS[DEFINICAO[c].tipo]
    corpo[COLUNA_ERP[c]] = v === null ? '' : casas ? inteiroParaDecimal(v as number, casas) : String(v)
  }
  return corpo
}

/** Arredonda para a nossa unidade. Como a base é guardada já arredondada, a sobra não vira diferença eterna. */
function deDecimal(texto: string, casas: number): number | string {
  const m = /^(\d+)(?:[.,](\d+))?$/.exec(texto.trim())
  if (!m) return texto
  const f = (m[2] ?? '').padEnd(casas + 1, '0')
  return Number(m[1]! + f.slice(0, casas)) + (Number(f[casas]) >= 5 ? 1 : 0)
}

/** Valor que não passa na nossa validação fica de fora da mesclagem e volta em `recusados`. */
export function deErp(corpo: CorpoErp): { valores: Partial<Valores>; recusados: { campo: Campo; bruto: string; erro: string }[] } {
  const valores: Partial<Valores> = {}
  const recusados: { campo: Campo; bruto: string; erro: string }[] = []
  for (const campo of CAMPOS) {
    const bruto = corpo[COLUNA_ERP[campo]] ?? ''
    const casas = CASAS[DEFINICAO[campo].tipo]
    const lido: ValorCampo = bruto.trim() === '' ? null : casas ? deDecimal(bruto, casas) : bruto
    const r = normalizar(campo, lido)
    if (r.ok) valores[campo] = r.valor
    else recusados.push({ campo, bruto, erro: r.erro })
  }
  return { valores, recusados }
}
