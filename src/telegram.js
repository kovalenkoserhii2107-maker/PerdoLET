// Бот для фотографий ведомостей. Человеку достаточно отправить снимок:
// понятные строки записываются сами, остальное проверяет владелец.
import { recordSheet } from './incoming.js';
import { RecognizeError } from './recognize.js';
import { fail, json, money, now, plural, putSetting, randomHex, sha256 } from './util.js';

const LINK_DAYS = 7;
const MAX_TRIES = 3;
const MAX_FILE = 1_400_000;
export const botReady = (env) => Boolean(env.TELEGRAM_BOT_TOKEN);
const base = (env) => env.TELEGRAM_API || 'https://api.telegram.org';
const webhookSecret = (env) => sha256(`webhook:${env.TELEGRAM_BOT_TOKEN}`);

async function call(env, method, payload) {
  const res = await fetch(`${base(env)}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => null);
  if (!data?.ok) throw new Error(`telegram ${method}: ${res.status} ${data?.description ?? ''}`);
  return data.result;
}
// Деньги уже записаны, поэтому сбой при ответе в чат не должен ничего ломать.
const say = (env, chat_id, message, extra = {}) => call(env, 'sendMessage', { chat_id, text: message, ...extra }).catch((e) => console.error(e.message));

/** Сообщение сотруднику, если он подключил Telegram. */
export async function notify(ctx, userId, message) {
  if (!botReady(ctx.env)) return;
  const user = await ctx.db.prepare('SELECT telegram_id FROM users WHERE id = ? AND active = 1').bind(userId).first();
  if (user?.telegram_id) await say(ctx.env, user.telegram_id, message);
}

// ---------- подключение ----------

export async function connectBot(ctx) {
  if (!botReady(ctx.env)) fail('Сначала добавьте TELEGRAM_BOT_TOKEN на сервер', 503);
  let bot;
  try {
    bot = await call(ctx.env, 'getMe', {});
    await call(ctx.env, 'setWebhook', { url: `${ctx.url.origin}/api/telegram`, secret_token: await webhookSecret(ctx.env), allowed_updates: ['message', 'callback_query'] });
  } catch (e) {
    console.error(e.message);
    fail('Telegram не принял бота. Проверьте TELEGRAM_BOT_TOKEN.', 502);
  }
  await ctx.db.batch([putSetting(ctx.db, 'bot', bot.username), putSetting(ctx.db, 'origin', ctx.url.origin)]);
  return json({ bot: bot.username });
}

export async function linkUser(ctx, id) {
  if (!botReady(ctx.env) || !ctx.settings.bot) fail('Сначала включите бота', 409);
  const user = await ctx.db.prepare("SELECT id FROM users WHERE id = ? AND active = 1 AND role <> 'teacher'").bind(id).first();
  if (!user) fail('Сотрудник не найден', 404);
  const token = randomHex(16);
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM telegram_links WHERE user_id = ? OR expires_at < ?').bind(id, Date.now()),
    ctx.db.prepare('INSERT INTO telegram_links VALUES (?, ?, ?)').bind(await sha256(token), id, Date.now() + LINK_DAYS * 86400_000),
  ]);
  return json({ url: `https://t.me/${ctx.settings.bot}?start=${token}` });
}

export async function unlinkUser(ctx, id) {
  await ctx.db.batch([
    ctx.db.prepare('UPDATE users SET telegram_id = NULL WHERE id = ?').bind(id),
    ctx.db.prepare('DELETE FROM telegram_links WHERE user_id = ?').bind(id),
  ]);
  return json({ ok: true });
}

// ---------- сообщения от Telegram ----------

export async function webhook(ctx) {
  const given = ctx.request.headers.get('x-telegram-bot-api-secret-token') ?? '';
  if (!botReady(ctx.env) || (await sha256(given)) !== (await sha256(await webhookSecret(ctx.env)))) fail('Не найдено', 404);
  const update = await ctx.request.json().catch(() => null);
  if (!Number.isSafeInteger(update?.update_id)) return json({ ok: true });
  // Чтение фото занимает до минуты: работа продолжится, даже если Telegram перестанет ждать ответа.
  const work = handle(ctx, update).catch((e) => console.error(e));
  ctx.execution?.waitUntil(work);
  await work;
  return json({ ok: true });
}

async function handle(ctx, update) {
  const { db, env } = ctx;
  const query = update.callback_query;
  const message = update.message;
  const from = query?.from ?? message?.from;
  if (!from?.id) return;
  const personal = message?.chat?.type === 'private';

  const start = personal && /^\/start ([0-9a-f]{32})$/.exec(message.text ?? '');
  if (start) return link(ctx, from.id, start[1]);

  const user = await db.prepare("SELECT id, name, role FROM users WHERE telegram_id = ? AND active = 1 AND role <> 'teacher'").bind(from.id).first();
  if (!user) {
    if (personal) await say(env, message.chat.id, 'Здравствуйте! Этот бот принимает ведомости школы. Чтобы пользоваться им, попросите у владельца ссылку для входа.');
    return;
  }
  if (query) return flag(ctx, query, user);

  const file = fileOf(message);
  if (file) return receive(ctx, update.update_id, message, user, file);
  if (personal) {
    await say(env, message.chat.id, message.document
      ? 'Этот файл не открывается. Отправьте страницу журнала обычной фотографией.'
      : 'Пришлите фотографию страницы журнала: целиком, ровно, при хорошем свете. Остальное я сделаю сам.');
  }
}

function fileOf(message) {
  const photo = message.photo?.filter((p) => !p.file_size || p.file_size <= MAX_FILE).sort((a, b) => b.width * b.height - a.width * a.height)[0];
  if (photo) return photo.file_id;
  const doc = message.document;
  return doc?.mime_type === 'image/jpeg' && doc.file_size <= MAX_FILE ? doc.file_id : null;
}

async function link(ctx, telegramId, token) {
  const { db, env } = ctx;
  const hash = await sha256(token);
  const found = await db.prepare('SELECT l.user_id, u.name FROM telegram_links l JOIN users u ON u.id = l.user_id WHERE l.token_hash = ? AND l.expires_at > ? AND u.active = 1').bind(hash, Date.now()).first();
  if (!found) return say(env, telegramId, 'Эта ссылка уже не работает. Попросите у владельца новую.');
  await db.batch([
    db.prepare('UPDATE users SET telegram_id = NULL WHERE telegram_id = ?').bind(telegramId),
    db.prepare('UPDATE users SET telegram_id = ? WHERE id = ?').bind(telegramId, found.user_id),
    db.prepare('DELETE FROM telegram_links WHERE token_hash = ?').bind(hash),
  ]);
  return say(env, telegramId, `Здравствуйте, ${found.name}!\n\nСфотографируйте страницу журнала с оплатами и отправьте сюда. Я прочитаю её и запишу, кто сколько заплатил.`);
}

async function receive(ctx, updateId, message, user, fileId) {
  const { db, env } = ctx;
  const added = await db.prepare('INSERT INTO sheets (update_id, chat_id, user_id, file_id, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(update_id) DO NOTHING')
    .bind(updateId, message.chat.id, user.id, fileId, now()).run();
  if (!added.meta.changes) return; // Telegram прислал то же сообщение ещё раз
  await say(env, message.chat.id, 'Фото получил, читаю. Это займёт до минуты.');
  await processSheet(ctx, { update_id: updateId, chat_id: message.chat.id, user_id: user.id, file_id: fileId, photo_id: null, tries: 0 });
}

async function processSheet(ctx, sheet) {
  const { db, env, settings } = ctx;
  // Захват строки: повторная попытка по расписанию не пересечётся с текущей.
  const taken = await db.prepare("UPDATE sheets SET tries = tries + 1, started_at = ? WHERE update_id = ? AND tries = ? AND status = 'new'").bind(Date.now(), sheet.update_id, sheet.tries).run();
  if (!taken.meta.changes) return;
  const last = sheet.tries + 1 >= MAX_TRIES;
  let result;
  try {
    const photoId = sheet.photo_id ?? (await download(ctx, sheet));
    if (!env.ANTHROPIC_API_KEY) throw new RecognizeError('Чтение фото не подключено');
    result = await recordSheet(ctx, photoId, sheet.user_id);
  } catch (e) {
    console.error('sheet', e.message);
    if (last) await db.prepare("UPDATE sheets SET status = 'failed' WHERE update_id = ?").bind(sheet.update_id).run();
    if (last) await tellOwners(ctx, sheet, 'не прочиталось');
    if (last || sheet.tries === 0) {
      await say(env, sheet.chat_id, last
        ? 'Не получилось прочитать это фото. Сфотографируйте страницу ещё раз: целиком, ровно, при хорошем свете.'
        : 'Сразу прочитать не получилось. Через несколько минут попробую ещё раз, вам ничего делать не нужно.');
    }
    return;
  }
  await db.prepare("UPDATE sheets SET status = 'done' WHERE update_id = ?").bind(sheet.update_id).run();
  const buttons = result.saved.length ? { reply_markup: { inline_keyboard: [[{ text: 'Есть ошибка', callback_data: `bad:${sheet.update_id}` }]] } } : {};
  await say(env, sheet.chat_id, summary(result, settings.currency), buttons);
  if (result.review.length) await tellOwners(ctx, sheet, `${plural(result.review.length, 'строка требует', 'строки требуют', 'строк требуют')} проверки`);
  else if (result.mismatch) await tellOwners(ctx, sheet, 'итог на бумаге не сходится с суммой строк');
}

export function summary({ saved, review, repeated, mismatch }, currency) {
  if (!saved.length && !review.length) {
    return repeated
      ? 'Все оплаты с этой страницы уже записаны. Второй раз ничего не добавил.'
      : 'Не нашёл на фото оплат. Сфотографируйте страницу ещё раз: целиком, ровно, при хорошем свете.';
  }
  const parts = [];
  if (saved.length) {
    parts.push(`Записал ${plural(saved.length, 'оплату', 'оплаты', 'оплат')}, всего ${money(saved.reduce((n, r) => n + r.amount, 0), currency)}:\n${saved.map((r) => `${r.name}: ${money(r.amount, currency)}`).join('\n')}`);
  }
  if (review.length) {
    parts.push(`Не записал, нужно проверить:\n${review.map((r) => `${r.name}${r.amount ? `, ${money(r.amount, currency)}` : ''}. ${r.reason}`).join('\n')}\nЭто проверит владелец, вам ничего делать не нужно.`);
  }
  if (repeated) parts.push(`Уже были записаны раньше: ${repeated}.`);
  if (mismatch) parts.push('Итог на странице не сходится с суммой строк. Владелец проверит.');
  return parts.join('\n\n');
}

async function download(ctx, sheet) {
  const { db, env } = ctx;
  const file = await call(env, 'getFile', { file_id: sheet.file_id });
  const res = await fetch(`${base(env)}/file/bot${env.TELEGRAM_BOT_TOKEN}/${file.file_path}`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`telegram file: ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_FILE || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('telegram file: не JPEG');
  const hash = await sha256(bytes);
  await db.prepare('INSERT INTO photos (sha256, data, created_by, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(sha256) DO NOTHING').bind(hash, bytes.toString('base64'), sheet.user_id, now()).run();
  const { id } = await db.prepare('SELECT id FROM photos WHERE sha256 = ?').bind(hash).first();
  await db.prepare('UPDATE sheets SET photo_id = ? WHERE update_id = ?').bind(id, sheet.update_id).run();
  return id;
}

async function flag(ctx, query, user) {
  const id = Number(/^bad:(\d+)$/.exec(query.data ?? '')?.[1]);
  const done = id && (await ctx.db.prepare('UPDATE sheets SET flagged_at = ? WHERE update_id = ? AND user_id = ? AND flagged_at IS NULL').bind(now(), id, user.id).run());
  await call(ctx.env, 'answerCallbackQuery', { callback_query_id: query.id }).catch((e) => console.error(e.message));
  if (!done?.meta.changes) return;
  const sheet = await ctx.db.prepare('SELECT * FROM sheets WHERE update_id = ?').bind(id).first();
  await say(ctx.env, sheet.chat_id, 'Спасибо, передал владельцу. Он сверит записи с фотографией.');
  await tellOwners(ctx, sheet, 'сообщили об ошибке');
}

async function tellOwners(ctx, sheet, what) {
  const { results } = await ctx.db.prepare("SELECT telegram_id FROM users WHERE role = 'owner' AND active = 1 AND telegram_id IS NOT NULL AND id <> ?").bind(sheet.user_id).all();
  const sender = await ctx.db.prepare('SELECT name FROM users WHERE id = ?').bind(sheet.user_id).first();
  for (const o of results) await say(ctx.env, o.telegram_id, `Ведомость от ${sender.name}: ${what}.\n${ctx.settings.origin}/#inbox`);
}

/** По расписанию дочитывает фото, на которых был сбой. */
export async function retrySheets(ctx) {
  if (!botReady(ctx.env)) return;
  const { results } = await ctx.db.prepare("SELECT * FROM sheets WHERE status = 'new' AND tries < ? AND (started_at IS NULL OR started_at < ?) ORDER BY update_id LIMIT 5").bind(MAX_TRIES, Date.now() - 4 * 60_000).all();
  for (const s of results) await processSheet(ctx, s);
}
