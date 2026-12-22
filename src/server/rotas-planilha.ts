import type { Hono } from 'hono'
import { z } from 'zod'
import { porCampo, type Valores, type ValorCampo } from '../core/campos.ts'
import { escreverCsv } from '../core/csv.ts'
import { inteiroParaDecimal } from '../core/decimal.ts'
import { chaveVariacao } from '../core/matriz.ts'
import { planejarPlanilha } from '../core/planilha.ts'
import type { Db } from './db.ts'
import { ErroDeRegra } from './erros.ts'
import { carregar, criar, gravarCampos, lerDonos } from './repo.ts'

function planejar(db: Db, texto: string) {
  const cat = carregar(db)
  const porSku = new Map(cat.lista.map((p) => [p.sku, p]))
  return planejarPlanilha(texto, {
    porSku: (sku) => { const p = porSku.get(sku); return p && { id: p.id, tipo: p.tipo, versao: p.versao, ficha: cat.ficha(p.id) } },
    gtins: new Map(cat.lista.flatMap((p) => (p.valores.gtin ? [[String(p.valores.gtin), p.sku] as const] : []))),
    variacoesDo: (sku) => { const p = porSku.get(sku); return p ? cat.variacoes(p.id).map((v) => chaveVariacao(v.cor, v.tamanho)) : [] },
    donos: lerDonos(db),
  })
}

/** Resumo do plano que a pessoa viu. Se o catálogo mudar entre a prévia e o aplicar, não bate. */
async function assinar(plano: unknown): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(plano)))
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function rotasPlanilha(app: Hono, db: Db, agora: () => Date) {
  const zTexto = z.string().min(1, 'Planilha vazia').max(2_000_000, 'Planilha grande demais')

  app.post('/api/planilha/previa', async (c) => {
    const plano = planejar(db, z.object({ texto: zTexto }).parse(await c.req.json()).texto)
    return c.json({ ...plano, assinatura: await assinar(plano) })
  })

  app.post('/api/planilha/aplicar', async (c) => {
    const { texto, assinatura } = z.object({ texto: zTexto, assinatura: z.string() }).parse(await c.req.json())
    const visto = planejar(db, texto)
    if (visto.erro) throw new ErroDeRegra(visto.erro)
    if ((await assinar(visto)) !== assinatura) throw new ErroDeRegra('O catálogo mudou desde a prévia. Confira de novo.', 409)
    const em = agora().toISOString()
    const r = db.tx(() => {
      let criados = 0
      let alterados = 0
      for (const l of visto.linhas) {
        const valores = Object.fromEntries(l.mudancas.map((m) => [m.campo, m.para])) as Partial<Valores>
        if (l.acao === 'criar' && l.novo) {
          const paiId = l.novo.paiSku ? db.get<{ id: number }>('SELECT id FROM produto WHERE sku = ?', l.novo.paiSku)!.id : null
          criar(db, { tipo: l.novo.tipo, sku: l.sku, paiId, cor: l.novo.cor, tamanho: l.novo.tamanho, valores }, 'planilha', em)
          criados++
        } else if (l.acao === 'alterar') {
          const p = carregar(db).produto(l.id!)
          if (p.versao !== l.versao) throw new ErroDeRegra('O catálogo mudou desde a prévia. Confira de novo.', 409)
          gravarCampos(db, p, valores, 'planilha', em)
          alterados++
        }
      }
      return { criados, alterados, comErro: visto.linhas.filter((l) => l.acao === 'erro').length }
    })
    return c.json(r)
  })

  app.get('/api/planilha', (c) => {
    const cat = carregar(db)
    const decimal = (v: ValorCampo, casas: number) => (v === null ? '' : inteiroParaDecimal(v as number, casas, ','))
    const linhas = cat.lista.filter((p) => !p.arquivado && p.tipo !== 'kit').map((p) => {
      const f = cat.ficha(p.id)
      // Herdado sai vazio: reimportar a planilha não pode transformar herança em valor próprio.
      const v = porCampo((x) => (f[x].origem === 'herdado' ? null : f[x].valor))
      return [p.sku, p.tipo, p.paiId ? cat.produto(p.paiId).sku : '', p.cor, p.tamanho, ...[v.nome, v.marca, v.categoria, v.descricao, v.gtin, v.ncm].map((x) => String(x ?? '')),
        decimal(v.preco, 2), decimal(v.custo, 2), v.peso === null ? '' : String(v.peso), decimal(v.comprimento, 1), decimal(v.largura, 1), decimal(v.altura, 1)]
    })
    const titulo = ['sku', 'tipo', 'sku_pai', 'cor', 'tamanho', 'nome', 'marca', 'categoria', 'descricao', 'gtin', 'ncm', 'preco', 'custo', 'peso_g', 'comprimento_cm', 'largura_cm', 'altura_cm']
    return c.json({ csv: escreverCsv([titulo, ...linhas]), produtos: linhas.length })
  })
}
