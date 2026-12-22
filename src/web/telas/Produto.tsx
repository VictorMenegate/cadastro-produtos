import { useEffect, useState } from 'react'
import { DEFINICAO, ehCampo, type Campo } from '../../core/campos.ts'
import type { FichaCompleta, ItemLista } from '../../server/app.ts'
import { api, useDados } from '../kit/api.ts'
import { dataHora, pct } from '../kit/formato.ts'
import { ir, useRota } from '../kit/rota.ts'
import { Abas, Botao, Cartao, Estado, Selo, tentar, Vazio } from '../kit/ui.tsx'
import { AbaComposicao } from '../partes/Composicao.tsx'
import { Anel, Caixa, CodigoDeBarras } from '../partes/desenhos.tsx'
import { LinhaCampo, ORIGEM } from '../partes/LinhaCampo.tsx'
import { Novo } from '../partes/Novo.tsx'
import { AbaVariacoes, Matriz } from '../partes/Variacoes.tsx'
import { formatar, quilos } from '../partes/valor.tsx'

const TIPO = { simples: 'Simples', pai: 'Com variações', variacao: 'Variação', kit: 'Kit' } as const
const VIA = { ficha: 'Ficha', planilha: 'Planilha', erp: 'ERP', conflito: 'Conflito', criacao: 'Criação' } as Record<string, string>
const GRUPOS: { titulo: string; campos: Campo[] }[] = [
  { titulo: 'Preço', campos: ['preco', 'custo'] },
  { titulo: 'Embalagem', campos: ['peso', 'comprimento', 'largura', 'altura'] },
  { titulo: 'Identidade', campos: ['nome', 'marca', 'categoria', 'descricao'] },
  { titulo: 'Códigos', campos: ['gtin', 'ncm'] },
]

export function Produto({ aoMudar }: { aoMudar: () => void }) {
  const { partes } = useRota()
  const [q, setQ] = useState('')
  const [arquivados, setArquivados] = useState(false)
  const [aberta, setAberta] = useState(false)
  const [novo, setNovo] = useState(false)
  const lista = useDados<ItemLista[]>(`/api/produtos?q=${encodeURIComponent(q)}${arquivados ? '&arquivados=1' : ''}`)
  const [itens, setItens] = useState<ItemLista[]>([])
  useEffect(() => { if (lista.dados) setItens(lista.dados) }, [lista.dados])
  const inicial = useDados<{ id: number | null }>('/api/inicial')
  const id = partes[0] === 'produto' ? Number(partes[1]) : inicial.dados?.id
  useEffect(() => setAberta(false), [id])
  const mudou = () => { void lista.recarregar(); aoMudar() }

  return (
    <div className={`bancada ${aberta ? 'bancada-aberta' : ''}`}>
      <aside className="estante">
        <div className="estante-topo">
          <input type="search" placeholder="Nome, SKU ou GTIN" aria-label="Buscar produto" value={q} onFocus={() => setAberta(true)} onChange={(e) => setQ(e.target.value)} />
          <Botao tipo="primario" aria-label="Novo produto" title="Novo produto" onClick={() => setNovo(true)}>+</Botao>
        </div>
        <div className="estante-lista">
          {lista.erro && <div className="erro">{lista.erro}</div>}
          <ul>{itens.map((p) => (
            <li key={p.id}><a href={`#/produto/${p.id}`} aria-current={p.id === id || p.filhos.includes(id ?? 0) ? 'page' : undefined} onClick={() => setAberta(false)}>
              <Anel valor={p.completude} grave={p.graves > 0} />
              <span>{p.nome}<small className="mono">{p.sku}{p.variacoes > 0 && ` · ${p.variacoes} var.`}</small></span>
              {p.conflitos > 0 && <b className="bolha" title="Conflitos">{p.conflitos}</b>}
            </a></li>))}</ul>
          {lista.dados && !itens.length && <Vazio>Nada encontrado</Vazio>}
        </div>
        <div className="estante-pe"><label><input type="checkbox" checked={arquivados} onChange={(e) => setArquivados(e.target.checked)} /> Arquivados</label>{aberta && <Botao pequeno className="so-celular" onClick={() => setAberta(false)}>Fechar</Botao>}</div>
      </aside>
      {id ? <Ficha key={id} id={id} aoMudar={mudou} /> : id === null ? <Vazio>Nenhum produto ainda</Vazio> : <Estado carregando={!inicial.erro} erro={inicial.erro}>{null}</Estado>}
      {novo && <Novo aoFechar={() => { setNovo(false); mudou() }} />}
    </div>
  )
}

