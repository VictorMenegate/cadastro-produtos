import { Hono } from 'hono'
import { z } from 'zod'
import { CAMPOS, DEFINICAO, type Campo, type Donos } from '../core/campos.ts'
import type { Catalogo, Produto } from '../core/catalogo.ts'
import { cubagem, FATORES } from '../core/cubagem.ts'
import type { Avaliacao } from '../core/pendencias.ts'
import { acharCiclo } from '../core/kit.ts'
import { cruzar, MAX_CELULAS } from '../core/matriz.ts'
import { gerarSku, validarPadrao } from '../core/sku.ts'
import { pontuar } from '../core/texto.ts'
import type { Db } from './db.ts'
import { ErroDeRegra, tratarErros } from './erros.ts'
import { achar, avaliarProduto, carregar, criar, editar, gravarAjustes, lerAjustes, lerConflitos, lerDonos, lerVinculos, registrar } from './repo.ts'
import { rotasPlanilha } from './rotas-planilha.ts'
import { rotasSync } from './rotas-sync.ts'

export const zCampo = z.enum(CAMPOS)
const zLado = z.enum(['aqui', 'erp'])
const zVersao = z.number().int().positive()
const zTexto = z.string().trim().max(120)
export const idDe = (s: string) => z.coerce.number().int().positive().parse(s)

const nomeDe = (cat: Catalogo, id: number) => String(cat.ficha(id).nome.valor ?? '')
const curto = (cat: Catalogo, id: number) => ({ id, sku: cat.produto(id).sku, nome: nomeDe(cat, id) })
const resumir = (a: Avaliacao) => ({ completude: a.completude, grave: a.pendencias.some((x) => x.grave) })
const ocupados = (cat: Catalogo) => new Set(cat.lista.map((p) => p.sku))

function verFicha(db: Db, id: number) {
  const cat = carregar(db)
  const p = achar(cat, id)
  const ficha = cat.ficha(id)
  const vinculo = lerVinculos(db).get(id)
  const conflitos = new Map(lerConflitos(db, id).map((c) => [c.campo, c]))
  const { completude, pendencias } = avaliarProduto(cat, id)
  const paiId = p.tipo === 'pai' ? id : p.paiId
  const estado = (c: Campo) => {
    if (conflitos.has(c)) return 'conflito' as const
    return vinculo && !p.arquivado && ficha[c].dono !== 'erp' && ficha[c].valor !== null && vinculo.base[c] !== ficha[c].valor ? ('enviar' as const) : null
  }
  return {
    id, tipo: p.tipo, sku: p.sku, cor: p.cor, tamanho: p.tamanho, arquivado: p.arquivado, versao: p.versao, nome: nomeDe(cat, id), completude, pendencias,
    campos: CAMPOS.filter((c) => !(p.tipo === 'pai' && c === 'gtin')).map((c) => {
      const { faltam, ...f } = ficha[c]
      return { campo: c, ...DEFINICAO[c], ...f, proprio: p.valores[c] !== null, estado: estado(c), remoto: conflitos.get(c)?.remoto ?? null, motivo: conflitos.get(c)?.motivo ?? null, faltam: (faltam ?? []).map((i) => curto(cat, i)) }
    }),
    cubagem: cubagem(cat.valores(id), lerAjustes(db).fator),
    familia: paiId === null ? null : { ...curto(cat, paiId), variacoes: cat.variacoes(paiId).map((v) => ({ id: v.id, sku: v.sku, cor: v.cor, tamanho: v.tamanho, arquivado: v.arquivado, ...resumir(avaliarProduto(cat, v.id)) })) },
    itens: cat.itens(id).map((i) => ({ ...curto(cat, i.itemId), qtd: i.qtd, custo: cat.ficha(i.itemId).custo.valor, peso: cat.ficha(i.itemId).peso.valor })),
    usadoEm: cat.kitsCom(id).map((k) => curto(cat, k)),
    vinculo: vinculo ? { erpId: vinculo.erpId, em: vinculo.em } : null,
    historico: db.all<{ id: number; campo: string; de: string; para: string; via: string; em: string }>('SELECT id, campo, de, para, via, em FROM historico WHERE produto_id = ? ORDER BY em DESC, id DESC LIMIT 200', id)
      .map((h) => ({ ...h, de: JSON.parse(h.de) as unknown, para: JSON.parse(h.para) as unknown })),
  }
}
export type FichaCompleta = ReturnType<typeof verFicha>

