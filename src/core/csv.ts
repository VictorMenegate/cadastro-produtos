export interface Registro { linha: number; celulas: string[] }

/** Separador pela primeira linha, fora de aspas: Excel em português exporta com ponto e vírgula. */
function separador(texto: string): string {
  const conta: Record<string, number> = { ';': 0, ',': 0, '\t': 0 }
  let aspas = false
  for (const c of texto) {
    if (c === '"') aspas = !aspas
    else if (c === '\n' && !aspas) break
    else if (!aspas && c in conta) conta[c]!++
  }
  return Object.entries(conta).reduce((a, b) => (b[1] > a[1] ? b : a))[0]
}

/** Aceita aspas dobradas e quebra de linha dentro da célula. `linha` é a do arquivo, para o erro apontar certo. */
export function lerCsv(entrada: string): { registros: Registro[]; erro?: string } {
  const texto = entrada.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const sep = separador(texto)
  const registros: Registro[] = []
  let celulas: string[] = []
  let atual = ''
  let aspas = false
  let linha = 1
  let inicio = 1
  const fechar = () => {
    celulas.push(atual)
    if (celulas.some((c) => c.trim())) registros.push({ linha: inicio, celulas: celulas.map((c) => c.trim()) })
    celulas = []; atual = ''; inicio = linha + 1
  }
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { atual += '"'; i++ }
      else if (c === '"') aspas = false
      else { if (c === '\n') linha++; atual += c }
    } else if (c === '"' && !atual.trim()) { aspas = true; atual = '' }
    else if (c === sep) { celulas.push(atual); atual = '' }
    else if (c === '\n') { fechar(); linha++ }
    else atual += c
  }
  if (aspas) return { registros, erro: `Aspas abertas na linha ${inicio} e nunca fechadas` }
  fechar()
  return { registros }
}

/** Texto que começa com = + - @ viraria fórmula ao abrir a planilha: ganha um apóstrofo. */
export function escreverCsv(linhas: string[][]): string {
  const celula = (v: string) => {
    const s = /^[=+@\t]|^-(?!\d)/.test(v) ? `'${v}` : v
    return /[";\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
  }
  return `\uFEFF${linhas.map((l) => l.map(celula).join(';')).join('\r\n')}\r\n`
}
