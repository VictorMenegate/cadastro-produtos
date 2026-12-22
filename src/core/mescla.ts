import { CAMPOS, type Campo, type Lado, type Valores, type ValorCampo } from './campos.ts'

export type Motivo = 'dois_lados' | 'fora_do_dono' | 'sem_base'
export type Decisao = { campo: Campo; local: ValorCampo; remoto: ValorCampo; base: ValorCampo | undefined } & (
  | { acao: 'igual' | 'convergiu' | 'enviar' | 'receber' | 'sem_calculo' }
  | { acao: 'conflito'; motivo: Motivo; dono: Lado }
)

/**
 * Três vias, campo a campo. `base` é o último valor em que os dois lados concordaram; ausente, nunca concordaram.
 * O dono é quem pode mudar sozinho. Mudança do outro lado não é descartada nem aceita calada: vira conflito.
 */
export function mesclarCampo(p: { campo: Campo; base: ValorCampo | undefined; local: ValorCampo; remoto: ValorCampo; dono: Lado | 'calculado' }): Decisao {
  const { dono, ...v } = p
  const { base, local, remoto } = v
  if (local === remoto) return { ...v, acao: base === local ? 'igual' : 'convergiu' }
  if (dono === 'calculado') return { ...v, acao: local === null ? 'sem_calculo' : 'enviar' }
  if (base === undefined) {
    if (local === null) return { ...v, acao: 'receber' }
    if (remoto === null) return { ...v, acao: 'enviar' }
    return { ...v, acao: 'conflito', motivo: 'sem_base', dono }
  }
  const mudouAqui = local !== base
  const mudouLa = remoto !== base
  if (mudouAqui && mudouLa) return { ...v, acao: 'conflito', motivo: 'dois_lados', dono }
  if (mudouAqui) return dono === 'aqui' ? { ...v, acao: 'enviar' } : { ...v, acao: 'conflito', motivo: 'fora_do_dono', dono }
  return dono === 'erp' ? { ...v, acao: 'receber' } : { ...v, acao: 'conflito', motivo: 'fora_do_dono', dono }
}

export const mesclar = (p: { base: Partial<Valores>; local: Valores; remoto: Partial<Valores>; dono: Record<Campo, Lado | 'calculado'> }): Decisao[] =>
  CAMPOS.filter((c) => p.remoto[c] !== undefined).map((campo) => mesclarCampo({ campo, base: p.base[campo], local: p.local[campo], remoto: p.remoto[campo]!, dono: p.dono[campo] }))
