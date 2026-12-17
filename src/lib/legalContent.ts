// RASCUNHO para revisão de Daniel (e idealmente de um advogado) antes do
// lançamento — issue #290. Não inventar dados da empresa: onde falta
// informação, fica o marcador [PREENCHER: ...] visível de propósito.

export const LEGAL_PLACEHOLDERS = [
  "Isadora dos Anjos de Borba (proprietária, a confirmar com advogado)",
  "CNPJ 00.000.000/0001-00 [PREENCHER: CNPJ real quando abrir a empresa]",
  "[PREENCHER: endereço completo]",
  "contato@spacetruckapp.com (a ativar o redirecionamento antes do lançamento)",
  "privacidade@spacetruckapp.com (a ativar o redirecionamento antes do lançamento)",
  "[PREENCHER: cidade e estado do foro]",
] as const;

const RESPONSAVEL = "Isadora dos Anjos de Borba";
const DOCUMENTO = "CNPJ 00.000.000/0001-00";
const ENDERECO = "[PREENCHER: endereço completo]";
const CONTATO = "contato@spacetruckapp.com";
const DPO = "privacidade@spacetruckapp.com";
const FORO = "[PREENCHER: cidade e estado do foro]";

export type LegalSection = { heading: string; paragraphs: string[] };
export type LegalDocument = {
  slug: "termos" | "privacidade" | "cookies";
  title: string;
  updatedAt: string;
  sections: LegalSection[];
};

// Preços travados por Daniel em 2026-12-12. Não alterar sem decisão dele.
export const PLAN_PRICES = [
  { name: "Space Base", monthly: "Grátis", yearly: "Grátis", lifetime: "—" },
  { name: "Space Orbit", monthly: "R$ 9,90/mês", yearly: "R$ 99,90/ano", lifetime: "R$ 249,90 (pagamento único)" },
  { name: "Space Command", monthly: "R$ 19,90/mês", yearly: "R$ 199,90/ano", lifetime: "R$ 499,90 (pagamento único)" },
] as const;

export const REFUND_POLICY_TEXT =
  "Você pode pedir reembolso total em até 7 dias corridos da compra, sem precisar explicar o motivo. Depois desse prazo, não há reembolso de assinatura, plano vitalício ou créditos já comprados.";

export const CANCELLATION_TEXT =
  "Cancelar é tão fácil quanto assinar: dentro do app, em Mais → Assinatura → Cancelar assinatura, sem precisar falar com ninguém. O acesso continua até o fim do período já pago e nada é cobrado depois do cancelamento.";

