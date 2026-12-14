# bookmarcs

Claude Code 세션의 transcript에서 드래그한 텍스트를 북마크로 쌓아 두고, 대화 옆 pane에서 계속 읽고, 북마크를 누르면 그 텍스트가 있던 메시지로 transcript를 스크롤하는 Claude Code mod입니다.

긴 세션에서는 앞에서 합의한 목적과 의도가 화면 위로 밀려나 다시 찾아 읽기 어렵습니다. 그 부분을 북마크해 두면 구현을 검토하는 동안 옆에 띄워 두고 참고할 수 있고, 필요할 때 원래 위치로 돌아갈 수 있습니다.

## 요구 조건

- Claude Code 2.1.346 이상. 이 버전에서 만들고 확인했습니다.
- 터미널에서 도는 Claude Code의 fullscreen TUI. 선택한 텍스트는 fullscreen layout에서만 읽을 수 있으므로 settings(`~/.claude/settings.json`)에 다음을 둡니다. desktop app에서는 드래그한 선택을 읽지 못해 북마크를 추가할 수 없습니다.

  ```json
  { "tui": "fullscreen" }
  ```

  세션 안에서 `/tui fullscreen`을 입력해 바꿀 수도 있습니다(세션을 다시 시작해 이어 갑니다).

- pane이 대화 옆(dock)에 놓이려면 terminal 폭이 110 columns 이상이어야 합니다. 그보다 좁으면 prompt 위(inline)에 열립니다.
- 밝은 바탕의 터미널에서는 `/config`의 Theme을 `light` 같은 light 계열로 둡니다. Theme이 `auto`이면 pane을 dark palette로 그립니다.

## 설치

Claude Code의 prompt에서:

```
/plugin install bookmarcs --marketplace gyutato/bookmarcs
```

`Add marketplace?`에 `y`로 답하고, scope를 고릅니다(맨 위의 user scope면 모든 세션에서 씁니다). `Installed bookmarcs.`가 나오면 그 세션부터 바로 동작합니다.

Shell에서:

```
claude plugin install bookmarcs --marketplace gyutato/bookmarcs
```

새 버전은 shell에서 다음을 실행해 받고, 열려 있는 세션에서 `/reload-plugins`를 입력하면 적용됩니다(세션을 다시 시작해도 됩니다).

```
claude plugin update bookmarcs
```

## 사용법

1. transcript에서 북마크할 텍스트를 마우스로 드래그합니다. 한 메시지(row) 안에서만 선택합니다.
2. `/marcs`를 입력합니다. 선택한 텍스트가 북마크에 추가되고, 북마크 pane이 닫혀 있었다면 열립니다.
   pane이 이미 열려 있다면 드래그한 뒤 pane 위쪽의 `[ + add ]`를 눌러도 됩니다(마우스만으로 추가).
3. pane에서 북마크를 누르면 transcript가 그 텍스트가 든 메시지의 시작으로 스크롤되고, 그 북마크가 cursor가 됩니다.
4. 북마크 오른쪽의 `✕`로 지웁니다.
5. `/marcs-pane`으로 pane을 열거나 접습니다. pane을 접거나 닫아도 북마크는 남아 있습니다.
   다른 mod의 pane 뒤에 가려져 있으면 `/marcs`와 `/marcs-pane`이 북마크 pane을 앞으로 가져옵니다. 이때 keyboard focus가 pane으로 옮겨 갈 수 있으며, Esc를 누르면 prompt로 돌아갑니다.

`/marcs`와 `/marcs-pane`은 model이 응답하는 중에도 기다리지 않고 바로 실행됩니다.

### pane의 모습

```
 MARCS   3 saved                         [ + add ]
 ────────────────────────────────────────────────
 01  04:12                                       ✕
     목적: 세션이 길어지면 앞에서 합의한 내용이
     화면 위로 밀려난다...

 02  04:15                                       ✕
     D2는 한 row 안에서만 가능하게
 ────────────────────────────────────────────────
 ▐↵▌ jump  ▐a▌ add  ▐d▌ del  ▐j/k▌ move  ▐esc▌ back
```

- 북마크마다 번호, 추가한 시각(`HH:MM`), `✕`가 있고 그 아래에 텍스트가 들여 써서 나옵니다. 시각을 기록하기 전의 버전에서 추가한 북마크는 시각 자리에 `--:--`가 나옵니다.
- 시각은 Claude Code가 도는 컴퓨터의 시간대로 나옵니다. `TZ` 환경 변수가 `Asia/Seoul` 같은 시간대 이름이면 그것을, 아니면 macOS와 Linux에서는 `/etc/localtime`이 가리키는 시간대를 씁니다. 시간대를 알아내지 못하면 UTC로 나옵니다.
  - Windows에서는 `TZ`를 정했을 때만 그 시간대로, 아니면 UTC로 나옵니다.
  - 원격 서버에서 쓰면 그 서버의 시간대입니다. 다른 시간대로 보려면 `TZ`를 정해 시작합니다(예: `TZ=Asia/Seoul claude`).
