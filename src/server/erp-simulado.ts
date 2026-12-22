import type { CorpoErp } from '../core/erp.ts'
import type { Db } from './db.ts'

export interface RegistroErp { id: number; sku: string; versao: number; corpo: CorpoErp }
export class ErroErp extends Error {
  tipo: 'fora' | 'versao' | 'recusa'
  constructor(tipo: 'fora' | 'versao' | 'recusa', mensagem: string) { super(mensagem); this.tipo = tipo }
}
/** O que a sincronização espera de um ERP. Um cliente HTTP de verdade entraria aqui. */
export interface Erp {
  listar(): Promise<RegistroErp[]>
  criar(sku: string, corpo: CorpoErp): Promise<RegistroErp>
  /** Só as colunas enviadas mudam. Falha com 'versao' se o registro mudou desde a leitura. */
  gravar(id: number, versao: number, corpo: CorpoErp): Promise<RegistroErp>
}

type Linha = Omit<RegistroErp, 'corpo'> & { corpo: string }
const abrir = (l: Linha): RegistroErp => ({ ...l, corpo: JSON.parse(l.corpo) as CorpoErp })
export const lerErp = (db: Db) => db.all<Linha>('SELECT * FROM erp_item ORDER BY id').map(abrir)

export function erpSimulado(db: Db, fora: () => boolean): Erp {
  const conferir = async () => { await Promise.resolve(); if (fora()) throw new ErroErp('fora', 'ERP fora do ar') }
  const ler = (id: number) => abrir(db.get<Linha>('SELECT * FROM erp_item WHERE id = ?', id)!)
  return {
    async listar() { await conferir(); return lerErp(db) },
    async criar(sku, corpo) {
      await conferir()
      if (db.get('SELECT 1 FROM erp_item WHERE sku = ?', sku)) throw new ErroErp('recusa', `ERP já tem o SKU ${sku}`)
      return ler(db.run('INSERT INTO erp_item (sku, corpo) VALUES (?, ?)', sku, JSON.stringify(corpo)).id)
    },
    async gravar(id, versao, corpo) {
      await conferir()
      const atual = db.get<Linha>('SELECT * FROM erp_item WHERE id = ?', id)
      if (!atual) throw new ErroErp('recusa', 'Item não existe mais no ERP')
      if (atual.versao !== versao) throw new ErroErp('versao', 'Item mudou no ERP')
      db.run('UPDATE erp_item SET corpo = ?, versao = versao + 1 WHERE id = ?', JSON.stringify({ ...abrir(atual).corpo, ...corpo }), id)
      return ler(id)
    },
  }
}
