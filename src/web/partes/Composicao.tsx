import { useState } from 'react'
import type { FichaCompleta, ItemLista } from '../../server/app.ts'
import { api, useDados } from '../kit/api.ts'
import { dinheiro } from '../kit/formato.ts'
import { Botao, tentar } from '../kit/ui.tsx'
import { quilos } from './valor.tsx'

export function AbaComposicao({ f, aoMudar }: { f: FichaCompleta; aoMudar: () => Promise<void> }) {
  const [itens, setItens] = useState(f.itens)
  const [q, setQ] = useState('')
  const achados = useDados<ItemLista[]>(`/api/produtos?q=${encodeURIComponent(q.trim() || '-')}`)
  const mudou = JSON.stringify(itens.map((i) => [i.id, i.qtd])) !== JSON.stringify(f.itens.map((i) => [i.id, i.qtd]))
  const total = itens.length && itens.every((i) => i.custo !== null) ? itens.reduce((s, i) => s + (i.custo as number) * i.qtd, 0) : null
  const maior = Math.max(1, ...itens.map((i) => ((i.custo as number | null) ?? 0) * i.qtd))
  async function salvar() {
    if (await tentar(() => api(`/api/produtos/${f.id}/composicao`, 'PUT', { versao: f.versao, itens: itens.map((i) => ({ itemId: i.id, qtd: i.qtd })) }), 'Composição salva')) await aoMudar()
  }
  async function incluir(p: ItemLista) {
    await tentar(async () => {
      const d = await api<FichaCompleta>(`/api/produtos/${p.id}`)
      const v = (c: string) => d.campos.find((x) => x.campo === c)?.valor ?? null
      setItens([...itens, { id: p.id, sku: p.sku, nome: p.nome, qtd: 1, custo: v('custo'), peso: v('peso') }])
      setQ('')
    })
  }
  const opcoes = q.trim() ? (achados.dados ?? []).filter((p) => p.tipo !== 'pai' && p.id !== f.id && !itens.some((i) => i.id === p.id)).slice(0, 6) : []
  return (
    <div className="aba">
      <div className="busca-item">
        <input type="search" placeholder="Incluir componente" aria-label="Incluir componente" value={q} onChange={(e) => setQ(e.target.value)} />
        {q.trim() && !achados.carregando && <ul>{opcoes.map((p) => <li key={p.id}><button type="button" onClick={() => void incluir(p)}>{p.nome}<small className="mono">{p.sku}</small></button></li>)}{!opcoes.length && <li className="vazio">Nada encontrado</li>}</ul>}
      </div>
      {itens.length ? <ul className="composicao">{itens.map((i) => (
        <li key={i.id}>
          <input type="number" min={1} max={999} aria-label={`Quantidade de ${i.nome}`} value={i.qtd} onChange={(e) => setItens(itens.map((x) => (x.id === i.id ? { ...x, qtd: Math.min(999, Math.max(1, Math.trunc(Number(e.target.value)) || 1)) } : x)))} />
          <div><a href={`#/produto/${i.id}`}>{i.nome}</a><small className="mono">{i.sku}</small><i style={{ width: `${((((i.custo as number | null) ?? 0) * i.qtd) / maior) * 100}%` }} /></div>
          <span className="num">{i.custo === null ? <b className="tom-ruim">Sem custo</b> : <b>{dinheiro((i.custo as number) * i.qtd)}</b>}<small>{i.peso === null ? 'sem peso' : quilos((i.peso as number) * i.qtd)}</small></span>
          <Botao tipo="fantasma" pequeno aria-label={`Tirar ${i.nome}`} onClick={() => setItens(itens.filter((x) => x.id !== i.id))}>×</Botao>
        </li>))}</ul> : <div className="vazio">Kit sem componentes</div>}
      <div className="linha-flex"><span className="cresce">Custo do kit <b>{total === null ? 'incompleto' : dinheiro(total)}</b></span>{mudou && <><Botao onClick={() => setItens(f.itens)}>Desfazer</Botao><Botao tipo="primario" onClick={() => void salvar()}>Salvar</Botao></>}</div>
    </div>
  )
}
