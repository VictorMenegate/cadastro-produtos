export interface ItemKit { itemId: number; qtd: number }
type Composicao = (id: number) => ItemKit[]

/** Caminho do ciclo que surgiria se `kitId` passasse a ter `itens`, começando e terminando no kit. Null se não há. */
export function acharCiclo(kitId: number, itens: ItemKit[], de: Composicao): number[] | null {
  const limpos = new Set<number>()
  const andar = (id: number, caminho: number[]): number[] | null => {
    if (id === kitId) return [...caminho, id]
    if (limpos.has(id)) return null
    for (const i of de(id)) { const c = andar(i.itemId, [...caminho, id]); if (c) return c }
    limpos.add(id)
    return null
  }
  for (const i of itens) { const c = andar(i.itemId, [kitId]); if (c) return c }
  return null
}

/** Unidades de cada produto que não é kit, com os kits internos abertos. */
export function explodir(kitId: number, de: Composicao): Map<number, number> {
  const total = new Map<number, number>()
  const abrir = (id: number, vezes: number) => {
    for (const { itemId, qtd } of de(id)) {
      if (de(itemId).length) abrir(itemId, vezes * qtd)
      else total.set(itemId, (total.get(itemId) ?? 0) + vezes * qtd)
    }
  }
  abrir(kitId, 1)
  return total
}

/** Soma por item. Um componente sem valor deixa o total sem valor: total parcial parece certo e engana. */
export function somar(itens: ItemKit[], valor: (id: number) => number | null): { total: number | null; faltam: number[] } {
  let total = 0
  const faltam: number[] = []
  for (const { itemId, qtd } of itens) { const v = valor(itemId); if (v === null) faltam.push(itemId); else total += v * qtd }
  return { total: itens.length && !faltam.length ? total : null, faltam }
}
