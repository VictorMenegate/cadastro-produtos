import { beforeEach, describe, expect, test } from 'vitest'
import type { FichaCompleta, ItemLista, TelaAjustes, TelaPendencias } from '../src/server/app.ts'
import { createApp } from '../src/server/app.ts'
import type { Db } from '../src/server/db.ts'
import { abrirNode } from '../src/server/db-node.ts'
import type { TelaErp, TelaSync } from '../src/server/rotas-sync.ts'
import { erpSimulado } from '../src/server/erp-simulado.ts'
import { criarTabelas, semear } from '../src/server/schema.ts'
import { sincronizar } from '../src/server/sync.ts'

const agora = () => new Date('2026-03-10T12:00:00Z')
let db: Db
let app: ReturnType<typeof createApp>
beforeEach(() => { db = abrirNode(); criarTabelas(db); semear(db, agora()); app = createApp(db, agora) })

async function req<T = { erro: string }>(url: string, metodo = 'GET', corpo?: unknown): Promise<{ s: number; d: T }> {
  const r = await app.request(url, { method: metodo, ...(corpo === undefined ? {} : { body: JSON.stringify(corpo), headers: { 'content-type': 'application/json' } }) })
  return { s: r.status, d: (await r.json()) as T }
}
const buscar = async (q: string) => (await req<ItemLista[]>(`/api/produtos?q=${encodeURIComponent(q)}`)).d
const ficha = async (q: string) => (await req<FichaCompleta>(`/api/produtos/${(await buscar(q))[0]!.id}`)).d
const campo = (f: FichaCompleta, c: string) => f.campos.find((x) => x.campo === c)!
const CAMISETA = 'VES-CAR-001-AZM-M'

describe('ficha', () => {
  test('mostra a origem de cada campo', async () => {
    const f = await ficha(CAMISETA)
    expect(campo(f, 'marca').origem).toBe('herdado')
    expect(campo(f, 'custo').origem).toBe('erp')
    expect(campo(f, 'preco')).toMatchObject({ origem: 'aqui', estado: 'conflito', remoto: 6490, motivo: 'dois_lados' })
    expect(campo(f, 'altura').estado).toBe('enviar')
    expect(f.familia?.variacoes).toHaveLength(15)
  })
  test('edita, anota no histórico e recusa versão velha', async () => {
    const f = await ficha('mochila')
    const url = `/api/produtos/${f.id}`
    const r = await req<FichaCompleta>(url, 'PATCH', { versao: f.versao, campos: { marca: ' Nova  marca ' } })
    expect(campo(r.d, 'marca').valor).toBe('Nova marca')
    expect(r.d.historico[0]).toMatchObject({ campo: 'marca', de: 'Serra Alta', para: 'Nova marca', via: 'ficha' })
    expect((await req(url, 'PATCH', { versao: f.versao, campos: { marca: 'X' } })).s).toBe(409)
  })
  test('campo do ERP não se edita, a não ser que o dono mude', async () => {
    const f = await ficha('garrafa')
    const url = `/api/produtos/${f.id}`
    expect(await req(url, 'PATCH', { versao: f.versao, campos: { custo: 1 } })).toMatchObject({ s: 409, d: { erro: 'Custo é do ERP' } })
    await req(`${url}/dono`, 'PUT', { campo: 'custo', dono: 'aqui' })
    expect((await req(url, 'PATCH', { versao: f.versao, campos: { custo: 4000 } })).s).toBe(200)
    const v = await req<FichaCompleta>(`${url}/dono`, 'PUT', { campo: 'custo', dono: 'erp' })
    expect(campo(v.d, 'custo')).toMatchObject({ excecao: false, valor: 4000 })
  })
  test('variação volta a herdar quando o valor é limpo', async () => {
    const f = await ficha(CAMISETA)
    const r = await req<FichaCompleta>(`/api/produtos/${f.id}`, 'PATCH', { versao: f.versao, campos: { preco: null } })
    expect(campo(r.d, 'preco')).toMatchObject({ valor: 6990, origem: 'herdado' })
  })
  test('entradas ruins', async () => {
    const f = await ficha('garrafa')
    const outro = campo(await ficha('squeeze'), 'gtin').valor
    const url = `/api/produtos/${f.id}`
    const p = (campos: unknown) => req(url, 'PATCH', { versao: f.versao, campos })
    expect((await p({ gtin: outro })).s).toBe(409)
    expect((await p({ gtin: '7890000000001' })).s).toBe(422)
    expect((await p({ nome: '' })).s).toBe(422)
    expect((await p({ inventado: 1 })).s).toBe(400)
    expect((await req('/api/produtos/9999')).s).toBe(404)
    expect((await req('/api/produtos/abc')).s).toBe(400)
  })
})

