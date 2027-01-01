package app.perdolet.ui

import app.perdolet.core.*

/** Names and plain explanations of everything that comes out of the car. */
object Labels {
    fun system(s: CarSystem) = when (s) {
        CarSystem.HYBRID -> T("Батарея и гибрид", "Батарея й гібрид", "Battery and hybrid")
        CarSystem.ENGINE -> T("Двигатель", "Двигун", "Engine")
        CarSystem.MOTORS -> T("Электромоторы", "Електромотори", "Electric motors")
        CarSystem.AUX_BATTERY -> T("Аккумулятор 12 В", "Акумулятор 12 В", "12 V battery")
        CarSystem.TYRES -> T("Шины", "Шини", "Tyres")
        CarSystem.ELECTRONICS -> T("Электроника", "Електроніка", "Electronics")
    }

    fun check(k: CheckKind) = when (k) { CheckKind.QUICK -> S.quick; CheckKind.FULL -> S.full; CheckKind.BATTERY -> S.batteryCheck; CheckKind.CODES -> S.codesCheck }
    fun drive(k: DriveKind) = when (k) { DriveKind.FREE -> S.driveFree; DriveKind.EV_RANGE -> S.driveEv; DriveKind.BATTERY_LOAD -> S.driveLoad; DriveKind.WARM_UP -> S.driveWarm }
    fun step(s: CheckStep) = when (s) {
        CheckStep.CONNECT -> S.stepConnect; CheckStep.CODES -> S.stepCodes; CheckStep.BATTERY -> S.stepBattery; CheckStep.CELLS -> S.stepCells
        CheckStep.MOTORS -> S.stepMotors; CheckStep.ENGINE -> S.stepEngine; CheckStep.BODY -> S.stepBody; CheckStep.SEARCH -> S.stepSearch; CheckStep.ANALYSE -> S.stepAnalyse
    }

    private val units = mapOf(
        "engine" to T("Двигатель", "Двигун", "Engine"), "phev" to T("Управление гибридом", "Керування гібридом", "Hybrid control"),
        "battery" to T("Тяговая батарея", "Тягова батарея", "Drive battery"), "motor_front" to T("Передний электромотор", "Передній електромотор", "Front motor"),
        "motor_rear" to T("Задний электромотор", "Задній електромотор", "Rear motor"), "charger" to T("Зарядное устройство", "Зарядний пристрій", "On-board charger"),
        "ev_unit" to T("Силовая электроника", "Силова електроніка", "Power electronics"), "brakes" to T("Тормоза и ABS", "Гальма й ABS", "Brakes and ABS"),
        "steering" to T("Усилитель руля", "Підсилювач керма", "Power steering"), "awc" to T("Полный привод", "Повний привід", "All-wheel drive"),
        "body" to T("Кузовная электроника", "Кузовна електроніка", "Body electronics"), "dashboard" to T("Приборная панель", "Панель приладів", "Dashboard"),
        "keyless" to T("Ключ и доступ", "Ключ і доступ", "Keyless entry"), "climate" to T("Климат", "Клімат", "Climate"),
        "climate_hv" to T("Обогрев и кондиционер", "Обігрів і кондиціонер", "Heater and A/C"), "compressor" to T("Компрессор кондиционера", "Компресор кондиціонера", "A/C compressor"),
        "tpms" to T("Датчики шин", "Датчики шин", "Tyre sensors"), "cruise" to T("Радар круиз-контроля", "Радар круїз-контролю", "Cruise radar"),
        "camera" to T("Камера полосы", "Камера смуги", "Lane camera"),
    )
    fun unit(id: String?): T = units[id] ?: (id?.removePrefix("x") ?: "?").let { T("Блок $it", "Блок $it", "Unit $it") }

