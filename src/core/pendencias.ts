import type { Campo, Lado } from './campos.ts'
import type { Ficha, Tipo } from './catalogo.ts'
import { densidadeEstranha } from './cubagem.ts'
import { gtinInterno } from './gtin.ts'

export interface Pendencia { codigo: string; texto: string; campo: Campo | null; grave: boolean; onde: Lado; alvo: number | null }
export interface Avaliacao { pendencias: Pendencia[]; completude: number }
interface Contexto { tipo: Tipo; ficha: Ficha; variacoes: number; unidadesKit: number; itemArquivado: number | null }

/** Cada checagem tem um peso; completude é o peso das que passaram sobre o total que se aplica ao tipo. */
export function avaliar({ tipo, ficha: f, variacoes, unidadesKit, itemArquivado }: Contexto): Avaliacao {
  const pendencias: Pendencia[] = []
  let total = 0
  let feito = 0
  const checar = (peso: number, campo: Campo | null, grave: boolean, falha: [codigo: string, texto: string] | null, alvo: number | null = null) => {
    total += peso
    if (!falha) { feito += peso; return }
    const dono = campo ? f[campo].dono : 'aqui'
    pendencias.push({ codigo: falha[0], texto: falha[1], campo, grave, onde: dono === 'erp' ? 'erp' : 'aqui', alvo })
  }
  const v = (c: Campo) => f[c].valor
  const texto = (c: Campo) => (v(c) as string | null) ?? ''
  const falta = (c: Campo, codigo: string, rotulo: string): [string, string] | null => (v(c) === null ? [codigo, rotulo] : null)

  checar(2, 'nome', !texto('nome'), !texto('nome') ? ['sem_nome', 'Sem nome'] : texto('nome').length < 12 ? ['nome_curto', 'Nome curto'] : null)
  checar(1, 'categoria', true, falta('categoria', 'sem_categoria', 'Sem categoria'))
  checar(1, 'marca', false, falta('marca', 'sem_marca', 'Sem marca'))
  checar(2, 'descricao', false, !texto('descricao') ? ['sem_descricao', 'Sem descrição'] : texto('descricao').length < 60 ? ['descricao_curta', 'Descrição curta'] : null)

  if (tipo === 'pai') {
    checar(2, null, true, variacoes ? null : ['sem_variacao', 'Sem variações'])
  } else {
    const gtin = texto('gtin')
    checar(2, 'gtin', tipo !== 'kit', !gtin ? ['sem_gtin', 'Sem GTIN'] : gtinInterno(gtin) ? ['gtin_interno', 'GTIN de uso interno'] : null)
    checar(2, 'ncm', true, falta('ncm', 'sem_ncm', 'Sem NCM'))
    checar(2, 'custo', true, falta('custo', 'sem_custo', tipo === 'kit' && unidadesKit ? 'Componente sem custo' : 'Sem custo'), f.custo.faltam?.[0] ?? null)
    const [preco, custo] = [v('preco') as number | null, v('custo') as number | null]
    checar(2, 'preco', true, !preco ? ['sem_preco', 'Sem preço'] : custo !== null && preco <= custo ? ['preco_baixo', 'Preço não cobre o custo'] : null)
    checar(1, 'peso', true, falta('peso', 'sem_peso', tipo === 'kit' && unidadesKit ? 'Componente sem peso' : 'Sem peso'), f.peso.faltam?.[0] ?? null)
    const medida = (['comprimento', 'largura', 'altura'] as const).find((c) => v(c) === null)
    checar(2, medida ?? 'comprimento', true, medida ? ['sem_medidas', 'Medidas incompletas'] : null)
    const medidas = { comprimento: v('comprimento'), largura: v('largura'), altura: v('altura'), peso: v('peso') }
    checar(1, 'peso', false, densidadeEstranha(medidas) ? ['densidade', 'Peso não combina com as medidas'] : null)
  }
  if (tipo === 'kit') {
    checar(2, null, true, unidadesKit < 2 ? ['kit_vazio', 'Kit com menos de 2 unidades'] : null)
    checar(1, null, true, itemArquivado !== null ? ['kit_arquivado', 'Componente arquivado'] : null, itemArquivado)
  }
  pendencias.sort((a, b) => Number(b.grave) - Number(a.grave))
  // Arredonda para baixo: 100% só quando não falta nada.
  return { pendencias, completude: Math.floor((feito / total) * 100) }
}