export const legalDocuments: LegalDocument[] = [
  {
    slug: "termos",
    title: "Termos de Uso",
    updatedAt: "14 de dezembro de 2026 (rascunho)",
    sections: [
      {
        heading: "1. Quem oferece o Space Truck",
        paragraphs: [
          `O Space Truck é oferecido por ${RESPONSAVEL}, ${DOCUMENTO}, com endereço em ${ENDERECO}. Contato: ${CONTATO}.`,
          "Ao criar uma conta e usar o app, você concorda com estes Termos e com a Política de Privacidade. Se não concordar, não use o app.",
        ],
      },
      {
        heading: "2. O que o app faz",
        paragraphs: [
          "O Space Truck ajuda o motorista a organizar viagens, fretes, despesas, abastecimentos, manutenção e contas da estrada, e oferece o Bino, um assistente de inteligência artificial, e o Space PX, uma comunidade de motoristas dentro do app.",
          "Os cálculos do app (lucro da viagem, custo por km, pedágio estimado) são estimativas para ajudar na decisão. Confira sempre os valores reais antes de fechar um frete.",
        ],
      },
      {
        heading: "3. Sua conta",
        paragraphs: [
          "Você é responsável por manter sua senha em segredo e por tudo que acontece na sua conta. Avise a gente se desconfiar de uso indevido.",
          "As informações que você lança são suas. A gente não vende seus dados.",
        ],
      },
      {
        heading: "4. Planos, preços e renovação",
        paragraphs: [
          ...PLAN_PRICES.map(
            (plan) =>
              `${plan.name}: mensal ${plan.monthly}; anual ${plan.yearly}; vitalício ${plan.lifetime}.`,
          ),
          "O preço total aparece antes do pagamento, separado por forma de pagamento (Pix e cartão). Assinatura mensal e anual renova automaticamente no fim de cada período, pelo mesmo valor vigente, até você cancelar. Plano vitalício é pagamento único e não renova.",
          CANCELLATION_TEXT,
          REFUND_POLICY_TEXT,
        ],
      },
      {
        heading: "5. Bino (inteligência artificial)",
        paragraphs: [
          "O Bino responde com ajuda de inteligência artificial e pode errar. Não tome decisão de segurança, saúde ou dinheiro só com base na resposta dele.",
          "Não fale CPF, placa nem dado bancário no áudio: o áudio é enviado para transcrição. No texto, o app apaga CPF, placa, telefone e e-mail antes de mandar a pergunta para a IA.",
        ],
      },
      {
        heading: "6. Space PX (comunidade)",
        paragraphs: [
          "No Space PX não pode: política e briga, golpe e anúncio falso, ofensa e preconceito. Conteúdo que quebrar essas regras pode ser removido e a conta pode ser suspensa.",
          "Avisos de estrada (polícia, fila, buraco, assalto) são relatos de usuários e podem estar desatualizados. Dirija com atenção sempre.",
        ],
      },
      {
        heading: "7. Responsabilidade",
        paragraphs: [
          "A gente trabalha para manter o app no ar e os dados seguros, mas não garante funcionamento sem interrupção. Faça conferência dos seus lançamentos importantes.",
          "Nada nestes Termos tira direitos que a lei brasileira garante a você como consumidor.",
        ],
      },
      {
        heading: "8. Mudanças e foro",
        paragraphs: [
          "Se estes Termos mudarem de forma importante, a gente avisa dentro do app antes de valer. Continuar usando depois do aviso significa concordar com a nova versão.",
          `Fica eleito o foro de ${FORO} para resolver disputas, sem prejuízo do seu direito de reclamar no seu domicílio como consumidor.`,
        ],
      },
    ],
  },
  {
    slug: "privacidade",
    title: "Política de Privacidade",
    updatedAt: "14 de dezembro de 2026 (rascunho)",
    sections: [
      {
        heading: "1. Quem trata seus dados",
        paragraphs: [
          `O responsável pelo tratamento dos dados (controlador) é ${RESPONSAVEL}, ${DOCUMENTO}, endereço ${ENDERECO}. Encarregado de dados (DPO): ${DPO}.`,
          "Esta política segue a Lei Geral de Proteção de Dados (LGPD, Lei nº 13.709/2018).",
        ],
      },
      {
        heading: "2. Quais dados a gente coleta",
        paragraphs: [
          "Só o que o app realmente usa: nome e e-mail da conta; dados que você lança (viagens, fretes, despesas, abastecimentos, veículos e manutenção); mensagens que você manda para o Bino e para o Space PX; e dados técnicos básicos para o app funcionar e ficar seguro.",
          "A gente não coleta dado que o app não usa e não vende seus dados para ninguém.",
        ],
      },
      {
        heading: "3. Para que a gente usa",
        paragraphs: [
          "Para o app funcionar (mostrar suas viagens e contas), para o Bino responder, para a comunidade Space PX funcionar, para segurança da conta e para cumprir obrigações legais.",
          "Cada usuário só enxerga os próprios dados. O Bino não mistura dados de um usuário com os de outro.",
        ],
      },
      {
        heading: "4. Bino e inteligência artificial",
        paragraphs: [
          "Antes de mandar sua pergunta para a IA, o app apaga CPF, placa, telefone e e-mail do texto. No áudio, isso não é possível antes da transcrição: por isso o app avisa para não falar esses dados no áudio.",
          "Suas conversas com o Bino ficam guardadas no seu celular. Se outra pessoa usar o aparelho, pode ver as conversas; você pode apagar tudo nas configurações do chat.",
        ],
      },
      {
        heading: "5. Com quem a gente compartilha",
        paragraphs: [
          "Com os fornecedores que fazem o app funcionar, só no necessário: hospedagem e banco de dados (Supabase e Vercel) e o provedor de inteligência artificial que responde pelo Bino (Google Gemini e reservas). [PREENCHER: confirmar a lista final de fornecedores antes do lançamento]",
          "Se a lei ou uma ordem judicial exigir, dados podem ser entregues à autoridade competente.",
        ],
      },
      {
        heading: "6. Seus direitos (LGPD)",
        paragraphs: [
          `Você pode pedir acesso, correção, exclusão, portabilidade e informação sobre o compartilhamento dos seus dados, e revogar consentimento, pelo e-mail ${DPO}. A gente responde no prazo da lei.`,
          "Excluir a conta apaga seus dados pessoais, guardando só o que a lei manda guardar.",
        ],
      },
      {
        heading: "7. Segurança e tempo de guarda",
        paragraphs: [
          "O banco de dados usa controle de acesso por usuário (RLS no Supabase): cada conta só acessa as próprias linhas. Chaves secretas ficam só no servidor, nunca no app.",
          "Dados ficam guardados enquanto sua conta existir ou pelo tempo que a lei exigir. Depois, são apagados ou anonimizados.",
        ],
      },
      {
        heading: "8. Mudanças",
        paragraphs: [
          "Se esta política mudar de forma importante, a gente avisa dentro do app. A data da última atualização fica no topo desta página.",
        ],
      },
    ],
  },
  {
    slug: "cookies",
    title: "Política de Cookies",
    updatedAt: "14 de dezembro de 2026 (rascunho)",
    sections: [
      {
        heading: "1. O que são cookies e armazenamento local",
        paragraphs: [
          "Cookies e armazenamento local são arquivos pequenos que o app guarda no seu celular ou navegador para lembrar de você e das suas escolhas.",
        ],
      },
      {
        heading: "2. O que o Space Truck usa hoje",
        paragraphs: [
          "Hoje o app usa só o essencial: manter você logado, guardar suas preferências (como tema e posição do botão do Bino), suas conversas com o Bino neste aparelho e a sua escolha neste banner de cookies.",
          "O app não usa cookie de publicidade nem rastreamento de terceiros (sem Analytics e sem Pixel da Meta ligados).",
        ],
      },
      {
        heading: "3. Se um dia entrar medição ou publicidade",
        paragraphs: [
          "Ferramenta de medição ou publicidade que não seja essencial só liga depois do seu aceite no banner. Se você recusar, o app continua funcionando do mesmo jeito, só sem essa medição.",
          "Você pode mudar de ideia apagando os dados do site no navegador; o banner aparece de novo.",
        ],
      },
      {
        heading: "4. Contato",
        paragraphs: [`Dúvida sobre cookies: ${CONTATO}.`],
      },
    ],
  },
];

export function getLegalDocument(slug: string): LegalDocument | undefined {
  return legalDocuments.find((doc) => doc.slug === slug);
}
