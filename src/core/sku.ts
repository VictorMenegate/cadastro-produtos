import { certo, errado, type Resultado } from './campos.ts'

export interface DadosSku { categoria?: string | null; marca?: string | null; nome?: string | null; cor?: string | null; tamanho?: string | null; pai?: string | null }
export type TipoPadrao = 'produto' | 'variacao' | 'kit'
const PECA = /\{([A-Z]+)(?::(\d))?\}/g
const TOKENS = ['CAT', 'MARCA', 'NOME', 'COR', 'TAM', 'PAI', 'SEQ']
const LIGACAO = new Set(['DE', 'DA', 'DO', 'COM', 'PARA', 'E', 'EM', 'KIT'])

const palavras = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean)

/** "Azul-marinho" em 3 vira AZM, e não AZU: as iniciais seguintes separam nomes que começam igual. */
export function abreviar(texto: string, n?: number): string {
  const todas = palavras(texto)
  if (!n) return todas.join('')
  const uteis = todas.filter((p) => !LIGACAO.has(p))
  const [primeira = '', ...resto] = uteis.length ? uteis : todas
  const iniciais = resto.slice(0, Math.max(0, n - 2)).map((p) => p[0]).join('')
  return primeira.slice(0, n - iniciais.length) + iniciais
}

export function validarPadrao(padrao: string, tipo: TipoPadrao): Resultado<string> {
  const p = padrao.trim().toUpperCase()
  const usados = [...p.matchAll(PECA)].map((m) => m[1]!)
  const estranho = usados.find((t) => !TOKENS.includes(t))
  if (estranho) return errado(`{${estranho}} não existe`)
  if (!/^[A-Z0-9._/-]*$/.test(p.replace(PECA, ''))) return errado('Fora das chaves, use letras, números e - _ . /')
  if (!usados.length) return errado('O padrão precisa de ao menos uma peça entre chaves')
  if (usados.filter((t) => t === 'SEQ').length > 1) return errado('{SEQ} só pode aparecer uma vez')
  if (tipo === 'variacao') {
    for (const t of ['PAI', 'COR', 'TAM']) if (!usados.includes(t)) return errado(`O padrão de variação precisa de {${t}}`)
  } else if (usados.some((t) => ['PAI', 'COR', 'TAM'].includes(t))) return errado('{PAI}, {COR} e {TAM} são só de variação')
  return certo(p)
}

/** `ocupados` em maiúsculas. Sem {SEQ}, a repetição ganha sufixo -2, -3... */
export function gerarSku(padrao: string, d: DadosSku, ocupados: ReadonlySet<string>): string {
  const montar = (seq: number) =>
    padrao.replace(PECA, (_, token: string, n?: string) => {
      const t = n ? Number(n) : undefined
      switch (token) {
        case 'CAT': return abreviar(d.categoria ?? '', t)
        case 'MARCA': return abreviar(d.marca ?? '', t)
        case 'NOME': return abreviar(d.nome ?? '', t)
        case 'COR': return abreviar(d.cor ?? '', t)
        case 'TAM': return abreviar(d.tamanho ?? '', t)
        case 'PAI': return d.pai ?? ''
        default: return String(seq).padStart(t ?? 3, '0')
      }
    }).replace(/([-_./])[-_./]+/g, '$1').replace(/^[-_./]+|[-_./]+$/g, '')
  if (padrao.includes('{SEQ')) {
    for (let s = 1; ; s++) { const sku = montar(s); if (!ocupados.has(sku)) return sku }
  }
  const base = montar(0) || 'ITEM'
  for (let s = 1; ; s++) { const sku = s === 1 ? base : `${base}-${s}`; if (!ocupados.has(sku)) return sku }
}
