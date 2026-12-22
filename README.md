# Cargo XXL · Firefox, Google Chrome и Chromium

Расширение для [сервера Cargo XXL](https://github.com/IIeTp/cargo-xxl). На странице «Мои заказы» Pinduoduo выберите период, проверьте цены в юанях, статусы и трек-номера. Передайте выбранное на свой сервер или скачайте JSON. Для входа используется открытая вкладка магазина. Расширение не запрашивает доступ к cookies.

[Политика конфиденциальности расширения](PRIVACY.md) · [Поддержка](https://github.com/IIeTp/cargo-xxl-extensions/issues)

## Установка через GitHub

**[Как установить и настроить расширение](INSTALL.md)** · [Последний выпуск](https://github.com/IIeTp/cargo-xxl-extensions/releases/latest)

| Браузер | Что скачать | Как установить |
| --- | --- | --- |
| Mozilla Firefox 142+ | [CargoXXL-Firefox.zip](https://github.com/IIeTp/cargo-xxl-extensions/releases/latest/download/CargoXXL-Firefox.zip) | [Временно, до перезапуска](INSTALL.md#временная-установка-из-zip) |
| Mozilla Firefox 142+ | `CargoXXL-Firefox.xpi` после одобрения Mozilla | [Постоянно, с обновлениями через Mozilla](INSTALL.md#постоянная-установка-из-xpi) |
| Google Chrome на Windows и macOS, Chromium, Edge | [CargoXXL-Chromium.zip](https://github.com/IIeTp/cargo-xxl-extensions/releases/latest/download/CargoXXL-Chromium.zip) | [Из папки, с ручным обновлением](INSTALL.md#google-chrome) |
| Google Chrome на Linux | [CargoXXL-Chrome-Linux.crx](https://github.com/IIeTp/cargo-xxl-extensions/releases/latest/download/CargoXXL-Chrome-Linux.crx) | [Из CRX, с проверкой обновлений на GitHub](INSTALL.md#установка-из-crx-на-linux) |

После установки [подключите свой сервер и откройте заказы Pinduoduo](INSTALL.md#первое-подключение).

## Разработка

Нужны Python 3, Node 22+, librsvg2-bin. Исходники обоих вариантов находятся в firefox. Выполните команды из .github/workflows/build.yml. Генератор extension/build.py меняет манифест и значки Chromium, упаковывает только файлы из явного списка. Тесты работают на синтетических заказах. Версия тега vX.Y.Z должна совпасть с manifest.json. Публикация в магазины браузеров отдельно от GitHub Releases.

## Публикация через GitHub Actions

При отправке тега `vX.Y.Z` задание Extensions проверяет обе сборки и создаёт GitHub Release. Сборка для магазина остаётся без адреса обновлений. Для тестов упаковки Linux используются временные ключи.

* Для постоянной подписи Linux владелец репозитория один раз задаёт секрет Actions `CHROME_SIGNING_KEY` с закрытым RSA-ключом Chrome в формате PEM и переменную `CHROME_EXTENSION_ID` с соответствующим идентификатором. Ключ храните отдельно от репозитория. Смена ключа требует новой установки у пользователей. При несовпадении идентификатора с ключом выпуск прервётся.
* До включения подписи выпускаются ZIP. После включения можно один раз запустить **Actions → Extensions → Run workflow** на основной ветке для добавления CRX и XML к существующему выпуску v0.7.11. Проверяется SHA-256 исходного опубликованного ZIP. Следующие теги собираются автоматически.
* Задание **Mirror public Firefox release** ежедневно проверяет доступность публичной версии в Mozilla. Оно сверяет идентификатор, версию, SHA-256 из каталога Mozilla, файлы подписи и содержимое XPI с Firefox ZIP последнего выпуска. При совпадении оно добавляет XPI и его контрольную сумму в выпуск. Учётные данные Mozilla не нужны. Отправка на проверку Mozilla остаётся отдельным шагом.
