import { normalizarGtin } from './gtin.ts'

export const CAMPOS = ['nome', 'marca', 'categoria', 'descricao', 'gtin', 'ncm', 'preco', 'custo', 'peso', 'comprimento', 'largura', 'altura'] as const
export type Campo = (typeof CAMPOS)[number]
/** Dinheiro em centavos, peso em gramas, medidas em milímetros: sempre inteiros. */
export type ValorCampo = string | number | null
export type Valores = Record<Campo, ValorCampo>
export type Lado = 'aqui' | 'erp'
export type Donos = Record<Campo, Lado>
export type TipoValor = 'texto' | 'longo' | 'gtin' | 'ncm' | 'dinheiro' | 'peso' | 'medida'

export const DEFINICAO: Record<Campo, { rotulo: string; tipo: TipoValor; max: number }> = {
  nome: { rotulo: 'Nome', tipo: 'texto', max: 120 },
  marca: { rotulo: 'Marca', tipo: 'texto', max: 60 },
  categoria: { rotulo: 'Categoria', tipo: 'texto', max: 60 },
  descricao: { rotulo: 'Descrição', tipo: 'longo', max: 4000 },
  gtin: { rotulo: 'GTIN', tipo: 'gtin', max: 14 },
  ncm: { rotulo: 'NCM', tipo: 'ncm', max: 8 },
  preco: { rotulo: 'Preço', tipo: 'dinheiro', max: 100_000_000 },
  custo: { rotulo: 'Custo', tipo: 'dinheiro', max: 100_000_000 },
  peso: { rotulo: 'Peso', tipo: 'peso', max: 1_000_000 },
  comprimento: { rotulo: 'Comprimento', tipo: 'medida', max: 10_000 },
  largura: { rotulo: 'Largura', tipo: 'medida', max: 10_000 },
  altura: { rotulo: 'Altura', tipo: 'medida', max: 10_000 },
}

export const ehCampo = (s: string): s is Campo => (CAMPOS as readonly string[]).includes(s)
export const porCampo = <T>(f: (c: Campo) => T) => Object.fromEntries(CAMPOS.map((c) => [c, f(c)])) as Record<Campo, T>
export const vazios = (): Valores => porCampo(() => null)

export type Resultado<T> = { ok: true; valor: T } | { ok: false; erro: string }
export const certo = <T>(valor: T): Resultado<T> => ({ ok: true, valor })
export const errado = (erro: string): Resultado<never> => ({ ok: false, erro })

/** Forma única de cada valor. Comparar dois lados só faz sentido depois de passar por aqui. */
export function normalizar(campo: Campo, bruto: unknown): Resultado<ValorCampo> {
  const { rotulo, tipo, max } = DEFINICAO[campo]
  if (bruto === null || bruto === undefined) return certo(null)
  if (tipo === 'dinheiro' || tipo === 'peso' || tipo === 'medida') {
    if (typeof bruto !== 'number' || !Number.isSafeInteger(bruto)) return errado(`${rotulo}: número inválido`)
    if (bruto < 0 || (bruto === 0 && tipo !== 'dinheiro')) return errado(`${rotulo}: precisa ser maior que zero`)
    if (bruto > max) return errado(`${rotulo}: acima do limite`)
    return certo(bruto)
  }
  if (typeof bruto !== 'string') return errado(`${rotulo}: texto inválido`)
  const texto = tipo === 'longo' ? bruto.replace(/\r\n?/g, '\n').trim() : bruto.replace(/\s+/g, ' ').trim()
  if (!texto) return certo(null)
  if (tipo === 'gtin') return normalizarGtin(texto)
  if (tipo === 'ncm') {
    const n = texto.replace(/[.\s-]/g, '')
    return /^\d{8}$/.test(n) ? certo(n) : errado('NCM: são 8 dígitos')
  }
  return texto.length > max ? errado(`${rotulo}: até ${max} caracteres`) : certo(texto)
}
