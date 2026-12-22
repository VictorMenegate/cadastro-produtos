import { useEffect, useState } from 'react'
import { DEFINICAO } from '../../core/campos.ts'
import type { LinhaPlano, PlanoPlanilha } from '../../core/planilha.ts'
import { api } from '../kit/api.ts'
import { ir, useRota } from '../kit/rota.ts'
import { avisar, Botao, Cartao, Selo, Tabela, tentar, Topo, type Tom } from '../kit/ui.tsx'
import { formatar } from '../partes/valor.tsx'

const EXEMPLO = `sku;tipo;sku_pai;cor;tamanho;nome;categoria;gtin;preco;custo;peso_kg;altura_cm;estoque
MOC-MOH8-001;;;;;;;;259,90;;0,565;;12
ACE-CADE-001;;;;;;;7890000001113;16,90;4,10;;;80
TRE-CONE-001;simples;;;;Cone de agilidade 23 cm;Treino;;12,90;;0,12;23;200
VES-BON-001;pai;;;;Boné Ritmo aba curva;Vestuário;;59,90;;0,09;12;
VES-BON-001-PRE;;VES-BON-001;Preto;;;;;;;;;25
VES-BON-001-COR;;VES-BON-001;Coral;;;;;;;;;25
HID-SQF5-001;;;;;;;7890000001014;34,90;;;;40
TRE-CORD-009;simples;;;;Corda naval 9 m;Treino;7890000009999;389,00;;9,5;;3
VES-CAR-001-VER-M;;VES-CAR-002;Verde;M;;;;;;;;10
`
const ACAO: Record<LinhaPlano['acao'], [string, Tom]> = { criar: ['Criar', 'bom'], alterar: ['Alterar', 'destaque'], igual: ['Igual', 'neutro'], erro: ['Erro', 'ruim'] }

export function Planilha({ aoMudar }: { aoMudar: () => void }) {
  const exemplo = useRota().busca.has('exemplo')
  const [texto, setTexto] = useState('')
  const [plano, setPlano] = useState<(PlanoPlanilha & { assinatura: string }) | null>(null)
  const [filtro, setFiltro] = useState<LinhaPlano['acao'] | null>(null)
  const [ocupado, setOcupado] = useState(false)
  async function conferir(t: string) {
    setTexto(t); setFiltro(null)
    await tentar(async () => setPlano(await api('/api/planilha/previa', 'POST', { texto: t })))
  }
  useEffect(() => { if (exemplo) void conferir(EXEMPLO) }, [exemplo])
  async function abrir(arquivo: File | undefined) {
    if (!arquivo) return
    const bytes = await arquivo.arrayBuffer()
    // Excel antigo salva em Windows-1252, que não é UTF-8 válido.
    let t: string
    try { t = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { t = new TextDecoder('windows-1252').decode(bytes) }
    await conferir(t)
  }
  async function aplicar() {
    setOcupado(true)
    const ok = await tentar(async () => { const r = await api<{ criados: number; alterados: number }>('/api/planilha/aplicar', 'POST', { texto, assinatura: plano!.assinatura }); avisar(`${r.criados} criados, ${r.alterados} alterados`) })
    if (ok) { setPlano(null); setTexto(''); aoMudar(); if (exemplo) ir('/planilha') } else await conferir(texto)
    setOcupado(false)
  }
  const exportar = () => tentar(async () => {
    const { csv } = await api<{ csv: string }>('/api/planilha')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    Object.assign(document.createElement('a'), { href: url, download: 'produtos.csv' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  })
  const conta = (a: LinhaPlano['acao']) => plano?.linhas.filter((l) => l.acao === a).length ?? 0
  const uteis = conta('criar') + conta('alterar')
  return (
    <>
      <Topo titulo="Planilha">
        <Botao onClick={() => void exportar()}>Exportar</Botao>
        {plano && !plano.erro && <><Botao onClick={() => { setPlano(null); if (exemplo) ir('/planilha') }}>Trocar</Botao><Botao tipo="primario" disabled={!uteis || ocupado} onClick={() => void aplicar()}>Aplicar {uteis} {uteis === 1 ? 'linha' : 'linhas'}</Botao></>}
      </Topo>
      {!plano || plano.erro ? (
        <Cartao titulo="Importar CSV" acao={<Botao pequeno onClick={() => void conferir(EXEMPLO)}>Usar exemplo</Botao>}>
          <div className="importar" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void abrir(e.dataTransfer.files[0]) }}>
            <label className="soltar"><b>Escolher arquivo</b><span>ou solte aqui</span><input type="file" accept=".csv,.txt,text/csv" onChange={(e) => { void abrir(e.target.files?.[0]); e.target.value = '' }} /></label>
            <textarea rows={8} className="mono" aria-label="Conteúdo do CSV" placeholder={'sku;nome;preco;peso_kg\nABC-001;Apito;9,90;0,03'} value={texto} onChange={(e) => setTexto(e.target.value)} />
            {plano?.erro && <div className="erro" role="alert">{plano.erro}</div>}
            <div><Botao tipo="primario" disabled={!texto.trim()} onClick={() => void conferir(texto)}>Conferir</Botao></div>
          </div>
        </Cartao>
      ) : (
        <Cartao titulo={<div className="origens">{(Object.keys(ACAO) as LinhaPlano['acao'][]).filter(conta).map((a) => <button type="button" key={a} className={`pl-${a}`} aria-pressed={filtro === a} onClick={() => setFiltro(filtro === a ? null : a)}>{ACAO[a][0]} <b>{conta(a)}</b></button>)}</div>}
          acao={plano.ignoradas.length > 0 && <small className="mudo">Sem uso: {plano.ignoradas.join(', ')}</small>}>
          <Tabela linhas={plano.linhas.filter((l) => !filtro || l.acao === filtro)} chave={(l) => l.linha} colunas={[
            { titulo: 'Linha', num: true, ver: (l) => l.linha, largura: '1%' },
            { titulo: '', ver: (l) => <Selo tom={ACAO[l.acao][1]}>{ACAO[l.acao][0]}</Selo>, largura: '1%' },
            { titulo: 'Produto', ver: (l) => <>{l.nome || [l.novo?.cor, l.novo?.tamanho].filter(Boolean).join(' ') || 'Sem nome'}<small className="mono">{l.sku}</small></> },
            { titulo: 'Mudanças', ver: (l) => <div className="mudancas">
              {l.erros.map((e) => <span key={e} className="tom-ruim">{e}</span>)}
              {l.acao !== 'erro' && l.mudancas.map((m) => { const { rotulo, tipo } = DEFINICAO[m.campo]; return <span key={m.campo}><em>{rotulo}</em> {m.de !== null && <del>{formatar(tipo, m.de)}</del>} <ins>{formatar(tipo, m.para)}</ins></span> })}
              {l.avisos.map((a) => <span key={a} className="tom-aviso">{a}, ignorado</span>)}
            </div> },
          ]} />
        </Cartao>
      )}
    </>
  )
}
