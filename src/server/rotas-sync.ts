import type { Hono } from 'hono'
import { z } from 'zod'
import { CAMPOS, DEFINICAO } from '../core/campos.ts'
import { COLUNA_ERP, type CorpoErp } from '../core/erp.ts'
import type { Db } from './db.ts'
import { erpSimulado, lerErp } from './erp-simulado.ts'
import { ErroDeRegra } from './erros.ts'
import { gravarAjustes, lerAjustes, lerConflitos, lerDonos } from './repo.ts'
import { resolver, sincronizar, trazer, verPlano } from './sync.ts'

export type Rodada = { id: number; em: string; criados: number; enviados: number; recebidos: number; conflitos: number; falhas: number }

export function rotasSync(app: Hono, db: Db, agora: () => Date) {
  const erp = erpSimulado(db, () => lerAjustes(db).erpFora)

  async function tela() {
    const { itens, soNoErp } = await verPlano(db, erp)
    const desde = new Map(lerConflitos(db).map((c) => [`${c.produtoId}:${c.campo}`, c.em]))
    const linhas = itens.flatMap((i) => i.decisoes.filter((d) => d.acao === 'enviar' || d.acao === 'receber' || d.acao === 'conflito')
      .map((d) => ({ id: i.id, sku: i.sku, nome: i.nome, ...d, base: d.base ?? null, em: desde.get(`${i.id}:${d.campo}`) ?? null })))
    const iguais = itens.filter((i) => i.situacao === 'vinculado' && !i.recusados.length && i.decisoes.every((d) => d.acao === 'igual' || d.acao === 'convergiu' || d.acao === 'sem_calculo')).length
    return {
      linhas, soNoErp, iguais,
      novos: itens.filter((i) => i.situacao === 'novo').map(({ id, sku, nome }) => ({ id, sku, nome })),
      sumiram: itens.filter((i) => i.situacao === 'sumiu').map(({ id, sku, nome }) => ({ id, sku, nome })),
      recusados: itens.flatMap((i) => i.recusados.map((r) => ({ id: i.id, sku: i.sku, nome: i.nome, ...r }))),
      rodadas: db.all<Rodada>('SELECT * FROM rodada ORDER BY em DESC, id DESC LIMIT 8'),
    }
  }

  app.get('/api/sync', async (c) => c.json(await tela()))
  app.post('/api/sync', async (c) => c.json(await sincronizar(db, erp, agora)))

  const zValor = z.union([z.string(), z.number(), z.null()])
  const zResolucao = z.object({ produtoId: z.number().int().positive(), campo: z.enum(CAMPOS), escolha: z.enum(['aqui', 'erp']), local: zValor, remoto: zValor })
  app.post('/api/sync/resolver', async (c) => {
    await resolver(db, erp, zResolucao.parse(await c.req.json()), agora)
    return c.json({ ok: true })
  })
  app.post('/api/sync/dono-vence', async (c) => {
    let resolvidos = 0
    const erros: string[] = []
    const { itens } = await verPlano(db, erp)
    for (const i of itens) for (const d of i.decisoes) {
      if (d.acao !== 'conflito') continue
      try { await resolver(db, erp, { produtoId: i.id, campo: d.campo, escolha: d.dono, local: d.local, remoto: d.remoto }, agora); resolvidos++ } catch (e) {
        if (!(e instanceof ErroDeRegra)) throw e
        erros.push(`${i.sku}: ${e.message}`)
      }
    }
    return c.json({ resolvidos, erros })
  })
  app.post('/api/sync/trazer', async (c) => c.json({ id: await trazer(db, erp, z.object({ erpId: z.number().int().positive() }).parse(await c.req.json()).erpId, agora) }, 201))
  /** Sem o vínculo, a próxima rodada cria o item de novo no ERP. */
  app.post('/api/sync/desvincular', async (c) => {
    const { produtoId } = z.object({ produtoId: z.number().int().positive() }).parse(await c.req.json())
    const { itens } = await verPlano(db, erp)
    if (itens.find((i) => i.id === produtoId)?.situacao !== 'sumiu') throw new ErroDeRegra('O item ainda está no ERP', 409)
    db.tx(() => { db.run('DELETE FROM vinculo WHERE produto_id = ?', produtoId); db.run('DELETE FROM conflito WHERE produto_id = ?', produtoId) })
    return c.json({ ok: true })
  })

  // Daqui para baixo é o painel do ERP simulado: existe para provocar divergência.
  app.get('/api/erp', (c) => {
    const donos = lerDonos(db)
    return c.json({ fora: lerAjustes(db).erpFora, colunas: CAMPOS.map((x) => ({ coluna: COLUNA_ERP[x], rotulo: DEFINICAO[x].rotulo, dono: donos[x] })), itens: lerErp(db) })
  })
  app.put('/api/erp/estado', async (c) => {
    gravarAjustes(db, { erpFora: z.object({ fora: z.boolean() }).parse(await c.req.json()).fora })
    return c.json({ ok: true })
  })
  const colunas = new Set(Object.values(COLUNA_ERP))
  app.patch('/api/erp/:id', async (c) => {
    const id = z.coerce.number().int().positive().parse(c.req.param('id'))
    const corpo = z.record(z.string(), z.string().max(4000)).parse(await c.req.json()) as CorpoErp
    const estranha = Object.keys(corpo).find((k) => !colunas.has(k))
    if (estranha) throw new ErroDeRegra(`Coluna ${estranha} não existe`, 400)
    const atual = lerErp(db).find((r) => r.id === id)
    if (!atual) throw new ErroDeRegra('Item não encontrado', 404)
    db.run('UPDATE erp_item SET corpo = ?, versao = versao + 1 WHERE id = ?', JSON.stringify({ ...atual.corpo, ...corpo }), id)
    return c.json({ ok: true })
  })
  app.delete('/api/erp/:id', (c) => {
    if (!db.run('DELETE FROM erp_item WHERE id = ?', z.coerce.number().int().positive().parse(c.req.param('id'))).mudou) throw new ErroDeRegra('Item não encontrado', 404)
    return c.json({ ok: true })
  })
  return { tela }
}
export type TelaSync = Awaited<ReturnType<ReturnType<typeof rotasSync>['tela']>>
export interface TelaErp { fora: boolean; colunas: { coluna: string; rotulo: string; dono: 'aqui' | 'erp' }[]; itens: { id: number; sku: string; versao: number; corpo: CorpoErp }[] }
