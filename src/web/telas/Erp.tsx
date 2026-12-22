import { useEffect, useState } from 'react'
import { chave } from '../../core/texto.ts'
import type { TelaErp } from '../../server/rotas-sync.ts'
import { api, useDados } from '../kit/api.ts'
import { useRota } from '../kit/rota.ts'
import { Botao, Campo, Cartao, Dialogo, Estado, Selo, Tabela, tentar, Topo } from '../kit/ui.tsx'

type Item = TelaErp['itens'][number]
export function Erp() {
  const pedido = useRota().busca.get('q') ?? ''
  const t = useDados<TelaErp>('/api/erp')
  const [q, setQ] = useState(pedido)
  useEffect(() => setQ(pedido), [pedido])
  const [item, setItem] = useState<Item | null>(null)
  const d = t.dados
  const itens = (d?.itens ?? []).filter((i) => chave(`${i.sku} ${i.corpo.descricao_item} ${i.corpo.cod_barras}`).includes(chave(q)))
  const estado = async (fora: boolean) => { await tentar(() => api('/api/erp/estado', 'PUT', { fora }), fora ? 'ERP fora do ar' : 'ERP no ar'); await t.recarregar() }
  return (
    <>
      <Topo titulo="ERP simulado" sub="Mude algo aqui para ver a sincronização reagir."><label className="chave"><input type="checkbox" checked={d?.fora ?? false} disabled={!d} onChange={(e) => void estado(e.target.checked)} /> Fora do ar</label></Topo>
      <Estado {...t}>{d && <Cartao titulo={<input type="search" className="busca" placeholder="SKU, nome ou código" aria-label="Buscar no ERP" value={q} onChange={(e) => setQ(e.target.value)} />} acao={<small className="mudo">{itens.length} itens</small>}>
        <Tabela linhas={itens} chave={(i) => i.id} aoAbrir={setItem} vazio="O ERP não tem esse item" colunas={[
          { titulo: 'nº', num: true, ver: (i) => i.id, largura: '1%' }, { titulo: 'descricao_item', ver: (i) => <>{i.corpo.descricao_item || <span className="tom-aviso">vazio</span>}<small className="mono">{i.sku}</small></> },
          ...['classif_fiscal', 'custo_medio', 'vlr_venda', 'peso_kg', 'cod_barras'].map((c) => ({ titulo: c, num: true, ver: (i: Item) => i.corpo[c] || <span className="tom-aviso">vazio</span> }))]} />
      </Cartao>}</Estado>
      {item && d && <Editar item={item} colunas={d.colunas} aoFechar={() => setItem(null)} aoMudar={t.recarregar} />}
    </>
  )
}

function Editar({ item, colunas, aoFechar, aoMudar }: { item: Item; colunas: TelaErp['colunas']; aoFechar: () => void; aoMudar: () => Promise<void> }) {
  const [v, setV] = useState(item.corpo)
  const [apagar, setApagar] = useState(false)
  const mudou = Object.fromEntries(colunas.filter((c) => (v[c.coluna] ?? '') !== (item.corpo[c.coluna] ?? '')).map((c) => [c.coluna, v[c.coluna] ?? '']))
  const fazer = async (fn: () => Promise<unknown>, ok: string) => { if (await tentar(fn, ok)) { await aoMudar(); aoFechar() } }
  return (
    <Dialogo largo titulo={item.sku} aoFechar={aoFechar} pe={<>
      <Botao tipo="perigo" onClick={() => (apagar ? void fazer(() => api(`/api/erp/${item.id}`, 'DELETE'), 'Apagado no ERP') : setApagar(true))}>{apagar ? 'Apagar mesmo' : 'Apagar'}</Botao>
      <span className="cresce" /><Botao onClick={aoFechar}>Cancelar</Botao>
      <Botao tipo="primario" disabled={!Object.keys(mudou).length} onClick={() => void fazer(() => api(`/api/erp/${item.id}`, 'PATCH', mudou), 'Gravado no ERP')}>Gravar</Botao></>}>
      <div className="grade g3">{colunas.map((c) => (
        <div key={c.coluna} className={c.coluna === 'observacao' ? 'inteira' : ''}><Campo rotulo={c.coluna}>{(id) => c.coluna === 'observacao' ? <textarea id={id} rows={3} value={v[c.coluna] ?? ''} onChange={(e) => setV({ ...v, [c.coluna]: e.target.value })} />
          : <input id={id} value={v[c.coluna] ?? ''} onChange={(e) => setV({ ...v, [c.coluna]: e.target.value })} />}</Campo>{c.dono === 'erp' && <Selo tom="destaque">Dono</Selo>}</div>))}</div>
    </Dialogo>
  )
}
