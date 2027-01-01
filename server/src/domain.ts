// The shapes the phone writes. Distances are always km, temperatures °C, times are epoch ms.

export interface Vehicle {
  name: string; vin?: string; make?: string; model?: string; year?: number;
  odometerKm?: number; odometerAt?: number; nominalAh?: number; color?: string; isDemo?: boolean;
}
export interface Odometer { at: number; km: number; source: string }
export interface ServiceItem {
  key: string; title?: string; intervalKm?: number; intervalMonths?: number; enabled: boolean; custom?: boolean;
}
export interface ServiceRecord {
  at: number; km?: number; items: string[]; title?: string; cost?: number; currency?: string;
  place?: string; notes?: string; photos?: string[];
}
export interface Expense {
  at: number; category: string; amount: number; currency: string; km?: number;
  liters?: number; kwh?: number; notes?: string; photos?: string[];
}
export interface Reading { id: string; value: number; unit: string; level: string; verified?: boolean }
export interface Dtc { code: string; ecu: string; state: string; raw?: string }
export interface Scan {
  startedAt: number; finishedAt: number; kind: string; odometerKm?: number; score?: number;
  readings: Reading[]; cells?: number[]; dtcs: Dtc[]; ecus?: unknown[]; systems?: unknown[]; adapter?: unknown;
}
export interface Trip { startedAt: number; finishedAt: number; kind: string; [k: string]: unknown }
export interface TripChunk { tripId: string; index: number; columns: string[]; rows: (number | null)[][] }
export interface Fault {
  at: number; code?: string; ecu?: string; title: string; status: string; notes?: string; guide?: string;
  firstSeenAt?: number; lastSeenAt?: number;
}
export interface Advice { at: number; title: string; body: string; priority: string; status: string }

export const SERVICE_NAMES: Record<string, string> = {
  engine_oil: 'Engine oil / Моторное масло',
  oil_filter: 'Oil filter / Масляный фильтр',
  air_filter: 'Engine air filter / Воздушный фильтр',
  cabin_filter: 'Cabin filter / Салонный фильтр',
  brake_fluid: 'Brake fluid / Тормозная жидкость',
  brake_pads: 'Brake pads and discs / Тормозные колодки и диски',
  transaxle_front: 'Front transaxle oil / Масло переднего редуктора',
  transaxle_rear: 'Rear transaxle oil / Масло заднего редуктора',
  spark_plugs: 'Spark plugs / Свечи зажигания',
  coolant_engine: 'Engine coolant / Антифриз двигателя',
  coolant_ev: 'Rear motor coolant / Антифриз заднего мотора',
  fuel_filter: 'Fuel filter / Топливный фильтр',
  battery_12v: '12 V battery / Аккумулятор 12 В',
  tyre_rotation: 'Tyre rotation / Перестановка колёс',
  drive_belt: 'Drive belt / Приводной ремень',
  suspension: 'Suspension and steering / Подвеска и рулевое',
  ac_service: 'Air conditioning / Кондиционер',
  wipers: 'Wiper blades / Щётки дворников',
};

const MONTH = 30.4375 * 86_400_000;

export function serviceStatus(items: ServiceItem[], history: ServiceRecord[], odometerKm: number | undefined, t: number) {
  return items.filter((i) => i.enabled).map((item) => {
    const last = history.filter((h) => h.items.includes(item.key)).sort((a, b) => b.at - a.at)[0];
    const kmLeft = item.intervalKm && last?.km !== undefined && odometerKm !== undefined
      ? last.km + item.intervalKm - odometerKm : undefined;
    const daysLeft = item.intervalMonths && last
      ? Math.round((last.at + item.intervalMonths * MONTH - t) / 86_400_000) : undefined;
    const used = Math.max(
      kmLeft === undefined ? -1 : 1 - kmLeft / item.intervalKm!,
      daysLeft === undefined ? -1 : 1 - (daysLeft * 86_400_000) / (item.intervalMonths! * MONTH),
    );
    return {
      key: item.key, name: item.title ?? SERVICE_NAMES[item.key] ?? item.key,
      status: used < 0 && !last ? 'never_recorded' : used >= 1 ? 'overdue' : used >= 0.9 ? 'due_soon' : 'ok',
      used_percent: used < 0 ? undefined : Math.round(used * 100),
      km_left: kmLeft === undefined ? undefined : Math.round(kmLeft), days_left: daysLeft,
      interval_km: item.intervalKm, interval_months: item.intervalMonths,
      last_done: last ? { date: new Date(last.at).toISOString().slice(0, 10), km: last.km } : undefined,
    };
  }).sort((a, b) => (b.used_percent ?? -1) - (a.used_percent ?? -1));
}
