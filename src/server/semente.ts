import { CAMPOS, vazios, type Campo, type Lado, type Valores } from '../core/campos.ts'
import { vendavel, type Tipo } from '../core/catalogo.ts'
import { COLUNA_ERP, paraErp } from '../core/erp.ts'
import { digitoGtin } from '../core/gtin.ts'
import { gerarSku } from '../core/sku.ts'
import type { Db } from './db.ts'
import { lerErp } from './erp-simulado.ts'
import { AJUSTES_PADRAO, carregar, criar, gravarVinculo, lerVinculos, registrar } from './repo.ts'
import { guardarConflitos, planejar } from './sync.ts'

const DONO_ERP: Campo[] = ['ncm', 'custo']
const codigo = (n: number) => { const c = `7890000${String(n).padStart(5, '0')}`; return c + digitoGtin(c) }

type Basico = [nome: string, marca: string, categoria: string, ncm: string, custo: number, preco: number, peso: number, c: number, l: number, a: number, descricao: string]
const SIMPLES: Record<string, Basico> = {
  garrafa: ['Garrafa térmica 750 ml', 'Serra Alta', 'Hidratação', '96170010', 4180, 9990, 412, 285, 82, 82, 'Garrafa de aço inox com parede dupla e vácuo. Mantém frio por 24 horas e quente por 12. Tampa de rosca com alça.'],
  squeeze: ['Squeeze flexível 500 ml', 'Serra Alta', 'Hidratação', '39233090', 1150, 3490, 64, 220, 75, 70, 'Squeeze macio que encolhe conforme esvazia. Bico com trava e boca larga para lavar e colocar gelo.'],
  corda: ['Corda de pular com rolamento', 'Pulso', 'Treino', '95069100', 1390, 4490, 180, 210, 120, 45, 'Cabo de aço revestido de 3 metros, regulável, com rolamento nas duas pontas e pegada emborrachada.'],
  halter2: ['Halter emborrachado 2 kg', 'Pulso', 'Treino', '95069100', 1720, 4290, 2050, 180, 75, 75, 'Halter de ferro fundido com capa emborrachada, formato sextavado que não rola no chão. Vendido por unidade.'],
  halter5: ['Halter emborrachado 5 kg', 'Pulso', 'Treino', '95069100', 3890, 8990, 5080, 230, 105, 105, 'Halter de ferro fundido com capa emborrachada, formato sextavado que não rola no chão. Vendido por unidade.'],
  colchonete: ['Colchonete dobrável 10 mm', 'Pulso', 'Treino', '40169990', 2960, 7990, 690, 620, 210, 90, 'Colchonete de espuma de célula fechada, dobra em três partes e tem alça. Fácil de limpar com pano úmido.'],
  elastico: ['Faixa elástica média', 'Pulso', 'Treino', '40169990', 640, 2490, 95, 150, 110, 25, 'Faixa de resistência média em látex natural, 1,5 metro. Serve para aquecimento, força e alongamento.'],
  toalha: ['Toalha de secagem rápida', 'Margem', 'Acessórios', '63026000', 1480, 3990, 140, 240, 160, 30, 'Toalha de microfibra de 40 por 80 centímetros. Seca rápido e ocupa pouco espaço na mochila.'],
  mochila: ['Mochila de hidratação 8 L', 'Serra Alta', 'Mochilas', '42029200', 9870, 24990, 540, 420, 230, 80, 'Mochila de 8 litros com reservatório de 2 litros, peitoral ajustável e bolsos de acesso rápido no cinto.'],
  lanterna: ['Lanterna de cabeça 300 lúmens', 'Serra Alta', 'Acessórios', '85131010', 3240, 8990, 88, 110, 85, 60, 'Lanterna recarregável por USB, três intensidades e luz vermelha. Faixa elástica lavável.'],
  cadarco: ['Cadarço elástico', 'Margem', 'Acessórios', '63079090', 380, 1490, 22, 130, 80, 15, ''],
  pochete: ['Pochete de corrida', 'Margem', 'Acessórios', '42029200', 1890, 5490, 96, 230, 110, 25, 'Pochete ajustável com bolso para celular e saída de fone. Tecido leve que não balança durante a corrida.'],
}
const FAMILIAS: { chave: string; sku: string; b: Basico; cores: string[]; tamanhos: string[]; pula?: string[] }[] = [
  { chave: 'camiseta', sku: 'VES-CAR-001', b: ['Camiseta Ritmo', 'Margem', 'Vestuário', '61099000', 2140, 6990, 135, 280, 220, 25, 'Camiseta de corrida que seca rápido, com costura plana.'], cores: ['Azul-marinho', 'Azul claro', 'Preto', 'Coral'], tamanhos: ['P', 'M', 'G', 'GG'], pula: ['CoralGG'] },
  { chave: 'meia', sku: 'VES-MEI-001', b: ['Meia Passada cano médio', 'Margem', 'Vestuário', '61159500', 690, 2490, 48, 190, 95, 25, 'Meia de corrida com reforço no calcanhar e na ponta, faixa de compressão no arco e tecido que respira.'], cores: ['Branco', 'Preto'], tamanhos: ['34-38', '39-43'] },
  { chave: 'luva', sku: 'TRE-LUV-001', b: ['Luva de treino Firme', 'Pulso', 'Treino', '42032100', 1980, 5990, 110, 180, 120, 40, 'Luva meio dedo com palma acolchoada, munhequeira de ajuste e tecido respirável no dorso.'], cores: ['Preto', 'Grafite'], tamanhos: ['P', 'M', 'G'] },
]

