// Matemática da viagem — fonte única da página e dos testes.
// Módulo ES: a home importa e os testes importam a mesma fonte.
export const ContaViagem = (() => {
  function calcular(s) {
    const frete = Math.max(0, +s.frete || 0);
    const diesel = Math.max(0, +s.diesel || 0);
    const pedagio = Math.max(0, +s.pedagio || 0);
    const despesas = Math.max(0, +s.despesas || 0);
    const km = Math.max(0, +s.km || 0);
    const pct = Math.min(99, Math.max(0, +s.comissaoPct || 0));
    const comissao = Math.round(frete * pct / 100);
    const custoFixo = diesel + pedagio + despesas;    // não depende do frete
    const custo = custoFixo + comissao;
    const saldo = frete - custo;
    // Frete pra empatar: F − F·pct = custoFixo  →  F = custoFixo / (1 − pct)
    const empate = custoFixo / (1 - pct / 100);
    return {
      comissao, custoFixo, custo, saldo, empate,
      margem: frete ? saldo / frete * 100 : 0,
      custoKm: km ? custo / km : 0,
      dieselPct: frete ? diesel / frete * 100 : 0,
      custoPct: frete ? custo / frete * 100 : 0,
    };
  }
  function estadoDe(c) {
    return c.saldo < 0 ? 'prejuizo' : (c.margem < 18 ? 'apertado' : 'bom');
  }
  return { calcular, estadoDe };
})();
if (typeof window !== 'undefined') window.ContaViagem = ContaViagem;
