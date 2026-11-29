// ZVD Lab — RU/EN strings. Default language: RU.
// Placeholders use {name} and are filled by t(key, vars).

export const STRINGS = {
  ru: {
    appTitle: 'ZVD Lab — аудит «5-символьного визуального кодека»',
    appSub:
      'Независимая проверка заявления Владимира Заводюка: 8×8 плитки, 5 состояний, «в 2.65 раза плотнее QR». Всё считается локально, без сети.',
    navVerdict: 'Вердикт',
    navCodec: 'Кодек онлайн',
    navCamera: 'Камера',
    navBench: 'Бенчмарки',
    navVariants: 'Варианты',
    navMethod: 'Методика',
    navLinks: 'Ссылки',

    verdictTitle: 'Вердикт в числах',
    verdictLead:
      'Кодек работает: байты восстанавливаются бит-в-бит на цифровом канале. Но заявленная плотность достигается только при выборе удобной базы сравнения.',
    claim334Title: '«334 байта» не могут хранить файл',
    claim334Body:
      '334 байта — это 2^2672 возможных состояний. Файл на 1 МБ требует 2^8388608 состояний. 334 байта физически не могут адресовать миллион байт: это не вопрос формата, а вопрос количества информации.',
    claim265Title: '«2.65×» — только против QR v40 при 8×8 px на модуль',
    claim265Body:
      'Сырой кодек: {raw} бит/px, QR v40 при 8×8 px на модуль: {qr} бит/px, отношение = {ratio}× (округлённо 2.65×). Это честное число, но только для этой конкретной печати QR. С помехоустойчивостью FEC3X плотность падает до {fec} бит/px, и отношение к тому же QR становится {fecRatio}× — то есть кодек ПРОИГРЫВАЕТ QR.',
    verdictB1:
      'Цифровой канал (без камеры): байт → 4 плитки → байт, 100% точность, 0.03125 бит/px в теории.',
    verdictB2:
      'Практический канал (камера/JPEG): без FEC ошибки неизбежны; FEC3X чинит 1 испорченную плитку из 3, но не 2.',
    verdictB3:
      'FEC3X утраивает число плиток: 0.010417 бит/px, это 0.884× от QR v40 при 8 px/модуль.',
    verdictB4:
      'Вывод: кодек — корректная демонстрация base-5 кодирования, но заявление «2.65× плотнее QR» верно лишь без коррекции ошибок и при невыгодной для QR печати.',

    codecTitle: 'Живой кодек',
    codecDesc:
      'Введите текст или загрузите файл. Кодек кодирует каждый байт в 4 плитки (base-5) и декодирует обратно. Бейдж показывает бит-в-бит совпадение.',
    codecPasteLabel: 'Текст (UTF-8)',
    codecFileLabel: '…или файл',
    codecEncode: 'Кодировать',
    codecDecode: 'Декодировать и сверить',
    codecFec: 'FEC3X (×3 плитки)',
    codecClear: 'Очистить',
    codecBytes: 'Байт',
    codecTiles: 'Плиток',
    codecBitsPx: 'бит/px',
    codecPreview: 'Превью плиток',
    codecEmpty: 'Пока пусто — введите текст или выберите файл.',
    badgeOk: 'БИТ-В-БИТ OK',
    badgeFail: 'ОШИБКА',
    badgeIdle: 'ожидание',

    cameraTitle: 'Лаборатория камеры',
    cameraDesc:
      'Небольшой payload рендерится, размывается и зашумляется, затем плитки распознаются обратно. Показывает, почему без FEC реальная камера ломает данные.',
    cameraPayloadLabel: 'Payload (≤ 20 КБ)',
    cameraBlur: 'Размытие (radius)',
    cameraNoise: 'Шум, %',
    cameraScale: 'Масштаб, px/пиксель плитки',
    cameraPersp: 'Перспективный сдвиг',
    cameraRun: 'Прогнать камеру',
    cameraErr: 'Доля ошибочных байт',
    cameraTilesWrong: 'Неверных плиток',
    cameraNote:
      'Классификация: нормализованный SSD (устойчив к яркости/инверсии). Шум детерминирован (seed 42).',

    benchTitle: 'Бенчмарки',
    benchDesc:
      '100 КБ … 5 МБ, случайные байты / UTF-8 текст / PDF-подобные / PNG-подобные. Проверяется бит-в-бит восстановление.',
    benchRun: 'Запустить бенчмарк',
    benchRunning: 'Идёт расчёт…',
    benchSizeLabel: 'Размеры',
    benchTypeLabel: 'Типы',
    benchFecLabel: 'FEC3X (макс. 1 МБ)',
    thType: 'Тип',
    thSize: 'Размер',
    thEncode: 'Кодирование',
    thDecode: 'Декодирование',
    thTiles: 'Плиток',
    thBits: 'бит/px',
    thExact: 'Точность',
    chartEncodeDecode: 'Кодирование / декодирование, МБ/с',
    chartError: 'Ошибки vs размытие/шум',
    chartDensity: 'Плотность, бит/px',
    benchNote:
      'Классификация в бенчмарке оценивается на выборке и экстраполируется; цифровой путь (encode/decode) не рендерит пиксели. FEC3X на 5 МБ создал бы ~63 млн плиток, поэтому FEC-бенчмарк ограничен 1 МБ.',

    methodTitle: 'Методика и честные ограничения',
    methodP1:
      'Кодирование: каждый байт b (0..255) → 4 base-5 цифры d0..d3, d0 = ⌊b/125⌋, d1 = ⌊(b%125)/25⌋, d2 = ⌊(b%25)/5⌋, d3 = b%5. Четыре цифры = 4 плитки.',
    methodP2:
      'Декодирование: каждые 4 плитки → v = d0·125+d1·25+d2·5+d3. Если v > 255 — группа отвергается (для чистого канала невозможно).',
    methodP3:
      'FEC3X: каждая плитка повторяется трижды; декодер берёт большинство. Исправляет 1 ошибку в тройке, не исправляет 2.',
    methodP4:
      'Плотность считается в коде, не захардкожена: raw = 8/(4·64) = 0.03125; binary = 1/64; FEC3X = 8/(12·64); QR v40 = 2953·8/(177²·64) при 8×8 px/модуль.',
    methodP5:
      'Классификатор: SSD по 5 эталонам и их инверсиям. Для камеры — нормализованный (Pearson) SSD, устойчивый к размытию и сдвигу яркости. GPU-путь (WebGPU compute) делает ту же математику на видеокарте.',
    methodP6:
      'Все случайные данные детерминированы (xorshift32, seed 42). Полное сравнение байтов — до 1 МБ; на 5 МБ сравниваются хэши (FNV-1a + djb2) и длина.',
    limitsTitle: 'Ограничения',
    limit1:
      'PDF/PNG в Node — «подобные» байты: минимальный PDF дополняется комментарием, PNG — тайлингом 1×1 PNG. Это проверка кодек-устойчивости, не парсер форматов.',
    limit2:
      'Перспектива в лаборатории камеры — простой сдвиг; ошибки считаются на осевой сетке, поэтому перспектива ухудшает результат честно, но не моделируется полностью.',
    limit3:
      'FEC3X — неполная коррекция: одиночная ошибка на тройку. Реальный канал требует более сильного кода (Reed–Solomon и т.п.), который ещё сильнее снизит плотность.',
    limit4:
      'Это исследовательская демонстрация, а не продукт и не расширение NumFast. Никаких сетевых запросов во время работы.',

    linksTitle: 'Ссылки и источники',
    linkRepo: 'Репозиторий Заводюка (визуальный кодек)',
    linkClaim: 'Исходное заявление (пост)',
    linkFile: 'Конкретный файл реализации (эталонный .hpp)',
    cleanRoomNote:
      'Чистая реализация (clean-room): код из репозитория автора не копировался. Публичная идея переосмыслена, чтобы измерить её независимо.',
    footer: 'ZVD Lab · локальная демонстрация · без сети и зависимостей',

    variantsTitle: 'Варианты (AAE: прогноз → измерение → keep/discard)',
    variantsDesc:
      'Пять намеренно нестандартных вариантов кодека. У каждого — записанный числовой прогноз ДО измерения. Совпало — KEEP, не совпало — DISCARD. Это дисциплина, а не хаос.',
    variantsRun: 'Прогнать варианты',
    variantsRunning: 'Считаю варианты…',
    vthVariant: 'Вариант',
    vthPrediction: 'Прогноз',
    vthMeasured: 'Измерено, бит/px',
    vthRatio: 'Отношение',
    vthStatus: 'Статус',
    vthNotes: 'Заметки',
    chartVariants: 'Плотность вариантов, бит/px',
    gpuUnavailable: 'WebGPU недоступен — используется CPU',
    gpuAvailable: 'WebGPU доступен',
    stageTitle: 'Разбивка по стадиям (последний запуск)',
    stageEncode: 'кодирование',
    stageTransfer: 'передача',
    stageClassify: 'классификация',
    stageDecode: 'декодирование',
    unitMs: 'мс',
    unitMbs: 'МБ/с',
    unitBitsPx: 'бит/px',
    tabRu: 'RU',
    tabEn: 'EN',
  },

  en: {
    appTitle: 'ZVD Lab — audit of the "5-symbol visual codec"',
    appSub:
      'An independent test of Vladimir Zavodiuk\'s claim: 8×8 tiles, 5 states, "2.65× denser than QR". Everything runs locally, no network.',
    navVerdict: 'Verdict',
    navCodec: 'Live codec',
    navCamera: 'Camera',
    navBench: 'Benchmarks',
    navVariants: 'Variants',
    navMethod: 'Method',
    navLinks: 'Links',

    verdictTitle: 'Verdict in numbers',
    verdictLead:
      'The codec works: bytes round-trip bit-exactly on a digital channel. But the claimed density only appears against a hand-picked QR baseline.',
    claim334Title: '"334 bytes" cannot store a file',
    claim334Body:
      '334 bytes is 2^2672 distinct states. A 1 MB file needs 2^8388608 states. 334 bytes cannot address a megabyte — this is information theory, not a format detail.',
    claim265Title: '"2.65×" is only vs QR v40 printed at 8×8 px per module',
    claim265Body:
      'Raw codec: {raw} bits/px; QR v40 at 8×8 px/module: {qr} bits/px; ratio = {ratio}× (rounded 2.65×). That number is honest, but only for that specific QR print. With FEC3X the density drops to {fec} bits/px and the ratio against the same QR becomes {fecRatio}× — the codec LOSES to QR.',
    verdictB1:
      'Digital channel (no camera): byte → 4 tiles → byte, 100% exact, 0.03125 bits/px in theory.',
    verdictB2:
      'Practical channel (camera/JPEG): errors are inevitable without FEC; FEC3X fixes 1 corrupted tile per triple, not 2.',
    verdictB3:
      'FEC3X triples the tile count: 0.010417 bits/px, i.e. 0.884× of QR v40 at 8 px/module.',
    verdictB4:
      'Bottom line: the codec is a correct base-5 demo, but "2.65× denser than QR" holds only without error correction and with a QR print that is unfavourable to QR.',

    codecTitle: 'Live codec',
    codecDesc:
      'Type text or upload a file. The codec maps each byte to 4 tiles (base-5) and decodes it back. The badge shows bit-exact equality.',
    codecPasteLabel: 'Text (UTF-8)',
    codecFileLabel: '…or file',
    codecEncode: 'Encode',
    codecDecode: 'Decode and verify',
    codecFec: 'FEC3X (×3 tiles)',
    codecClear: 'Clear',
    codecBytes: 'Bytes',
    codecTiles: 'Tiles',
    codecBitsPx: 'bits/px',
    codecPreview: 'Tile preview',
    codecEmpty: 'Empty — type text or pick a file.',
    badgeOk: 'BIT-EXACT OK',
    badgeFail: 'MISMATCH',
    badgeIdle: 'idle',

    cameraTitle: 'Camera lab',
    cameraDesc:
      'A small payload is rendered, blurred and noised, then tiles are recognised back. Shows why a real camera breaks data without FEC.',
    cameraPayloadLabel: 'Payload (≤ 20 KB)',
    cameraBlur: 'Blur (radius)',
    cameraNoise: 'Noise, %',
    cameraScale: 'Scale, px per tile-pixel',
    cameraPersp: 'Perspective shear',
    cameraRun: 'Run camera',
    cameraErr: 'Byte error rate',
    cameraTilesWrong: 'Wrong tiles',
    cameraNote:
      'Classifier: normalised SSD (robust to brightness/inversion). Noise is deterministic (seed 42).',

    benchTitle: 'Benchmarks',
    benchDesc:
      '100 KB … 5 MB, random bytes / UTF-8 text / PDF-like / PNG-like. Bit-exact restoration is verified.',
    benchRun: 'Run benchmark',
    benchRunning: 'Running…',
    benchSizeLabel: 'Sizes',
    benchTypeLabel: 'Types',
    benchFecLabel: 'FEC3X (max 1 MB)',
    thType: 'Type',
    thSize: 'Size',
    thEncode: 'Encode',
    thDecode: 'Decode',
    thTiles: 'Tiles',
    thBits: 'bits/px',
    thExact: 'Exact',
    chartEncodeDecode: 'Encode / decode, MB/s',
    chartError: 'Errors vs blur/noise',
    chartDensity: 'Density, bits/px',
    benchNote:
      'Benchmark classification is sampled and extrapolated; the digital path (encode/decode) never renders pixels. FEC3X on 5 MB would create ~63M tiles, so the FEC benchmark is capped at 1 MB.',

    methodTitle: 'Method and honest limits',
    methodP1:
      'Encoding: each byte b (0..255) → 4 base-5 digits d0..d3: d0 = ⌊b/125⌋, d1 = ⌊(b%125)/25⌋, d2 = ⌊(b%25)/5⌋, d3 = b%5. Four digits = four tiles.',
    methodP2:
      'Decoding: every 4 tiles → v = d0·125+d1·25+d2·5+d3. If v > 255 the group is rejected (impossible on a clean channel).',
    methodP3:
      'FEC3X: each tile is repeated three times; the decoder takes the majority. Fixes 1 error per triple, not 2.',
    methodP4:
      'Density is computed in code, not hardcoded: raw = 8/(4·64) = 0.03125; binary = 1/64; FEC3X = 8/(12·64); QR v40 = 2953·8/(177²·64) at 8×8 px/module.',
    methodP5:
      'Classifier: SSD against 5 templates and their inverses. For the camera path a normalised (Pearson) SSD is used, robust to blur and brightness shifts. The GPU path (WebGPU compute) runs the same math on the GPU.',
    methodP6:
      'All random data is deterministic (xorshift32, seed 42). Full byte compare up to 1 MB; 5 MB uses hashes (FNV-1a + djb2) and length.',
    limitsTitle: 'Limits',
    limit1:
      'In Node, PDF/PNG are "like" bytes: a minimal PDF padded with a comment, PNG by tiling a 1×1 PNG. This tests codec robustness, not format parsers.',
    limit2:
      'Camera-lab perspective is a simple shear; errors are measured on an axis-aligned grid, so perspective degrades results honestly but is not fully modelled.',
    limit3:
      'FEC3X is weak: one error per triple. A real channel needs a stronger code (Reed–Solomon etc.), which lowers density further.',
    limit4:
      'This is a research demo, not a product and not a NumFast extension. No network requests at runtime.',

    linksTitle: 'Links and sources',
    linkRepo: 'Zavodiuk repository (visual codec)',
    linkClaim: 'Original claim (post)',
    linkFile: 'Specific implementation file (reference .hpp)',
    cleanRoomNote:
      'Clean-room implementation: no code from the author\'s repository was copied. We reimplemented the public idea to measure it independently.',
    footer: 'ZVD Lab · local demo · no network, no dependencies',

    variantsTitle: 'Variants (AAE: predict → measure → keep/discard)',
    variantsDesc:
      'Five deliberately non-standard codec variants. Each has a numeric prediction written BEFORE measuring. Matches -> KEEP, misses -> DISCARD. This is discipline, not chaos.',
    variantsRun: 'Run variants',
    variantsRunning: 'Running variants…',
    vthVariant: 'Variant',
    vthPrediction: 'Prediction',
    vthMeasured: 'Measured, bits/px',
    vthRatio: 'Ratio',
    vthStatus: 'Status',
    vthNotes: 'Notes',
    chartVariants: 'Variant density, bits/px',
    gpuUnavailable: 'WebGPU unavailable — using CPU',
    gpuAvailable: 'WebGPU available',
    stageTitle: 'Stage breakdown (last run)',
    stageEncode: 'encode',
    stageTransfer: 'transfer',
    stageClassify: 'classify',
    stageDecode: 'decode',
    unitMs: 'ms',
    unitMbs: 'MB/s',
    unitBitsPx: 'bits/px',
    tabRu: 'RU',
    tabEn: 'EN',
  },
};

export function makeT(lang) {
  const table = STRINGS[lang] || STRINGS.ru;
  return function t(key, vars) {
    let s = table[key];
    if (s === undefined) s = STRINGS.ru[key] !== undefined ? STRINGS.ru[key] : key;
    if (vars) {
      for (const k of Object.keys(vars)) {
        s = s.replaceAll(`{${k}}`, String(vars[k]));
      }
    }
    return s;
  };
}
