// English / Arabic text. English strings are the keys; Arabic is written for meaning,
// not word-for-word. A key may carry a context after "|" (e.g. "Outages|count"); the
// part before "|" is the English text.

let lang = 'en';
export const getLang = () => lang;
export const isRTL = () => lang === 'ar';
/** Locale for dates and times: Arabic month and day names, Western digits. */
export const locale = () => (lang === 'ar' ? 'ar-KW-u-nu-latn' : undefined);

export function setLang(l) {
  lang = l === 'ar' ? 'ar' : 'en';
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
}

/** Translate `key`, filling {placeholders} from `vars`. */
export function t(key, vars = {}) {
  const s = (lang === 'ar' && AR[key]) || key.split('|')[0];
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}

const nk = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Translate a name the inverter sends (setting or reading title). Unknown names stay as sent. */
export const tn = (name) => (lang === 'ar' && NAMES[nk(name)]) || name;
/** Translate a value the inverter sends (option label, status, mode). */
export const tv = (value) => (lang === 'ar' && VALUES[nk(value)]) || value;

// ---- Arabic counting: 1, 2 (dual), 3–10 (plural), 11+ (singular) ----
function count(n, [one, twoNom, twoGen, few, many, oneNom], gen) {
  if (n === 1) return gen ? one : oneNom;
  if (n === 2) return gen ? twoGen : twoNom;
  if (n >= 3 && n <= 10) return `${n} ${few}`;
  return `${n} ${many}`;
}
const HOURS = ['ساعة', 'ساعتان', 'ساعتين', 'ساعات', 'ساعة', 'ساعة واحدة'];
const MINUTES = ['دقيقة', 'دقيقتان', 'دقيقتين', 'دقائق', 'دقيقة', 'دقيقة واحدة'];
const DAYS = ['يوم', 'يومان', 'يومين', 'أيام', 'يومًا', 'يوم واحد'];

/**
 * A length of time. `gen` is for Arabic after a preposition ("منذ ساعتين" not "منذ ساعتان").
 */