    private val services = mapOf(
        "engine_oil" to T("Моторное масло", "Моторна олива", "Engine oil"), "oil_filter" to T("Масляный фильтр", "Оливний фільтр", "Oil filter"),
        "air_filter" to T("Воздушный фильтр", "Повітряний фільтр", "Engine air filter"), "cabin_filter" to T("Салонный фильтр", "Салонний фільтр", "Cabin filter"),
        "brake_fluid" to T("Тормозная жидкость", "Гальмівна рідина", "Brake fluid"), "brake_pads" to T("Тормоза: осмотр", "Гальма: огляд", "Brakes: inspection"),
        "transaxle_front" to T("Масло переднего редуктора", "Олива переднього редуктора", "Front transaxle oil"), "transaxle_rear" to T("Масло заднего редуктора", "Олива заднього редуктора", "Rear transaxle oil"),
        "spark_plugs" to T("Свечи зажигания", "Свічки запалювання", "Spark plugs"), "coolant_engine" to T("Антифриз двигателя", "Антифриз двигуна", "Engine coolant"),
        "coolant_ev" to T("Антифриз заднего мотора", "Антифриз заднього мотора", "Rear motor coolant"), "fuel_filter" to T("Топливный фильтр", "Паливний фільтр", "Fuel filter"),
        "battery_12v" to T("Аккумулятор 12 В", "Акумулятор 12 В", "12 V battery"), "tyre_rotation" to T("Перестановка колёс", "Перестановка коліс", "Tyre rotation"),
        "drive_belt" to T("Приводной ремень", "Привідний ремінь", "Drive belt"), "suspension" to T("Подвеска: осмотр", "Підвіска: огляд", "Suspension: inspection"),
        "ac_service" to T("Кондиционер", "Кондиціонер", "Air conditioning"), "wipers" to T("Щётки дворников", "Щітки двірників", "Wiper blades"),
    )
    val serviceKeys get() = services.keys
    fun service(key: String, title: String? = null): T = title?.takeIf { it.isNotBlank() }?.let { T(it, it, it) } ?: services[key] ?: T(key, key, key)

    private val serviceNotes = mapOf(
        "brake_pads" to T("Гибрид тормозит моторами, поэтому колодки служат долго, но диски и направляющие ржавеют. Осматривайте их раз в год.", "Гібрид гальмує моторами, тому колодки служать довго, але диски й напрямні іржавіють. Оглядайте їх раз на рік.", "The hybrid brakes with its motors, so pads last long but discs and pins rust. Have them looked at every year."),
        "transaxle_front" to T("При обычной езде Mitsubishi требует только осмотр на течи. Этот срок из регламента для тяжёлых условий: прицеп, горы, частые короткие поездки.", "За звичайної їзди Mitsubishi вимагає лише огляд на протікання. Цей строк із регламенту для важких умов: причіп, гори, часті короткі поїздки.", "For normal driving Mitsubishi only asks for a leak check. This interval is from the severe schedule: towing, mountains, frequent short trips."),
        "spark_plugs" to T("Гибрид часто ездит на электричестве, и свечи изнашиваются медленнее пробега. Срок взят из регламента.", "Гібрид часто їздить на електриці, і свічки зношуються повільніше за пробіг. Строк узято з регламенту.", "The hybrid often runs on electricity, so plugs wear slower than the mileage suggests. The interval is from the schedule."),
        "battery_12v" to T("Если она слабая, машина не включится даже с полной тяговой батареей.", "Якщо він слабкий, авто не ввімкнеться навіть із повною тяговою батареєю.", "If it is weak, the car won’t start even with a full drive battery."),
        "engine_oil" to T("Меняйте раз в год, даже если двигатель работает редко: в масле копятся вода и бензин.", "Міняйте раз на рік, навіть якщо двигун працює рідко: в оливі накопичуються вода й бензин.", "Change it yearly even if the engine rarely runs: water and petrol build up in the oil."),
    ).let { it + ("transaxle_rear" to it.getValue("transaxle_front")) }
    fun serviceNote(key: String) = serviceNotes[key]

    val categories = linkedMapOf(
        "fuel" to T("Бензин", "Бензин", "Petrol"), "charging" to T("Зарядка", "Заряджання", "Charging"), "service" to T("Обслуживание", "Обслуговування", "Service"),
        "parts" to T("Запчасти", "Запчастини", "Parts"), "tyres" to T("Шины", "Шини", "Tyres"), "insurance" to T("Страховка", "Страхування", "Insurance"),
        "wash" to T("Мойка", "Мийка", "Car wash"), "parking" to T("Парковка", "Паркування", "Parking"), "fine" to T("Штраф", "Штраф", "Fine"), "other" to T("Другое", "Інше", "Other"),
    )
    fun category(key: String) = categories[key] ?: T(key, key, key)