describe('cadastro', () => {
  test('gera o SKU pelo padrão e recusa repetido', async () => {
    const r = await req<{ id: number }>('/api/produtos', 'POST', { tipo: 'simples', nome: 'Cone de treino', categoria: 'Treino' })
    expect(r.s).toBe(201)
    expect((await req<FichaCompleta>(`/api/produtos/${r.d.id}`)).d.sku).toBe('TRE-CONT-001')
    expect((await req('/api/produtos', 'POST', { tipo: 'simples', nome: 'Outro', sku: 'tre-cont-001' })).s).toBe(409)
    expect((await req('/api/produtos', 'POST', { tipo: 'variacao', nome: 'Outro' })).s).toBe(400)
  })
  test('matriz: prévia, criação e repetição', async () => {
    const pai = await ficha('VES-CAR-001')
    const url = `/api/produtos/${pai.id}/variacoes`
    const eixos = { cores: ['Coral', 'Verde'], tamanhos: ['G', 'GG'] }
    const { d } = await req<{ celulas: { sku: string; id: number | null }[] }>(url, 'POST', eixos)
    expect(d.celulas.map((c) => c.id !== null)).toEqual([true, false, false, false])
    const novas = d.celulas.filter((c) => c.id === null).map((c) => c.sku)
    expect((await req(url, 'POST', { ...eixos, criar: novas })).s).toBe(201)
    expect((await req(url, 'POST', { ...eixos, criar: novas })).s).toBe(422)
    expect((await ficha('VES-CAR-001')).familia?.variacoes).toHaveLength(18)
    expect((await req(`/api/produtos/${(await ficha('garrafa')).id}/variacoes`, 'POST', eixos)).s).toBe(409)
  })
  test('kit: custo derivado, ciclo e pai recusados', async () => {
    const [halter, casa, pai] = [await ficha('KIT-HALT-01'), await ficha('KIT-CASA-01'), await ficha('VES-CAR-001')]
    expect(campo(halter, 'custo').valor).toBe(2 * 1720 + 2 * 3890)
    expect(campo(casa, 'custo').valor).toBe(11220 + 2960 + 2 * 640 + 1390)
    const url = `/api/produtos/${halter.id}/composicao`
    const r = await req(url, 'PUT', { versao: halter.versao, itens: [{ itemId: casa.id, qtd: 1 }] })
    expect(r).toMatchObject({ s: 409, d: { erro: 'O kit conteria ele mesmo: KIT-HALT-01 › KIT-CASA-01 › KIT-HALT-01' } })
    expect((await req(url, 'PUT', { versao: halter.versao, itens: [{ itemId: pai.id, qtd: 1 }] })).s).toBe(409)
    const ok = await req<FichaCompleta>(url, 'PUT', { versao: halter.versao, itens: [{ itemId: halter.itens[0]!.id, qtd: 4 }] })
    expect(campo(ok.d, 'custo').valor).toBe(4 * 1720)
    expect(ok.d.historico[0]!.campo).toBe('composicao')
  })
  test('arquivar: preso em kit não vai; pai leva as variações', async () => {
    expect((await req(`/api/produtos/${(await ficha('VES-MEI-001')).id}/arquivado`, 'PUT', { arquivado: true })).d.erro).toContain('KIT-CORR-01')
    const luva = await ficha('TRE-LUV-001')
    const r = await req<FichaCompleta>(`/api/produtos/${luva.id}/arquivado`, 'PUT', { arquivado: true })
    expect(r.d.familia?.variacoes.every((v) => v.arquivado)).toBe(true)
    expect((await req(`/api/produtos/${luva.familia!.variacoes[0]!.id}/arquivado`, 'PUT', { arquivado: false })).s).toBe(409)
    expect(await buscar('TRE-LUV')).toHaveLength(0)
  })
  test('pendências agrupam por quem resolve', async () => {
    const { d } = await req<TelaPendencias>('/api/pendencias')
    expect(d.grupos.find((g) => g.codigo === 'sem_ncm')).toMatchObject({ onde: 'erp', grave: true })
    expect(d.prontos + d.quase + d.longe).toBe(d.total)
  })
})