/** Loja de esporte fictícia, com os problemas de cadastro de sempre. Só entra com o banco vazio. */
export function semear(db: Db, agora = new Date()) {
  if (db.get('SELECT 1 FROM produto LIMIT 1')) return
  const ha = (dias: number, horas = 0) => new Date(agora.getTime() - dias * 86_400_000 - horas * 3_600_000).toISOString()
  db.tx(() => {
    for (const c of CAMPOS) db.run('INSERT INTO dono_padrao VALUES (?, ?)', c, DONO_ERP.includes(c) ? 'erp' : 'aqui')
    const ocupados = new Set<string>()
    const ids: Record<string, number> = {}
    let seq = 100
    const novo = (chave: string, tipo: Tipo, sku: string, valores: Partial<Valores>, extra = {}) => {
      ocupados.add(sku)
      return (ids[chave] = criar(db, { tipo, sku, valores: { ...vazios(), ...valores }, ...extra }, 'criacao', ha(90)))
    }
    const valores = ([nome, marca, categoria, ncm, custo, preco, peso, comprimento, largura, altura, descricao]: Basico): Valores =>
      ({ nome, marca, categoria, ncm, custo, preco, peso, comprimento, largura, altura, descricao: descricao || null, gtin: null })

    for (const [chave, b] of Object.entries(SIMPLES)) {
      const v = valores(b)
      novo(chave, 'simples', gerarSku(AJUSTES_PADRAO.padraoProduto, { categoria: b[2], nome: b[0] }, ocupados), { ...v, gtin: codigo(++seq) })
    }
    for (const f of FAMILIAS) {
      const v = valores(f.b)
      const paiId = novo(f.chave, 'pai', f.sku, { ...v, ncm: null, custo: null })
      for (const cor of f.cores) for (const tamanho of f.tamanhos) {
        if (f.pula?.includes(cor + tamanho)) continue
        const sku = gerarSku(AJUSTES_PADRAO.padraoVariacao, { pai: f.sku, cor, tamanho }, ocupados)
        novo(`${f.chave}/${cor}/${tamanho}`, 'variacao', sku, { gtin: codigo(++seq), ncm: v.ncm, custo: v.custo }, { paiId, cor, tamanho })
      }
    }
    const kit = (chave: string, sku: string, nome: string, preco: number, medidas: [number, number, number], itens: [string, number][], descricao: string) => {
      const id = novo(chave, 'kit', sku, { nome, marca: 'Pulso', categoria: 'Kits', descricao: descricao || null, preco, ncm: '95069100', gtin: codigo(++seq), comprimento: medidas[0], largura: medidas[1], altura: medidas[2] })
      for (const [i, qtd] of itens) db.run('INSERT INTO kit_item VALUES (?, ?, ?)', id, ids[i]!, qtd)
    }
    kit('kitHalter', 'KIT-HALT-01', 'Kit halteres 2 kg e 5 kg', 23990, [260, 240, 230], [['halter2', 2], ['halter5', 2]], 'Um par de halteres de 2 kg e um par de 5 kg, para montar treinos de força em casa com pouca coisa.')
    kit('kitCasa', 'KIT-CASA-01', 'Kit treino em casa', 34990, [640, 270, 330], [['kitHalter', 1], ['colchonete', 1], ['elastico', 2], ['corda', 1]], 'O kit de halteres com colchonete, duas faixas elásticas e corda de pular. O básico para começar em casa.')
    kit('kitCorrida', 'KIT-CORR-01', 'Kit primeira corrida', 14990, [300, 240, 110], [['camiseta/Preto/M', 1], ['meia/Preto/39-43', 2], ['squeeze', 1], ['cadarco', 1]], '')

    // Até aqui os dois lados estavam de acordo.
    const cat = carregar(db)
    const fora = new Set([ids.lanterna, ids['luva/Grafite/G'], ids.pochete])
    for (const p of cat.lista.filter(vendavel)) {
      if (fora.has(p.id)) continue
      const base = cat.valores(p.id)
      const erpId = db.run('INSERT INTO erp_item (sku, corpo) VALUES (?, ?)', p.sku, JSON.stringify(paraErp(base))).id
      gravarVinculo(db, { produtoId: p.id, erpId, base, em: ha(2, 3) })
    }

    // Daqui em diante cada um andou sozinho.
    const versao = new Map<number, number>()
    const aqui = (chave: string, campo: Campo, para: string | number | null, dias: number, via: 'ficha' | 'planilha' = 'ficha') => {
      const id = ids[chave]!
      const de = cat.valores(id)[campo]
      db.run(`UPDATE produto SET ${campo} = ?, versao = versao + 1 WHERE id = ?`, para, id)
      registrar(db, id, campo, de, para, via, ha(dias, versao.size))
      versao.set(id, 1)
    }
    const la = (chave: string, coluna: Campo, texto: string) => {
      const sku = cat.produto(ids[chave]!).sku
      const item = lerErp(db).find((r) => r.sku === sku)!
      db.run('UPDATE erp_item SET corpo = ?, versao = versao + 1 WHERE id = ?', JSON.stringify({ ...item.corpo, [COLUNA_ERP[coluna]]: texto }), item.id)
    }
    /** Buraco antigo, já igual nos dois lados. */
    const buraco = (chave: string, campo: Campo, valor: string | number | null) => {
      const v = lerVinculos(db).get(ids[chave]!)
      db.run(`UPDATE produto SET ${campo} = ? WHERE id = ?`, valor, ids[chave]!)
      if (!v) return
      gravarVinculo(db, { ...v, base: { ...v.base, [campo]: valor } })
      la(chave, campo, paraErp({ [campo]: valor })[COLUNA_ERP[campo]]!)
    }
    const camiseta = 'camiseta/Azul-marinho/M'
    aqui(camiseta, 'preco', 7490, 1)
    la(camiseta, 'preco', '64.90')
    la(camiseta, 'peso', '0.142')
    la(camiseta, 'custo', '22.35')
    aqui(camiseta, 'altura', 30, 3, 'planilha')
    aqui('garrafa', 'nome', 'Garrafa térmica inox 750 ml', 1)
    la('garrafa', 'nome', 'GARRAFA TERM INOX 750')
    aqui('mochila', 'preco', 26990, 2, 'planilha')
    aqui('corda', 'descricao', 'Cabo de aço revestido de 3 metros, regulável sem ferramenta, com rolamento nas duas pontas e pegada emborrachada.', 4)
    la('halter5', 'custo', '41.20')
    la('toalha', 'categoria', 'Toalhas')
    la('colchonete', 'gtin', '7890000001065')
    buraco('elastico', 'gtin', `200000000015${digitoGtin('200000000015')}`)
    buraco(camiseta, 'ncm', null)
    buraco('squeeze', 'ncm', null)
    buraco('pochete', 'gtin', null)
    buraco('pochete', 'ncm', null)
    buraco('pochete', 'custo', null)
    buraco('lanterna', 'custo', null)
    buraco('luva/Grafite/P', 'gtin', null)
    buraco('luva/Grafite/M', 'gtin', null)
    buraco('luva/Grafite/G', 'custo', null)
    buraco('halter2', 'peso', 2)
    buraco('camiseta/Coral/G', 'gtin', null)
    db.run('INSERT INTO dono_excecao VALUES (?, ?, ?)', ids.mochila!, 'custo', 'aqui' satisfies Lado)
    db.run('INSERT INTO erp_item (sku, corpo) VALUES (?, ?)', 'ACE-VISE-001', JSON.stringify(paraErp({ ...vazios(), nome: 'Viseira esportiva', marca: 'Margem', categoria: 'Acessórios', ncm: '65050090', custo: 1240, preco: 3990, gtin: codigo(190) })))

    for (const [dias, ...r] of [[2, 0, 3, 5, 0, 0], [4, 2, 11, 1, 1, 0], [5, 0, 0, 0, 1, 1], [8, 38, 0, 0, 0, 0]] as const) {
      db.run('INSERT INTO rodada (em, criados, enviados, recebidos, conflitos, falhas) VALUES (?, ?, ?, ?, ?, ?)', ha(dias, 3), ...r)
    }
    for (const i of planejar(carregar(db), lerVinculos(db), lerErp(db)).itens) guardarConflitos(db, i, ha(0, 5))
  })
}