type Aba = 'campos' | 'variacoes' | 'composicao' | 'historico'
function Ficha({ id, aoMudar }: { id: number; aoMudar: () => void }) {
  const { busca } = useRota()
  const { dados: f, erro, carregando, recarregar } = useDados<FichaCompleta>(`/api/produtos/${id}`)
  const [origem, setOrigem] = useState<keyof typeof ORIGEM | null>(null)
  if (!f) return <div><Estado carregando={carregando} erro={erro}>{null}</Estado></div>
  const mudou = async () => { await recarregar(); aoMudar() }
  const aba = (busca.get('aba') ?? 'campos') as Aba
  const trocar = (a: Aba) => ir(`/produto/${id}${a === 'campos' ? '' : `?aba=${a}`}`)
  const foco = busca.get('campo')
  const valor = (c: Campo) => f.campos.find((x) => x.campo === c)?.valor ?? null
  const [preco, custo] = [valor('preco') as number | null, valor('custo') as number | null]
  const contas = (Object.keys(ORIGEM) as (keyof typeof ORIGEM)[]).map((o) => [o, f.campos.filter((c) => c.origem === o).length] as const).filter(([, n]) => n > 0)
  const abas = [
    { id: 'campos' as const, rotulo: 'Campos' },
    ...(f.familia ? [{ id: 'variacoes' as const, rotulo: 'Variações', conta: f.familia.variacoes.filter((v) => !v.arquivado).length }] : []),
    ...(f.tipo === 'kit' ? [{ id: 'composicao' as const, rotulo: 'Composição', conta: f.itens.length }] : []),
    { id: 'historico' as const, rotulo: 'Histórico' },
  ]
  const arquivar = async () => { await tentar(() => api(`/api/produtos/${id}/arquivado`, 'PUT', { arquivado: !f.arquivado }), f.arquivado ? 'De volta ao catálogo' : 'Arquivado'); await mudou() }

  return (
    <>
      <article className="etiqueta">
        <header className="etiqueta-topo">
          <div>
            <p><span className="mono">{f.sku}</span><Selo>{TIPO[f.tipo]}</Selo>{f.arquivado && <Selo tom="aviso">Arquivado</Selo>}</p>
            <h1>{f.nome}</h1>
            <div className="origens" role="group" aria-label="Destacar origem">{contas.map(([o, n]) => (
              <button type="button" key={o} className={`origem-${o}`} aria-pressed={origem === o} onClick={() => setOrigem(origem === o ? null : o)}>{ORIGEM[o]} <b>{n}</b></button>))}</div>
          </div>
          {f.tipo !== 'pai' && <CodigoDeBarras gtin={valor('gtin') as string | null} />}
        </header>
        <Abas itens={abas} atual={aba} aoTrocar={trocar} />
        {aba === 'variacoes' && f.familia ? <AbaVariacoes f={f} aoMudar={mudou} />
          : aba === 'composicao' && f.tipo === 'kit' ? <AbaComposicao key={f.versao} f={f} aoMudar={mudou} />
          : aba === 'historico' ? <Historico f={f} />
          : <div className="campos">{GRUPOS.map((g) => (
            <section key={g.titulo} className={`grupo grupo-${g.titulo === 'Embalagem' ? 'caixa' : 'comum'}`}>
              <h2>{g.titulo}{g.titulo === 'Preço' && preco && custo !== null ? <small>margem bruta {pct((preco - custo) / preco)}</small> : null}</h2>
              <div>{g.campos.map((c) => f.campos.find((x) => x.campo === c)).filter((c) => c !== undefined).map((c) => <LinhaCampo key={c.campo} f={f} c={c} focado={foco === c.campo} apagada={origem !== null && c.origem !== origem} aoMudar={mudou} />)}</div>
              {g.titulo === 'Embalagem' && <figure>
                <Caixa c={valor('comprimento') as number | null} l={valor('largura') as number | null} a={valor('altura') as number | null} />
                <figcaption>{f.cubagem.cubico === null ? 'Sem peso cúbico' : <>Cúbico <b>{quilos(f.cubagem.cubico)}</b>{f.cubagem.manda && (f.cubagem.manda === 'cubico' ? ', é o que o frete cobra' : ', o frete cobra o real')}</>}</figcaption>
              </figure>}
            </section>))}</div>}
      </article>
      <aside className="lateral">
        <Cartao className="pend">
          <div className="pend-topo"><Anel valor={f.completude} grande grave={f.pendencias.some((p) => p.grave)} /><div><h2>Pendências</h2><span className="mudo">{f.pendencias.length ? `${f.pendencias.length} em aberto` : 'Cadastro completo'}</span></div></div>
          {f.pendencias.length > 0 && <ul>{f.pendencias.map((p) => (
            <li key={p.codigo} className={p.grave ? 'grave' : ''}>
              <a href={p.alvo ? `#/produto/${p.alvo}` : p.codigo === 'sem_variacao' ? `#/produto/${id}?aba=variacoes` : p.codigo === 'kit_vazio' ? `#/produto/${id}?aba=composicao` : p.onde === 'erp' ? `#/erp?q=${encodeURIComponent(f.sku)}` : `#/produto/${id}?campo=${p.campo ?? ''}`}>{p.texto}<small>{p.onde === 'erp' ? 'No ERP' : p.alvo ? 'Abrir componente' : 'Aqui'}</small></a>
            </li>))}</ul>}
        </Cartao>
        {f.familia && aba !== 'variacoes' && f.familia.variacoes.length > 0 && <Cartao titulo={f.tipo === 'pai' ? 'Variações' : <a href={`#/produto/${f.familia.id}`}>{f.familia.nome}</a>}><Matriz familia={f.familia} atual={id} /></Cartao>}
        {f.usadoEm.length > 0 && <Cartao titulo="Nos kits"><ul className="links">{f.usadoEm.map((k) => <li key={k.id}><a href={`#/produto/${k.id}?aba=composicao`}>{k.nome}</a></li>)}</ul></Cartao>}
        <Cartao>
          <p className="mudo">{f.vinculo ? <>ERP nº {f.vinculo.erpId}<br />Em dia desde {dataHora(f.vinculo.em)}</> : f.tipo === 'pai' ? 'O ERP recebe só as variações' : 'Ainda não está no ERP'}</p>
          <Botao pequeno onClick={() => void arquivar()}>{f.arquivado ? 'Desarquivar' : 'Arquivar'}</Botao>
        </Cartao>
      </aside>
    </>
  )
}

