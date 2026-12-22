import { describe, expect, test } from 'vitest'
import { normalizar, porCampo, vazios, type Campo, type Donos, type Valores } from '../src/core/campos.ts'
import { montarCatalogo, type DadosCatalogo, type Produto } from '../src/core/catalogo.ts'
import { cubagem, densidadeEstranha } from '../src/core/cubagem.ts'
import { deErp, paraErp } from '../src/core/erp.ts'
import { barras, digitoGtin, gtinInterno, normalizarGtin } from '../src/core/gtin.ts'
import { acharCiclo, explodir, somar, type ItemKit } from '../src/core/kit.ts'
import { compararTamanhos, cruzar } from '../src/core/matriz.ts'
import { avaliar } from '../src/core/pendencias.ts'
import { abreviar, gerarSku, validarPadrao } from '../src/core/sku.ts'
import { pontuar } from '../src/core/texto.ts'

const donos: Donos = porCampo((c) => (c === 'ncm' || c === 'custo' ? 'erp' : 'aqui'))
const prod = (id: number, tipo: Produto['tipo'], valores: Partial<Valores> = {}, extra: Partial<Produto> = {}): Produto =>
  ({ id, tipo, sku: `S${id}`, paiId: null, cor: '', tamanho: '', arquivado: false, versao: 1, valores: { ...vazios(), ...valores }, ...extra })
const cat = (d: Partial<DadosCatalogo>) => montarCatalogo({ produtos: [], itens: [], donos, excecoes: [], ...d })

describe('GTIN', () => {
  test.each([['4006381333931', '4006381333931'], ['73513537', '73513537'], ['036000291452', '0036000291452'], ['04006381333931', '4006381333931'], ['14006381333938', '14006381333938'], [' 4006381-333931 ', '4006381333931']])('%s vira %s', (a, b) => {
    expect(normalizarGtin(a)).toEqual({ ok: true, valor: b })
  })
  test.each([['4006381333930', 'dígito final não confere, seria 1'], ['400638133393', 'dígito final não confere'], ['12345', '8, 12, 13 ou 14'], ['40063813E3931', 'só números'], ['0000000000000', 'zerado']])('recusa %s', (a, erro) => {
    const r = normalizarGtin(a)
    expect(r.ok ? '' : r.erro).toContain(erro)
  })
  test('troca de um dígito qualquer é sempre pega', () => {
    const bom = '4006381333931'
    for (let i = 0; i < bom.length; i++) for (let d = 0; d < 10; d++) {
      const t = bom.slice(0, i) + d + bom.slice(i + 1)
      expect(normalizarGtin(t).ok).toBe(t === bom)
    }
  })
  test('faixas internas', () => {
    expect(gtinInterno('2000000000152')).toBe(true)
    expect(gtinInterno('0212345678900')).toBe(true)
    expect(gtinInterno('7890000001065')).toBe(false)
    expect(gtinInterno('02345678')).toBe(true)
    expect(gtinInterno('73513537')).toBe(false)
  })
  test('barras do EAN-13 e do EAN-8', () => {
    expect(barras('4006381333931')).toBe('10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101')
    expect(barras('73513537')).toHaveLength(67)
    expect(barras('14006381333938')).toBeNull()
  })
  test('dígito zero quando a soma já é múltipla de dez', () => expect(digitoGtin('0000000')).toBe(0))
})

describe('normalizar', () => {
  test('espaços, vazio e quebras', () => {
    expect(normalizar('nome', '  Bola   azul ')).toEqual({ ok: true, valor: 'Bola azul' })
    expect(normalizar('nome', '   ')).toEqual({ ok: true, valor: null })
    expect(normalizar('descricao', 'a\r\nb  c ')).toEqual({ ok: true, valor: 'a\nb  c' })
    expect(normalizar('ncm', '6109.90.00')).toEqual({ ok: true, valor: '61099000' })
  })
  test.each([['preco', 1.5], ['preco', -1], ['preco', '10'], ['peso', 0], ['peso', Number.NaN], ['altura', 10_001], ['ncm', '123'], ['nome', 'x'.repeat(121)], ['nome', 5]] as [Campo, unknown][])('recusa %s = %s', (c, v) => {
    expect(normalizar(c, v).ok).toBe(false)
  })
  test('preço zero é valor, peso zero não', () => expect(normalizar('preco', 0)).toEqual({ ok: true, valor: 0 }))
})

