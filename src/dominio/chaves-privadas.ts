const CHAVES_PRIVADAS = new Set([
  'telefone', 'fone', 'phone', 'phonenumber', 'mobile', 'mobilenumber', 'celular', 'whatsapp', 'whatsappnumber', 'jid',
  'nomecompleto', 'fullname', 'comochamar', 'preferredname', 'callingname',
])

export function ehChavePrivada(chave: string): boolean {
  return CHAVES_PRIVADAS.has(chave.toLowerCase().replace(/[^a-z0-9]/g, ''))
}
