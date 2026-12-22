import { useState } from 'react'
import { DEFINICAO } from '../../core/campos.ts'
import type { Rodada, TelaSync } from '../../server/rotas-sync.ts'
import { api, useDados } from '../kit/api.ts'
import { dataHora } from '../kit/formato.ts'
import { ir } from '../kit/rota.ts'
import { avisar, Botao, Cartao, Dialogo, Estado, Tabela, tentar, Topo } from '../kit/ui.tsx'
import { MOTIVO } from '../partes/LinhaCampo.tsx'
import { formatar } from '../partes/valor.tsx'

type Linha = TelaSync['linhas'][number]
type Conflito = Extract<Linha, { acao: 'conflito' }>
const ver = (l: Linha, v: Linha['local']) => formatar(DEFINICAO[l.campo].tipo, v)

export function Sincronizacao({ aoMudar }: { aoMudar: () => void }) {
  const t = useDados<TelaSync>('/api/sync')
  const [ocupado, setOcupado] = useState(false)
  const [confirmar, setConfirmar] = useState(false)
  const d = t.dados
  const fazer = async (fn: () => Promise<unknown>, ok?: string) => { setOcupado(true); await tentar(fn, ok); await t.recarregar(); aoMudar(); setOcupado(false) }
  const sincronizar = () => fazer(async () => {
    const r = await api<Omit<Rodada, 'id' | 'em'> & { erros: { sku: string; erro: string }[] }>('/api/sync', 'POST')
    avisar(`${r.enviados} enviados, ${r.recebidos} recebidos, ${r.criados} criados`)
    if (r.falhas) avisar(`${r.falhas} com falha: ${r.erros[0]!.sku}, ${r.erros[0]!.erro}`, 'ruim')
  })
  const conflitos = (d?.linhas ?? []).filter((l): l is Conflito => l.acao === 'conflito')
  const enviar = (d?.linhas ?? []).filter((l) => l.acao === 'enviar')
  const receber = (d?.linhas ?? []).filter((l) => l.acao === 'receber')
  const resolver = (l: Conflito, escolha: 'aqui' | 'erp') => fazer(() => api('/api/sync/resolver', 'POST', { produtoId: l.id, campo: l.campo, escolha, local: l.local, remoto: l.remoto }), 'Resolvido')

  return (
    <>
      <Topo titulo="Sincronização"><Botao tipo="primario" disabled={ocupado || !d} onClick={() => void sincronizar()}>Sincronizar</Botao></Topo>
      {t.erro && <div className="linha-flex"><Botao onClick={() => void t.recarregar()}>Tentar de novo</Botao><Botao onClick={() => ir('/erp')}>Ver ERP</Botao></div>}
      <Estado {...t}>{d && <>
        <div className="ponte">
          <div className="margem margem-aqui"><b>Aqui</b><span>{d.novos.length ? `${d.novos.length} novos para o ERP` : 'Nada novo'}</span></div>
          <div className="vias">
            <div className="via via-ida"><span>enviar</span><b>{enviar.length}</b></div>
            <div className="via via-parada"><span>conflitos</span><b>{conflitos.length}</b></div>
            <div className="via via-volta"><span>receber</span><b>{receber.length}</b></div>
          </div>
          <div className="margem margem-erp"><b>ERP</b><span>{d.soNoErp.length ? `${d.soNoErp.length} só lá` : 'Nada novo'}</span></div>
        </div>
        {conflitos.length > 0 && <Cartao titulo={`Conflitos (${conflitos.length})`} acao={<Botao pequeno disabled={ocupado} onClick={() => setConfirmar(true)}>Dono vence em todos</Botao>}>
          <ul className="conflitos">{conflitos.map((l) => (
            <li key={`${l.id}:${l.campo}`}>
              <div className="cf-quem"><a href={`#/produto/${l.id}`}>{l.nome}</a><small>{DEFINICAO[l.campo].rotulo} · {MOTIVO[l.motivo]}</small></div>
              <button type="button" className="cf-lado cf-aqui" disabled={ocupado} onClick={() => void resolver(l, 'aqui')}><small>Aqui{l.dono === 'aqui' && ' · dono'}</small><b>{ver(l, l.local)}</b></button>
              <div className="cf-base"><small>Antes</small>{l.motivo === 'sem_base' ? 'sem registro' : ver(l, l.base)}</div>
              <button type="button" className="cf-lado cf-erp" disabled={ocupado} onClick={() => void resolver(l, 'erp')}><small>ERP{l.dono === 'erp' && ' · dono'}</small><b>{ver(l, l.remoto)}</b></button>
            </li>))}</ul>
        </Cartao>}
        <div className="grade g2">
          <Cartao titulo="Próxima rodada"><Tabela linhas={[...enviar, ...receber]} chave={(l) => `${l.id}:${l.campo}`} vazio="Tudo em dia" colunas={[
            { titulo: '', ver: (l) => <span className={`seta seta-${l.acao}`} title={l.acao === 'enviar' ? 'Enviar' : 'Receber'}>{l.acao === 'enviar' ? '→' : '←'}</span>, largura: '1%' },
            { titulo: 'Produto', ver: (l) => <><a href={`#/produto/${l.id}`}>{l.nome}</a><small>{DEFINICAO[l.campo].rotulo}</small></> },
            { titulo: 'Fica', num: true, ver: (l) => { const [de, para] = l.acao === 'enviar' ? [l.remoto, l.local] : [l.local, l.remoto]; return DEFINICAO[l.campo].tipo === 'longo' ? 'texto novo' : <>{ver(l, para)}<small>era {ver(l, de)}</small></> } },
          ]} /></Cartao>
          <div className="pilha">
            {(d.soNoErp.length > 0 || d.sumiram.length > 0 || d.recusados.length > 0) && <Cartao titulo="Precisa de você"><ul className="avulsos">
              {d.soNoErp.map((s) => <li key={`s${s.id}`}><span>{s.nome || s.sku}<small>Só no ERP</small></span><Botao pequeno disabled={ocupado} onClick={() => void fazer(() => api('/api/sync/trazer', 'POST', { erpId: s.id }), 'Trazido')}>Trazer</Botao></li>)}
              {d.sumiram.map((s) => <li key={`x${s.id}`}><span>{s.nome}<small>Sumiu do ERP</small></span><Botao pequeno disabled={ocupado} onClick={() => void fazer(() => api('/api/sync/desvincular', 'POST', { produtoId: s.id }), 'Será recriado na próxima rodada')}>Recriar</Botao></li>)}
              {d.recusados.map((r) => <li key={`r${r.id}${r.campo}`}><span>{r.nome}<small>No ERP: {r.bruto}. {r.erro}</small></span><Botao pequeno onClick={() => ir(`/erp?q=${encodeURIComponent(r.sku)}`)}>Ver no ERP</Botao></li>)}
            </ul></Cartao>}
            <Cartao titulo="Rodadas"><Tabela linhas={d.rodadas} chave={(r) => r.id} vazio="Nenhuma ainda" colunas={[
              { titulo: 'Quando', ver: (r) => dataHora(r.em) }, { titulo: 'Env.', num: true, ver: (r) => r.enviados }, { titulo: 'Rec.', num: true, ver: (r) => r.recebidos },
              { titulo: 'Novos', num: true, ver: (r) => r.criados }, { titulo: 'Confl.', num: true, ver: (r) => r.conflitos }, { titulo: 'Falhas', num: true, ver: (r) => <span className={r.falhas ? 'tom-ruim' : ''}>{r.falhas}</span> }]} /></Cartao>
          </div>
        </div>
        {confirmar && <Dialogo titulo="Dono vence em todos" aoFechar={() => setConfirmar(false)} pe={<><Botao onClick={() => setConfirmar(false)}>Cancelar</Botao><Botao tipo="primario" onClick={() => { setConfirmar(false); void fazer(async () => {
          const r = await api<{ resolvidos: number; erros: string[] }>('/api/sync/dono-vence', 'POST')
          avisar(`${r.resolvidos} resolvidos`)
          if (r.erros[0]) avisar(r.erros[0], 'ruim')
        }) }}>Resolver {conflitos.length}</Botao></>}><p>O valor do outro lado será descartado em {conflitos.length === 1 ? 'um campo' : `${conflitos.length} campos`}.</p></Dialogo>}
      </>}</Estado>
    </>
  )
}
