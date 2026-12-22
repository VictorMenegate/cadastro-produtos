import { useState } from 'react'
import type { TelaPendencias } from '../../server/app.ts'
import { useDados } from '../kit/api.ts'
import { ir } from '../kit/rota.ts'
import { Cartao, Estado, Tabela, Topo, Vazio } from '../kit/ui.tsx'

const FILTROS = [['todos', 'Todas'], ['aqui', 'Aqui'], ['erp', 'No ERP']] as const
export function Pendencias() {
  const t = useDados<TelaPendencias>('/api/pendencias')
  const [onde, setOnde] = useState<(typeof FILTROS)[number][0]>('todos')
  const [escolhido, setEscolhido] = useState<string | null>(null)
  const d = t.dados
  const chave = (g: TelaPendencias['grupos'][number]) => `${g.codigo}:${g.onde}:${g.grave}`
  const grupos = (d?.grupos ?? []).filter((g) => onde === 'todos' || g.onde === onde)
  const atual = grupos.find((g) => chave(g) === escolhido) ?? grupos[0]
  const maior = Math.max(1, ...grupos.map((g) => g.produtos.length))
  const faixas = d ? ([['prontos', 'Prontos', d.prontos], ['quase', 'Quase', d.quase], ['longe', 'Longe', d.longe]] as const) : []
  return (
    <>
      <Topo titulo="Pendências"><div className="segmento" role="group" aria-label="Onde resolver">{FILTROS.map(([id, r]) => <button type="button" key={id} aria-pressed={onde === id} onClick={() => setOnde(id)}>{r}</button>)}</div></Topo>
      <Estado {...t}>{d && <>
        <div className="faixas">
          <div className="faixas-barra" aria-hidden="true">{faixas.filter((f) => f[2]).map(([id, , n]) => <i key={id} className={`fx-${id}`} style={{ flexGrow: n }} />)}</div>
          <dl>{faixas.map(([id, r, n]) => <div key={id}><dt><i className={`fx-${id}`} />{r}</dt><dd>{n}</dd></div>)}<div><dt>Total</dt><dd>{d.total}</dd></div></dl>
        </div>
        {atual ? <div className="pendencias">
          <Cartao className="tipos"><ul>{grupos.map((g) => (
            <li key={chave(g)}><button type="button" aria-pressed={g === atual} className={g.grave ? 'grave' : ''} onClick={() => setEscolhido(chave(g))}>
              <span>{g.texto}<small>{g.onde === 'erp' ? 'No ERP' : 'Aqui'}</small></span><i><i style={{ width: `${(g.produtos.length / maior) * 100}%` }} /></i><b>{g.produtos.length}</b>
            </button></li>))}</ul></Cartao>
          <Cartao titulo={atual.texto}>
            <Tabela linhas={atual.produtos} chave={(p) => p.id} aoAbrir={(p) => ir(atual.onde === 'erp' ? `/erp?q=${encodeURIComponent(p.sku)}` : `/produto/${p.alvo ?? p.id}${p.campo && !p.alvo ? `?campo=${p.campo}` : ''}`)}
              colunas={[{ titulo: 'Produto', ver: (p) => <>{p.nome}<small className="mono">{p.sku}</small></> }, { titulo: '', num: true, ver: (p) => <a href={`#/produto/${p.id}`}>Ficha</a> }]} />
          </Cartao>
        </div> : <Vazio>Nada pendente</Vazio>}
      </>}</Estado>
    </>
  )
}
