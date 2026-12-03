/** Logger mínimo estructurado (JSON en producción, legible en desarrollo). */
type Level = 'debug' | 'info' | 'warn' | 'error';
const prod = process.env.NODE_ENV === 'production';

function log(level: Level, msg: string, data?: Record<string, unknown>) {
  if (prod) {
    console[level === 'debug' ? 'log' : level](JSON.stringify({ t: new Date().toISOString(), level, msg, ...data }));
  } else {
    const extra = data ? ' ' + JSON.stringify(data) : '';
    console[level === 'debug' ? 'log' : level](`[${level.toUpperCase()}] ${msg}${extra}`);
  }
}

export const logger = {
  debug: (m: string, d?: Record<string, unknown>) => log('debug', m, d),
  info: (m: string, d?: Record<string, unknown>) => log('info', m, d),
  warn: (m: string, d?: Record<string, unknown>) => log('warn', m, d),
  error: (m: string, d?: Record<string, unknown>) => log('error', m, d),
};
