// Tempo real desligado: o CRM não tem servidor socket.io. As telas recarregam pelas próprias ações.

/** Mesma assinatura da Clara; aqui não assina nada (as telas continuam funcionando sem atualização ao vivo) */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function useEvento(_evento: string, _fn: (dados: any) => void) { /* sem tempo real */ }
