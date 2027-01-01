import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { type Env, listRecords, now, upsertRecords } from './db';
import { SERVICE_NAMES, type ServiceItem } from './domain';
import { GUIDE, RULES } from './guide';
import { reader } from './reader';

export interface McpProps { garageId: string; clientName: string }

const INSTRUCTIONS = `PerdoLET is a car diagnostics and maintenance log for a Mitsubishi Outlander PHEV (2018, 2.0 petrol engine, two 60 kW electric motors, 12 kWh / 40 Ah battery of 80 cells).
You can read everything and add records. You cannot edit or delete: the owner does that in the app.

How to work:
- Start with get_overview. It gives the car, the last check, open faults, what service is due and recent trips.
- Before judging readings or fault codes, read get_guide once: limits, control units, how to analyse, where the code bases are.
- When the user tells you about work done, a cost, mileage or a problem, save it with the matching add_ tool; ask for a missing date, mileage or price. Save advice the owner should see in the app with add_advice, only when they want it saved.
${RULES}`;

const json = (v: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(v) }] });
const fail = (text: string) => ({ isError: true, content: [{ type: 'text' as const, text }] });

const dateArg = z.string().describe('ISO date or date-time, e.g. 2027-01-15');
const vehicleArg = z.string().optional().describe('Vehicle id. Leave out when the garage has one car.');

function parseDate(s: string): number {
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw new Error(`Not a date: ${s}`);
  if (t > now() + 86_400_000) throw new Error(`The date ${s} is in the future`);
  return t;
}