export function durationText(hours, { gen = false } = {}) {
  if (!Number.isFinite(hours) || hours < 0) return null;
  if (hours > 48) {
    const d = Math.round(hours / 24);
    return lang === 'ar' ? count(d, DAYS, gen) : `${d} days`;
  }
  const total = Math.round(hours * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (lang !== 'ar') return h === 0 ? `${m} min` : m ? `${h} h ${m} min` : `${h} h`;
  if (h === 0) return m === 0 ? '0 دقيقة' : count(m, MINUTES, gen);
  const hs = count(h, HOURS, gen || (h === 1 && m > 0));
  return m ? `${hs} و${count(m, MINUTES, gen)}` : hs;
}

// ---------------------------------------------------------------- interface text
const AR = {
  // chrome
  'Skip to content': 'انتقل إلى المحتوى',
  Sections: 'الأقسام',
  Overview: 'نظرة عامة',
  History: 'السجل',
  Controls: 'التحكم',
  Device: 'الجهاز',
  'Inverter Console': 'لوحة الإنفرتر',
  'For WatchPower inverters': 'لأجهزة إنفرتر WatchPower',
  Cancel: 'إلغاء',
  Apply: 'تطبيق',
  Loading: 'جارٍ التحميل',
  Offline: 'غير متصل',
  'Updated {ago}': 'آخر تحديث {ago}',
  Live: 'مباشر',
  'Refresh now': 'حدّث الآن',
  'New readings arrived at {time}.': 'وصلت قراءات جديدة الساعة {time}.',
  'Inverter clock: {clock}.': 'ساعة الإنفرتر: {clock}.',
  'Click to refresh.': 'اضغط للتحديث.',
  'Switch to dark mode': 'التبديل إلى الوضع الداكن',
  'Switch to light mode': 'التبديل إلى الوضع الفاتح',
  'just now': 'الآن',
  '{d} ago': 'منذ {d}',
  Inverter: 'الإنفرتر',
  'Demo data': 'بيانات تجريبية',
  'Serial {sn}': 'الرقم التسلسلي {sn}',
  'Home inverter (demo)': 'إنفرتر المنزل (تجريبي)',

  // banners
  "You're exploring with simulated data.": 'أنت تتصفح بيانات تجريبية.',
  'Sign in to your inverter': 'سجّل الدخول إلى الإنفرتر',
  "Couldn't load new data: {msg}": 'تعذّر تحميل بيانات جديدة: {msg}',
  'If you use a VPN, try turning it off.': 'إذا كنت تستخدم VPN، فجرّب إيقافه.',
  'Try again': 'إعادة المحاولة',
  'No new readings for {d}. The datalogger normally sends one every 5 minutes, so check its power and Wi-Fi.':
    'لم تصل قراءات جديدة منذ {d}. يرسل جهاز الواي فاي قراءة كل 5 دقائق عادةً، لذا تحقّق من تشغيله واتصاله بالإنترنت.',
  'Grid power is out.': 'الكهرباء مقطوعة.',
  'Grid power has been out for {d} (since {time}).': 'الكهرباء مقطوعة منذ {d} (من {time}).',
  'Grid power has been out for more than {d} (since {time}).': 'الكهرباء مقطوعة منذ أكثر من {d} (من {time}).',
  'The house is running on solar and battery': 'المنزل يعمل على الطاقة الشمسية والبطارية',
  'The house is running on battery': 'المنزل يعمل على البطارية',
  ', about {d} left at this load': '، وتكفي البطارية لنحو {d} بهذا الاستهلاك',

  // hero
  'Connecting to your inverter': 'جارٍ الاتصال بالإنفرتر',
  'Reading the inverter': 'جارٍ قراءة الإنفرتر',
  "Can't reach the inverter right now": 'تعذّر الوصول إلى الإنفرتر حاليًا',
  'Solar is carrying the house': 'الطاقة الشمسية تشغّل المنزل',
  'Solar and battery are carrying the house': 'الطاقة الشمسية والبطارية تشغّلان المنزل',
  'Running on battery': 'المنزل يعمل على البطارية',
  'Solar is powering the house and charging the battery': 'الطاقة الشمسية تشغّل المنزل وتشحن البطارية',
  'Solar and battery are sharing the load': 'الطاقة الشمسية والبطارية تتقاسمان الحمل',
  'Solar is powering the house': 'الطاقة الشمسية تشغّل المنزل',
  'Solar and grid are sharing the load': 'الطاقة الشمسية والشبكة تتقاسمان الحمل',
  'On grid power, charging the battery': 'المنزل على كهرباء الشبكة، والبطارية تُشحن',
  'Running on grid power': 'المنزل يعمل على كهرباء الشبكة',
  'Standing by': 'في وضع الاستعداد',
  'The house is using {p}.': 'استهلاك المنزل الآن {p}.',
  'Battery is at {soc}, charging at {p}.': 'البطارية عند {soc} وتُشحن بقدرة {p}.',
  'Battery is at {soc}, charging at {p} (full in about {d}).': 'البطارية عند {soc} وتُشحن بقدرة {p}، وتمتلئ خلال {d} تقريبًا.',
  'Battery is at {soc}.': 'البطارية عند {soc}.',
  'Battery is at {soc}, about {d} left at this rate.': 'البطارية عند {soc}، وتكفي لنحو {d} بهذا المعدل.',
  'Battery is at {soc}, resting.': 'البطارية عند {soc}، دون شحن أو تفريغ.',
  Battery: 'البطارية',
  'Power source order': 'ترتيب مصادر الطاقة',
  'Lasts about {d}': 'تكفي لنحو {d}',
  'Full in about {d}': 'تمتلئ خلال {d} تقريبًا',
  Full: 'ممتلئة',
  Resting: 'ساكنة',
  'Add battery size': 'أضف سعة البطارية',
  '{link} to see time left': '{link} لمعرفة الوقت المتبقي',
  Change: 'تغيير',
  'See Controls': 'راجع صفحة التحكم',
  'Checking…': 'جارٍ التحقق…',
  'Where power is flowing right now': 'مسار الطاقة الآن',
  Solar: 'الطاقة الشمسية',
  Home: 'المنزل',
  Grid: 'الشبكة',
  'No grid power': 'لا توجد كهرباء',
  '{pct} of capacity': '{pct} من القدرة',
  Charging: 'قيد الشحن',
  Discharging: 'قيد التفريغ',

  // today
  'Today so far': 'اليوم حتى الآن',
  'Solar made': 'إنتاج الطاقة الشمسية',
  'Peak {p} at {time}': 'الذروة {p} الساعة {time}',
  'No sun yet today': 'لا إنتاج شمسي اليوم بعد',
  'Home used': 'استهلاك المنزل',
  'Since midnight': 'منذ منتصف الليل',
  'From grid': 'من الشبكة',
  'Peak {p} (estimated)': 'الذروة {p} (تقديرية)',
  'Estimated from readings': 'تقدير من القراءات',
  'Self-powered': 'الاكتفاء الذاتي',
  "Of today's use from sun and battery": 'من استهلاك اليوم غطّته الشمس والبطارية',

  // charts
  'Power today': 'القدرة اليوم',
  'Battery level': 'مستوى شحن البطارية',
  'Lines shown on the chart': 'الخطوط الظاهرة في الرسم',
  '+ charging, − discharging': '+ شحن، − تفريغ',
  'Show or hide this line': 'إظهار هذا الخط أو إخفاؤه',
  'Keep at least one line on the chart.': 'أبقِ خطًا واحدًا على الأقل في الرسم.',
  'Time range': 'الفترة الزمنية',
  'Whole day': 'اليوم كاملًا',
  'Last 3 h': 'آخر 3 ساعات',
  'Drag across a chart to zoom in': 'اسحب على الرسم لتكبير فترة معيّنة',
  'Showing {from}–{to}': 'المعروض: {from}–{to}',
  'Show whole day': 'عرض اليوم كاملًا',
  'No readings in this time range': 'لا توجد قراءات في هذه الفترة',
  'All lines are hidden': 'كل الخطوط مخفية',
  '{series} on {date}': '{series} يوم {date}',
  Voltage: 'الجهد',

  // grid
  'Grid power': 'كهرباء الشبكة',
  "Times use the inverter's clock": 'الأوقات حسب ساعة الإنفرتر',
  "This datalogger doesn't record grid voltage in its history, so outages can't be tracked yet.":
    'جهاز الواي فاي هذا لا يسجّل جهد الشبكة في السجل، لذلك لا يمكن تتبّع الانقطاعات بعد.',
  "This datalogger doesn't record grid voltage in its history, so outages can't be tracked for this day.":
    'جهاز الواي فاي هذا لا يسجّل جهد الشبكة في السجل، لذلك لا يمكن تتبّع الانقطاعات لهذا اليوم.',
  'Grid is on': 'الكهرباء متوفرة',
  'Grid is out': 'الكهرباء مقطوعة',
  'for {d}': 'منذ {d}',
  'for more than {d}': 'منذ أكثر من {d}',
  'since {time}': 'من الساعة {time}',
  'since yesterday at {time}': 'من أمس الساعة {time}',
  'since before yesterday': 'من قبل أمس',
  'yesterday {time}': 'أمس {time}',
  'On today': 'مدة التوفر اليوم',
  'Out today': 'مدة الانقطاع اليوم',
  'On|total': 'مدة التوفر',
  'Out|total': 'مدة الانقطاع',
  'Outages|count': 'عدد الانقطاعات',
  'Outages|heading': 'الانقطاعات',
  'No data': 'لا توجد بيانات',
  'On|legend': 'متوفرة',
  'Out|legend': 'مقطوعة',
  'Grid on': 'الكهرباء متوفرة',
  'Grid out': 'الكهرباء مقطوعة',
  now: 'الآن',
  '{d} so far': '{d} حتى الآن',
  'Show on chart': 'عرض في الرسم',
  'No outages so far today.': 'لم تنقطع الكهرباء اليوم حتى الآن.',
  'No outages this day.': 'لم تنقطع الكهرباء في هذا اليوم.',
  'Grid on {on}, out {off}, {n} outages': 'الكهرباء متوفرة {on} ومقطوعة {off}، وعدد الانقطاعات {n}',

  // readings
  'Live readings': 'القراءات الحالية',
  'All readings': 'كل القراءات',
  Power: 'القدرة',
  Current: 'التيار',
  Status: 'الحالة',
  Charge: 'نسبة الشحن',
  'Charging current': 'تيار الشحن',
  'Discharge current': 'تيار التفريغ',
  'Power (estimated)': 'القدرة (تقديرية)',
  Frequency: 'التردد',
  'Output to home': 'الخرج إلى المنزل',
  'Apparent power': 'القدرة الظاهرية',
  Load: 'نسبة الحمل',
  'Inverter temperature': 'حرارة الإنفرتر',

  // history
  'Previous day': 'اليوم السابق',
  'Next day': 'اليوم التالي',
  'Pick a day': 'اختر يومًا',
  'Show table': 'عرض الجدول',
  'Hide table': 'إخفاء الجدول',
  'Download CSV': 'تنزيل CSV',
  'Day totals': 'إجماليات اليوم',
  'Battery voltage': 'جهد البطارية',
  Readings: 'القراءات',
  'Nothing to download for this day.': 'لا توجد بيانات لتنزيلها في هذا اليوم.',
  Today: 'اليوم',
  "Couldn't load this day": 'تعذّر تحميل هذا اليوم',
  'No solar recorded': 'لم يُسجَّل إنتاج شمسي',
  '{n} readings': 'عدد القراءات: {n}',
  Estimated: 'تقديري',
  'Battery range': 'نطاق شحن البطارية',
  'Self-powered {pct}': 'الاكتفاء الذاتي {pct}',
  'No readings for this day': 'لا توجد قراءات لهذا اليوم',
  'No readings for this day.': 'لا توجد قراءات لهذا اليوم.',
  'The datalogger may have been offline, or this day is before it was installed.':
    'ربما كان جهاز الواي فاي غير متصل، أو أن هذا اليوم يسبق تركيبه.',
  'No readings yet today': 'لا توجد قراءات اليوم بعد',
  'The datalogger uploads every few minutes. The chart fills in as data arrives.':
    'يرسل جهاز الواي فاي القراءات كل بضع دقائق، وسيكتمل الرسم مع وصولها.',
  Time: 'الوقت',
  'Grid (est.)': 'الشبكة (تقديري)',
  'Battery V': 'جهد البطارية',
  'Battery power': 'قدرة البطارية',

  // controls
  'What powers the house': 'مصدر تشغيل المنزل',
  'What charges the battery': 'مصدر شحن البطارية',
  'All settings': 'كل الإعدادات',
  'Changes go to the inverter through the WatchPower cloud and can take up to a minute.':
    'تُرسَل التغييرات إلى الإنفرتر عبر سحابة WatchPower، وقد يستغرق تطبيقها دقيقة.',
  'Search settings': 'ابحث في الإعدادات',
  'Read values from inverter': 'قراءة القيم من الإنفرتر',
  "Couldn't load the inverter's settings": 'تعذّر تحميل إعدادات الإنفرتر',
  Reload: 'إعادة التحميل',
  'Reading {i} of {n}': 'قراءة {i} من {n}',
  "Read {ok} of {n} settings. The rest didn't answer; try again in a minute.":
    'تمت قراءة {ok} من أصل {n}، ولم يستجب الباقي. أعد المحاولة بعد دقيقة.',
  'Read all {n} settings from the inverter.': 'تمت قراءة جميع الإعدادات من الإنفرتر ({n}).',
  "This inverter doesn't offer this setting through the cloud.": 'هذا الإنفرتر لا يتيح هذا الإعداد عبر السحابة.',
  'Now: {v}': 'الحالي: {v}',
  'Current value not read yet': 'لم تُقرأ القيمة الحالية بعد',
  'Order: {list}': 'الترتيب: {list}',
  'Inverter setting: {v}': 'الاسم في الإنفرتر: {v}',
  'Choose to run': 'اختر للتنفيذ',
  'Not read yet': 'لم تُقرأ بعد',
  'Enter a value first.': 'أدخل قيمة أولًا.',
  'No settings match': 'لا توجد إعدادات مطابقة',
  'Nothing is called "{q}". Try a shorter word, like "charge" or "voltage".':
    'لا يوجد إعداد باسم "{q}". جرّب كلمة أقصر مثل "شحن" أو "جهد".',
  'Battery and charging': 'البطارية والشحن',
  Output: 'الخرج',
  'Grid input': 'دخل الشبكة',
  System: 'النظام',
  'Runs once when applied': 'يُنفَّذ مرة واحدة عند التطبيق',
  'Sending to inverter…': 'جارٍ الإرسال إلى الإنفرتر…',
  'Resets data': 'يمسح البيانات',
  'Solar, battery, then grid': 'الشمسية ثم البطارية ثم الشبكة',
  'Gets the most from solar and battery. Grid only steps in when the battery runs low.':
    'أقصى استفادة من الطاقة الشمسية والبطارية، ولا تُستخدم الشبكة إلا عند انخفاض البطارية.',
  'Solar, grid, then battery': 'الشمسية ثم الشبكة ثم البطارية',
  'Solar first, grid fills the gap. The battery is saved for outages.':
    'الطاقة الشمسية أولًا والشبكة تغطي النقص، وتُحفظ البطارية لأوقات الانقطاع.',
  'Solar first': 'الطاقة الشمسية أولًا',
  'Solar powers the house and the grid fills any gap. The battery is kept for outages.':
    'تشغّل الطاقة الشمسية المنزل وتغطي الشبكة أي نقص، وتُحفظ البطارية لأوقات الانقطاع.',
  'Grid first': 'الشبكة أولًا',
  'The grid powers the house. Solar goes to charging the battery.': 'تشغّل الشبكة المنزل، وتذهب الطاقة الشمسية لشحن البطارية.',
  'Solar only': 'الطاقة الشمسية فقط',
  'The battery charges from solar only. The grid never charges it.': 'تُشحن البطارية من الطاقة الشمسية فقط، ولا تشحنها الشبكة أبدًا.',
  'Solar and grid together': 'الشمسية والشبكة معًا',
  'Both charge the battery at once for the fastest charge.': 'يشحن المصدران البطارية معًا للحصول على أسرع شحن.',
  'Solar charges the battery. The grid helps only when solar is not enough.':
    'تشحن الطاقة الشمسية البطارية، ولا تساعد الشبكة إلا عندما لا تكفي.',
  'The grid charges the battery, with solar helping.': 'تشحن الشبكة البطارية بمساعدة الطاقة الشمسية.',
  'Change {name}?': 'تغيير {name}؟',
  '{name}?': '{name}؟',
  Now: 'الحالي',
  New: 'الجديد',
  'This cannot be undone.': 'لا يمكن التراجع عن هذا.',
  'The inverter acts on it straight away.': 'سينفّذه الإنفرتر فورًا.',
  'The inverter usually picks up the change within a minute.': 'عادةً ما يطبّق الإنفرتر التغيير خلال دقيقة.',
  'Run it': 'تنفيذ',
  'Apply to inverter': 'تطبيق على الإنفرتر',
  'Sent. The inverter still reports {v}; it may need a minute to switch.': 'تم الإرسال، لكن الإنفرتر ما زال يُظهر {v}. قد يحتاج دقيقة ليتغيّر.',
  '{name}: done.': '{name}: تم.',
  '{name} set to {v}.': 'تم ضبط {name} على {v}.',
  "{name} wasn't changed. {msg}": 'لم يتغيّر {name}. {msg}',
  Unknown: 'غير معروف',

  // device
  Showing: 'المعروض',
  Preferences: 'التفضيلات',
  'Battery size': 'سعة البطارية',
  'Used to estimate how long the battery will last. A 48 V, 200 Ah bank is about 10.2 kWh.':
    'تُستخدم لتقدير المدة التي تكفيها البطارية. بطارية 48 فولت بسعة 200 أمبير ساعة تعادل نحو 10.2 kWh.',
  'Check for new data every': 'التحقق من البيانات الجديدة كل',
  '30 seconds': '30 ثانية',
  minute: 'دقيقة',
  '2 minutes': 'دقيقتين',
  '5 minutes': '5 دقائق',
  'The datalogger uploads about every 5 minutes, so faster checks only catch new uploads sooner.':
    'يرسل جهاز الواي فاي البيانات كل 5 دقائق تقريبًا، لذا فالتحقق الأسرع يلتقط القراءات الجديدة أبكر فقط.',
  'Show power as': 'وحدة عرض القدرة',
  Watts: 'واط',
  Kilowatts: 'كيلوواط',
  Appearance: 'المظهر',
  'Match device': 'حسب الجهاز',
  Light: 'فاتح',
  Dark: 'داكن',
  Language: 'اللغة',
  Account: 'الحساب',
  'You are exploring with simulated data.': 'أنت تتصفح بيانات تجريبية.',
  'Signed in as {u}.': 'مسجّل الدخول باسم {u}.',
  'Your login is saved on this device.': 'بيانات الدخول محفوظة على هذا الجهاز.',
  'Your login is kept only until you close this tab.': 'تبقى بيانات الدخول محفوظة حتى إغلاق هذه الصفحة فقط.',
  'Sign out': 'تسجيل الخروج',
  'Everything the inverter reports': 'كل ما يرسله الإنفرتر',
  'Filter readings': 'تصفية القراءات',
  'Battery size saved: {n} kWh.': 'تم حفظ سعة البطارية: {n} kWh.',
  'Battery size cleared.': 'تم مسح سعة البطارية.',
  Name: 'الاسم',
  'Serial number': 'الرقم التسلسلي',
  'Datalogger PN': 'رقم جهاز الواي فاي (PN)',
  Model: 'الطراز',
  'Rated power': 'القدرة الاسمية',
  'Battery system': 'نظام البطارية',
  Firmware: 'البرنامج الثابت',
  'Device code': 'رمز الجهاز',
  'Inverter clock': 'ساعة الإنفرتر',
  'Last new reading': 'آخر قراءة جديدة',
  '{time} on this device': '{time} حسب هذا الجهاز',
  'Data source': 'مصدر البيانات',
  'Simulated in this browser': 'محاكاة في هذا المتصفح',
  'WatchPower cloud': 'سحابة WatchPower',
  Reading: 'القراءة',
  Value: 'القيمة',
  'No readings match': 'لا توجد قراءات مطابقة',
  'No readings yet': 'لا توجد قراءات بعد',
  'Try a different word.': 'جرّب كلمة أخرى.',
  'They appear once the inverter reports.': 'ستظهر عندما يرسل الإنفرتر بياناته.',

  // sign-in
  'Sign in': 'تسجيل الدخول',
  'Sign in with your WatchPower account': 'سجّل الدخول بحساب WatchPower',
  'Use the same username and password as the WatchPower app.': 'استخدم اسم المستخدم وكلمة المرور نفسيهما في تطبيق WatchPower.',
  Username: 'اسم المستخدم',
  Password: 'كلمة المرور',
  Show: 'إظهار',
  Hide: 'إخفاء',
  'Remember me on this device': 'تذكّرني على هذا الجهاز',
  'Keeps you signed in. Your password is stored only as a scrambled hash. Leave this off on a shared computer.':
    'يبقيك مسجّل الدخول. لا تُحفظ كلمة المرور نفسها، بل رمز مشفّر مشتق منها. لا تفعّل هذا الخيار على جهاز مشترك.',
  'Connection settings': 'إعدادات الاتصال',
  'Cloud address': 'عنوان السحابة',
  'Leave empty unless your account lives on a different WatchPower server.': 'اتركه فارغًا ما لم يكن حسابك على خادم WatchPower آخر.',
  or: 'أو',
  'Explore with demo data': 'تصفّح ببيانات تجريبية',
  'Your login goes straight from this browser to the WatchPower cloud. This page has no server of its own.':
    'تُرسَل بيانات الدخول من هذا المتصفح إلى سحابة WatchPower مباشرةً، ولا يوجد خادم خاص بهذه الصفحة.',
  'Enter your WatchPower username.': 'أدخل اسم المستخدم في WatchPower.',
  'Enter your password.': 'أدخل كلمة المرور.',
  'Signing in…': 'جارٍ تسجيل الدخول…',
  'Still connecting to the WatchPower cloud…': 'ما زال الاتصال بسحابة WatchPower جاريًا…',
  '{msg} Sign in again.': '{msg} سجّل الدخول مرة أخرى.',
  "Your phone or computer couldn't reach the WatchPower cloud.": 'تعذّر على جهازك الوصول إلى سحابة WatchPower.',
  "It's in Hong Kong, and some networks and VPNs block or stall secure connections to it. Things to try:":
    'خوادمها في هونغ كونغ، وبعض الشبكات وخدمات VPN تحجب الاتصال الآمن بها أو تبطئه. جرّب ما يلي:',
  'Turn off your VPN, or exclude this site from it, then sign in again.': 'أوقف VPN أو استثنِ هذا الموقع منه، ثم سجّل الدخول مجددًا.',
  'Switch between Wi-Fi and mobile data.': 'بدّل بين الواي فاي وبيانات الجوال.',
  'Test the connection': 'اختبر الاتصال',
  '{link}. This opens the cloud in a new tab. If you see a short line of text starting with {code}, this browser can reach it, so try signing in again. If the tab keeps loading or shows an error, something on your network is blocking it.':
    '{link}: يفتح السحابة في صفحة جديدة. إذا ظهر سطر قصير يبدأ بـ {code} فالمتصفح يصل إليها، فأعد محاولة تسجيل الدخول. وإذا استمر التحميل أو ظهر خطأ، فهناك ما يحجبها في شبكتك.',
  "Couldn't connect to your inverter": 'تعذّر الاتصال بالإنفرتر',

  // cloud errors
  "The WatchPower cloud ({host}) didn't answer in time.": 'لم تستجب سحابة WatchPower ({host}) في الوقت المحدد.',
  "Couldn't connect to the WatchPower cloud ({host}).": 'تعذّر الاتصال بسحابة WatchPower ({host}).',
  'The WatchPower cloud returned an error (HTTP {s}).': 'أعادت سحابة WatchPower خطأً (HTTP {s}).',
  'The WatchPower cloud sent an unreadable answer.': 'أرسلت سحابة WatchPower ردًا غير مفهوم.',
  'No WatchPower account uses that username.': 'لا يوجد حساب WatchPower بهذا الاسم.',
  "That password doesn't match this WatchPower account.": 'كلمة المرور غير صحيحة لهذا الحساب.',
  'This WatchPower account is locked. Unlock it in the WatchPower app.': 'هذا الحساب مقفل. افتح قفله من تطبيق WatchPower.',
  'WatchPower refused the sign-in ({d}).': 'رفضت WatchPower تسجيل الدخول ({d}).',
  'No inverter is registered on this WatchPower account. Add it in the WatchPower app first.':
    'لا يوجد إنفرتر مسجّل في حساب WatchPower هذا. أضفه من تطبيق WatchPower أولًا.',
  'This inverter does not offer that setting.': 'هذا الإنفرتر لا يتيح هذا الإعداد.',
  '"{v}" is not an allowed value for {name}.': '"{v}" ليست قيمة مسموحة لـ {name}.',
};

// ---------------------------------------------------------------- inverter names (normalised keys)
const NAMES = {
  // settings
  'output source priority': 'أولوية مصدر الخرج',
  'charger source priority': 'أولوية مصدر الشحن',
  'max total charge current': 'أقصى تيار شحن إجمالي',
  'max utility charge current': 'أقصى تيار شحن من الشبكة',
  'battery type': 'نوع البطارية',
  'bulk charging voltage': 'جهد الشحن الرئيسي (Bulk)',
  'floating charging voltage': 'جهد الشحن العائم (Float)',
  'low battery cut off voltage': 'جهد الفصل عند انخفاض البطارية',
  'comeback utility mode voltage point sbu priority': 'جهد العودة إلى الشبكة (في وضع SBU)',
  'comeback battery mode voltage point sbu priority': 'جهد العودة إلى البطارية (في وضع SBU)',
  'comeback utility mode voltage point under sbu priority': 'جهد العودة إلى الشبكة (في وضع SBU)',
  'comeback battery mode voltage point under sbu priority': 'جهد العودة إلى البطارية (في وضع SBU)',
  'battery equalization': 'موازنة البطارية',
  'battery equalization activated immediately': 'تشغيل موازنة البطارية فورًا',
  'battery equalization interval': 'الفترة بين عمليات الموازنة',
  'battery equalization voltage': 'جهد الموازنة',
  'battery equalized time': 'مدة الموازنة',
  'battery equalized timeout': 'المهلة القصوى للموازنة',
  'ac input range': 'نطاق جهد الدخل',
  'output voltage': 'جهد الخرج',
  'output frequency': 'تردد الخرج',
  'overload auto restart': 'إعادة التشغيل تلقائيًا بعد الحمل الزائد',
  'transfer to bypass overload': 'التحويل إلى الشبكة عند الحمل الزائد',
  'over temperature auto restart': 'إعادة التشغيل تلقائيًا بعد ارتفاع الحرارة',
  'buzzer alarm': 'صوت التنبيه',
  'beeps while primary source interrupt': 'تنبيه صوتي عند انقطاع المصدر الرئيسي',
  'beeps while primary source interupt': 'تنبيه صوتي عند انقطاع المصدر الرئيسي',
  'lcd backlight': 'إضاءة الشاشة',
  'power saving mode': 'وضع توفير الطاقة',
  'record fault code': 'تسجيل رموز الأعطال',
  'restore defaults': 'استعادة إعدادات المصنع',
  'return to the main lcd page': 'العودة التلقائية إلى الشاشة الرئيسية',
  'auto return to default display screen': 'العودة التلقائية إلى الشاشة الرئيسية',
  'clear all historical power generation': 'مسح سجل الإنتاج بالكامل',
  'dual output': 'الخرج المزدوج',
  'grid tie operation': 'التشغيل المرتبط بالشبكة',
  'grid tie current': 'تيار الربط بالشبكة',
  'led pattern light': 'إضاءة LED',
  'system time': 'وقت النظام',
  // readings
  'working state': 'حالة التشغيل',
  'operating mode': 'حالة التشغيل',
  'ac input voltage': 'جهد الشبكة',
  'grid voltage': 'جهد الشبكة',
  'ac input frequency': 'تردد الشبكة',
  'grid frequency': 'تردد الشبكة',
  'pv input voltage': 'جهد الألواح',
  'pv input current': 'تيار الألواح',
  'pv input power': 'قدرة الألواح',
  'pv1 input power': 'قدرة الألواح 1',
  'pv2 input power': 'قدرة الألواح 2',
  'battery voltage': 'جهد البطارية',
  'battery capacity': 'نسبة شحن البطارية',
  'battery charging current': 'تيار شحن البطارية',
  'battery discharge current': 'تيار تفريغ البطارية',
  'ac output voltage': 'جهد الخرج',
  'ac output frequency': 'تردد الخرج',
  'ac output apparent power': 'القدرة الظاهرية للخرج',
  'output apparent power': 'القدرة الظاهرية للخرج',
  'ac output active power': 'القدرة الفعلية للخرج',
  'output active power': 'القدرة الفعلية للخرج',
  'output load percent': 'نسبة الحمل',
  'ac output load': 'نسبة الحمل',
  'inverter heat sink temperature': 'حرارة المبدد الحراري',
  'bus voltage': 'جهد الناقل (Bus)',
  'battery status': 'حالة البطارية',
  'pv status': 'حالة الألواح',
  'mains status': 'حالة الشبكة',
  'load status': 'حالة الحمل',
  'machine type': 'نوع الجهاز',
  'main cpu version': 'إصدار المعالج الرئيسي',
  'secondary cpu version': 'إصدار المعالج الثانوي',
  'rated battery voltage': 'الجهد الاسمي للبطارية',
  'nominal output active power': 'القدرة الفعلية الاسمية',
  'nonimal output active power': 'القدرة الفعلية الاسمية',
  'nominal output apparent power': 'القدرة الظاهرية الاسمية',
  'nonimal output apparent power': 'القدرة الظاهرية الاسمية',
  'nominal ac voltage': 'الجهد الاسمي',
  'nominal ac current': 'التيار الاسمي',
  'nominal output voltage': 'جهد الخرج الاسمي',
  'nominal output frequency': 'تردد الخرج الاسمي',
  'nominal output current': 'تيار الخرج الاسمي',
};

// ---------------------------------------------------------------- inverter values
const VALUES = {
  enable: 'مفعّل',
  enabled: 'مفعّل',
  disable: 'معطّل',
  disabled: 'معطّل',
  prohibited: 'معطّل',
  on: 'تشغيل',
  off: 'إيقاف',
  use: 'تفعيل',
  utility: 'الشبكة أولًا',
  'utility first': 'الشبكة أولًا',
  solar: 'الطاقة الشمسية أولًا',
  'solar first': 'الطاقة الشمسية أولًا',
  sbu: 'SBU (الشمسية، البطارية، الشبكة)',
  'sbu priority': 'SBU (الشمسية، البطارية، الشبكة)',
  'solar priority': 'أولوية الطاقة الشمسية',
  'solar and mains': 'الشمسية والشبكة',
  'solar and utility': 'الشمسية والشبكة',
  'solar only': 'الطاقة الشمسية فقط',
  'only solar': 'الطاقة الشمسية فقط',
  agm: 'AGM',
  flooded: 'سائلة (Flooded)',
  fld: 'سائلة (Flooded)',
  user: 'مخصّصة (User)',
  lithium: 'ليثيوم',
  appliance: 'الأجهزة المنزلية (Appliance)',
  ups: 'UPS',
  'battery mode': 'وضع البطارية',
  'line mode': 'وضع الشبكة',
  standby: 'وضع الاستعداد',
  'standby mode': 'وضع الاستعداد',
  'power on': 'بدء التشغيل',
  fault: 'عطل',
  'fault mode': 'عطل',
  'power saving': 'توفير الطاقة',
  'pv charging': 'تشحن من الألواح',
  'pv undervoltage': 'جهد الألواح منخفض',
  charging: 'تشحن',
  'charging batteries': 'تشحن',
  discharging: 'تُفرَّغ',
  idle: 'ساكنة',
  'mains supplying load': 'الشبكة تغذي الحمل',
  'mains discharge': 'الشبكة تغذي الحمل',
  'mains normal': 'الشبكة طبيعية',
  'mains lost': 'الشبكة مقطوعة',
  'load on normal': 'الحمل يعمل (طبيعي)',
  'restore now': 'استعادة الآن',
  'clear now': 'مسح الآن',
  'not read': 'لم تُقرأ',
  'off grid hybrid inverter': 'إنفرتر هجين منفصل عن الشبكة',
  'energy storage inverter': 'إنفرتر تخزين طاقة',
};
