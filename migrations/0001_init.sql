CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'staff', 'teacher')),
  code_hash TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  telegram_id INTEGER UNIQUE
);

-- Одноразовые ссылки, которыми владелец подключает сотрудника к боту.
CREATE TABLE telegram_links (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE students (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL UNIQUE,
  grp TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

-- Цена занятия и остаток на начало учёта. Действует последняя запись, старые остаются в истории:
-- price    цена одного занятия для новых занятий
-- opening  остаток на начало учёта: плюс это долг, минус это аванс
CREATE TABLE charges (
  id INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id),
  kind TEXT NOT NULL CHECK (kind IN ('opening', 'price')),
  amount INTEGER NOT NULL,
  previous INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  CHECK (kind = 'opening' OR amount >= 0)
);
CREATE INDEX charges_student ON charges(student_id, id);
CREATE TRIGGER charges_no_delete BEFORE DELETE ON charges
BEGIN SELECT RAISE(ABORT, 'charges are append-only'); END;
CREATE TRIGGER charges_immutable BEFORE UPDATE ON charges
BEGIN SELECT RAISE(ABORT, 'charges are append-only'); END;

-- Постоянный преподаватель группы. Замену записывает само занятие: lessons.teacher_id.
CREATE TABLE group_teachers (
  grp TEXT PRIMARY KEY,
  teacher_id INTEGER NOT NULL REFERENCES users(id)
);

-- Зарплата: rates = [{"from": 1, "percent": 30}, {"from": 6, "percent": 40}], from это число детей в группе.
-- Действует последняя запись, у которой month не позже расчётного месяца.
CREATE TABLE teacher_rates (
  id INTEGER PRIMARY KEY,
  teacher_id INTEGER NOT NULL REFERENCES users(id),
  month TEXT NOT NULL,
  rates TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

-- Занятия, за которые списаны деньги. Цена фиксируется в момент отметки.
-- Исправление: старая запись отменяется с причиной, новая ссылается на неё через replaces_id.
CREATE TABLE lessons (
  id INTEGER PRIMARY KEY,
  client_id TEXT NOT NULL UNIQUE,
  student_id INTEGER NOT NULL REFERENCES students(id),
  grp TEXT NOT NULL DEFAULT '',
  lesson_date TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount >= 0),
  note TEXT NOT NULL DEFAULT '',
  teacher_id INTEGER REFERENCES users(id),
  replaces_id INTEGER REFERENCES lessons(id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  voided_at TEXT,
  voided_by INTEGER REFERENCES users(id),
  void_reason TEXT
);
CREATE INDEX lessons_student ON lessons(student_id, lesson_date, id);
CREATE INDEX lessons_date ON lessons(lesson_date);
CREATE INDEX lessons_replaces ON lessons(replaces_id) WHERE replaces_id IS NOT NULL;
CREATE TRIGGER lessons_no_delete BEFORE DELETE ON lessons
BEGIN SELECT RAISE(ABORT, 'lessons are append-only'); END;
CREATE TRIGGER lessons_immutable BEFORE UPDATE ON lessons
WHEN OLD.id IS NOT NEW.id OR OLD.client_id IS NOT NEW.client_id OR OLD.student_id IS NOT NEW.student_id
  OR OLD.grp IS NOT NEW.grp OR OLD.lesson_date IS NOT NEW.lesson_date OR OLD.amount IS NOT NEW.amount
  OR OLD.note IS NOT NEW.note OR OLD.replaces_id IS NOT NEW.replaces_id
  OR OLD.created_by IS NOT NEW.created_by OR OLD.created_at IS NOT NEW.created_at
  OR OLD.voided_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'lessons are append-only'); END;

-- Снимок хранится как base64: D1 отдаёт BLOB массивом чисел, это медленно.
CREATE TABLE photos (
  id INTEGER PRIMARY KEY,
  sha256 TEXT NOT NULL UNIQUE,
  data TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

-- Ведомости, присланные боту в Telegram. checked_at: владелец посмотрел жалобу или сбой.
CREATE TABLE sheets (
  update_id INTEGER PRIMARY KEY,
  chat_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  file_id TEXT NOT NULL,
  photo_id INTEGER REFERENCES photos(id),
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'done', 'failed')),
  tries INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER,
  created_at TEXT NOT NULL,
  flagged_at TEXT,
  checked_at TEXT
);

