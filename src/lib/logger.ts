/**
 * Único ponto do app autorizado a falar direto com o console.
 *
 * A regra `quality/no-direct-console` proíbe `console.*` no resto de `src/`;
 * este arquivo é o adaptador isento no `eslint.config.js`. Os métodos apenas
 * repassam os argumentos, sem formatar, filtrar ou esconder nada: o que
 * aparecia no console antes continua aparecendo igual. Se um dia entrar um
 * coletor de erros, é aqui que ele se conecta, num lugar só.
 */
export const logger = {
  debug: (...args: unknown[]): void => {
    console.debug(...args);
  },
  info: (...args: unknown[]): void => {
    console.info(...args);
  },
  warn: (...args: unknown[]): void => {
    console.warn(...args);
  },
  error: (...args: unknown[]): void => {
    console.error(...args);
  },
};
