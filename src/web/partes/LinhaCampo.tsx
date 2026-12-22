import { useEffect, useRef, useState } from 'react'
import type { FichaCompleta } from '../../server/app.ts'
import { api } from '../kit/api.ts'
import { avisar, Botao, Dialogo, tentar } from '../kit/ui.tsx'
import { deEdicao, formatar, paraEdicao, UNIDADE } from './valor.tsx'

export type CampoVisto = FichaCompleta['campos'][number]
export const ORIGEM = { aqui: 'Aqui', erp: 'ERP', herdado: 'Herdado', calculado: 'Calculado' } as const
export const MOTIVO = { dois_lados: 'Mudou nos dois lados', fora_do_dono: 'Mudou fora do dono', sem_base: 'Nunca bateram' } as const

export function LinhaCampo({ f, c, apagada, focado, aoMudar }: { f: FichaCompleta; c: CampoVisto; apagada: boolean; focado: boolean; aoMudar: () => Promise<void> }) {
  const [texto, setTexto] = useState<string | null>(null)
  const [donos, setDonos] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const linha = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!focado) return
    linha.current?.scrollIntoView({ block: 'center' })
    if (c.editavel) setTexto(paraEdicao(c.tipo, c.valor))
  // Só ao chegar pela pendência; a recarga da ficha não pode reabrir a edição.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focado])

  async function gravar(valor: CampoVisto['valor']) {
    setSalvando(true)
    const ok = await tentar(() => api(`/api/produtos/${f.id}`, 'PATCH', { versao: f.versao, campos: { [c.campo]: valor } }))
    if (ok) setTexto(null)
    await aoMudar()
    setSalvando(false)
  }
  function enviar() {
    const r = deEdicao(c.campo, c.tipo, texto!)
    if (!r.ok) { avisar(r.erro, 'ruim'); return }
    if (r.valor === c.valor) { setTexto(null); return }
    void gravar(r.valor)
  }
  async function resolver(escolha: 'aqui' | 'erp') {
    await tentar(() => api('/api/sync/resolver', 'POST', { produtoId: f.id, campo: c.campo, escolha, local: c.valor, remoto: c.remoto }), 'Resolvido')
    await aoMudar()
  }
  async function trocarDono(dono: 'aqui' | 'erp') {
    if (await tentar(() => api(`/api/produtos/${f.id}/dono`, 'PUT', { campo: c.campo, dono }))) setDonos(false)
    await aoMudar()
  }
  const tecla = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') setTexto(null)
    if (e.key === 'Enter' && (c.tipo !== 'longo' || e.ctrlKey || e.metaKey)) { e.preventDefault(); enviar() }
  }
  const comum = { value: texto ?? '', autoFocus: true, 'aria-label': c.rotulo, onKeyDown: tecla, disabled: salvando }
  const podeHerdar = f.tipo === 'variacao' && c.campo !== 'gtin' && c.proprio && c.editavel

  return (
    <div ref={linha} className={`lc origem-${c.origem} ${apagada ? 'lc-apagada' : ''} ${c.estado === 'conflito' ? 'lc-conflito' : ''} ${c.tipo === 'longo' ? 'lc-longa' : ''}`}>
      <span className="lc-rotulo">{c.rotulo}</span>
      {texto !== null ? (
        <form className="lc-edicao" onSubmit={(e) => { e.preventDefault(); enviar() }}>
          {c.tipo === 'longo' ? <textarea rows={4} {...comum} onChange={(e) => setTexto(e.target.value)} />
            : <label className="com-unidade">{UNIDADE[c.tipo] && <span>{UNIDADE[c.tipo]}</span>}<input {...comum} inputMode={['dinheiro', 'medida'].includes(c.tipo) ? 'decimal' : ['peso', 'gtin', 'ncm'].includes(c.tipo) ? 'numeric' : 'text'} onChange={(e) => setTexto(e.target.value)} /></label>}
          <div className="linha-flex">
            <Botao type="submit" tipo="primario" pequeno disabled={salvando}>Salvar</Botao>
            <Botao pequeno onClick={() => setTexto(null)}>Cancelar</Botao>
            {podeHerdar && <Botao pequeno tipo="fantasma" onClick={() => void gravar(null)}>Voltar a herdar</Botao>}
          </div>
        </form>
      ) : c.editavel ? (
        <button type="button" className={`lc-valor ${c.valor === null ? 'lc-vazio' : ''}`} title="Editar" onClick={() => setTexto(paraEdicao(c.tipo, c.valor))}>{formatar(c.tipo, c.valor)}</button>
      ) : (
        <span className={`lc-valor ${c.valor === null ? 'lc-vazio' : ''}`}>{formatar(c.tipo, c.valor)}{c.faltam.length > 0 && <small>Falta em {c.faltam.map((x, i) => <span key={x.id}>{i > 0 && ', '}<a href={`#/produto/${x.id}`}>{x.sku}</a></span>)}</small>}</span>
      )}
      <span className="lc-fim">
        {c.estado === 'enviar' && <span className="lc-enviar" title="Vai para o ERP na próxima rodada">a enviar</span>}
        {c.dono === 'calculado' ? <span className="lc-origem">{ORIGEM[c.origem]}</span>
          : <button type="button" className="lc-origem" title="Trocar o dono" onClick={() => setDonos(true)}>{ORIGEM[c.origem]}{c.excecao && '*'}</button>}
      </span>
      {c.estado === 'conflito' && (
        <div className="lc-disputa">
          <em>{c.motivo && MOTIVO[c.motivo]}</em>
          <Botao pequeno onClick={() => void resolver('aqui')}>Aqui: <b>{formatar(c.tipo, c.valor)}</b></Botao>
          <Botao pequeno onClick={() => void resolver('erp')}>ERP: <b>{formatar(c.tipo, c.remoto)}</b></Botao>
        </div>
      )}
      {donos && (
        <Dialogo titulo={`Dono de ${c.rotulo}`} aoFechar={() => setDonos(false)}>
          <p className="mudo">Só o dono muda o campo sem perguntar. Vale para {f.sku}.</p>
          <div className="linha-flex">
            {(['aqui', 'erp'] as const).map((d) => <Botao key={d} tipo={c.dono === d ? 'primario' : 'comum'} aria-pressed={c.dono === d} onClick={() => void trocarDono(d)}>{ORIGEM[d]}</Botao>)}
            {c.excecao && <span className="mudo">Exceção ao padrão</span>}
          </div>
        </Dialogo>
      )}
    </div>
  )
}
