// Pix "copia e cola" (BR Code estático, padrão EMV do Banco Central) com o valor já preenchido.

/** Quem recebe: aparece no app do banco de quem paga (o banco mostra também o nome cadastrado na chave). */
export const RECEBEDOR = { nome: 'MARIO FELIPE ESTEVES', cidade: 'BRASILIA' };

const campo = (id: string, valor: string) => `${id}${String(valor.length).padStart(2, '0')}${valor}`;

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), como pede o Manual do BR Code. */
export function crc16(s: string): string {
  let crc = 0xffff;
  for (const b of new TextEncoder().encode(s)) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Sem acento e só caracteres aceitos no BR Code, cortado no tamanho máximo. */
const limpo = (s: string, max: number) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 .\-]/g, '').trim().slice(0, max);

export function cpfValido(d: string): boolean {
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n: number) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

export type TipoChave = 'celular' | 'email' | 'cpf' | 'cnpj' | 'aleatoria' | 'desconhecida';

/** Chave como o DICT guarda (celular "+55DDNNNNNNNNN", e-mail em minúsculas, CPF/CNPJ só dígitos) e o tipo.
 *  11 dígitos sem "+55": é CPF se o dígito verificador fecha; senão, se parece celular (DDD + 9), é celular. */
export function lerChave(chave: string): { chave: string; tipo: TipoChave } {
  const c = chave.trim();
  if (c.includes('@')) return { chave: c.toLowerCase(), tipo: 'email' };
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c)) return { chave: c.toLowerCase(), tipo: 'aleatoria' };
  const d = c.replace(/\D/g, '');
  if (/^\+/.test(c)) return { chave: '+' + d, tipo: 'celular' };
  if (d.length === 14) return { chave: d, tipo: 'cnpj' };
  if (d.length === 13 && d.startsWith('55') && d[4] === '9') return { chave: '+' + d, tipo: 'celular' };
  if (d.length === 11) {
    const celular = /^[1-9][1-9]9\d{8}$/.test(d);
    if (cpfValido(d) && !/[()]/.test(c)) return { chave: d, tipo: 'cpf' };
    if (celular) return { chave: '+55' + d, tipo: 'celular' };
    return { chave: d, tipo: 'cpf' };
  }
  return { chave: d || c, tipo: 'desconhecida' };
}
export const normalizarChave = (chave: string) => lerChave(chave).chave;

export function pixCopiaECola(p: { chave: string; valor?: number | null; nome?: string; cidade?: string; txid?: string; mensagem?: string }): string {
  const chave = normalizarChave(p.chave);
  const msg = p.mensagem ? limpo(p.mensagem, Math.max(0, 99 - 4 - 18 - 4 - chave.length - 4)) : '';
  const conta = campo('00', 'br.gov.bcb.pix') + campo('01', chave) + (msg ? campo('02', msg) : '');
  const txid = (p.txid ?? '***').replace(/[^A-Za-z0-9*]/g, '').slice(0, 25) || '***';
  const corpo =
    campo('00', '01') +
    campo('26', conta) +
    campo('52', '0000') +
    campo('53', '986') +
    (p.valor != null && p.valor > 0 ? campo('54', p.valor.toFixed(2)) : '') +
    campo('58', 'BR') +
    campo('59', limpo(p.nome ?? RECEBEDOR.nome, 25)) +
    campo('60', limpo(p.cidade ?? RECEBEDOR.cidade, 15)) +
    campo('62', campo('05', txid)) +
    '6304';
  return corpo + crc16(corpo);
}