-- Деньги, которые пришли сами: платёж из банка или строка ведомости с фото.
-- Оплаты ссылаются сюда через operations.incoming_id. Пока сумма не разнесена
-- по ученикам и запись не закрыта, она ждёт в «Разобрать».
CREATE TABLE incoming (
  id INTEGER PRIMARY KEY,
  external_id TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL CHECK (source IN ('bank', 'photo')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  op_date TEXT NOT NULL,
  payer TEXT NOT NULL DEFAULT '',
  payer_key TEXT NOT NULL DEFAULT '',
  purpose TEXT NOT NULL DEFAULT '',
  hint_id INTEGER REFERENCES students(id),
  reason TEXT NOT NULL DEFAULT '',
  photo_id INTEGER REFERENCES photos(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  signed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  closed_at TEXT,
  closed_by INTEGER REFERENCES users(id),
  close_reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX incoming_date ON incoming(source, op_date);
CREATE INDEX incoming_photo ON incoming(photo_id) WHERE photo_id IS NOT NULL;
CREATE TRIGGER incoming_no_delete BEFORE DELETE ON incoming
BEGIN SELECT RAISE(ABORT, 'incoming is append-only'); END;
CREATE TRIGGER incoming_immutable BEFORE UPDATE OF id, external_id, source, amount, op_date, payer, payer_key, purpose, hint_id, reason, photo_id, user_id, signed, created_at ON incoming
BEGIN SELECT RAISE(ABORT, 'incoming is append-only'); END;

-- Единая книга операций. id служит номером акта. Суммы в копейках.
-- payment  оплата занятий        refund  возврат ученику
-- expense  расход из кассы       handover  передача денег другому сотруднику
-- count    пересчёт кассы: amount = излишек (+) или недостача (-)
CREATE TABLE operations (
  id INTEGER PRIMARY KEY,
  client_id TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('payment', 'refund', 'expense', 'handover', 'count')),
  method TEXT NOT NULL CHECK (method IN ('cash', 'card', 'bank')),
  amount INTEGER NOT NULL,
  holder_id INTEGER NOT NULL REFERENCES users(id),
  to_id INTEGER REFERENCES users(id),
  student_id INTEGER REFERENCES students(id),
  parent_id INTEGER REFERENCES operations(id),
  op_date TEXT NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  counted INTEGER,
  signature TEXT,
  paper_signed INTEGER NOT NULL DEFAULT 0,
  photo_id INTEGER REFERENCES photos(id),
  incoming_id INTEGER REFERENCES incoming(id),
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  voided_at TEXT,
  voided_by INTEGER REFERENCES users(id),
  void_reason TEXT,
  CHECK (kind = 'count' OR amount > 0),
  CHECK (kind NOT IN ('payment', 'refund') OR student_id IS NOT NULL),
  CHECK (kind <> 'refund' OR parent_id IS NOT NULL),
  CHECK (kind <> 'handover' OR (to_id IS NOT NULL AND to_id <> holder_id)),
  CHECK (kind IN ('payment', 'refund') OR method = 'cash')
);

CREATE INDEX operations_date ON operations(op_date);
CREATE INDEX operations_holder ON operations(holder_id, op_date);
CREATE INDEX operations_to ON operations(to_id) WHERE to_id IS NOT NULL;
CREATE INDEX operations_student ON operations(student_id);
CREATE INDEX operations_parent ON operations(parent_id) WHERE parent_id IS NOT NULL;
CREATE INDEX operations_incoming ON operations(incoming_id) WHERE incoming_id IS NOT NULL;
CREATE INDEX operations_photo ON operations(photo_id) WHERE photo_id IS NOT NULL;

-- Книгу нельзя переписать даже запросом в базу: только отменить с причиной.
CREATE TRIGGER operations_no_delete BEFORE DELETE ON operations
BEGIN SELECT RAISE(ABORT, 'operations are append-only'); END;

CREATE TRIGGER operations_immutable BEFORE UPDATE ON operations
WHEN OLD.id IS NOT NEW.id OR OLD.client_id IS NOT NEW.client_id OR OLD.kind IS NOT NEW.kind
  OR OLD.method IS NOT NEW.method OR OLD.amount IS NOT NEW.amount
  OR OLD.holder_id IS NOT NEW.holder_id OR OLD.to_id IS NOT NEW.to_id
  OR OLD.student_id IS NOT NEW.student_id OR OLD.parent_id IS NOT NEW.parent_id
  OR OLD.op_date IS NOT NEW.op_date
  OR OLD.comment IS NOT NEW.comment OR OLD.counted IS NOT NEW.counted
  OR OLD.signature IS NOT NEW.signature OR OLD.paper_signed IS NOT NEW.paper_signed
  OR OLD.photo_id IS NOT NEW.photo_id OR OLD.incoming_id IS NOT NEW.incoming_id OR OLD.created_at IS NOT NEW.created_at
  OR (OLD.confirmed_at IS NOT NULL AND OLD.confirmed_at IS NOT NEW.confirmed_at)
  OR OLD.voided_at IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'operations are append-only'); END;

CREATE TRIGGER photos_no_delete BEFORE DELETE ON photos
BEGIN SELECT RAISE(ABORT, 'photos are append-only'); END;
CREATE TRIGGER photos_immutable BEFORE UPDATE ON photos
BEGIN SELECT RAISE(ABORT, 'photos are append-only'); END;

-- Движение наличных по кассам. Передача меняет кассы только после подтверждения.
CREATE VIEW cash_moves AS
  SELECT holder_id AS user_id,
         CASE WHEN kind IN ('payment', 'count') THEN amount ELSE -amount END AS delta
  FROM operations
  WHERE method = 'cash' AND voided_at IS NULL
    AND (kind <> 'handover' OR confirmed_at IS NOT NULL)
  UNION ALL
  SELECT to_id, amount FROM operations
  WHERE kind = 'handover' AND voided_at IS NULL AND confirmed_at IS NOT NULL;