function Historico({ f }: { f: FichaCompleta }) {
  const [campo, setCampo] = useState('')
  const rotulo = (c: string) => (ehCampo(c) ? DEFINICAO[c].rotulo : c === 'composicao' ? 'Composição' : c === 'arquivado' ? 'Arquivado' : 'Criado')
  const texto = (c: string, v: unknown) => (ehCampo(c) ? formatar(DEFINICAO[c].tipo, v as string | number | null) : v === true ? 'sim' : v === false ? 'não' : String(v || 'vazio'))
  const campos = [...new Set(f.historico.map((h) => h.campo))]
  return (
    <div className="aba">
      <select aria-label="Campo" value={campo} onChange={(e) => setCampo(e.target.value)}><option value="">Todos os campos</option>{campos.map((c) => <option key={c} value={c}>{rotulo(c)}</option>)}</select>
      <ol className="historico">{f.historico.filter((h) => !campo || h.campo === campo).map((h) => (
        <li key={h.id}><time dateTime={h.em}>{dataHora(h.em)}</time><div><b>{rotulo(h.campo)}</b> <Selo>{VIA[h.via]}</Selo><p>{h.campo === 'sku' ? <span className="mono">{String(h.para)}</span> : <><del>{texto(h.campo, h.de)}</del> <ins>{texto(h.campo, h.para)}</ins></>}</p></div></li>))}</ol>
    </div>
  )
}
