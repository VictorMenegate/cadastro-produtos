import { describe, expect, test } from 'vitest'
import { porCampo, vazios, type Donos, type Valores } from '../src/core/campos.ts'
import { montarCatalogo } from '../src/core/catalogo.ts'
import { escreverCsv, lerCsv } from '../src/core/csv.ts'
import { decimalBr, inteiroParaDecimal } from '../src/core/decimal.ts'
import { planejarPlanilha } from '../src/core/planilha.ts'

describe('CSV', () => {
  const celulas = (t: string) => lerCsv(t).registros.map((r) => r.celulas)
  test('separador, BOM, CRLF e linhas vazias', () => {
    expect(celulas('\uFEFFa;b\r\n1,5;2\r\n\r\n;\r\n')).toEqual([['a', 'b'], ['1,5', '2']])
    expect(celulas('a,b\n1,2')).toEqual([['a', 'b'], ['1', '2']])
    expect(celulas('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']])
    expect(celulas('"a;b;c",d\n1,2')).toEqual([['a;b;c', 'd'], ['1', '2']])
  })
  test('aspas dobradas e quebra dentro da célula mantêm a contagem de linhas', () => {
    const { registros } = lerCsv('a;b\n"diz ""oi""\nfim";2\nx;y')
    expect(registros).toEqual([{ linha: 1, celulas: ['a', 'b'] }, { linha: 2, celulas: ['diz "oi"\nfim', '2'] }, { linha: 4, celulas: ['x', 'y'] }])
  })
  test('aspas no meio são texto; abertas, erro com a linha', () => {
    expect(celulas('a\ntubo 3/4" preto')[1]).toEqual(['tubo 3/4" preto'])
    expect(lerCsv('a\nb\n"c').erro).toContain('linha 3')
  })
  test('ida e volta, sem virar fórmula', () => {
    const texto = escreverCsv([['a', 'b'], ['x;"y"', 'l1\nl2'], ['=1+1', '-5']])
    expect(celulas(texto)).toEqual([['a', 'b'], ['x;"y"', 'l1\nl2'], ["'=1+1", '-5']])
  })
})

describe('decimal', () => {
  test.each([['129,90', 2, 12990], ['R$ 1.234,56', 2, 123456], ['129.9', 2, 12990], ['1.234', 2, 123400], ['10', 2, 1000], ['0,1', 2, 10], ['1,500', 2, 150], ['0.450', 3, 450], ['4,35', 2, 435], ['450', 0, 450]])('%s com %i casas', (t, casas, n) => {
    expect(decimalBr(t, casas)).toEqual({ ok: true, valor: n })
  })
  test('recusa o que não dá para saber', () => {
    for (const t of ['', 'abc', '1,2,3', '-5', '1.23.4', '9,999']) expect(decimalBr(t, 2).ok, t).toBe(false)
    expect(decimalBr('1.250', 3, false)).toMatchObject({ ok: false })
    expect(decimalBr('1,250', 3, false)).toEqual({ ok: true, valor: 1250 })
  })
  test('volta a texto', () => {
    expect(inteiroParaDecimal(5, 2)).toBe('0.05')
    expect(inteiroParaDecimal(12990, 2, ',')).toBe('129,90')
  })
})