function listar(db: Db, q: string, arquivados: boolean) {
  const cat = carregar(db)
  const conflitos = new Map<number, number>()
  for (const c of lerConflitos(db)) conflitos.set(c.produtoId, (conflitos.get(c.produtoId) ?? 0) + 1)
  const resumo = (p: Produto) => {
    const a = avaliarProduto(cat, p.id)
    const filhos = cat.variacoes(p.id).filter((v) => !v.arquivado)
    return {
      ...curto(cat, p.id), tipo: p.tipo, paiId: p.paiId, completude: a.completude, graves: a.pendencias.filter((x) => x.grave).length, variacoes: filhos.length, filhos: filhos.map((v) => v.id),
      conflitos: (conflitos.get(p.id) ?? 0) + filhos.reduce((s, v) => s + (conflitos.get(v.id) ?? 0), 0),
    }
  }
  return cat.lista.filter((p) => p.arquivado === arquivados).flatMap((p) => {
    const v = cat.ficha(p.id)
    // Sem busca, a variação aparece dentro da família dela.
    if (!q && !arquivados && p.tipo === 'variacao') return []
    const pontos = pontuar(q, { sku: p.sku, gtin: v.gtin.valor as string | null, nome: nomeDe(cat, p.id), extras: [v.marca.valor as string, v.categoria.valor as string, p.cor, p.tamanho] })
    return pontos === null ? [] : [{ pontos, item: resumo(p) }]
  }).sort((a, b) => b.pontos - a.pontos || a.item.nome.localeCompare(b.item.nome, 'pt-BR', { numeric: true })).map((r) => r.item)
}
export type ItemLista = ReturnType<typeof listar>[number]

function verPendencias(db: Db) {
  const cat = carregar(db)
  const grupos = new Map<string, { codigo: string; texto: string; grave: boolean; onde: 'aqui' | 'erp'; produtos: { id: number; sku: string; nome: string; campo: Campo | null; alvo: number | null }[] }>()
  const ativos = cat.lista.filter((p) => !p.arquivado)
  const faixas = { prontos: 0, quase: 0, longe: 0 }
  for (const p of ativos) {
    const a = avaliarProduto(cat, p.id)
    faixas[!a.pendencias.some((x) => x.grave) ? 'prontos' : a.completude >= 80 ? 'quase' : 'longe']++
    for (const x of a.pendencias) {
      const chave = `${x.codigo}:${x.onde}:${x.grave}`
      const g = grupos.get(chave) ?? { codigo: x.codigo, texto: x.texto, grave: x.grave, onde: x.onde, produtos: [] }
      g.produtos.push({ ...curto(cat, p.id), campo: x.campo, alvo: x.alvo })
      grupos.set(chave, g)
    }
  }
  return { total: ativos.length, ...faixas, grupos: [...grupos.values()].sort((a, b) => Number(b.grave) - Number(a.grave) || b.produtos.length - a.produtos.length) }
}
export type TelaPendencias = ReturnType<typeof verPendencias>

const verAjustes = (db: Db) => { const { erpFora: _, ...a } = lerAjustes(db); return { ...a, donos: lerDonos(db) } }
export type TelaAjustes = ReturnType<typeof verAjustes>