function buildServer(env: Env, { garageId, clientName }: McpProps, hideVin: boolean): McpServer {
  const server = new McpServer({ name: 'PerdoLET', version: '1.0.0' }, { instructions: INSTRUCTIONS });
  const read = { readOnlyHint: true, openWorldHint: false };
  const add = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

  const r = reader(env, garageId, hideVin);
  const { pick, odometer } = r;
  async function save(vehicleId: string, type: string, data: object) {
    const id = crypto.randomUUID();
    await upsertRecords(env, garageId, clientName, [{ id, vehicleId, type, data, updatedAt: now() }]);
    return json({ saved: true, id, type, ...data, note: 'Visible in the app after its next sync. The owner can delete it there.' });
  }
  /** Turns thrown messages into tool errors the model can act on. */
  const run = <A>(fn: (a: A) => Promise<ReturnType<typeof json>>) => async (a: A) => {
    try { return await fn(a); } catch (e) { return fail(e instanceof Error ? e.message : String(e)); }
  };

  server.registerTool('get_overview', {
    title: 'Car overview', annotations: read,
    description: 'Start here. The car, mileage, last check with key readings, open faults, service due, recent trips and saved advice.',
    inputSchema: { vehicle_id: vehicleArg },
  }, run(async ({ vehicle_id }) => json(await r.overview(vehicle_id))));

  server.registerTool('get_guide', {
    title: 'How to read the data', annotations: read,
    description: 'Limits for every judged reading, control units, the order of analysis, links to the fault code and formula bases. Read once before a diagnosis.', inputSchema: {},
  }, run(async () => ({ content: [{ type: 'text' as const, text: GUIDE }] })));

  server.registerTool('list_vehicles', {
    title: 'List cars', annotations: read, description: 'Cars in the garage with their ids.', inputSchema: {},
  }, run(async () => json((await r.vehicles()).map(r.car))));

  server.registerTool('list_checks', {
    title: 'List checks', annotations: read,
    description: 'Past diagnostic checks, newest first: date, mileage, health score, fault codes.',
    inputSchema: { vehicle_id: vehicleArg, limit: z.number().int().min(1).max(100).default(20) },
  }, run(async ({ vehicle_id, limit }) => json(await r.checks(vehicle_id, limit))));

  server.registerTool('get_check', {
    title: 'Full check', annotations: read,
    description: 'One check in full: every reading, all 80 cell voltages, fault codes by control unit, which units answered. Set include_raw to also get the raw adapter log (requests and hex replies).',
    inputSchema: { check_id: z.string(), include_raw: z.boolean().default(false) },
  }, run(async ({ check_id, include_raw }) => json(await r.check(check_id, include_raw))));

  server.registerTool('get_reading_history', {
    title: 'Reading over time', annotations: read,
    description: 'How one reading changed between checks, for trends. Call it without reading_id to see the available ids, e.g. hv_capacity_ah, hv_soh, cell_spread_mv, aux_voltage.',
    inputSchema: { vehicle_id: vehicleArg, reading_id: z.string().optional() },
  }, run(async ({ vehicle_id, reading_id }) => json(reading_id ? await r.readingHistory(vehicle_id, reading_id) : await r.readingIds(vehicle_id))));

  server.registerTool('list_trips', {
    title: 'List drives', annotations: read,
    description: 'Recorded drive tests, newest first, with their summaries.',
    inputSchema: { vehicle_id: vehicleArg, limit: z.number().int().min(1).max(100).default(20) },
  }, run(async ({ vehicle_id, limit }) => json(await r.trips(vehicle_id, limit))));

  server.registerTool('get_trip', {
    title: 'Full drive', annotations: read,
    description: 'One drive with its recorded samples as rows under named columns (t = seconds from start). Use every_nth to thin out long drives.',
    inputSchema: { trip_id: z.string(), every_nth: z.number().int().min(1).max(600).default(10) },
  }, run(async ({ trip_id, every_nth }) => json(await r.trip(trip_id, every_nth))));

  server.registerTool('get_service_plan', {
    title: 'Service plan', annotations: read,
    description: 'Every consumable: interval, when it was last done, km and days left. Includes the keys used by add_service_record.',
    inputSchema: { vehicle_id: vehicleArg },
  }, run(async ({ vehicle_id }) => json(await r.plan(vehicle_id))));

  server.registerTool('list_service_records', {
    title: 'Service history', annotations: read, description: 'Work done on the car, newest first.',
    inputSchema: { vehicle_id: vehicleArg, limit: z.number().int().min(1).max(300).default(50) },
  }, run(async ({ vehicle_id, limit }) => json(await r.serviceRecords(vehicle_id, limit))));

  server.registerTool('list_expenses', {
    title: 'Expenses', annotations: read,
    description: 'Fuel, charging, parts and other costs with totals by category and currency. The cost of service work is counted under "service".',
    inputSchema: { vehicle_id: vehicleArg, from: dateArg.optional(), to: dateArg.optional() },
  }, run(async ({ vehicle_id, from, to }) => json(await r.expenses(vehicle_id, from, to))));

  server.registerTool('list_faults', {
    title: 'Faults', annotations: read,
    description: 'Fault codes and problems noted by hand, open and resolved.', inputSchema: { vehicle_id: vehicleArg },
  }, run(async ({ vehicle_id }) => json(await r.faults(vehicle_id))));

  // ---- adding ------------------------------------------------------------

  server.registerTool('add_service_record', {
    title: 'Add service work', annotations: add,
    description: `Record work that was done. This resets the countdown of the listed items. Keys: ${Object.keys(SERVICE_NAMES).join(', ')}, or a custom key from get_service_plan. For work that matches no key pass an empty items list and a title.`,
    inputSchema: {
      vehicle_id: vehicleArg, date: dateArg, odometer_km: z.number().min(0).max(2_000_000).optional(),
      items: z.array(z.string()).max(30), title: z.string().max(200).optional(), cost: z.number().min(0).optional(),
      currency: z.string().length(3).default('UAH'), place: z.string().max(200).optional(), notes: z.string().max(4000).optional(),
    },
  }, run(async (a) => {
    const v = await pick(a.vehicle_id);
    const plan = await listRecords<ServiceItem>(env, garageId, 'service_item', { vehicleId: v.id });
    const known = new Set([...Object.keys(SERVICE_NAMES), ...plan.map((p) => p.data.key)]);
    const bad = a.items.filter((k) => !known.has(k));
    if (bad.length) throw new Error(`Unknown item keys: ${bad.join(', ')}. Known: ${[...known].join(', ')}`);
    if (!a.items.length && !a.title) throw new Error('Pass items or a title.');
    return save(v.id, 'service_record', { at: parseDate(a.date), km: a.odometer_km, items: a.items, title: a.title, cost: a.cost, currency: a.currency, place: a.place, notes: a.notes });
  }));

  server.registerTool('add_expense', {
    title: 'Add expense', annotations: add,
    description: 'Record a cost: fuel, charging, parts, insurance, wash, parking, tax, other. For service work use add_service_record with a cost instead, so it is not counted twice.',
    inputSchema: {
      vehicle_id: vehicleArg, date: dateArg,
      category: z.enum(['fuel', 'charging', 'parts', 'insurance', 'wash', 'parking', 'tax', 'other']),
      amount: z.number().min(0), currency: z.string().length(3).default('UAH'), odometer_km: z.number().min(0).max(2_000_000).optional(),
      liters: z.number().min(0).optional(), kwh: z.number().min(0).optional(), notes: z.string().max(4000).optional(),
    },
  }, run(async (a) => {
    const v = await pick(a.vehicle_id);
    return save(v.id, 'expense', { at: parseDate(a.date), category: a.category, amount: a.amount, currency: a.currency, km: a.odometer_km, liters: a.liters, kwh: a.kwh, notes: a.notes });
  }));

  server.registerTool('add_odometer', {
    title: 'Add mileage', annotations: add, description: 'Record the current odometer reading in km. Convert miles first (1 mile = 1.609344 km).',
    inputSchema: { vehicle_id: vehicleArg, odometer_km: z.number().min(0).max(2_000_000), date: dateArg.optional() },
  }, run(async (a) => {
    const v = await pick(a.vehicle_id);
    const last = await odometer(v);
    if (last && !a.date && a.odometer_km < last.km) throw new Error(`Less than the last known mileage (${last.km} km). Check the number with the owner, or pass the past date it belongs to.`);
    return save(v.id, 'odometer', { at: a.date ? parseDate(a.date) : now(), km: a.odometer_km, source: 'ai' });
  }));

  server.registerTool('add_fault', {
    title: 'Add problem', annotations: add, description: 'Record a problem the owner noticed (a noise, a warning light, a broken part).',
    inputSchema: { vehicle_id: vehicleArg, title: z.string().min(1).max(200), notes: z.string().max(4000).optional(), code: z.string().max(10).optional() },
  }, run(async (a) => {
    const v = await pick(a.vehicle_id);
    return save(v.id, 'fault', { at: now(), title: a.title, notes: a.notes, code: a.code, status: 'active', manual: true });
  }));

  server.registerTool('add_advice', {
    title: 'Save advice', annotations: add,
    description: 'Save a recommendation that the owner will see on the main screen of the app. Short title, plain explanation, in the owner\'s language.',
    inputSchema: {
      vehicle_id: vehicleArg, title: z.string().min(1).max(120), body: z.string().min(1).max(4000),
      priority: z.enum(['info', 'soon', 'urgent']).default('info'),
    },
  }, run(async (a) => {
    const v = await pick(a.vehicle_id);
    return save(v.id, 'advice', { at: now(), title: a.title, body: a.body, priority: a.priority, status: 'new', source: clientName });
  }));

  return server;
}

/** Stateless: each request builds its own server, so any Worker instance can answer. */
export async function handleMcp(request: Request, env: Env, props: McpProps, hideVin = false): Promise<Response> {
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  const server = buildServer(env, props, hideVin);
  await server.connect(transport);
  return transport.handleRequest(request);
}