    data class ReadingText(val group: CarSystem, val name: T, val digits: Int = 0, val about: T? = null, val norm: T? = null)
    private fun same(s: String) = T(s, s, s)

    private val readings: Map<String, ReadingText> = buildMap {
        fun r(id: String, g: CarSystem, ru: String, uk: String, en: String, d: Int = 0, about: T? = null, norm: T? = null) { put(id, ReadingText(g, T(ru, uk, en), d, about, norm)) }
        val h = CarSystem.HYBRID; val e = CarSystem.ENGINE; val m = CarSystem.MOTORS; val t = CarSystem.TYRES; val x = CarSystem.ELECTRONICS
        r("hv_soh", h, "Остаток ёмкости", "Залишок ємності", "Capacity left", 1, T("Сколько ёмкости осталось от новой батареи. Напрямую влияет на запас хода. Ниже 70 % батарея считается изношенной.", "Скільки ємності залишилося від нової батареї. Прямо впливає на запас ходу. Нижче 70 % батарея вважається зношеною.", "How much capacity is left compared with a new battery. It sets the electric range. Below 70% the battery counts as worn."), T("выше 80 %", "понад 80 %", "above 80%"))
        r("hv_capacity_ah", h, "Ёмкость батареи", "Ємність батареї", "Battery capacity", 1, T("Это оценка самой машины. Она обновляется медленно и может немного меняться с температурой.", "Це оцінка самого авто. Вона оновлюється повільно й може трохи змінюватися з температурою.", "The car’s own estimate. It updates slowly and can shift a little with temperature."))
        r("hv_remaining_ah", h, "Осталось заряда", "Залишилося заряду", "Charge remaining", 1)
        r("hv_soc", h, "Заряд, реальный", "Заряд, реальний", "Charge, actual", 1); r("hv_soc_display", h, "Заряд на приборах", "Заряд на приладах", "Charge on the dashboard", 1)
        r("cell_spread_mv", h, "Разница между ячейками", "Різниця між комірками", "Gap between cells", 0, T("Разница между самой сильной и самой слабой ячейкой. Растёт, когда одна из них стареет быстрее других.", "Різниця між найсильнішою та найслабшою коміркою. Зростає, коли одна з них старіє швидше за інші.", "The gap between the strongest and weakest cell. It grows when one ages faster than the rest."), T("до 20 мВ", "до 20 мВ", "up to 20 mV"))
        r("cell_max", h, "Самая сильная ячейка", "Найсильніша комірка", "Strongest cell", 3); r("cell_min", h, "Самая слабая ячейка", "Найслабша комірка", "Weakest cell", 3); r("cell_avg", h, "Среднее по ячейкам", "Середнє по комірках", "Cell average", 3)
        r("cell_max_id", h, "Номер сильной ячейки", "Номер сильної комірки", "Strongest cell number"); r("cell_min_id", h, "Номер слабой ячейки", "Номер слабкої комірки", "Weakest cell number")
        r("hv_voltage", h, "Напряжение батареи", "Напруга батареї", "Battery voltage", 1); r("hv_temp_max", h, "Батарея, самая тёплая точка", "Батарея, найтепліша точка", "Battery, warmest point"); r("hv_temp_min", h, "Батарея, самая холодная точка", "Батарея, найхолодніша точка", "Battery, coldest point")
        r("cell_resistance_max", h, "Сопротивление ячейки, наибольшее", "Опір комірки, найбільший", "Cell resistance, highest", 1, T("Чем ниже, тем легче батарея отдаёт мощность. Полезно сравнивать со своими прошлыми проверками при похожей температуре.", "Що нижчий, то легше батарея віддає потужність. Корисно порівнювати зі своїми минулими перевірками за схожої температури.", "The lower it is, the easier the battery gives power. Compare it with your earlier checks at a similar temperature."))
        r("cell_resistance_min", h, "Сопротивление ячейки, наименьшее", "Опір комірки, найменший", "Cell resistance, lowest", 1)
        r("hv_max_charge_kw", h, "Предел зарядки", "Межа заряджання", "Charging limit", 1); r("hv_max_output_kw", h, "Доступная мощность", "Доступна потужність", "Available power", 1, T("Предел, который машина сама разрешает батарее сейчас. В мороз и при низком заряде он ниже.", "Межа, яку авто саме дозволяє батареї зараз. У мороз і за низького заряду вона нижча.", "The limit the car allows the battery right now. It drops in the cold and at low charge."))
        r("hv_fan", h, "Вентилятор батареи", "Вентилятор батареї", "Battery fan"); r("charges_110v", h, "Зарядок от 110 В", "Заряджань від 110 В", "Charges at 110 V"); r("charges_220v", h, "Зарядок от 220 В", "Заряджань від 220 В", "Charges at 220 V")
        r("climate_current", h, "Ток климата", "Струм клімату", "Climate current", 1); r("climate_voltage", h, "Напряжение климата", "Напруга клімату", "Climate voltage", 0)
        r("aux_voltage", CarSystem.AUX_BATTERY, "Напряжение 12 В", "Напруга 12 В", "12 V voltage", 1, T("Измерено в диагностическом разъёме. Выше 13 В значит, что аккумулятор сейчас заряжается. Чтобы оценить сам аккумулятор, нужна машина, простоявшая ночь.", "Виміряно в діагностичному роз’ємі. Понад 13 В означає, що акумулятор зараз заряджається. Щоб оцінити сам акумулятор, потрібне авто, яке простояло ніч.", "Measured at the diagnostic socket. Above 13 V the battery is being charged. To judge the battery itself, measure after a night’s rest."), T("12,3–15,2 В", "12,3–15,2 В", "12.3–15.2 V"))
        r("mil", e, "Лампа Check Engine", "Лампа Check Engine", "Check engine light"); r("code_count", e, "Кодов в блоке двигателя", "Кодів у блоці двигуна", "Codes in the engine unit")
        r("coolant", e, "Температура двигателя", "Температура двигуна", "Engine temperature", 0, T("Прогретый двигатель держит 80–100 °C. Если машина ехала на электричестве, он может быть холодным, и это нормально.", "Прогрітий двигун тримає 80–100 °C. Якщо авто їхало на електриці, він може бути холодним, і це нормально.", "A warm engine holds 80–100 °C. After driving on electricity it may be cold, and that’s fine."), T("до 104 °C", "до 104 °C", "up to 104 °C"))
        r("fuel_trim_short", e, "Коррекция топлива, сейчас", "Корекція палива, зараз", "Fuel trim, short", 1); r("fuel_trim_long", e, "Коррекция топлива, накопленная", "Корекція палива, накопичена", "Fuel trim, long", 1, T("На сколько двигатель изменил подачу бензина против заводской. Большой плюс бывает из-за подсоса воздуха или грязного датчика расхода.", "На скільки двигун змінив подачу бензину проти заводської. Великий плюс буває через підсмоктування повітря або брудний датчик витрати.", "How far the engine has shifted fuelling from factory. A large plus often means an air leak or a dirty airflow sensor."), T("от −10 до +10 %", "від −10 до +10 %", "−10 to +10%"))
        r("engine_load", e, "Нагрузка двигателя", "Навантаження двигуна", "Engine load"); r("manifold_kpa", e, "Давление во впуске", "Тиск у впуску", "Intake pressure"); r("rpm", e, "Обороты двигателя", "Оберти двигуна", "Engine speed"); r("speed", e, "Скорость", "Швидкість", "Speed")
        r("ignition_advance", e, "Опережение зажигания", "Випередження запалювання", "Ignition advance", 1); r("intake_temp", e, "Воздух на впуске", "Повітря на впуску", "Intake air"); r("maf", e, "Расход воздуха", "Витрата повітря", "Airflow", 1); r("throttle", e, "Дроссель", "Дросель", "Throttle")
        r("distance_with_mil", e, "Пробег с лампой Check Engine", "Пробіг з лампою Check Engine", "Driven with the light on"); r("distance_since_clear", e, "Пробег после сброса ошибок", "Пробіг після скидання помилок", "Driven since codes were cleared", 0, T("Маленькое число у продаваемой машины подсказывает, что ошибки недавно стёрли.", "Мале число в авто на продаж підказує, що помилки нещодавно стерли.", "A small number on a car for sale hints that codes were wiped recently."))
        r("warmups_since_clear", e, "Прогревов после сброса", "Прогрівів після скидання", "Warm-ups since clearing"); r("fuel_level", e, "Топливо в баке", "Паливо в баку", "Fuel level"); r("barometer", e, "Атмосферное давление", "Атмосферний тиск", "Air pressure"); r("catalyst_temp", e, "Температура катализатора", "Температура каталізатора", "Catalyst temperature")
        r("ecu_voltage", CarSystem.AUX_BATTERY, "Напряжение на блоке двигателя", "Напруга на блоці двигуна", "Voltage at the engine unit", 1); r("ambient_temp", x, "Температура снаружи", "Температура зовні", "Outside temperature"); r("cabin_temp", x, "Температура в салоне", "Температура в салоні", "Cabin temperature")
        r("front_motor_coolant", m, "Охлаждение переднего мотора", "Охолодження переднього мотора", "Front motor coolant", norm = T("до 65 °C", "до 65 °C", "up to 65 °C")); r("rear_motor_coolant", m, "Охлаждение заднего мотора", "Охолодження заднього мотора", "Rear motor coolant", norm = T("до 65 °C", "до 65 °C", "up to 65 °C"))
        r("front_motor_coil", m, "Обмотка переднего мотора", "Обмотка переднього мотора", "Front motor winding", norm = T("до 120 °C", "до 120 °C", "up to 120 °C")); r("front_inverter", m, "Инвертор переднего мотора", "Інвертор переднього мотора", "Front inverter", norm = T("до 85 °C", "до 85 °C", "up to 85 °C")); r("front_inverter_cap", m, "Конденсатор инвертора", "Конденсатор інвертора", "Inverter capacitor")
        r("front_motor_rpm", m, "Обороты переднего мотора", "Оберти переднього мотора", "Front motor speed"); r("rear_motor_rpm", m, "Обороты заднего мотора", "Оберти заднього мотора", "Rear motor speed"); r("rear_inverter_voltage", m, "Напряжение заднего инвертора", "Напруга заднього інвертора", "Rear inverter voltage")
        val norm = T("2,2–3,1 бар", "2,2–3,1 бар", "2.2–3.1 bar"); val about = T("Точное давление для вашего размера шин указано на наклейке в проёме водительской двери. Измеряйте на холодных шинах.", "Точний тиск для вашого розміру шин указано на наліпці в отворі водійських дверей. Вимірюйте на холодних шинах.", "The exact pressure for your tyre size is on the sticker in the driver’s door frame. Measure with cold tyres.")
        r("tyre_front_left", t, "Переднее левое", "Переднє ліве", "Front left", 2, about, norm); r("tyre_front_right", t, "Переднее правое", "Переднє праве", "Front right", 2, about, norm); r("tyre_rear_left", t, "Заднее левое", "Заднє ліве", "Rear left", 2, about, norm); r("tyre_rear_right", t, "Заднее правое", "Заднє праве", "Rear right", 2, about, norm)
        r("tyre_temp_front_left", t, "Переднее левое, температура", "Переднє ліве, температура", "Front left, temperature"); r("tyre_temp_front_right", t, "Переднее правое, температура", "Переднє праве, температура", "Front right, temperature"); r("tyre_temp_rear_left", t, "Заднее левое, температура", "Заднє ліве, температура", "Rear left, temperature"); r("tyre_temp_rear_right", t, "Заднее правое, температура", "Заднє праве, температура", "Rear right, temperature")
        r("service_in_km", x, "До ТО по счётчику машины", "До ТО за лічильником авто", "Car’s own service countdown"); r("service_in_months", x, "До ТО, месяцев", "До ТО, місяців", "Service in, months"); r("fuel_dash", x, "Топливо на приборах", "Паливо на приладах", "Fuel on the dashboard")
    }
    fun reading(id: String): ReadingText = readings[id] ?: ReadingText(CarSystem.ELECTRONICS, same(id.replace('_', ' ')), 1)
    private val positions by lazy { readings.keys.withIndex().associate { it.value to it.index } }
    /** What matters most comes first. */
    fun order(id: String) = positions[id] ?: 999
    fun knows(id: String) = id in readings
    /** Readings that say something to an ordinary owner; the rest are one tap away. */
    fun plain(id: String) = id in PLAIN || id.startsWith("tyre_") && !id.startsWith("tyre_temp")
    private val PLAIN = setOf(
        "hv_soh", "hv_capacity_ah", "hv_soc_display", "cell_spread_mv", "hv_temp_max", "aux_voltage", "mil", "coolant", "fuel_level", "distance_since_clear", "ambient_temp", "cabin_temp",
        "front_motor_coolant", "rear_motor_coolant", "front_motor_coil", "service_in_km", "service_in_months", "fuel_dash",
    )

