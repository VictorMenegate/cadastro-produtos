import { useEffect, useState } from 'react'
import { api } from '../kit/api.ts'
import { ir } from '../kit/rota.ts'
import { Botao, Campo, Dialogo, tentar } from '../kit/ui.tsx'

const TIPOS = [['simples', 'Simples'], ['pai', 'Com variações'], ['kit', 'Kit']] as const
export function Novo({ aoFechar }: { aoFechar: () => void }) {
  const [v, setV] = useState({ tipo: 'simples' as (typeof TIPOS)[number][0], nome: '', categoria: '', marca: '', sku: '' })
  const [sugestao, setSugestao] = useState('')
  const mudar = (p: Partial<typeof v>) => setV({ ...v, ...p })
  const { tipo, nome, categoria, marca } = v
  useEffect(() => {
    let vale = true
    const t = setTimeout(() => { api<{ sku: string }>('/api/sku', 'POST', { tipo, nome, categoria, marca }).then((r) => { if (vale) setSugestao(r.sku) }, () => {}) }, 200)
    return () => { vale = false; clearTimeout(t) }
  }, [tipo, nome, categoria, marca])
  async function criar() {
    let id = 0
    if (await tentar(async () => { id = (await api<{ id: number }>('/api/produtos', 'POST', v)).id }, 'Produto criado')) { aoFechar(); ir(`/produto/${id}${tipo === 'pai' ? '?aba=variacoes' : tipo === 'kit' ? '?aba=composicao' : ''}`) }
  }
  return (
    <Dialogo titulo="Novo produto" aoFechar={aoFechar} pe={<><Botao onClick={aoFechar}>Cancelar</Botao><Botao tipo="primario" disabled={!nome.trim()} onClick={() => void criar()}>Criar</Botao></>}>
      <div className="segmento" role="group" aria-label="Tipo">{TIPOS.map(([id, r]) => <button type="button" key={id} aria-pressed={tipo === id} onClick={() => mudar({ tipo: id })}>{r}</button>)}</div>
      <Campo rotulo="Nome">{(id) => <input id={id} value={nome} maxLength={120} autoFocus onChange={(e) => mudar({ nome: e.target.value })} />}</Campo>
      <div className="grade g3">
        <Campo rotulo="Categoria">{(id) => <input id={id} value={categoria} maxLength={60} onChange={(e) => mudar({ categoria: e.target.value })} />}</Campo>
        <Campo rotulo="Marca">{(id) => <input id={id} value={marca} maxLength={60} onChange={(e) => mudar({ marca: e.target.value })} />}</Campo>
      </div>
      <Campo rotulo="SKU">{(id) => <input id={id} className="mono" value={v.sku} maxLength={40} placeholder={sugestao} onChange={(e) => mudar({ sku: e.target.value.toUpperCase() })} />}</Campo>
    </Dialogo>
  )
}