describe('cubagem', () => {
  const m = { comprimento: 300, largura: 200, altura: 100, peso: 500 }
  test('cobra o maior entre real e cúbico', () => {
    expect(cubagem(m, 6000)).toEqual({ cubico: 1000, cobrado: 1000, manda: 'cubico' })
    expect(cubagem({ ...m, peso: 1500 }, 6000)).toEqual({ cubico: 1000, cobrado: 1500, manda: 'real' })
    expect(cubagem(m, 3333).cubico).toBe(1801)
  })
  test('sem uma medida não há cúbico; sem peso não há cobrado', () => {
    expect(cubagem({ ...m, altura: null }, 6000)).toEqual({ cubico: null, cobrado: null, manda: null })
    expect(cubagem({ ...m, peso: null }, 6000)).toEqual({ cubico: 1000, cobrado: null, manda: null })
  })
  test('unidade trocada aparece como densidade estranha', () => {
    expect(densidadeEstranha(m)).toBe(false)
    expect(densidadeEstranha({ ...m, peso: 2 })).toBe(true)
    expect(densidadeEstranha({ comprimento: 30, largura: 20, altura: 10, peso: 500 })).toBe(true)
    expect(densidadeEstranha({ ...m, peso: null })).toBe(false)
  })
})

describe('kit', () => {
  const de = (g: Record<number, ItemKit[]>) => (id: number) => g[id] ?? []
  const i = (itemId: number, qtd = 1) => ({ itemId, qtd })
  test('ciclo direto e indireto, com o caminho', () => {
    expect(acharCiclo(1, [i(1)], de({}))).toEqual([1, 1])
    expect(acharCiclo(1, [i(9), i(2)], de({ 2: [i(3)], 3: [i(1)] }))).toEqual([1, 2, 3, 1])
  })
  test('componente repetido por dois caminhos não é ciclo', () => {
    expect(acharCiclo(1, [i(2), i(3)], de({ 2: [i(4)], 3: [i(4)] }))).toBeNull()
  })
  test('losango profundo não explode em tempo', () => {
    const g: Record<number, ItemKit[]> = {}
    for (let n = 2; n < 60; n++) g[n] = [i(n + 1), i(n + 1000)]
    for (let n = 1002; n < 1060; n++) g[n] = [i(n - 1000 + 1)]
    expect(acharCiclo(1, [i(2)], de(g))).toBeNull()
  })
  test('explode kits internos multiplicando as quantidades', () => {
    expect([...explodir(1, de({ 1: [i(2, 2), i(5, 1)], 2: [i(5, 3), i(6, 1)] }))]).toEqual([[5, 7], [6, 2]])
  })
  test('soma parcial não vale', () => {
    const v = (id: number) => (id === 3 ? null : id * 100)
    expect(somar([i(1, 2), i(2)], v)).toEqual({ total: 400, faltam: [] })
    expect(somar([i(1, 2), i(3)], v)).toEqual({ total: null, faltam: [3] })
    expect(somar([], v)).toEqual({ total: null, faltam: [] })
  })
})

