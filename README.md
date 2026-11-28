# Мастерская схем

Локальный 3D-просмотрщик построек Minecraft Java для Windows 10 и 11 (x64). Открой свою схему, осмотри постройку со всех сторон или включи полёт, чтобы пройтись по комнатам. Установленный просмотрщик работает без интернета и без запуска Minecraft.

**[Скачать установщик для Windows](https://github.com/zloivanya16-ctrl/schematic-studio/releases/latest/download/Schematic-Studio-Setup-x64.exe)**

## Как открыть постройку

1. Запусти скачанный установщик. На шаге «Ярлыки» выбери, где будет удобно открывать программу.
2. Перетащи файл `.schem` или `.litematic` в окно «Мастерской схем».
3. В режиме «Обзор» вращай постройку мышью. Для осмотра изнутри нажми «Полёт». Кнопка «Весь вид» снова покажет постройку целиком.

Можно сохранить открытый вид в отдельный HTML-файл и отправить его другу для просмотра в браузере.

## Где читать код

| Файл | Что в нём |
| --- | --- |
| [app.js](app.js) | Загрузка схемы, 3D-сцена и управление камерой |
| [schematics.js](schematics.js) | Чтение форматов Sponge Schematic и Litematica |
| [geometry.js](geometry.js) | Геометрия блоков и наложение текстур |
| [viewer.html](viewer.html) | Интерфейс просмотрщика |
| [desktop](desktop) | Окно Electron, подготовка приложения и установщик Windows |

## Как собрать установщик

На Windows с Node.js и npm открой терминал в корне скачанного проекта и выполни команды по очереди.

```powershell
npm ci
cd desktop
npm ci
npm run dist
```

Готовый файл появится в `desktop/dist/Schematic-Studio-Setup-x64.exe`. Во время сборки автоматически проверяются текстуры и модели. Готовые ресурсы для сборки находятся в файле `Просмотрщик.html`.

## Авторы текстур

Основной набор — Pixel Perfection Legacy от XSSheep, Nova_Wostra и участников проекта. [Страница набора](https://www.curseforge.com/minecraft/texture-packs/pixel-perfection-legacy) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)

Дополнительные текстуры блоков взяты из Faithful 32x Java. Перечень использованных текстур и лицензии доступны в разделе «О программе». [Faithful](https://faithfulpack.net) · [Условия использования](https://faithfulpack.net/license)
