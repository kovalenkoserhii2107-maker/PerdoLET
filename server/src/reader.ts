import { type Env, type Rec, getRecord, listRecords, now } from './db';
import {
  type Advice, type Expense, type Fault, type Odometer, type Scan, type ServiceItem, type ServiceRecord, serviceStatus, type Trip, type TripChunk, type Vehicle,
} from './domain';

export const iso = (t?: number) => (t ? new Date(t).toISOString() : undefined);

/** Everything an assistant can read about one garage, for the MCP tools and for the page behind the link. */
export function reader(env: Env, garageId: string, hideVin = false) {
  async function vehicles() {
    return listRecords<Vehicle>(env, garageId, 'vehicle');
  }
  async function pick(id?: string): Promise<Rec<Vehicle>> {
    const all = await vehicles();
    if (id) {
      const v = all.find((x) => x.id === id);
      if (!v) throw new Error(`No vehicle ${id}. Known: ${all.map((x) => `${x.id} (${x.data.name})`).join(', ')}`);
      return v;
    }
    const real = all.filter((x) => !x.data.isDemo);
    if (real.length === 1) return real[0]!;
    if (real.length === 0) throw new Error('There is no car in this garage yet. The owner adds it in the app.');
    throw new Error(`Several cars: pass vehicle_id. ${real.map((x) => `${x.id} (${x.data.name})`).join(', ')}`);
  }
  async function odometer(v: Rec<Vehicle>) {
    const list = await listRecords<Odometer>(env, garageId, 'odometer', { vehicleId: v.id, limit: 1 });
    const o = list[0]?.data;
    if (o && o.at >= (v.data.odometerAt ?? 0)) return { km: o.km, at: o.at };
    return v.data.odometerKm === undefined ? undefined : { km: v.data.odometerKm, at: v.data.odometerAt };
  }
  /** The link travels through chats, so there the VIN stays out. */
  const car = (v: Rec<Vehicle>) => ({ id: v.id, ...v.data, odometerAt: undefined, odometerKm: undefined, vin: hideVin ? undefined : v.data.vin });
  const scanHead = (s: Rec<Scan>) => ({
    id: s.id, date: iso(s.data.startedAt), kind: s.data.kind, odometer_km: s.data.odometerKm, health_score: s.data.score,
    fault_codes: s.data.dtcs.map((d) => `${d.code} (${d.ecu}, ${d.state})`), by: s.author,
  });
  const tripHead = (t: Rec<Trip>) => {
    const { startedAt, finishedAt, ...rest } = t.data;
    return { id: t.id, start: iso(startedAt), end: iso(finishedAt), ...rest, by: t.author };
  };

  async function overview(vehicle_id?: string) {
    const v = await pick(vehicle_id);
    const o = { vehicleId: v.id };
    const [odo, scans, faults, items, history, trips, advice] = await Promise.all([
      odometer(v), listRecords<Scan>(env, garageId, 'scan', { ...o, limit: 1 }),
      listRecords<Fault>(env, garageId, 'fault', o), listRecords<ServiceItem>(env, garageId, 'service_item', o),
      listRecords<ServiceRecord>(env, garageId, 'service_record', o), listRecords<Trip>(env, garageId, 'trip', { ...o, limit: 3 }),
      listRecords<Advice>(env, garageId, 'advice', { ...o, limit: 20 }),
    ]);
    const scan = scans[0];
    return {
      today: new Date().toISOString().slice(0, 10),
      vehicle: car(v),
      odometer: odo && { km: odo.km, as_of: iso(odo.at) },
      last_check: scan ? { ...scanHead(scan), systems: scan.data.systems, readings: scan.data.readings } : 'No checks yet',
      open_faults: faults.filter((f) => f.data.status !== 'resolved').map((f) => ({ id: f.id, ...f.data, at: iso(f.data.at), firstSeenAt: iso(f.data.firstSeenAt), lastSeenAt: iso(f.data.lastSeenAt) })),
      service: serviceStatus(items.map((i) => i.data), history.map((h) => h.data), odo?.km, now()),
      recent_trips: trips.map(tripHead),
      open_advice: advice.filter((a) => a.data.status === 'new').map((a) => ({ id: a.id, ...a.data, at: iso(a.data.at), by: a.author })),
    };
  }

  async function checks(vehicle_id?: string, limit = 20) {
    const v = await pick(vehicle_id);
    return (await listRecords<Scan>(env, garageId, 'scan', { vehicleId: v.id, limit })).map(scanHead);
  }

  async function check(check_id: string, include_raw = false) {
    const s = await getRecord<Scan>(env, garageId, check_id);
    if (!s || s.type !== 'scan') throw new Error('No such check. Use list_checks.');
    const raw = include_raw ? (await getRecord(env, garageId, `${check_id}:raw`))?.data ?? 'The raw log is not in the cloud' : undefined;
    return { id: s.id, by: s.author, ...s.data, startedAt: iso(s.data.startedAt), finishedAt: iso(s.data.finishedAt), raw };
  }

  const allScans = async (vehicle_id?: string) => listRecords<Scan>(env, garageId, 'scan', { vehicleId: (await pick(vehicle_id)).id, limit: 200 });
  async function readingIds(vehicle_id?: string) {
    return [...new Set((await allScans(vehicle_id)).flatMap((s) => s.data.readings.map((r) => `${r.id} (${r.unit})`)))].sort();
  }
  async function readingHistory(vehicle_id: string | undefined, reading_id: string) {
    return (await allScans(vehicle_id)).flatMap((s) => s.data.readings.filter((r) => r.id === reading_id)
      .map((r) => ({ date: iso(s.data.startedAt), odometer_km: s.data.odometerKm, value: r.value, unit: r.unit, level: r.level, verified: r.verified }))).reverse();
  }

  async function trips(vehicle_id?: string, limit = 20) {
    const v = await pick(vehicle_id);
    return (await listRecords<Trip>(env, garageId, 'trip', { vehicleId: v.id, limit })).map(tripHead);
  }

  async function trip(trip_id: string, every_nth = 10) {
    const t = await getRecord<Trip>(env, garageId, trip_id);
    if (!t || t.type !== 'trip') throw new Error('No such drive. Use list_trips.');
    const rows = await env.DB.prepare(
      `SELECT data FROM records WHERE garage_id = ?1 AND type = 'trip_chunk' AND deleted = 0
         AND json_extract(data,'$.tripId') = ?2 ORDER BY json_extract(data,'$.index')`,
    ).bind(garageId, trip_id).all<{ data: string }>();
    const chunks = rows.results.map((r) => JSON.parse(r.data) as TripChunk);
    return { ...tripHead(t), columns: chunks[0]?.columns ?? [], samples: chunks.flatMap((c) => c.rows).filter((_, i) => i % every_nth === 0) };
  }

  async function plan(vehicle_id?: string) {
    const v = await pick(vehicle_id);
    const [odo, items, history] = await Promise.all([
      odometer(v), listRecords<ServiceItem>(env, garageId, 'service_item', { vehicleId: v.id }),
      listRecords<ServiceRecord>(env, garageId, 'service_record', { vehicleId: v.id }),
    ]);
    return { odometer_km: odo?.km, items: serviceStatus(items.map((i) => i.data), history.map((h) => h.data), odo?.km, now()) };
  }

  async function serviceRecords(vehicle_id?: string, limit = 50) {
    const v = await pick(vehicle_id);
    return (await listRecords<ServiceRecord>(env, garageId, 'service_record', { vehicleId: v.id, limit }))
      .map((r) => ({ id: r.id, ...r.data, at: iso(r.data.at), by: r.author }));
  }

  async function expenses(vehicle_id?: string, from?: string, to?: string) {
    const v = await pick(vehicle_id);
    const a = from ? Date.parse(from) : 0;
    const b = to ? Date.parse(to) + 86_400_000 : Infinity;
    const [ex, sr] = await Promise.all([
      listRecords<Expense>(env, garageId, 'expense', { vehicleId: v.id, limit: 2000 }),
      listRecords<ServiceRecord>(env, garageId, 'service_record', { vehicleId: v.id, limit: 2000 }),
    ]);
    const rows = [
      ...ex.map((r) => ({ id: r.id, by: r.author, ...r.data })),
      ...sr.filter((r) => r.data.cost).map((r) => ({ id: r.id, by: r.author, at: r.data.at, category: 'service', amount: r.data.cost!, currency: r.data.currency ?? 'UAH', km: r.data.km, notes: r.data.title ?? r.data.items.join(', ') })),
    ].filter((r) => r.at >= a && r.at < b).sort((x, y) => y.at - x.at);
    const totals: Record<string, number> = {};
    for (const r of rows) totals[`${r.category} ${r.currency}`] = Math.round(((totals[`${r.category} ${r.currency}`] ?? 0) + r.amount) * 100) / 100;
    return { totals, expenses: rows.map((r) => ({ ...r, at: iso(r.at) })) };
  }

  async function faults(vehicle_id?: string) {
    const v = await pick(vehicle_id);
    return (await listRecords<Fault>(env, garageId, 'fault', { vehicleId: v.id })).map((f) => ({
      id: f.id, ...f.data, at: iso(f.data.at), firstSeenAt: iso(f.data.firstSeenAt), lastSeenAt: iso(f.data.lastSeenAt), by: f.author,
    }));
  }

  return { vehicles, pick, odometer, car, overview, checks, check, readingIds, readingHistory, trips, trip, plan, serviceRecords, expenses, faults };
}
