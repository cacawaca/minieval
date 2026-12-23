# minieval

![minieval: не сломала ли правка промпта ответы](docs/cover.svg)

**Вы поправили одну строку в промпте. Что-то сломалось, или тот плохой ответ был просто невезением?**

[English version](README.md)

minieval прогоняет промпты через любую команду нужное число раз, проверяет ответы и сравнивает долю успешных с прошлым запуском.

`cases.jsonl`:

```json
{"id": "refund", "prompt": "How long does a refund take?", "assert": [{"contains": "5"}, {"not-contains": "As an AI"}]}
{"id": "trip-json", "prompt": "Return JSON: 3 days in Paris", "assert": [{"json-valid": true}, {"json-path": "$.days", "equals": 3}]}
{"id": "hours", "prompt": "Hours?", "assert": {"regex": "\\d+:\\d\\d"}}
```

Вместо модели здесь заглушка `bot.js`, а `before.json` сохранён через `--out` до правки промпта:

```console
$ npx github:cacawaca/minieval cases.jsonl --cmd "node bot.js v2" --runs 10 --baseline before.json
case       passed  rate  95% interval  result
refund       2/10   20%  6%-51%        FAIL, flaky
    8x not-contains: the output contains "As an AI"
    for example: Refunds take 5 days. As an AI, I cannot check your order.
trip-json   10/10  100%  72%-100%      pass
hours        9/10   90%  60%-98%       FAIL, flaky
    1x regex: no match for /\d+:\d\d/
    for example: We are open around the clock, every day of the week.

1 of 3 cases passed, 30 runs in 4.2 s

Regressions:
  refund: 10/10 -> 2/10
Improvements:
  trip-json: 7/10 -> 10/10 (may be chance, p=0.21; use more runs)
Unchanged: 1
```

`refund` действительно стал хуже. `trip-json` похож на исправленный, но десяти запусков мало, чтобы быть уверенным.

## Запуск

«Модель» - это любая команда, которая читает промпт из stdin и печатает ответ: скрипт с вашим SDK, `curl`, локальная модель, консольный агент. Встроенных провайдеров нет, ваших ключей minieval не касается.

```bash
npx github:cacawaca/minieval cases.json --cmd "python ask.py" --runs 5 --out before.json
npx github:cacawaca/minieval cases.json --cmd "python ask.py" --runs 5 --baseline before.json --only-regressions
```

Файл со случаями - массив JSON, `{"cases": [...]}` или JSONL. У случая есть `prompt` и `assert`, а при желании `id` и `runs`. Если промпт не текст, а, скажем, список сообщений, команда получит его как JSON. Ещё она видит переменные окружения `MINIEVAL_ID` и `MINIEVAL_RUN`.

| Проверка | Когда проходит |
| :- | :- |
| `{"contains": "x"}`, `{"contains": ["x", "y"]}` | есть все тексты; регистр отключает `"ignoreCase": true` |
| `{"not-contains": "x"}` | нет ни одного из текстов |
| `{"regex": "^\\d+$", "flags": "i"}` | выражение нашлось |
| `{"equals": "yes"}` | текст совпал, пробелы по краям не важны |
| `{"json-valid": true}` | весь ответ - JSON, без ограждения из обратных кавычек |
| `{"json-path": "$.items[0].id", "equals": 7}` | значение равно; без `equals` оно просто должно быть |
| `{"max-length": 200}` | символов не больше |
| `{"command": "node check.js"}` | ваша проверка получила ответ в stdin и вернула 0 |

## Параметры

| Параметр | По умолчанию | Что значит |
| :- | :- | :- |
| `--runs` | 1 | запусков на случай |
| `--min-pass` | 1 | какая доля запусков должна пройти, например `0.8` |
| `--concurrency` | 4 | сколько команд работает одновременно |
| `--timeout` | 60000 | миллисекунд на запуск; потом команда и её потомки завершаются |
| `--filter` | | только случаи, в id которых есть этот текст |
| `--out`, `--baseline` | | сохранить результаты, сравнить с сохранёнными |
| `--only-regressions` | | код 1, только если что-то стало хуже |
| `--md`, `--json` | | другой формат: для комментария к pull request или для скрипта |

Код возврата: 0 - всё прошло, 1 - есть провалы, 2 - неверный вызов или файл.

## Как читать числа