    fun finding(key: String): T = when (key) {
        "all_good" -> T("Отклонений за поездку не замечено", "Відхилень за поїздку не помічено", "Nothing unusual during the drive")
        "coolant_hot" -> T("Двигатель нагревался до %s °C. Проверьте уровень антифриза и вентилятор", "Двигун нагрівався до %s °C. Перевірте рівень антифризу та вентилятор", "The engine reached %s °C. Check the coolant level and the fan")
        "motor_hot" -> T("Электромотор нагревался до %s °C", "Електромотор нагрівався до %s °C", "The electric motor reached %s °C")
        "inverter_hot" -> T("Инвертор нагревался до %s °C", "Інвертор нагрівався до %s °C", "The inverter reached %s °C")
        "cell_sag" -> T("Слабая ячейка проседала до %s В. Повторите тест с зарядом выше 50 %%", "Слабка комірка просідала до %s В. Повторіть тест із зарядом понад 50 %%", "The weakest cell dropped to %s V. Repeat the test above 50%% charge")
        "cell_spread" -> T("Под нагрузкой ячейки расходились на %s мВ. Сделайте проверку батареи на стоянке", "Під навантаженням комірки розходилися на %s мВ. Зробіть перевірку батареї на стоянці", "Under load the cells spread by %s mV. Run a battery check while parked")
        "engine_started" -> T("Двигатель запускался, поэтому запас хода посчитать нельзя. Зарядите батарею полностью и выключите обогрев салона", "Двигун запускався, тому запас ходу порахувати не можна. Зарядіть батарею повністю й вимкніть обігрів салону", "The engine started, so range can’t be worked out. Charge fully and turn the cabin heater off")
        "range_too_short" -> T("Поездка слишком короткая, чтобы оценить запас хода. Проедьте хотя бы 5 км", "Поїздка закоротка, щоб оцінити запас ходу. Проїдьте хоча б 5 км", "Too short to estimate range. Drive at least 5 km")
        "range" -> T("С полной батареей хватит примерно на %s", "З повною батареєю вистачить приблизно на %s", "A full battery should last about %s")
        "load_too_light" -> T("Нагрузка была слабой. Разгоняйтесь сильнее там, где это безопасно", "Навантаження було слабким. Розганяйтеся сильніше там, де це безпечно", "The load was light. Accelerate harder where it is safe")
        "engine_never_started" -> T("Двигатель не запускался. Включите режим CHARGE и повторите", "Двигун не запускався. Увімкніть режим CHARGE і повторіть", "The engine never started. Turn on CHARGE mode and repeat")
        "warm_slow" -> T("За %s мин двигатель не прогрелся. Вероятно, термостат заклинило открытым", "За %s хв двигун не прогрівся. Імовірно, термостат заклинило відкритим", "The engine didn’t warm up in %s min. The thermostat may be stuck open")
        "warm_unfinished" -> T("Двигатель ещё не прогрелся. Продолжайте поездку дольше", "Двигун ще не прогрівся. Продовжуйте поїздку довше", "The engine wasn’t warm yet. Drive a little longer")
        "warm_ok" -> T("Двигатель прогрелся за %s мин", "Двигун прогрівся за %s хв", "The engine warmed up in %s min")
        else -> T(key, key, key)
    }
}
