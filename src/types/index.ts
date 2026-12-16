export interface Vehicle {
  id: string;
  brand: string;
  model: string;
  year: number;
  plate: string;
  operationProfile: VehicleOperationProfile;
  driverBond?: DriverBond;
  defaultCommissionPercent?: number;
  isFleetOwner?: boolean;
  driverName?: string;
  currentKm: number;
  /** Revisão otimista incrementada pelo contrato transacional. */
  revision?: number;
}

export type VehicleOperationProfile =
  | "driver_owner"
  | "commissioned_driver"
  | "owner_with_driver"
  | "custom";

export type DriverBond = "autonomo" | "clt" | "agregado" | "outro";

export interface MaintenanceService {
  id: string;
  vehicleId: string;
  serviceName: string;
  lastChangeKm: number;
  intervalKm: number;
  createdAt: string;
}

export interface MaintenanceAlert {
  service: MaintenanceService;
  vehicle: Vehicle;
  kmSinceChange: number;
  kmRemaining: number;
  status: "ok" | "warning" | "overdue";
}

export interface Freight {
  id: string;
  tripId: string;
  origin: string;
  destination: string;
  kmInitial: number;
  grossValue: number;
  commissionPercent: number;
  commissionValue: number;
  status: FreightStatus;
  estimatedDistance: number;
  paymentDueDate?: string;
  receivableMode?: ReceivableMode;
  receivablePlanType?: ReceivablePlanType;
  amountReceived: number;
  advanceAmount?: number;
  payerName?: string;
  deliveryProofStatus?: DeliveryProofStatus;
  balanceReleaseMode?: BalanceReleaseMode;
  balanceAdjustments?: BalanceAdjustment[];
  createdAt: string;
}

export type ReceivableMode = "off" | "basic" | "complete";
export const RECEIVABLE_PLAN_TYPES = [
  "undefined",
  "advance_value",
  "advance_percent",
  "paid_in_full",
  "paid_on_delivery",
] as const;
export type ReceivablePlanType = (typeof RECEIVABLE_PLAN_TYPES)[number];

export type FreightStatus = "planned" | "in_progress" | "completed";
export type DeliveryProofStatus =
  | "not_required"
  | "pending_send"
  | "sent"
  | "confirmed";
export type BalanceReleaseMode =
  | "none"
  | "proof_photo"
  | "physical_proof"
  | "agreed_deadline"
  | "direct_delivery";

export interface BalanceAdjustment {
  type: "discount" | "increase";
  amount: number;
  note?: string;
}

export const FREIGHT_STATUS_LABELS: Record<FreightStatus, string> = {
  planned: "Planejado",
  in_progress: "Em andamento",
  completed: "Concluído",
};

export interface Fueling {
  id: string;
  tripId: string;
  stationName: string;
  totalValue: number;
  liters: number;
  kmCurrent: number;
  pricePerLiter: number;
  average: number;
  fullTank: boolean;
  date: string;
  receiptUrl?: string;
  /** When cost was prorated across trips, this is the value allocated to THIS trip */
  allocatedValue?: number;
  /** Original full invoice value when prorated */
  originalTotalValue?: number;
  /** Litros do trecho fechado neste tanque cheio (parciais + fechamento). */
  segmentLiters?: number;
}

export type ExpenseCategory =
  | "manutencao"
  | "pedagio"
  | "estacionamento"
  | "alimentacao"
  | "hospedagem"
  | "multa"
  | "combustivel_rateio"
  | "outros";

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  manutencao: "Manutenção",
  pedagio: "Pedágio",
  estacionamento: "Estacionamento",
  alimentacao: "Alimentação",
  hospedagem: "Hospedagem",
  multa: "Multa",
  combustivel_rateio: "Combustível (Rateio)",
  outros: "Outros",
};

export interface Expense {
  id: string;
  tripId: string;
  category: ExpenseCategory;
  description: string;
  value: number;
  date: string;
  receiptUrl?: string;
}

export type PersonalExpenseCategory =
  | "cafe_lanche"
  | "almoco_janta"
  | "banho"
  | "pernoite"
  | "outros";

export const PERSONAL_EXPENSE_LABELS: Record<PersonalExpenseCategory, string> = {
  cafe_lanche: "☕ Café/Lanche",
  almoco_janta: "🍽️ Almoço/Janta",
  banho: "🚿 Banho",
  pernoite: "🛏️ Pernoite",
  outros: "Outros",
};

export interface PersonalExpense {
  id: string;
  tripId: string;
  category: PersonalExpenseCategory;
  description: string;
  value: number;
  date: string;
}

export type TripStatus = "open" | "finished";

export interface Trip {
  id: string;
  vehicleId: string;
  status: TripStatus;
  freights: Freight[];
  fuelings: Fueling[];
  expenses: Expense[];
  personalExpenses: PersonalExpense[];
  createdAt: string;
  finishedAt?: string;
  estimatedDistance: number;
  /** Revisão otimista incrementada pelo contrato transacional. */
  revision?: number;
}

export interface AppData {
  vehicles: Vehicle[];
  trips: Trip[];
  maintenanceServices: MaintenanceService[];
}
