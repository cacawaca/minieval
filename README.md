# minieval

![minieval: Did that prompt change break something?](docs/cover.svg)

**You changed one line in a prompt. Did it break something, or was that one bad answer just bad luck?**

[Русская версия](README.ru.md)

minieval runs your prompts through any command, as many times as you like, checks the answers, and compares the pass rates with an earlier run.

`cases.jsonl`:

```json
{"id": "refund", "prompt": "How long does a refund take?", "assert": [{"contains": "5"}, {"not-contains": "As an AI"}]}
{"id": "trip-json", "prompt": "Return JSON: 3 days in Paris", "assert": [{"json-valid": true}, {"json-path": "$.days", "equals": 3}]}
{"id": "hours", "prompt": "Hours?", "assert": {"regex": "\\d+:\\d\\d"}}
```

`bot.js` is a stand-in here; `before.json` was saved with `--out` before the prompt was changed:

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

`refund` really got worse. `trip-json` looks fixed, but ten runs are not enough to be sure.

## Use it

The "model" is any command that reads the prompt from stdin and prints the answer: a script with your SDK, `curl`, a local model, an agent CLI. No provider is built in and minieval never touches your keys.

```bash
npx github:cacawaca/minieval cases.json --cmd "python ask.py" --runs 5 --out before.json
npx github:cacawaca/minieval cases.json --cmd "python ask.py" --runs 5 --baseline before.json --only-regressions
```

The cases file is a JSON array, `{"cases": [...]}`, or JSONL. A case has `prompt`, `assert`, and optionally `id` and `runs`. A prompt that is not a text (a list of messages, say) arrives as JSON. The command also gets `MINIEVAL_ID` and `MINIEVAL_RUN` in its environment.

| Assert | Passes when |
| :- | :- |
| `{"contains": "x"}`, `{"contains": ["x", "y"]}` | every text is there; add `"ignoreCase": true` if needed |
| `{"not-contains": "x"}` | none of the texts is there |
| `{"regex": "^\\d+$", "flags": "i"}` | the pattern matches |
| `{"equals": "yes"}` | same text, ignoring spaces around it |
| `{"json-valid": true}` | the whole answer is JSON, without a code fence |
| `{"json-path": "$.items[0].id", "equals": 7}` | the value is equal; without `equals` it only has to exist |
| `{"max-length": 200}` | not more characters than this |
| `{"command": "node check.js"}` | your check, with the answer on stdin, exits with 0 |

## Options

| Option | Default | Meaning |
| :- | :- | :- |
| `--runs` | 1 | runs per case |
| `--min-pass` | 1 | share of runs that must pass, for example `0.8` |
| `--concurrency` | 4 | commands at the same time |
| `--timeout` | 60000 | milliseconds for one run; then the command and its children are killed |
| `--filter` | | only cases whose id contains this |
| `--out`, `--baseline` | | save the results, compare with saved results |
| `--only-regressions` | | exit 1 only when something got worse |
| `--md`, `--json` | | other output formats, for a pull request comment or a script |

Exit code: 0 all passed, 1 some failed, 2 bad usage or a bad file.

## How to read the numbers

The interval is the 95% Wilson interval: 10 passes out of 10 still allow a true rate of 72%. A case is a regression when it goes from pass to fail, or when Fisher's exact test puts the drop below p = 0.05. A flip that chance could explain is marked. With many cases, a few "sure" changes will still be chance.

## Limits

- There is no judge model. If you need one, write it as a `command` assert.
- An error of your command (a rate limit, for example) counts as a failed run and is listed as `command-error`. Retry inside your command.
- Every run is a real call. `--runs 10` costs ten times as much.
- The cases file can hold shell commands (`command` asserts). Do not run files you do not trust. `--out` saves the answers, up to 4,000 characters each.
- Input and output are UTF-8. On Windows, Python is told so through `PYTHONIOENCODING`.
- On Windows, a process that your command leaves in the background after a normal exit is reported when it keeps the output open, but not stopped.

## Related

[promptfoo](https://github.com/promptfoo/promptfoo) is the established tool: providers, judge models, red teaming, a web view. Use it when prompts are a big part of your product. minieval is for a handful of cases and one command.

<!-- family -->
## More tools

Small, no dependencies, one job each.

| | |
| :- | :- |
| **Saving tokens** | [bigreads](https://github.com/cacawaca/bigreads) · [cachebreak](https://github.com/cacawaca/cachebreak) · [codeskim](https://github.com/cacawaca/codeskim) · [ctxbill](https://github.com/cacawaca/ctxbill) · [jsonslim](https://github.com/cacawaca/jsonslim) · [schemabrief](https://github.com/cacawaca/schemabrief) · [abbench](https://github.com/cacawaca/abbench) |
| **Design** | [a11ypeek](https://github.com/cacawaca/a11ypeek) · [contrastfix](https://github.com/cacawaca/contrastfix) · [darkgap](https://github.com/cacawaca/darkgap) · [design-direction](https://github.com/cacawaca/design-direction) · [huekit](https://github.com/cacawaca/huekit) · [offgrid](https://github.com/cacawaca/offgrid) · [sloplook](https://github.com/cacawaca/sloplook) · [spriteproof](https://github.com/cacawaca/spriteproof) |
| **Safety** | [hiddenink](https://github.com/cacawaca/hiddenink) · [redactpipe](https://github.com/cacawaca/redactpipe) · [skillguard](https://github.com/cacawaca/skillguard) · [staylane](https://github.com/cacawaca/staylane) |
| **Code and agents** | [shiftbook](https://github.com/cacawaca/shiftbook) · [agentsync](https://github.com/cacawaca/agentsync) · [diffdesk](https://github.com/cacawaca/diffdesk) · [envgap](https://github.com/cacawaca/envgap) · [ghostimport](https://github.com/cacawaca/ghostimport) · [handoff](https://github.com/cacawaca/handoff) · [lazyscan](https://github.com/cacawaca/lazyscan) · [realapi](https://github.com/cacawaca/realapi) · [truexit](https://github.com/cacawaca/truexit) · [winwise](https://github.com/cacawaca/winwise) |
| **Building AI apps** | [anytoken](https://github.com/cacawaca/anytoken) · [fakellm](https://github.com/cacawaca/fakellm) · [jsonmend](https://github.com/cacawaca/jsonmend) · [mcpcheck](https://github.com/cacawaca/mcpcheck) · [mdchunk](https://github.com/cacawaca/mdchunk) · [sturdyfetch](https://github.com/cacawaca/sturdyfetch) |
| **Text and data** | [csvpeek](https://github.com/cacawaca/csvpeek) · [deslop](https://github.com/cacawaca/deslop) · [i18ngap](https://github.com/cacawaca/i18ngap) · [keepaccents](https://github.com/cacawaca/keepaccents) · [readmeproof](https://github.com/cacawaca/readmeproof) · [texttraps](https://github.com/cacawaca/texttraps) · [srtcheck](https://github.com/cacawaca/srtcheck) |
<!-- /family -->

## License

MIT
