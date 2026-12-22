import { describe, expect, test } from 'vitest'
import { porCampo, vazios, type Lado, type ValorCampo } from '../src/core/campos.ts'
import { mesclar, mesclarCampo } from '../src/core/mescla.ts'

const m = (base: ValorCampo | undefined, local: ValorCampo, remoto: ValorCampo, dono: Lado | 'calculado' = 'aqui') => {
  const d = mesclarCampo({ campo: 'preco', base, local, remoto, dono })
  return d.acao === 'conflito' ? d.motivo : d.acao
}

describe('com base', () => {
  test('ninguém mudou', () => expect(m(1, 1, 1)).toBe('igual'))
  test('os dois mudaram para o mesmo valor', () => expect(m(1, 2, 2)).toBe('convergiu'))
  test('só o dono mudou: anda sozinho', () => {
    expect(m(1, 2, 1, 'aqui')).toBe('enviar')
    expect(m(1, 1, 2, 'erp')).toBe('receber')
  })
  test('só quem não é dono mudou: pergunta', () => {
    expect(m(1, 1, 2, 'aqui')).toBe('fora_do_dono')
    expect(m(1, 2, 1, 'erp')).toBe('fora_do_dono')
  })
  test('os dois mudaram: pergunta, seja quem for o dono', () => {
    expect(m(1, 2, 3, 'aqui')).toBe('dois_lados')
    expect(m(1, 2, 3, 'erp')).toBe('dois_lados')
  })
  test('apagar também é mudança', () => {
    expect(m(1, null, 1, 'aqui')).toBe('enviar')
    expect(m(1, null, 1, 'erp')).toBe('fora_do_dono')
    expect(m(1, 2, null, 'aqui')).toBe('dois_lados')
    expect(m(null, null, 3, 'erp')).toBe('receber')
  })
  test('zero não é vazio', () => expect(m(0, 0, null, 'erp')).toBe('receber'))
})

describe('sem base', () => {
  test('iguais convergem, vazio cede, diferentes perguntam', () => {
    expect(m(undefined, 1, 1)).toBe('convergiu')
    expect(m(undefined, null, null)).toBe('convergiu')
    expect(m(undefined, null, 1, 'aqui')).toBe('receber')
    expect(m(undefined, 1, null, 'erp')).toBe('enviar')
    expect(m(undefined, 1, 2)).toBe('sem_base')
  })
})

describe('calculado', () => {
  test('sempre vai, nunca pergunta; sem resultado não apaga o ERP', () => {
    expect(m(1, 1, 2, 'calculado')).toBe('enviar')
    expect(m(1, 2, 3, 'calculado')).toBe('enviar')
    expect(m(undefined, 1, 2, 'calculado')).toBe('enviar')
    expect(m(1, null, 1, 'calculado')).toBe('sem_calculo')
  })
})

test('aplicar o decidido e mesclar de novo não acha mais nada', () => {
  const valores = [null, 1, 2, 3]
  for (const base of [undefined, ...valores]) for (const local of valores) for (const remoto of valores) for (const dono of ['aqui', 'erp'] as const) {
    const d = mesclarCampo({ campo: 'preco', base, local, remoto, dono })
    if (d.acao === 'conflito') {
      for (const v of [local, remoto]) expect(m(v, v, v, dono)).toBe('igual')
      continue
    }
    const v = d.acao === 'receber' ? remoto : local
    expect(m(v, v, v, dono)).toBe('igual')
    // Queda depois de escrever no ERP e antes de gravar a base.
    if (d.acao === 'enviar') expect(m(base, local, local, dono)).toBe('convergiu')
  }
})

test('campo recusado pelo ERP fica fora, os outros seguem', () => {
  const dono = porCampo<Lado>(() => 'aqui')
  const r = mesclar({ base: { nome: 'a', preco: 1 }, local: { ...vazios(), nome: 'b', preco: 1 }, remoto: { nome: 'a' }, dono })
  expect(r.map((d) => [d.campo, d.acao])).toEqual([['nome', 'enviar']])
})