Интервал - 95-процентный интервал Уилсона: 10 удач из 10 не исключают, что настоящая доля 72%. Регрессия - это когда случай перешёл из pass в fail или когда точный тест Фишера даёт для падения p меньше 0,05. Если перемену можно объяснить случайностью, это помечено. Когда случаев много, часть «уверенных» изменений всё равно окажется случайной.

## Ограничения

- Модели-судьи нет. Если она нужна, оформите её как проверку `command`.
- Ошибка самой команды (например, лимит запросов) считается провалом и показывается как `command-error`. Повторы делайте внутри команды.
- Каждый запуск - настоящий вызов. `--runs 10` стоит в десять раз дороже.
- В файле со случаями могут быть команды shell (проверка `command`). Не запускайте файлы, которым не доверяете. `--out` сохраняет ответы, до 4000 символов каждый.
- Ввод и вывод в UTF-8. Python в Windows узнаёт об этом через `PYTHONIOENCODING`.
- В Windows процесс, который команда оставила в фоне после обычного завершения, не останавливается. Если он держит вывод открытым, об этом будет сообщение.

## Похожее

[promptfoo](https://github.com/promptfoo/promptfoo) - известный инструмент: провайдеры, модели-судьи, red teaming, веб-интерфейс. Берите его, если промпты - большая часть продукта. minieval - для десятка случаев и одной команды.

## Лицензия

<!-- family -->
## Другие инструменты

Маленькие, без зависимостей, каждый делает одно дело.

| | |
| :- | :- |
| **Экономия токенов** | [bigreads](https://github.com/cacawaca/bigreads) · [cachebreak](https://github.com/cacawaca/cachebreak) · [codeskim](https://github.com/cacawaca/codeskim) · [ctxbill](https://github.com/cacawaca/ctxbill) · [jsonslim](https://github.com/cacawaca/jsonslim) · [schemabrief](https://github.com/cacawaca/schemabrief) · [abbench](https://github.com/cacawaca/abbench) |
| **Дизайн** | [a11ypeek](https://github.com/cacawaca/a11ypeek) · [contrastfix](https://github.com/cacawaca/contrastfix) · [darkgap](https://github.com/cacawaca/darkgap) · [design-direction](https://github.com/cacawaca/design-direction) · [huekit](https://github.com/cacawaca/huekit) · [offgrid](https://github.com/cacawaca/offgrid) · [sloplook](https://github.com/cacawaca/sloplook) · [spriteproof](https://github.com/cacawaca/spriteproof) |
| **Безопасность** | [hiddenink](https://github.com/cacawaca/hiddenink) · [redactpipe](https://github.com/cacawaca/redactpipe) · [skillguard](https://github.com/cacawaca/skillguard) · [staylane](https://github.com/cacawaca/staylane) |
| **Код и агенты** | [shiftbook](https://github.com/cacawaca/shiftbook) · [agentsync](https://github.com/cacawaca/agentsync) · [diffdesk](https://github.com/cacawaca/diffdesk) · [envgap](https://github.com/cacawaca/envgap) · [ghostimport](https://github.com/cacawaca/ghostimport) · [handoff](https://github.com/cacawaca/handoff) · [lazyscan](https://github.com/cacawaca/lazyscan) · [realapi](https://github.com/cacawaca/realapi) · [truexit](https://github.com/cacawaca/truexit) · [winwise](https://github.com/cacawaca/winwise) |
| **Разработка ИИ-приложений** | [anytoken](https://github.com/cacawaca/anytoken) · [fakellm](https://github.com/cacawaca/fakellm) · [jsonmend](https://github.com/cacawaca/jsonmend) · [mcpcheck](https://github.com/cacawaca/mcpcheck) · [mdchunk](https://github.com/cacawaca/mdchunk) · [sturdyfetch](https://github.com/cacawaca/sturdyfetch) |
| **Тексты и данные** | [csvpeek](https://github.com/cacawaca/csvpeek) · [deslop](https://github.com/cacawaca/deslop) · [i18ngap](https://github.com/cacawaca/i18ngap) · [keepaccents](https://github.com/cacawaca/keepaccents) · [readmeproof](https://github.com/cacawaca/readmeproof) · [texttraps](https://github.com/cacawaca/texttraps) · [srtcheck](https://github.com/cacawaca/srtcheck) |
<!-- /family -->

MIT
