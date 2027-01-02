// Setup compartilhado dos testes do chat do Bino: mocks de auth,
// biblioteca do Bino e ícones. Importar ESTE módulo antes do
// componente, para os vi.mock valerem. Extraído de
// BinoChat.test.tsx na quebra por responsabilidade
// (quality/max-lines=350).
// Matchers do jest-dom com tipo no Vitest (sem isto, o tsc não
// conhece toBeInTheDocument e afins nos arquivos de teste).
import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

const authMock = vi.hoisted(() => ({
  user: { id: "conta-a" } as { id: string } | null,
}));

const callBinoChatMock = vi.hoisted(() => vi.fn());
const callBinoChatWithProposalMock = vi.hoisted(() => vi.fn());
const callBinoAudioMock = vi.hoisted(() => vi.fn());
const callBinoVoiceMock = vi.hoisted(() => vi.fn());
const callBinoImageMock = vi.hoisted(() => vi.fn());
const compressBinoImageMock = vi.hoisted(() => vi.fn());
const confirmBinoProposalMock = vi.hoisted(() => vi.fn());
const undoBinoRecordMock = vi.hoisted(() => vi.fn());
const confirmBinoSkillMock = vi.hoisted(() => vi.fn());
const undoBinoSkillMock = vi.hoisted(() => vi.fn());
const confirmBinoBatchMock = vi.hoisted(() => vi.fn());
const undoBinoBatchMock = vi.hoisted(() => vi.fn());
const cancelBinoProposalMock = vi.hoisted(() =>
  vi.fn(async () => undefined),
);
const reprocessFuelingsMock = vi.hoisted(() =>
  vi.fn(async () => undefined),
);

vi.mock("@/context/auth-context", () => ({
  useAuth: () => ({ user: authMock.user }),
}));

vi.mock("@/context/mutations/helpers", () => ({
  reprocessFuelingsForTrip: reprocessFuelingsMock,
}));

vi.mock("@/lib/binoChat", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/binoChat")>();
  // Sem proposta por padrão: delega para o mock de texto que os
  // testes já controlam. Os testes do cartão sobrescrevem.
  callBinoChatWithProposalMock.mockImplementation(
    async (text: string, history: unknown, signal?: AbortSignal) => ({
      reply: signal
        ? await callBinoChatMock(text, history, signal)
        : await callBinoChatMock(text, history),
    }),
  );
  return {
    ...actual,
    callBinoChat: callBinoChatMock,
    callBinoChatWithProposal: callBinoChatWithProposalMock,
    callBinoAudio: callBinoAudioMock,
    callBinoVoice: callBinoVoiceMock,
    callBinoImage: callBinoImageMock,
    compressBinoImage: compressBinoImageMock,
    confirmBinoProposal: confirmBinoProposalMock,
    undoBinoRecord: undoBinoRecordMock,
    confirmBinoSkill: confirmBinoSkillMock,
    undoBinoSkill: undoBinoSkillMock,
    confirmBinoBatch: confirmBinoBatchMock,
    undoBinoBatch: undoBinoBatchMock,
    cancelBinoProposal: cancelBinoProposalMock,
  };
});

vi.mock("@/lib/icons", () => ({
  FontAwesomeIcon: ({ className }: { className?: string }) => (
    <span aria-hidden="true" className={className} data-testid="bino-icon" />
  ),
  iconAlertTriangle: {},
  iconArrowLeft: {},
  iconCamera: {},
  iconChevronLeft: {},
  iconChevronRight: {},
  iconChevronDown: {},
  iconCheck: {},
  iconChevronUp: {},
  iconCircleCheck: {},
  iconCopyOutline: {},
  iconFuel: {},
  iconHistory: {},
  iconImage: {},
  iconLoader2: {},
  iconLock: {},
  iconMessageCircle: {},
  iconPlay: {}, iconPause: {}, iconMic: {},
  iconMoreVertical: {},
  iconPencil: {},
  iconPlus: {},
  iconReceipt: {},
  iconRefreshCw: {},
  iconRoute: {},
  iconSearch: {},
  iconSend: {},
  iconSettings: {},
  iconThumbsDown: {},
  iconThumbsDownOutline: {},
  iconThumbsUp: {},
  iconThumbsUpOutline: {},
  iconTrash2: {},
  iconTruck: {},
  iconVolume2: {},
  iconWallet: {},
  iconX: {},
}));

export {
  authMock,
  callBinoChatMock,
  callBinoChatWithProposalMock,
  callBinoAudioMock,
  callBinoVoiceMock,
  callBinoImageMock,
  compressBinoImageMock,
  confirmBinoProposalMock,
  undoBinoRecordMock,
  confirmBinoSkillMock,
  undoBinoSkillMock,
  confirmBinoBatchMock,
  undoBinoBatchMock,
  cancelBinoProposalMock,
  reprocessFuelingsMock,
};
