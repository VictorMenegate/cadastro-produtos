import { barras } from '../../core/gtin.ts'
import { centimetros } from './valor.tsx'

export function CodigoDeBarras({ gtin }: { gtin: string | null }) {
  const b = gtin && barras(gtin)
  if (!b) return <div className="barras-vazio">{gtin ?? 'Sem GTIN'}</div>
  const ean13 = gtin.length === 13
  const guarda = (i: number) => i < 3 || i >= b.length - 3 || (ean13 ? i >= 45 && i < 50 : i >= 31 && i < 36)
  const [a, c] = ean13 ? [gtin.slice(1, 7), gtin.slice(7)] : [gtin.slice(0, 4), gtin.slice(4)]
  return (
    <svg className="ean" viewBox={`-9 0 ${b.length + 14} 40`} role="img" aria-label={`GTIN ${gtin}`}>
      {[...b].map((x, i) => x === '1' && <rect key={i} x={i} y="1" width="1.02" height={guarda(i) ? 35 : 31} />)}
      {ean13 && <text x="-8" y="39">{gtin[0]}</text>}
      <text x={ean13 ? 5 : 4} y="39" textLength={ean13 ? 38 : 25}>{a}</text>
      <text x={ean13 ? 52 : 37} y="39" textLength={ean13 ? 38 : 25}>{c}</text>
    </svg>
  )
}

/** Caixa em perspectiva isométrica, nas proporções reais da embalagem. */
export function Caixa({ c, l, a }: { c: number | null; l: number | null; a: number | null }) {
  const falta = !c || !l || !a
  const [x, y, z] = falta ? [3, 2, 2] : [c, l, a]
  const cos = Math.cos(Math.PI / 6)
  const [w, h] = [(x + y) * cos, (x + y) / 2 + z]
  const e = Math.min(190 / w, 104 / h)
  const p = (i: number, j: number, k: number) => [130 + (i * x - j * y) * cos * e - ((x - y) * cos * e) / 2, 12 + ((i * x + j * y) / 2 + (1 - k) * z) * e] as const
  const face = (...v: [number, number, number][]) => v.map((q) => p(...q).join(',')).join(' ')
  const meio = (q: [number, number, number], r: [number, number, number]) => { const [s, t] = [p(...q), p(...r)]; return [(s[0] + t[0]) / 2, (s[1] + t[1]) / 2] as const }
  const [ec, el, ea] = [meio([0, 1, 0], [1, 1, 0]), meio([1, 0, 0], [1, 1, 0]), meio([1, 0, 0], [1, 0, 1])]
  return (
    <svg className={`caixa ${falta ? 'caixa-falta' : ''}`} viewBox="0 0 260 142" role="img" aria-label={falta ? 'Medidas incompletas' : `Embalagem de ${centimetros(c)} por ${centimetros(l)} por ${centimetros(a)}`}>
      <polygon className="topo-cx" points={face([0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1])} />
      <polygon className="frente-cx" points={face([0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0])} />
      <polygon className="lado-cx" points={face([1, 0, 1], [1, 1, 1], [1, 1, 0], [1, 0, 0])} />
      <polygon className="fita-cx" points={face([0, 0.42, 1], [1, 0.42, 1], [1, 0.58, 1], [0, 0.58, 1])} />
      <text x={ec[0] - 5} y={ec[1] + 14} textAnchor="end">{c ? centimetros(c) : '?'}</text>
      <text x={el[0] + 5} y={el[1] + 14}>{l ? centimetros(l) : '?'}</text>
      <text x={ea[0] + 7} y={ea[1] + 4}>{a ? centimetros(a) : '?'}</text>
    </svg>
  )
}

export function Anel({ valor, grande, grave }: { valor: number; grande?: boolean; grave?: boolean }) {
  const c = 2 * Math.PI * 15
  return (
    <svg className={`anel ${grande ? 'anel-g' : ''} ${valor === 100 ? 'anel-cheio' : grave ? 'anel-grave' : ''}`} viewBox="0 0 36 36" role="img" aria-label={`${valor}% completo`}>
      <circle cx="18" cy="18" r="15" /><circle cx="18" cy="18" r="15" strokeDasharray={`${(c * valor) / 100} ${c}`} transform="rotate(-90 18 18)" />
      <text x="18" y="21.5" textAnchor="middle">{valor}</text>
    </svg>
  )
}