export function createApp(db: Db, agora: () => Date = () => new Date()) {
  const app = new Hono()
  tratarErros(app)
  const em = () => agora().toISOString()

  app.get('/api/resumo', (c) => c.json({ conflitos: lerConflitos(db).length, pendencias: verPendencias(db).grupos.filter((g) => g.grave).reduce((s, g) => s + g.produtos.length, 0) }))
  /** A tela abre no produto que mais precisa de alguém: o de mais conflitos. */
  app.get('/api/inicial', (c) => c.json(db.get(`SELECT p.id FROM produto p LEFT JOIN conflito x ON x.produto_id = p.id WHERE p.arquivado = 0 GROUP BY p.id ORDER BY count(x.campo) DESC, p.id LIMIT 1`) ?? { id: null }))
  app.get('/api/produtos', (c) => c.json(listar(db, c.req.query('q') ?? '', c.req.query('arquivados') === '1')))
  app.get('/api/produtos/:id', (c) => c.json(verFicha(db, idDe(c.req.param('id')))))
  app.get('/api/pendencias', (c) => c.json(verPendencias(db)))

  const zNovo = z.object({ tipo: z.enum(['simples', 'pai', 'kit']), nome: zTexto.min(1, 'Informe o nome'), categoria: zTexto.max(60).default(''), marca: zTexto.max(60).default(''), sku: z.string().trim().max(40).default('') })
  const sugerir = (n: Pick<z.infer<typeof zNovo>, 'tipo' | 'nome' | 'categoria' | 'marca'>) => { const a = lerAjustes(db); return gerarSku(n.tipo === 'kit' ? a.padraoKit : a.padraoProduto, n, ocupados(carregar(db))) }
  app.post('/api/sku', async (c) => c.json({ sku: sugerir(zNovo.extend({ nome: zTexto }).parse(await c.req.json())) }))
  app.post('/api/produtos', async (c) => {
    const n = zNovo.parse(await c.req.json())
    const donos = lerDonos(db)
    const valores = { nome: n.nome.replace(/\s+/g, ' '), categoria: donos.categoria === 'aqui' ? n.categoria || null : null, marca: donos.marca === 'aqui' ? n.marca || null : null }
    return c.json({ id: db.tx(() => criar(db, { tipo: n.tipo, sku: n.sku || sugerir(n), valores }, 'criacao', em())) }, 201)
  })

  app.patch('/api/produtos/:id', async (c) => {
    const id = idDe(c.req.param('id'))
    const { versao, campos } = z.object({ versao: zVersao, campos: z.partialRecord(zCampo, z.union([z.string(), z.number(), z.null()])) }).parse(await c.req.json())
    db.tx(() => editar(db, id, versao, campos, 'ficha', em()))
    return c.json(verFicha(db, id))
  })

  app.put('/api/produtos/:id/dono', async (c) => {
    const id = idDe(c.req.param('id'))
    const { campo, dono } = z.object({ campo: zCampo, dono: zLado }).parse(await c.req.json())
    const cat = carregar(db)
    achar(cat, id)
    if (cat.ficha(id)[campo].dono === 'calculado') throw new ErroDeRegra('Campo calculado não tem dono')
    // Igual ao padrão não é exceção: assim o produto volta a acompanhar os ajustes.
    if (lerDonos(db)[campo] === dono) db.run('DELETE FROM dono_excecao WHERE produto_id = ? AND campo = ?', id, campo)
    else db.run('INSERT INTO dono_excecao VALUES (?, ?, ?) ON CONFLICT (produto_id, campo) DO UPDATE SET dono = excluded.dono', id, campo, dono)
    return c.json(verFicha(db, id))
  })

  app.put('/api/produtos/:id/composicao', async (c) => {
    const id = idDe(c.req.param('id'))
    const { versao, itens } = z.object({ versao: zVersao, itens: z.array(z.object({ itemId: z.number().int().positive(), qtd: z.number().int().min(1).max(999) })).max(50) }).parse(await c.req.json())
    db.tx(() => {
      const cat = carregar(db)
      const p = achar(cat, id)
      if (p.tipo !== 'kit') throw new ErroDeRegra('Só kit tem composição', 409)
      if (new Set(itens.map((i) => i.itemId)).size !== itens.length) throw new ErroDeRegra('Componente repetido')
      for (const i of itens) {
        const item = achar(cat, i.itemId)
        if (item.tipo === 'pai') throw new ErroDeRegra(`Escolha uma variação de ${item.sku}`, 409)
        if (item.arquivado && !cat.itens(id).some((x) => x.itemId === item.id)) throw new ErroDeRegra(`${item.sku} está arquivado`, 409)
      }
      const ciclo = acharCiclo(id, itens, cat.itens)
      if (ciclo) throw new ErroDeRegra(`O kit conteria ele mesmo: ${ciclo.map((x) => cat.produto(x).sku).join(' › ')}`, 409)
      if (!db.run('UPDATE produto SET versao = versao + 1 WHERE id = ? AND versao = ?', id, versao).mudou) throw new ErroDeRegra('Outra pessoa mudou este produto. Recarregue a ficha.', 409)
      const texto = (l: { itemId: number; qtd: number }[]) => l.map((i) => `${i.qtd}× ${cat.produto(i.itemId).sku}`).join(', ')
      const antes = texto(cat.itens(id))
      db.run('DELETE FROM kit_item WHERE kit_id = ?', id)
      for (const i of itens) db.run('INSERT INTO kit_item VALUES (?, ?, ?)', id, i.itemId, i.qtd)
      registrar(db, id, 'composicao', antes, texto([...itens].sort((a, b) => a.itemId - b.itemId)), 'ficha', em())
    })
    return c.json(verFicha(db, id))
  })

  app.post('/api/produtos/:id/variacoes', async (c) => {
    const id = idDe(c.req.param('id'))
    const lista = z.array(z.string().trim().max(40)).max(MAX_CELULAS)
    const corpo = z.object({ cores: lista, tamanhos: lista, criar: z.array(z.string().max(100)).max(MAX_CELULAS).optional() }).parse(await c.req.json())
    return db.tx(() => {
      const cat = carregar(db)
      const pai = achar(cat, id)
      if (pai.tipo !== 'pai') throw new ErroDeRegra('Só produto com variações tem matriz', 409)
      const r = cruzar({ ...corpo, existentes: cat.variacoes(id), padrao: lerAjustes(db).padraoVariacao, paiSku: pai.sku, ocupados: ocupados(cat) })
      if (!r.ok) throw new ErroDeRegra(r.erro)
      if (!corpo.criar) return c.json({ celulas: r.valor })
      if (pai.arquivado) throw new ErroDeRegra('Produto arquivado', 409)
      const pedidas = new Set(corpo.criar)
      const novas = r.valor.filter((x) => x.id === null && pedidas.has(x.sku))
      if (!novas.length) throw new ErroDeRegra('Nenhuma variação nova escolhida')
      if (novas.length !== pedidas.size) throw new ErroDeRegra('A matriz mudou. Confira de novo.', 409)
      for (const n of novas) criar(db, { tipo: 'variacao', sku: n.sku, paiId: id, cor: n.cor, tamanho: n.tamanho, valores: {} }, 'criacao', em())
      return c.json({ criadas: novas.length }, 201)
    })
  })

  app.put('/api/produtos/:id/arquivado', async (c) => {
    const id = idDe(c.req.param('id'))
    const { arquivado } = z.object({ arquivado: z.boolean() }).parse(await c.req.json())
    db.tx(() => {
      const cat = carregar(db)
      const p = achar(cat, id)
      const alvos = [p, ...(p.tipo === 'pai' ? cat.variacoes(id) : [])].filter((x) => x.arquivado !== arquivado)
      if (arquivado) {
        const kit = alvos.flatMap((x) => cat.kitsCom(x.id)).map((k) => cat.produto(k)).find((k) => !k.arquivado)
        if (kit) throw new ErroDeRegra(`Está no kit ${kit.sku}. Tire de lá antes.`, 409)
      } else if (p.paiId && cat.produto(p.paiId).arquivado) throw new ErroDeRegra('O produto pai está arquivado', 409)
      for (const x of alvos) {
        db.run('UPDATE produto SET arquivado = ?, versao = versao + 1 WHERE id = ?', Number(arquivado), x.id)
        db.run('DELETE FROM conflito WHERE produto_id = ?', x.id)
        registrar(db, x.id, 'arquivado', !arquivado, arquivado, 'ficha', em())
      }
    })
    return c.json(verFicha(db, id))
  })

  app.get('/api/ajustes', (c) => c.json(verAjustes(db)))
  app.put('/api/ajustes', async (c) => {
    const { donos, ...a } = z.object({
      padraoProduto: z.string().max(60), padraoVariacao: z.string().max(60), padraoKit: z.string().max(60),
      fator: z.number().refine((f) => (FATORES as readonly number[]).includes(f), 'Fator desconhecido'), donos: z.record(zCampo, zLado),
    }).parse(await c.req.json())
    const conferir = (padrao: string, tipo: 'produto' | 'variacao' | 'kit') => { const r = validarPadrao(padrao, tipo); if (!r.ok) throw new ErroDeRegra(r.erro); return r.valor }
    const novos = { padraoProduto: conferir(a.padraoProduto, 'produto'), padraoVariacao: conferir(a.padraoVariacao, 'variacao'), padraoKit: conferir(a.padraoKit, 'kit'), fator: a.fator }
    db.tx(() => {
      gravarAjustes(db, novos)
      for (const [campo, dono] of Object.entries(donos as Donos)) {
        db.run('INSERT INTO dono_padrao VALUES (?, ?) ON CONFLICT (campo) DO UPDATE SET dono = excluded.dono', campo, dono)
        db.run('DELETE FROM dono_excecao WHERE campo = ? AND dono = ?', campo, dono)
      }
    })
    return c.json(verAjustes(db))
  })

  rotasSync(app, db, agora)
  rotasPlanilha(app, db, agora)
  return app
}
