# Ответы на вопросы по тикету «My Home, версия 2»

План принят. Начинай с логики и экрана желания.

## 1. Эталон 2 и правило выбора
Верно правило из тикета. В макете ошибка: фонарь пропущен. При желании «яблоня» в плитках должны быть скамейка, фонарь, телескоп. Эталон 2 сверяй без блока плиток.

## 2. Когда звучат реплики о монете
Да, как ты предложила:
- в занятии монета молча летит в счётчик;
- при возвращении на экран желания монета падает в ряд, Мо говорит «One more coin!», «Halfway there!» или «One more to go!»;
- если вещь набрана: появление с искрами и «My puppy!», затем следующая часть дома с `mo_choose_<часть>` или экран выбора;
- несколько монет между визитами проигрываются по очереди.

## 3. Точные тексты 50 реплик
Шаблоны верные. Полный список:

`mo_my_<id>.mp3` — «My walls.», «My door.», «My window.», «My roof.», «My chimney.», «My flowers.», «My mailbox.», «My bench.», «My lamp.», «My fence.», «My doghouse.», «My puppy.», «My apple tree.», «My telescope.», «My bike.», «My car.»

`mo_my_house.mp3` — «My house.»
`mo_my_car_bought.mp3` — «My car!»

При покупке пузырь с восклицательным знаком («My puppy!»), при тапе с точкой («My puppy.»). Слова те же, файл тот же.

`mo_choose_<id>.mp3`:
- «Walls! We need one coin. Let's play!»
- «A door! We need one coin. Let's play!»
- «A window! We need one coin. Let's play!»
- «A roof! We need one coin. Let's play!»
- «A chimney! We need one coin. Let's play!»
- «Flowers! We need two coins. Let's play!»
- «A mailbox! We need two coins. Let's play!»
- «A bench! We need two coins. Let's play!»
- «A lamp! We need two coins. Let's play!»
- «A fence! We need two coins. Let's play!»
- «A doghouse! We need two coins. Let's play!»
- «A puppy! We need three coins. Let's play!»
- «An apple tree! We need three coins. Let's play!»
- «A telescope! We need three coins. Let's play!»
- «A bike! We need five coins. Let's play!»
- «A car! We need ten coins. Let's play!»

`mo_not_yet_<n>_more.mp3`:
- one: «Not yet. One more coin.»
- two … ten: «Not yet. Two more coins.» … «Not yet. Ten more coins.»

Остальные:
- `mo_one_more_coin.mp3` — «One more coin!»
- `mo_halfway.mp3` — «Halfway there!»
- `mo_one_more_to_go.mp3` — «One more to go!»
- `mo_well_done_home.mp3` — «Well done! My home is ready.»
- `mo_hello_lets_play.mp3` — «Hello! Let's play.»
- `mo_a_coin.mp3` — «A coin!», запас, не используется.

Тап по стенам: пока дом строится, «My walls.» и лёгкое покачивание. Когда куплены все пять частей, зона стен говорит «My house.» Зоны двери, окна, крыши и трубы остаются своими.

## 4. Где показывать пузыри
Да, пришли скриншот положения пузырей на экране желания и на карте вместе с карточкой и новым Мо.

## 5. Велосипед и звуки вещей
- `bike.webp` окончательный. Перерисована будет только картинка Мо на велосипеде, она тебе не нужна.
- Звуковых эффектов (звонок, лай, гудок) в этом проходе нет: только голос Мо и картинка. Оставь место под файлы `assets/myhome/audio/sfx_<id>.mp3`: если файл есть, он играет перед репликой Мо. Будут ли эффекты, решит Герхард.

## 6. Карточка для родителя
Да, пришли скриншотами: кнопка «For grown-ups» с замочком, проверка «What is 7 × 8?», необязательное имя после проверки, готовая карточка. Если в приложении уже есть проверка с умножением для взрослой зоны, используй её же.

## 7. Новый Мо в занятиях
Покажи на скриншотах неподвижные позы. Про рот, который открывается под голос, решит Герхард: возможно, появится ещё одна поза «говорит», и речь будет сменой двух картинок. В код не внедряй.
