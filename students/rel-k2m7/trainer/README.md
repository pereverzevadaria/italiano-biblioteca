# Italiano Trainer · Essere o esserci?

Автономный модуль личного кабинета Руслана и Елены. Приложение работает без регистрации и внешних API, а прогресс хранит в `localStorage` только текущего браузера.

## Структура

- `index.html` — экраны и доступная HTML-разметка.
- `styles.css` — адаптивный интерфейс без внешних ресурсов.
- `exercises.mjs` — проверенный банк упражнений и подписи конструкций.
- `checker.mjs` — нормализация и детерминированная проверка ответов.
- `app.mjs` — сессии, интерфейс, повторение и локальный прогресс.

Новые учебные модули можно подключать тем же контрактом данных. Неподготовленные темы в интерфейсе не отображаются.

## Как добавить задание

Добавьте объект в массив `EXERCISES` в `exercises.mjs`. Обязательные поля:

```js
{
  id: 'ee-translate-16',
  type: 'translate',
  topic: 'essere-esserci',
  target: 'esserci-singular',
  instruction: 'Переведи на итальянский целым предложением.',
  prompt: 'В доме есть лифт.',
  answers: ["In casa c'è un ascensore.", "C'è un ascensore in casa."],
  hint: 'Ты сообщаешь о наличии одного объекта.',
  explanation: "C’è вводит лифт как новую информацию.",
  difficulty: 1,
}
```

Допустимые `type`: `choice`, `build`, `translate`, `correct`, `question`, `dialogue`, `contrast`.

Допустимые целевые конструкции в первом модуле:

- `esserci-singular`, `esserci-plural`;
- `essere-singular`, `essere-plural`;
- `negative-esserci-singular`, `negative-esserci-plural`;
- `contrast-singular`, `contrast-plural`.

Для `choice` добавьте `options`. Для `build` — `tokens`. Для `contrast` используйте два элемента в `prompts` и два массива допустимых ответов в `answers`.

## Правила проверки

- Регистр, повторные пробелы, типографский апостроф и необязательная точка в конце не учитываются.
- `è` и `e` различаются; отдельная обратная связь объясняет ударение.
- Любой допустимый порядок слов нужно явно добавить в `answers`.
- Частично совпавшая строка не засчитывается.
- После второго несовпадения ученица видит образец и может пометить свой вариант как правильный или требующий проверки. Такой ответ не записывается как ошибка целевой конструкции.

## Повторение

Надёжно определённая ошибка возвращает новое предложение той же конструкции через 1–3 задания. В сессию добавляется не больше двух таких повторов, поэтому она содержит максимум 12 заданий. Между занятиями интервалы составляют 1, 3 и 7 дней; после новой ошибки интервал сокращается. Даты обновляются при завершённой тренировке, а не при открытии страницы.

## 12 примеров для методической проверки

| ID | Формат | Условие | Ключ |
|---|---|---|---|
| `ee-choice-01` | выбор | In questa via ___ una farmacia? | C’è |
| `ee-build-02` | сборка | На балконе есть два стула. | Sul balcone ci sono due sedie. |
| `ee-translate-01` | перевод | На моей улице есть две аптеки. | Nella mia via ci sono due farmacie. |
| `ee-translate-02` | перевод | Чашки на верхней полке. | Le tazze sono sul ripiano in alto. |
| `ee-translate-11` | перевод | На столе есть письмо для тебя. | Sul tavolo c’è una lettera per te. |
| `ee-translate-12` | перевод | Письмо для тебя на столе. | La lettera per te è sul tavolo. |
| `ee-correct-01` | исправление | Nel parco non sono bambini. | Nel parco non ci sono bambini. |
| `ee-correct-06` | исправление | Al tavolo sono anche i nostri amici. | Al tavolo ci sono anche i nostri amici. |
| `ee-question-01` | вопрос | Ищем Farmacia Centrale; ответ: È in piazza Dante. | Dov’è la Farmacia Centrale? |
| `ee-dialogue-01` | диалог | После «Sì» о банкомате; ответ: È davanti alla stazione. | Dov’è? |
| `ee-contrast-01` | две ситуации | Наличие молока / местонахождение купленного молока | C’è latte in frigo? / Dov’è il latte? |
| `ee-contrast-04` | две ситуации | Сообщить о друзьях / ответить, где они | Sulla terrazza ci sono i nostri amici. / I nostri amici sono sulla terrazza. |

## Проверка перед публикацией

Из корня репозитория запустите тест банка и логики проверки:

```sh
node tests/trainer-tests.mjs
```

Затем откройте `/rel-k2m7/trainer/` через локальный HTTP-сервер и пройдите мобильный и десктопный сценарии. Не открывайте `index.html` напрямую как `file://`, потому что браузеру нужны ES-модули по HTTP.