describe('ficha', () => {
  const pai = prod(1, 'pai', { nome: 'Camiseta', marca: 'M', preco: 5000 })
  const filha = prod(2, 'variacao', { gtin: '4006381333931', custo: 2000, preco: 5500 }, { paiId: 1, cor: 'Preto', tamanho: 'G' })
  test('origem: herdado, próprio, do ERP e vazio', () => {
    const f = cat({ produtos: [pai, filha] }).ficha(2)
    expect(f.nome).toMatchObject({ valor: 'Camiseta Preto G', origem: 'herdado', editavel: true })
    expect(f.marca).toMatchObject({ valor: 'M', origem: 'herdado' })
    expect(f.preco).toMatchObject({ valor: 5500, origem: 'aqui' })
    expect(f.custo).toMatchObject({ valor: 2000, origem: 'erp', editavel: false })
    expect(f.categoria).toMatchObject({ valor: null, origem: 'aqui' })
  })
  test('GTIN nunca é herdado nem editável no pai', () => {
    const c = cat({ produtos: [prod(1, 'pai', { nome: 'x', gtin: '4006381333931' }), prod(2, 'variacao', {}, { paiId: 1, cor: 'A' })] })
    expect(c.ficha(2).gtin.valor).toBeNull()
    expect(c.ficha(1).gtin.editavel).toBe(false)
  })
  test('exceção de dono vale só para o produto', () => {
    const c = cat({ produtos: [prod(1, 'simples'), prod(2, 'simples')], excecoes: [{ produtoId: 1, campo: 'custo', dono: 'aqui' }] })
    expect(c.ficha(1).custo).toMatchObject({ dono: 'aqui', excecao: true, editavel: true })
    expect(c.ficha(2).custo).toMatchObject({ dono: 'erp', excecao: false, editavel: false })
  })
  test('kit de kit soma custo e peso, inclusive peso herdado; falta sobe', () => {
    const produtos = [prod(1, 'pai', { nome: 'x', peso: 100 }), prod(2, 'variacao', { custo: 1000 }, { paiId: 1, cor: 'A' }), prod(3, 'simples', { custo: 300, peso: 50 }), prod(4, 'kit', { custo: 9 }), prod(5, 'kit'), prod(6, 'simples', { peso: 10 }), prod(7, 'kit')]
    const c = cat({ produtos, itens: [{ kitId: 4, itemId: 2, qtd: 2 }, { kitId: 4, itemId: 3, qtd: 1 }, { kitId: 5, itemId: 4, qtd: 3 }, { kitId: 7, itemId: 5, qtd: 1 }, { kitId: 7, itemId: 6, qtd: 1 }] })
    expect(c.ficha(4).custo).toMatchObject({ valor: 2300, origem: 'calculado', dono: 'calculado', editavel: false })
    expect(c.ficha(5).custo.valor).toBe(6900)
    expect(c.ficha(5).peso.valor).toBe(750)
    expect(c.ficha(7).custo).toMatchObject({ valor: null, faltam: [6] })
    expect(c.kitsCom(4)).toEqual([5])
  })
})

describe('SKU', () => {
  test('abreviação separa nomes que começam igual', () => {
    expect(abreviar('Azul-marinho', 3)).toBe('AZM')
    expect(abreviar('Azul claro', 3)).toBe('AZC')
    expect(abreviar('Preto', 3)).toBe('PRE')
    expect(abreviar('Corda de pular', 4)).toBe('CORP')
    expect(abreviar('Calção', 3)).toBe('CAL')
    expect(abreviar('34/36')).toBe('3436')
    expect(abreviar('Kit treino em casa', 4)).toBe('TREC')
    expect(abreviar('de', 2)).toBe('DE')
  })
  test('sequência pula ocupados e preenche buraco', () => {
    expect(gerarSku('{CAT:3}-{SEQ:3}', { categoria: 'Treino' }, new Set(['TRE-001', 'TRE-003']))).toBe('TRE-002')
  })
  test('sem sequência, repetição ganha sufixo', () => {
    expect(gerarSku('{PAI}-{COR:3}-{TAM}', { pai: 'X', cor: 'Preto', tamanho: 'M' }, new Set(['X-PRE-M', 'X-PRE-M-2']))).toBe('X-PRE-M-3')
  })
  test('peça vazia não deixa separador sobrando', () => {
    expect(gerarSku('{PAI}-{COR:3}-{TAM}', { pai: 'X', cor: 'Preto', tamanho: '' }, new Set())).toBe('X-PRE')
    expect(gerarSku('{PAI}-{COR:3}-{TAM}', { pai: 'X', cor: '', tamanho: 'M' }, new Set())).toBe('X-M')
    expect(gerarSku('{CAT:3}-{SEQ:2}', {}, new Set())).toBe('01')
  })
  test('valida o padrão', () => {
    expect(validarPadrao(' {cat:3}-{seq:3} ', 'produto')).toEqual({ ok: true, valor: '{CAT:3}-{SEQ:3}' })
    for (const [p, t] of [['{XYZ}', 'produto'], ['ABC', 'produto'], ['{CAT', 'produto'], ['{COR}', 'produto'], ['{SEQ}{SEQ}', 'kit'], ['{PAI}-{COR}', 'variacao'], ['{NOME} {SEQ}', 'produto']] as const) expect(validarPadrao(p, t).ok, p).toBe(false)
  })
})