describe('plano', () => {
  const donos: Donos = porCampo((c) => (c === 'custo' || c === 'ncm' ? 'erp' : 'aqui'))
  const p = (id: number, tipo: 'simples' | 'pai' | 'variacao' | 'kit', sku: string, v: Partial<Valores>, extra = {}) => ({ id, tipo, sku, paiId: null, cor: '', tamanho: '', arquivado: false, versao: 1, valores: { ...vazios(), ...v }, ...extra })
  const lista = [p(1, 'simples', 'BOLA', { nome: 'Bola', preco: 5000, gtin: '4006381333931' }), p(2, 'pai', 'CAM', { nome: 'Camisa' }), p(3, 'variacao', 'CAM-P', {}, { paiId: 2, cor: 'Preto', tamanho: 'M' }), p(4, 'kit', 'KIT', { nome: 'Kit' })]
  const cat = montarCatalogo({ produtos: lista, itens: [], donos, excecoes: [] })
  const plano = (texto: string) => planejarPlanilha(texto, {
    porSku: (s) => { const x = lista.find((l) => l.sku === s); return x && { id: x.id, tipo: x.tipo, versao: 1, ficha: cat.ficha(x.id) } },
    gtins: new Map([['4006381333931', 'BOLA']]), variacoesDo: (s) => (s === 'CAM' ? ['preto|m'] : []), donos,
  })
  const l = (texto: string) => plano(texto).linhas

  test('só o que muda entra; vazio não apaga', () => {
    expect(l('SKU;Nome;Preço\nbola;Bola;49,90')).toMatchObject([{ acao: 'alterar', id: 1, mudancas: [{ campo: 'preco', de: 5000, para: 4990 }] }])
    expect(l('sku;nome;preco\nBOLA;;50,00')).toMatchObject([{ acao: 'igual', mudancas: [] }])
  })
  test('campo do ERP e calculado viram aviso, não mudança', () => {
    expect(l('sku;custo;nome\nBOLA;10,00;Bola 2')).toMatchObject([{ acao: 'alterar', avisos: ['Custo é do ERP'], mudancas: [{ campo: 'nome' }] }])
    expect(l('sku;peso_g\nKIT;100')).toMatchObject([{ acao: 'igual', avisos: ['Peso é calculado'] }])
  })
  test('unidade vem do título', () => {
    expect(l('sku;Peso (kg);Altura (cm)\nBOLA;0,45;12,5')[0]!.mudancas).toEqual([{ campo: 'peso', de: null, para: 450 }, { campo: 'altura', de: null, para: 125 }])
    expect(l('sku;peso_kg\nBOLA;1.250')[0]!.erros[0]).toContain('ambíguo')
  })
  test('erros de linha não param as outras', () => {
    const r = l('sku;nome;gtin\n;x;\nA B;x;\nN1;;\nN2;Novo;123\nN3;Novo;4006381333931\nN4;Novo;73513537\nN5;Novo;73513537\nN4;De novo;\nBOLA;Bola;4006381333931')
    expect(r.map((x) => [x.linha, x.acao])).toEqual([[2, 'erro'], [3, 'erro'], [4, 'erro'], [5, 'erro'], [6, 'erro'], [7, 'criar'], [8, 'erro'], [9, 'erro'], [10, 'igual']])
    expect(r[4]!.erros).toEqual(['GTIN já é do BOLA'])
    expect(r[6]!.erros).toEqual(['GTIN já é do N4'])
    expect(r[7]!.erros[0]).toContain('linha 7')
  })
  test('variações novas: pai do catálogo ou da própria planilha, sem repetir combinação', () => {
    const r = l('sku;tipo;sku_pai;cor;tamanho;nome\nT;pai;;;;Tênis\nT-1;;T;Azul;40;\nT-2;;T;azul;40;\nT-3;;T;;;\nC-1;;CAM;PRETO;m;\nC-2;;CAM;Preto;G;\nX-1;;NADA;Azul;P;\nX-2;;BOLA;Azul;P;\nX-3;kit;;;;Kit\nX-4;variacao;;Azul;P;Solta')
    expect(r.map((x) => x.acao)).toEqual(['criar', 'criar', 'erro', 'erro', 'erro', 'criar', 'erro', 'erro', 'erro', 'erro'])
    expect(r[1]!.novo).toEqual({ tipo: 'variacao', paiSku: 'T', cor: 'Azul', tamanho: '40' })
  })
  test('pai com erro não abriga variação', () => {
    expect(l('sku;tipo;sku_pai;cor;nome\nT;pai;;;\nT-1;;T;Azul;').map((x) => x.acao)).toEqual(['erro', 'erro'])
  })
  test('problemas do arquivo inteiro', () => {
    expect(plano('nome\nx').erro).toContain('sku')
    expect(plano('sku').erro).toContain('sem linhas')
    expect(plano('sku;ean;gtin\na;b;c').erro).toContain('Mais de uma coluna')
    expect(plano('sku;estoque\nBOLA;5').ignoradas).toEqual(['estoque'])
  })
  test('célula sobrando denuncia separador errado', () => expect(l('sku;nome\nBOLA;a;b')[0]!.acao).toBe('erro'))
})
