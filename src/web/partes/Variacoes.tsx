import { useState } from 'react'
import { chaveVariacao, compararTamanhos } from '../../core/matriz.ts'
import type { FichaCompleta } from '../../server/app.ts'
import { api } from '../kit/api.ts'
import { Botao, Campo, Dialogo, Selo, tentar } from '../kit/ui.tsx'
import { Anel } from './desenhos.tsx'

type Familia = NonNullable<FichaCompleta['familia']>
const unicos = (l: string[]) => [...new Map(l.map((x) => [chaveVariacao(x, ''), x])).values()]

/** Cor nas linhas, tamanho nas colunas. Buraco na matriz é combinação que não existe. */
export function Matriz({ familia, atual }: { familia: Familia; atual: number }) {
  const ativas = familia.variacoes.filter((v) => !v.arquivado || v.id === atual)
  const cores = unicos(ativas.map((v) => v.cor))
  const tamanhos = unicos(ativas.map((v) => v.tamanho)).sort(compararTamanhos)
  const em = new Map(ativas.map((v) => [chaveVariacao(v.cor, v.tamanho), v]))
  if (!ativas.length) return null
  return (
    <div className="rolagem matriz-caixa"><table className="matriz">
      <thead><tr><th />{tamanhos.map((t) => <th key={t}>{t || 'Único'}</th>)}</tr></thead>
      <tbody>{cores.map((c) => <tr key={c}><th>{c || 'Única'}</th>{tamanhos.map((t) => {
        const v = em.get(chaveVariacao(c, t))
        return <td key={t}>{v ? <a href={`#/produto/${v.id}`} title={v.sku} aria-label={`${v.sku}, ${v.completude}%`} aria-current={v.id === atual ? 'page' : undefined} className={v.completude === 100 ? 'cheia' : v.grave ? 'grave' : ''}>{v.completude === 100 ? '✓' : `${v.completude}%`}</a> : <span aria-label="Não existe">·</span>}</td>
      })}</tr>)}</tbody>
    </table></div>
  )
}

const separar = (s: string) => s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean)
type Celula = { cor: string; tamanho: string; sku: string; id: number | null }

function Gerar({ f, aoFechar, aoMudar }: { f: FichaCompleta; aoFechar: () => void; aoMudar: () => Promise<void> }) {
  const [cores, setCores] = useState(() => unicos(f.familia!.variacoes.map((v) => v.cor)).join(', '))
  const [tamanhos, setTamanhos] = useState(() => unicos(f.familia!.variacoes.map((v) => v.tamanho)).sort(compararTamanhos).join(', '))
  const [previa, setPrevia] = useState<Celula[] | null>(null)
  const [fora, setFora] = useState<Set<string>>(new Set())
  const eixos = { cores: separar(cores), tamanhos: separar(tamanhos) }
  const novas = (previa ?? []).filter((c) => c.id === null && !fora.has(c.sku))
  const url = `/api/produtos/${f.id}/variacoes`
  const ver = () => tentar(async () => { setPrevia((await api<{ celulas: Celula[] }>(url, 'POST', eixos)).celulas); setFora(new Set()) })
  const criar = async () => { if (await tentar(() => api(url, 'POST', { ...eixos, criar: novas.map((n) => n.sku) }), `${novas.length} criadas`)) { await aoMudar(); aoFechar() } }
  return (
    <Dialogo largo titulo="Gerar variações" aoFechar={aoFechar} pe={previa ? <><Botao onClick={() => setPrevia(null)}>Voltar</Botao><Botao tipo="primario" disabled={!novas.length} onClick={() => void criar()}>Criar {novas.length}</Botao></> : <Botao tipo="primario" onClick={() => void ver()}>Ver SKUs</Botao>}>
      {previa ? (
        <div className="rolagem"><table><thead><tr><th>Cor</th><th>Tamanho</th><th>SKU</th><th /></tr></thead><tbody>{previa.map((c) => (
          <tr key={c.sku}><td>{c.cor || 'Única'}</td><td>{c.tamanho || 'Único'}</td><td className="mono">{c.sku}</td>
            <td className="num">{c.id ? <Selo>Já existe</Selo> : <input type="checkbox" aria-label={`Criar ${c.sku}`} checked={!fora.has(c.sku)} onChange={() => { const n = new Set(fora); if (!n.delete(c.sku)) n.add(c.sku); setFora(n) }} />}</td></tr>))}</tbody></table></div>
      ) : (
        <div className="grade g2">
          <Campo rotulo="Cores" dica="Separe por vírgula">{(id) => <input id={id} value={cores} onChange={(e) => setCores(e.target.value)} />}</Campo>
          <Campo rotulo="Tamanhos">{(id) => <input id={id} value={tamanhos} onChange={(e) => setTamanhos(e.target.value)} />}</Campo>
        </div>
      )}
    </Dialogo>
  )
}

export function AbaVariacoes({ f, aoMudar }: { f: FichaCompleta; aoMudar: () => Promise<void> }) {
  const [gerando, setGerando] = useState(false)
  const familia = f.familia!
  return (
    <div className="aba">
      <div className="linha-flex"><span className="cresce mudo">{f.tipo === 'variacao' && <>Família <a href={`#/produto/${familia.id}?aba=variacoes`}>{familia.nome}</a></>}</span>{f.tipo === 'pai' && !f.arquivado && <Botao pequeno onClick={() => setGerando(true)}>Gerar variações</Botao>}</div>
      <Matriz familia={familia} atual={f.id} />
      {familia.variacoes.length ? <ul className="lista-var">{familia.variacoes.map((v) => (
        <li key={v.id}><a href={`#/produto/${v.id}`} aria-current={v.id === f.id ? 'page' : undefined}><Anel valor={v.completude} grave={v.grave} /><span>{[v.cor, v.tamanho].filter(Boolean).join(' ')}<small className="mono">{v.sku}</small></span>{v.arquivado && <Selo>Arquivada</Selo>}</a></li>))}</ul>
        : <div className="vazio">Nenhuma variação ainda</div>}
      {gerando && <Gerar f={f} aoFechar={() => setGerando(false)} aoMudar={aoMudar} />}
    </div>
  )
}