describe('matriz', () => {
  const base = { existentes: [{ id: 7, cor: 'Preto', tamanho: 'M', sku: 'ANTIGO' }], padrao: '{PAI}-{COR:3}-{TAM}', paiSku: 'P', ocupados: ['ANTIGO'] }
  test('cruza, reconhece existente sem acento nem caixa e tira repetido', () => {
    const r = cruzar({ ...base, cores: ['preto', 'Azul', 'AZUL '], tamanhos: ['G', 'm'] })
    expect(r.ok && r.valor.map((c) => [c.sku, c.id])).toEqual([['ANTIGO', 7], ['P-PRE-G', null], ['P-AZU-M', null], ['P-AZU-G', null]])
  })
  test('duas cores com a mesma abreviação não colidem', () => {
    const r = cruzar({ ...base, cores: ['Verde', 'Vermelho', 'Verão'], tamanhos: ['P'] })
    expect(r.ok && r.valor.map((c) => c.sku)).toEqual(['P-VER-P', 'P-VER-P-2', 'P-VER-P-3'])
  })
  test('um eixo basta, nenhum não; e há limite', () => {
    const r = cruzar({ ...base, cores: [], tamanhos: ['42', '38'] })
    expect(r.ok && r.valor.map((c) => c.tamanho)).toEqual(['38', '42'])
    expect(cruzar({ ...base, cores: [' '], tamanhos: [] }).ok).toBe(false)
    expect(cruzar({ ...base, cores: Array.from({ length: 21 }, (_, n) => `c${n}`), tamanhos: Array.from({ length: 10 }, (_, n) => `t${n}`) }).ok).toBe(false)
  })
  test('ordem de tamanhos', () => expect(['GG', '40', 'M', 'PP', '38', 'G'].sort(compararTamanhos)).toEqual(['PP', 'M', 'G', 'GG', '38', '40']))
})