describe('sincronização', () => {
  const ver = async () => (await req<TelaSync>('/api/sync')).d
  const rodar = async () => (await req<{ criados: number; enviados: number; recebidos: number; conflitos: number; falhas: number }>('/api/sync', 'POST')).d
  test('aplica o que tem dono claro, leva o custo novo aos kits na mesma rodada e a segunda não faz nada', async () => {
    const antes = await ver()
    const conta = (a: string) => antes.linhas.filter((l) => l.acao === a).length
    expect(await rodar()).toMatchObject({ criados: antes.novos.length, enviados: conta('enviar') + 2, recebidos: conta('receber'), conflitos: conta('conflito'), falhas: 0 })
    expect(campo(await ficha(CAMISETA), 'custo').valor).toBe(2235)
    expect(campo(await ficha('KIT-HALT-01'), 'custo').valor).toBe(2 * 1720 + 2 * 4120)
    const erp = (await req<TelaErp>('/api/erp')).d.itens.find((i) => i.sku === 'KIT-HALT-01')!
    expect(erp.corpo.custo_medio).toBe('116.80')
    expect(await rodar()).toMatchObject({ criados: 0, enviados: 0, recebidos: 0, conflitos: conta('conflito') })
  })
  test('resolver para cada lado', async () => {
    const linha = async (c: string) => (await ver()).linhas.find((l) => l.sku === CAMISETA && l.campo === c)
    const manda = async (c: string, escolha: string) => { const l = (await linha(c))!; return req('/api/sync/resolver', 'POST', { produtoId: l.id, campo: c, escolha, local: l.local, remoto: l.remoto }) }
    expect((await manda('preco', 'aqui')).s).toBe(200)
    expect((await manda('peso', 'erp')).s).toBe(200)
    const f = await ficha(CAMISETA)
    expect(campo(f, 'preco')).toMatchObject({ valor: 7490, estado: null })
    expect(campo(f, 'peso')).toMatchObject({ valor: 142, origem: 'aqui', estado: null })
    const erp = (await req<TelaErp>('/api/erp')).d.itens.find((i) => i.sku === CAMISETA)!
    expect(erp.corpo.vlr_venda).toBe('74.90')
    expect(await linha('preco')).toBeUndefined()
  })
  test('decisão sobre valor que mudou é recusada', async () => {
    const l = (await ver()).linhas.find((x) => x.sku === CAMISETA && x.campo === 'preco')!
    const item = (await req<TelaErp>('/api/erp')).d.itens.find((i) => i.sku === CAMISETA)!
    await req(`/api/erp/${item.id}`, 'PATCH', { vlr_venda: '59.90' })
    expect((await req('/api/sync/resolver', 'POST', { produtoId: l.id, campo: 'preco', escolha: 'erp', local: l.local, remoto: l.remoto })).s).toBe(409)
    expect(campo(await ficha(CAMISETA), 'preco')).toMatchObject({ valor: 7490, remoto: 5990 })
  })
  test('dono vence em todos', async () => {
    expect((await req<{ resolvidos: number; erros: string[] }>('/api/sync/dono-vence', 'POST')).d).toEqual({ resolvidos: 4, erros: [] })
    expect((await ver()).linhas.filter((l) => l.acao === 'conflito')).toHaveLength(0)
  })
  test('ERP fora do ar não muda nada', async () => {
    await req('/api/erp/estado', 'PUT', { fora: true })
    expect(await req('/api/sync', 'POST')).toEqual({ s: 409, d: { erro: 'ERP fora do ar. Nada mudou.' } })
    expect((await req('/api/sync')).s).toBe(409)
    await req('/api/erp/estado', 'PUT', { fora: false })
    expect((await rodar()).falhas).toBe(0)
  })
  test('ERP cai no meio: a rodada seguinte termina sem duplicar', async () => {
    let vezes = 0
    const cai = erpSimulado(db, () => ++vezes > 3)
    const r = await sincronizar(db, cai, agora)
    expect(r.falhas).toBeGreaterThan(0)
    await rodar()
    expect((await ver()).linhas.filter((l) => l.acao !== 'conflito')).toHaveLength(0)
    const skus = (await req<TelaErp>('/api/erp')).d.itens.map((i) => i.sku)
    expect(new Set(skus).size).toBe(skus.length)
  })
  test('gravou no ERP e caiu antes de anotar: converge', async () => {
    const f = await ficha('mochila')
    const erp = (await req<TelaErp>('/api/erp')).d.itens.find((i) => i.sku === f.sku)!
    await req(`/api/erp/${erp.id}`, 'PATCH', { vlr_venda: '269.90' })
    expect((await ver()).linhas.some((l) => l.sku === f.sku)).toBe(false)
    await rodar()
    expect(campo(await ficha('mochila'), 'preco').estado).toBeNull()
  })
  test('edição durante a rodada não é sobrescrita', async () => {
    const f = await ficha('TRE-HAE5-001')
    const real = erpSimulado(db, () => false)
    // Alguém mexe no custo enquanto a rodada espera o ERP responder sobre outro produto.
    const gravar: typeof real.gravar = async (...a) => { db.run('UPDATE produto SET custo = 1, versao = versao + 1 WHERE id = ? AND custo <> 1', f.id); return real.gravar(...a) }
    expect((await sincronizar(db, { ...real, gravar }, agora)).erros.map((e) => e.sku)).toContain(f.sku)
    expect(campo(await ficha('TRE-HAE5-001'), 'custo').valor).toBe(1)
    expect((await ver()).linhas.find((l) => l.sku === f.sku)).toMatchObject({ acao: 'conflito', local: 1, remoto: 4120 })
  })
  test('item apagado no ERP pede desvincular e volta como novo', async () => {
    const f = await ficha('garrafa')
    const item = (await req<TelaErp>('/api/erp')).d.itens.find((i) => i.sku === f.sku)!
    expect((await req('/api/sync/desvincular', 'POST', { produtoId: f.id })).s).toBe(409)
    await req(`/api/erp/${item.id}`, 'DELETE')
    expect((await ver()).sumiram.map((s) => s.sku)).toEqual([f.sku])
    expect((await req('/api/sync/desvincular', 'POST', { produtoId: f.id })).s).toBe(200)
    expect((await ver()).novos.map((s) => s.sku)).toContain(f.sku)
  })
  test('traz do ERP uma vez só; valor inválido fica de fora', async () => {
    const { soNoErp, recusados } = await ver()
    expect(recusados).toMatchObject([{ campo: 'gtin' }])
    const r = await req<{ id: number }>('/api/sync/trazer', 'POST', { erpId: soNoErp[0]!.id })
    expect(r.s).toBe(201)
    expect((await req<FichaCompleta>(`/api/produtos/${r.d.id}`)).d).toMatchObject({ sku: 'ACE-VISE-001', completude: 72 })
    expect((await req('/api/sync/trazer', 'POST', { erpId: soNoErp[0]!.id })).s).toBe(409)
  })
})

