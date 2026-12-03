import { describe, expect, it } from 'vitest';
import { cpfValido, crc16, lerChave, normalizarChave, pixCopiaECola } from './pix';

describe('Pix copia e cola (BR Code)', () => {
  it('reproduz o exemplo do Manual do BR Code do Banco Central', () => {
    const p = pixCopiaECola({ chave: '123e4567-e12b-12d1-a456-426655440000', nome: 'Fulano de Tal', cidade: 'BRASILIA' });
    expect(p).toBe('00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D');
  });
  it('CRC16 confere com o vetor de teste do CCITT-FALSE', () => {
    expect(crc16('123456789')).toBe('29B1');
  });
  it('celular vira +55 e o valor entra com duas casas', () => {
    const p = pixCopiaECola({ chave: '+55 61 98214-3538', valor: 5560.9, nome: 'Mário Felipe Estêves', cidade: 'Brasília' });
    expect(p).toContain('0114+5561982143538');
    expect(p).toContain('54075560.90');
    expect(p).toContain('5920MARIO FELIPE ESTEVES'.replace('MARIO FELIPE ESTEVES', 'Mario Felipe Esteves'));
    expect(p).toContain('6008Brasilia');
    expect(p.slice(-4)).toBe(crc16(p.slice(0, -4)));
  });
  it('normaliza as chaves', () => {
    expect(normalizarChave('(61) 98214-3538')).toBe('+5561982143538');
    expect(normalizarChave('+55 (61) 98214-3538')).toBe('+5561982143538');
    expect(normalizarChave('Fulano@Exemplo.com')).toBe('fulano@exemplo.com');
    expect(normalizarChave('123.456.789-09')).toBe('12345678909');
    expect(normalizarChave('61982143538')).toBe('+5561982143538'); // não é CPF válido, tem cara de celular
    expect(lerChave('5561982143538')).toEqual({ chave: '+5561982143538', tipo: 'celular' });
    expect(lerChave('11.222.333/0001-81').tipo).toBe('cnpj');
    expect(cpfValido('12345678909')).toBe(true);
    expect(cpfValido('61982143538')).toBe(false);
  });
  it('sem valor não leva o campo 54; mensagem entra sem acento', () => {
    const p = pixCopiaECola({ chave: 'a@b.com', mensagem: 'Divisão dezembro' });
    expect(p).not.toMatch(/54\d{2}\d/);
    expect(p).toContain('Divisao dezembro');
  });
});
