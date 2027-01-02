/**
 * Único ponto do app autorizado a falar direto com o console.
 *
 * A regra `quality/no-direct-console` proíbe `console.*` no resto de `src/`;
 * este arquivo é o adaptador isento no `eslint.config.js`. Cada método é o
 * próprio método do console ligado a ele, sem função no meio: os argumentos
 * chegam iguais e o DevTools mostra a linha de quem chamou, não a deste
 * arquivo. Se um dia entrar um coletor de erros, é aqui que ele se conecta,
 * num lugar só.
 */
type LogMethod = (...args: unknown[]) => void;

export const logger: Record<"debug" | "info" | "warn" | "error", LogMethod> = {
  get debug() {
    return console.debug.bind(console) as LogMethod;
  },
  get info() {
    return console.info.bind(console) as LogMethod;
  },
  get warn() {
    return console.warn.bind(console) as LogMethod;
  },
  get error() {
    return console.error.bind(console) as LogMethod;
  },
};
