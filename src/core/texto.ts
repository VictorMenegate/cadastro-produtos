/** Minúsculo e sem acento, para comparar e buscar. */
export const chave = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** Todos os termos precisam aparecer; código exato vem primeiro. Null se não casa. */
export function pontuar(busca: string, p: { sku: string; gtin: string | null; nome: string; extras: (string | null)[] }): number | null {
  const q = chave(busca)
  if (!q) return 0
  const sku = chave(p.sku)
  if (sku === q || p.gtin === q) return 100
  const nome = chave(p.nome)
  const tudo = [sku, p.gtin ?? '', nome, ...p.extras.map((e) => chave(e ?? ''))].join(' ')
  if (!q.split(' ').every((t) => tudo.includes(t))) return null
  return sku.startsWith(q) ? 50 : nome.startsWith(q) ? 30 : 10
}