describe('planilha', () => {
  type Previa = { assinatura: string; linhas: { acao: string }[] }
  const texto = 'sku;nome;preco;custo\nMOC-MOH8-001;;279,90;\nNOVO-1;Apito de treino;9,90;3,00\nNOVO-2;;5,00;'
  test('prévia não grava; aplicar grava só as linhas boas', async () => {
    const { d } = await req<Previa>('/api/planilha/previa', 'POST', { texto })
    expect(d.linhas.map((l) => l.acao)).toEqual(['alterar', 'criar', 'erro'])
    expect(await buscar('NOVO-1')).toHaveLength(0)
    expect((await req('/api/planilha/aplicar', 'POST', { texto, assinatura: d.assinatura })).d).toEqual({ criados: 1, alterados: 1, comErro: 1 })
    const f = await ficha('NOVO-1')
    expect(campo(f, 'custo').valor).toBeNull()
    expect(f.historico[0]!.via).toBe('planilha')
  })
  test('catálogo mudou depois da prévia: recusa', async () => {
    const { d } = await req<Previa>('/api/planilha/previa', 'POST', { texto })
    const f = await ficha('mochila')
    await req(`/api/produtos/${f.id}`, 'PATCH', { versao: f.versao, campos: { preco: 100 } })
    expect((await req('/api/planilha/aplicar', 'POST', { texto, assinatura: d.assinatura })).s).toBe(409)
  })
  test('exportar e reimportar não muda nada', async () => {
    const { csv } = (await req<{ csv: string }>('/api/planilha')).d
    const { d } = await req<Previa>('/api/planilha/previa', 'POST', { texto: csv })
    expect(new Set(d.linhas.map((l) => l.acao))).toEqual(new Set(['igual']))
  })
})

test('ajustes: valida padrão e troca de dono limpa exceção igual', async () => {
  const { d } = await req<TelaAjustes>('/api/ajustes')
  expect((await req('/api/ajustes', 'PUT', { ...d, padraoVariacao: '{PAI}' })).s).toBe(422)
  expect((await req('/api/ajustes', 'PUT', { ...d, fator: 1 })).s).toBe(400)
  const r = await req<TelaAjustes>('/api/ajustes', 'PUT', { ...d, padraoProduto: '{seq:5}', donos: { ...d.donos, custo: 'aqui' } })
  expect(r.d).toMatchObject({ padraoProduto: '{SEQ:5}', donos: { custo: 'aqui' } })
  expect(campo(await ficha('mochila'), 'custo')).toMatchObject({ dono: 'aqui', excecao: false })
  expect((await req<{ sku: string }>('/api/sku', 'POST', { tipo: 'simples', nome: 'x' })).d.sku).toBe('00001')
})

test('corpo que não é JSON e rota inexistente', async () => {
  expect((await app.request('/api/produtos', { method: 'POST', body: '{' })).status).toBe(400)
  expect((await req('/api/nada')).s).toBe(404)
})