describe('pendências', () => {
  const cheio: Partial<Valores> = { nome: 'Produto completo', marca: 'M', categoria: 'C', descricao: 'd'.repeat(60), gtin: '4006381333931', ncm: '61099000', preco: 1000, custo: 500, peso: 200, comprimento: 100, largura: 100, altura: 50 }
  const ver = (v: Partial<Valores>) => avaliar({ tipo: 'simples', ficha: cat({ produtos: [prod(1, 'simples', { ...cheio, ...v })] }).ficha(1), variacoes: 0, unidadesKit: 0, itemArquivado: null })
  test('completo é 100 e nada mais é', () => {
    expect(ver({})).toEqual({ pendencias: [], completude: 100 })
    expect(ver({ marca: null }).completude).toBeLessThan(100)
  })
  test('cada falha aponta quem resolve', () => {
    expect(ver({ ncm: null }).pendencias).toMatchObject([{ codigo: 'sem_ncm', onde: 'erp', grave: true }])
    expect(ver({ gtin: '2000000000152' }).pendencias).toMatchObject([{ codigo: 'gtin_interno', onde: 'aqui' }])
    expect(ver({ preco: 500 }).pendencias).toMatchObject([{ codigo: 'preco_baixo' }])
    expect(ver({ preco: 0 }).pendencias).toMatchObject([{ codigo: 'sem_preco' }])
    expect(ver({ largura: null }).pendencias).toMatchObject([{ codigo: 'sem_medidas', campo: 'largura' }])
  })
  test('graves vêm primeiro', () => expect(ver({ marca: null, preco: null }).pendencias.map((p) => p.codigo)).toEqual(['sem_preco', 'sem_marca']))
  test('kit: componente sem custo leva ao componente', () => {
    const c = cat({ produtos: [prod(1, 'kit', cheio), prod(2, 'simples', { peso: 5 })], itens: [{ kitId: 1, itemId: 2, qtd: 2 }] })
    const r = avaliar({ tipo: 'kit', ficha: c.ficha(1), variacoes: 0, unidadesKit: 2, itemArquivado: null })
    expect(r.pendencias.find((p) => p.codigo === 'sem_custo')).toMatchObject({ alvo: 2, onde: 'aqui' })
  })
  test('pai só responde pelo que é dele', () => {
    const f = cat({ produtos: [prod(1, 'pai', { ...cheio, gtin: null, ncm: null, preco: null })] }).ficha(1)
    expect(avaliar({ tipo: 'pai', ficha: f, variacoes: 1, unidadesKit: 0, itemArquivado: null }).completude).toBe(100)
    expect(avaliar({ tipo: 'pai', ficha: f, variacoes: 0, unidadesKit: 0, itemArquivado: null }).pendencias).toMatchObject([{ codigo: 'sem_variacao' }])
  })
})

describe('formato do ERP', () => {
  const v: Valores = { ...vazios(), nome: 'Bola', gtin: '4006381333931', preco: 5, custo: 123456, peso: 42, comprimento: 5, largura: 1234 }
  test('ida e volta sem perda', () => {
    const corpo = paraErp(v)
    expect(corpo).toMatchObject({ vlr_venda: '0.05', custo_medio: '1234.56', peso_kg: '0.042', comp_cm: '0.5', larg_cm: '123.4', alt_cm: '' })
    expect(deErp(corpo)).toEqual({ valores: v, recusados: [] })
  })
  test('só converte o que foi pedido', () => expect(paraErp({ preco: 990 })).toEqual({ vlr_venda: '9.90' }))
  test('casas a mais arredondam sempre igual', () => {
    expect(deErp({ peso_kg: '0.1855', vlr_venda: '9.994', custo_medio: '10', comp_cm: '12,96' }).valores).toMatchObject({ peso: 186, preco: 999, custo: 1000, comprimento: 130 })
  })
  test('lixo não entra na mesclagem', () => {
    const { valores, recusados } = deErp({ cod_barras: '123', vlr_venda: 'grátis', descricao_item: 'Ok' })
    expect(valores).not.toHaveProperty('gtin')
    expect(valores).not.toHaveProperty('preco')
    expect(recusados.map((r) => r.campo)).toEqual(['gtin', 'preco'])
  })
})

describe('busca', () => {
  const p = { sku: 'VES-1', gtin: '4006381333931', nome: 'Calção Azul', extras: ['Margem', null] }
  test('ignora acento e ordem, exige todos os termos', () => {
    expect(pontuar('azul calcao', p)).toBe(10)
    expect(pontuar('margem ves', p)).toBe(10)
    expect(pontuar('azul verde', p)).toBeNull()
  })
  test('código exato na frente', () => {
    expect(pontuar('ves-1', p)).toBe(100)
    expect(pontuar('4006381333931', p)).toBe(100)
    expect(pontuar('calcao', p)).toBe(30)
  })
})