- cursor가 있는 북마크는 번호가 민트색 badge가 되고 배경이 바뀝니다. 마우스를 올린 북마크도 배경이 바뀝니다.
- 맨 아래 줄에는 pane의 키가 노란 badge로 나옵니다. 이 키는 `ctrl+x tab`으로 pane에 keyboard focus를 옮긴 뒤에 동작하며, 그 전에는 맨 앞의 `ctrl+x tab` badge가 그 방법을 알려 줍니다. pane이 좁으면 덜 중요한 키부터 숨깁니다. 맨 위 줄도 pane이 좁으면 `[ + add ]`를 `[ + ]`로 줄이고, 더 좁으면 개수 뒤의 `saved`를 빼서 한 줄을 지킵니다.
- 북마크한 텍스트 안의 표는 원문 그대로 나오되 줄바꿈하지 않고 pane 끝에서 `…`로 잘리며, `✕` 옆의 `⤢`로 크게 봅니다([표 보기](#표-보기)).
- 색은 [glow](https://github.com/charmbracelet/glow)의 neon pastel인 핑크, 민트, 노랑을, Claude Code가 pane과 대화 사이 구분선을 그리는 라벤더와 같은 톤으로 맞춘 palette입니다. 가로 구분선과 `[ + add ]`도 그 라벤더로 그립니다. 기본은 dark palette이고, Claude Code theme(`/config`의 Theme)이 `light`, `light-daltonized`, `light-ansi`처럼 light 계열일 때만 밝은 바탕에 맞춘 light palette로 그립니다. `auto`는 dark로 봅니다. 세션 도중 `/config`에서 theme을 바꾸면 pane도 바로 바뀝니다. 북마크 텍스트는 라벤더 기운의 밝은 글자로, 시각과 개수, 키 설명은 그보다 흐린 라벤더 회색으로 그려 터미널의 기본 글자색과 상관없이 구분됩니다. cursor와 마우스를 올린 북마크의 배경색은 theme의 색을 씁니다.

### 표 보기

pane은 대화 옆에 놓여 좁기 때문에, transcript의 넓은 표를 그대로 줄바꿈하면 줄이 꺾여 표가 깨집니다. 그래서 북마크한 텍스트는 표까지 원문 그대로 보여 주되, 표의 줄은 줄바꿈하지 않고 pane 끝에서 `…`로 자릅니다. 열의 줄 맞춤은 그대로이고, 표 앞뒤의 문장은 지금처럼 줄바꿈합니다.

```
 02  04:20                               ⤢ ✕
     두 안을 비교했습니다.

     ┌──────┬──────────────┬──────────────…
     │ 안   │ 장점         │ 단점         …
     ├──────┼──────────────┼──────────────…
     │ A    │ 바로 쓸 수   │ 고칠 곳이 많…
     │      │ 있다         │              …
     ├──────┼──────────────┼──────────────…
     │ B    │ 구조가       │ 시간이 더 걸…
     │      │ 단순하다     │              …
     └──────┴──────────────┴──────────────…

     B로 가기로 했습니다.
```

- 표가 든 북마크에는 `✕` 옆에 `⤢`(크게 보기)가 있습니다. 누르면 그 북마크의 원문 전체가 창 전체 pane에 열립니다. 거기서도 표의 줄은 줄바꿈하지 않고 창보다 넓으면 `…`로 자르며, 문장은 줄바꿈합니다. `Esc`나 `[ 닫기 ]`로 닫으면 북마크 pane이 그대로 돌아옵니다.
- 북마크 pane이 keyboard focus를 가진 동안(`ctrl+x tab` 뒤)이나 입력창에 글자가 있는 동안에는 Claude Code가 다른 pane을 창 전체로 열지 않습니다. 이때 `⤢`를 누르면 열지 않고 방법만 안내합니다. `Esc`로 입력창에 돌아가 입력창을 비운 뒤 `⤢`를 마우스로 누르면 열립니다.

다음 조건을 모두 갖춘 것만 표로 봅니다.

- Claude Code가 transcript에 그리는 box 표: 연속된 줄이 `┌─┬─┐`로 시작해 `└─┴─┘`로 끝나고, 행 사이에 `├─┼─┤` 구분 줄이 있으며, 모든 줄의 `│`와 이음매가 같은 칸에 서 있어야 합니다. 한글은 2칸으로 셉니다.
- markdown 표: `| a | b |` 다음 줄이 `| --- | --- |`이고, 모든 줄의 칸 수가 같아야 합니다. `\|`는 칸 안의 `|`로 읽습니다.
- 두 형식 모두 열이 둘 이상이고, 열 이름 아래에 행이 하나 이상 있어야 합니다.

조건이 하나라도 애매하면 표로 보지 않고, 그 줄들도 문장처럼 줄바꿈해 보여 줍니다. `⤢`도 없습니다. 표의 일부만 드래그해 위나 아래 테두리가 빠진 경우, 줄 맞춤이 어긋난 경우, `tree` 출력처럼 `│`나 `├`로 시작하지만 표가 아닌 경우가 그렇습니다.

### 키 조작

`ctrl+x tab`으로 keyboard focus를 pane으로 옮기면 cursor가 있는 북마크에 focus ring이 놓이고, 다음 키를 씁니다.

| 키 | 동작 |
| --- | --- |
| `j` / `k` | cursor를 아래 / 위 북마크로 옮깁니다. 그 북마크가 pane 밖에 있으면 보이도록 스크롤합니다. |
| `Enter` | cursor가 있는 북마크의 메시지로 이동합니다. focus ring이 `✕`나 `⤢`에 있어도 지우거나 열지 않고 그 북마크로 이동합니다(지우기는 `d`나 `✕` 클릭, 크게 보기는 `⤢` 클릭). ring이 `[ + add ]`에 있으면 선택을 추가합니다. 다만 Claude가 질문이나 권한 확인의 답을 기다리는 동안, 또는 키가 한꺼번에 들어올 때는 `Enter`가 mod에 오지 않고 ring이 놓인 Button을 그대로 누릅니다. ring이 `✕`에 있으면 그 북마크가 지워집니다. |
| `d` | cursor가 있는 북마크를 지웁니다. cursor와 focus ring은 함께 다음 북마크로 가고, 마지막 북마크였으면 위 북마크로 갑니다. ring이 그 북마크의 `✕`나 `⤢`, `[ + add ]`에 있었어도 같습니다. |
| `a` | 드래그한 선택을 추가합니다(`[ + add ]`와 같습니다). |
| `Tab` | focus ring을 다음 북마크, `⤢`, `✕`, `[ + add ]`로 옮깁니다. ring이 놓인 북마크(`⤢`와 `✕` 포함)가 cursor가 됩니다. |
| `↑` / `↓` | pane을 스크롤합니다. |
| `Esc` | prompt로 돌아갑니다. |

`j`, `k`, `d`, `a`는 대문자(Caps Lock)로도, 한글 두벌식 입력 상태(`ㅓ`, `ㅏ`, `ㅇ`, `ㅁ`)에서도 같은 동작을 합니다. 한글 IME가 두 키를 한 글자로 조합해 보내면(`d` 다음 `k`가 `아`로 옴) 그 글자를 이룬 키를 차례로 처리합니다. 다만 IME는 조합 중인 글자를 다음 키를 누를 때에야 넘기는 경우가 많아, 한글 입력 상태에서는 키가 한 박자 늦게 동작할 수 있습니다. 이는 터미널과 IME에 따라 다르고 mod가 고칠 수 없으니, 바로 반응해야 하면 영문 입력 상태로 씁니다.

## 동작과 제약

- **세션별 저장**: 북마크는 그 세션의 transcript와 함께 저장됩니다. `--resume`이나 fork로 세션에 돌아오면 다시 나타나고, `/clear`를 하면 비며, 다른 세션에는 보이지 않습니다.
- **한 row 안의 선택만**: 여러 메시지에 걸친 선택, prompt나 pane 안의 선택, 화면에서 멀리 벗어나 더는 그려지지 않는 메시지의 선택은 원래 위치를 알 수 없어 추가하지 않고, 그 이유를 알려 줍니다. 선택이 없을 때도 알려 줍니다.
- **메시지 단위 스크롤**: 북마크를 누르면 그 메시지의 시작으로 이동합니다. 텍스트 자체를 하이라이트하지는 않습니다. 이동할 수 없으면 이유를 toast로 알려 줍니다.
- **compaction 뒤의 이동**: compaction(auto-compact 포함) 뒤나 compact된 세션을 resume한 뒤에는 이전 메시지의 row가 transcript에 없어 이동이 안 될 수 있습니다. 그때도 북마크 텍스트는 pane에서 그대로 읽을 수 있습니다.
- **rewind**: rewind하면 북마크도 그 시점의 상태로 돌아가므로, 그 뒤에 추가한 북마크는 함께 사라집니다.
- **중복 없음**: 같은 메시지의 같은 텍스트는 한 번만 추가됩니다.
- **용량**: 한 세션의 북마크는 모두 합쳐 약 100,000자까지 저장됩니다. 넘으면 추가하지 않고 알려 줍니다.
- 북마크 텍스트는 세션의 transcript 파일에 함께 기록됩니다. 비밀 값은 북마크하지 않습니다.

## 개발

```
claude plugin validate .
claude plugin test .
claude --plugin-dir .
```

`tests/`의 test는 `claude plugin test`로 돌아갑니다. 파일 구성은 `.claude-plugin/plugin.json`(manifest), `.claude-plugin/marketplace.json`(이 저장소를 marketplace로 만드는 파일), `hooks/register.tsx`(hooks module), `types/index.d.ts`(`$.state` 값의 type)입니다.
