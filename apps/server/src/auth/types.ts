/** Identidad verificada de un jugador conectado. */
export interface AuthIdentity {
  userId: string;
  /** Nombre sugerido (metadatos del registro); el servidor lo valida antes de usarlo. */
  suggestedName: string | null;
}

export interface AuthVerifier {
  verify(token: string): Promise<AuthIdentity>;
}

export class AuthError extends Error {
  constructor(message = 'Sesión no válida') {
    super(message);
  }
}
