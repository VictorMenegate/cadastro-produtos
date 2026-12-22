import { useEffect, useState } from 'react'
import { CAMPOS, DEFINICAO } from '../../core/campos.ts'
import { FATORES } from '../../core/cubagem.ts'
import { gerarSku, validarPadrao, type TipoPadrao } from '../../core/sku.ts'
import type { TelaAjustes } from '../../server/app.ts'
import { api, useDados } from '../kit/api.ts'
import { Botao, Campo, Cartao, Estado, tentar, Topo } from '../kit/ui.tsx'
import { ORIGEM } from '../partes/LinhaCampo.tsx'
import { quilos } from '../partes/valor.tsx'

const PADROES: { chave: 'padraoProduto' | 'padraoVariacao' | 'padraoKit'; rotulo: string; tipo: TipoPadrao; dados: Parameters<typeof gerarSku>[1] }[] = [
  { chave: 'padraoProduto', rotulo: 'Produto', tipo: 'produto', dados: { categoria: 'Hidratação', marca: 'Serra Alta', nome: 'Garrafa térmica 750 ml' } },
  { chave: 'padraoVariacao', rotulo: 'Variação', tipo: 'variacao', dados: { categoria: 'Vestuário', marca: 'Margem', nome: 'Camiseta Ritmo', pai: 'VES-CAR-001', cor: 'Azul-marinho', tamanho: 'M' } },
  { chave: 'padraoKit', rotulo: 'Kit', tipo: 'kit', dados: { categoria: 'Kits', marca: 'Pulso', nome: 'Kit treino em casa' } },
]
const CAIXA = 300 * 200 * 150

export function Ajustes() {
  const t = useDados<TelaAjustes>('/api/ajustes')
  const [v, setV] = useState<TelaAjustes | null>(null)
  useEffect(() => { if (t.dados) setV(t.dados) }, [t.dados])
  const mudou = v && JSON.stringify(v) !== JSON.stringify(t.dados)
  const salvar = async () => { if (await tentar(() => api('/api/ajustes', 'PUT', v), 'Ajustes salvos')) await t.recarregar() }
  return (
    <>
      <Topo titulo="Ajustes">{mudou && <Botao onClick={() => setV(t.dados!)}>Desfazer</Botao>}<Botao tipo="primario" disabled={!mudou} onClick={() => void salvar()}>Salvar</Botao></Topo>
      <Estado {...t}>{v && <div className="grade g2">
        <Cartao titulo="Dono de cada campo"><ul className="donos">{CAMPOS.map((c) => (
          <li key={c} className={`origem-${v.donos[c]}`}><span>{DEFINICAO[c].rotulo}</span><div className="segmento" role="group" aria-label={`Dono de ${DEFINICAO[c].rotulo}`}>{(['aqui', 'erp'] as const).map((d) => <button type="button" key={d} aria-pressed={v.donos[c] === d} onClick={() => setV({ ...v, donos: { ...v.donos, [c]: d } })}>{ORIGEM[d]}</button>)}</div></li>))}</ul></Cartao>
        <div className="pilha">
          <Cartao titulo="Padrão de SKU"><div className="pilha">
            {PADROES.map((p) => { const r = validarPadrao(v[p.chave], p.tipo); return (
              <Campo key={p.chave} rotulo={p.rotulo}>{(id) => <><input id={id} className="mono" value={v[p.chave]} maxLength={60} onChange={(e) => setV({ ...v, [p.chave]: e.target.value })} />{r.ok ? <small>{p.dados.nome} {p.dados.cor} {p.dados.tamanho} vira <b className="mono">{gerarSku(r.valor, p.dados, new Set())}</b></small> : <small className="tom-ruim">{r.erro}</small>}</>}</Campo>) })}
            <p className="mudo pecas">{['{CAT}', '{MARCA}', '{NOME}', '{SEQ}', '{PAI}', '{COR}', '{TAM}'].map((x) => <code key={x}>{x}</code>)} e <code>:3</code> para o tamanho</p>
          </div></Cartao>
          <Cartao titulo="Peso cúbico"><div className="fatores" role="radiogroup" aria-label="Fator">{FATORES.map((f) => (
            <label key={f}><input type="radio" name="fator" checked={v.fator === f} onChange={() => setV({ ...v, fator: f })} /><span><b>{f}</b> cm³ por kg<small>Caixa de 30 × 20 × 15 cm: {quilos(Math.ceil(CAIXA / f))}</small></span></label>))}</div></Cartao>
        </div>
      </div>}</Estado>
    </>
  )
}
