import { useEffect } from 'react'
import { useDados } from './kit/api.ts'
import { ir, useRota } from './kit/rota.ts'
import { Botao, Casca, Vazio } from './kit/ui.tsx'
import { Ajustes } from './telas/Ajustes.tsx'
import { Erp } from './telas/Erp.tsx'
import { Pendencias } from './telas/Pendencias.tsx'
import { Planilha } from './telas/Planilha.tsx'
import { Produto } from './telas/Produto.tsx'
import { Sincronizacao } from './telas/Sincronizacao.tsx'

export function App() {
  const { caminho, partes } = useRota()
  const resumo = useDados<{ conflitos: number; pendencias: number }>('/api/resumo')
  const mudou = () => void resumo.recarregar()
  useEffect(() => scrollTo(0, 0), [caminho])
  const tela = partes[0] ?? 'produto'
  return (
    <Casca nome="Cadastro" itens={[
      { para: tela === 'produto' ? caminho : '/', rotulo: 'Produtos' },
      { para: '/pendencias', rotulo: 'Pendências', conta: resumo.dados?.pendencias },
      { para: '/sincronizacao', rotulo: 'Sincronização', conta: resumo.dados?.conflitos },
      { para: '/planilha', rotulo: 'Planilha' }, { para: '/erp', rotulo: 'ERP simulado' }, { para: '/ajustes', rotulo: 'Ajustes' },
    ]}>
      {tela === 'produto' ? <Produto aoMudar={mudou} /> : tela === 'pendencias' ? <Pendencias /> : tela === 'sincronizacao' ? <Sincronizacao aoMudar={mudou} />
        : tela === 'planilha' ? <Planilha aoMudar={mudou} /> : tela === 'erp' ? <Erp /> : tela === 'ajustes' ? <Ajustes /> : <Vazio><p>Página não encontrada</p><br /><Botao onClick={() => ir('/')}>Ir para Produtos</Botao></Vazio>}
    </Casca>
  )
}
