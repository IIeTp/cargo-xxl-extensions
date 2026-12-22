# Cargo XXL · Firefox и Chromium

Расширение для [сервера Cargo XXL](https://github.com/IIeTp/cargo-xxl). На странице «Мои заказы» Pinduoduo выберите период, проверьте цены в юанях, статусы и трек-номера. Передайте выбранное на свой сервер или скачайте JSON. Для входа используется открытая вкладка магазина. Расширение не запрашивает доступ к cookies.

[Политика конфиденциальности расширения](PRIVACY.md) · [Поддержка](https://github.com/IIeTp/cargo-xxl-extensions/issues)

## Установка из [релиза](https://github.com/IIeTp/cargo-xxl-extensions/releases/latest)

* Chromium — распакуйте CargoXXL-Chromium.zip, включите режим разработчика в chrome://extensions и нажмите «Загрузить распакованное расширение».
* Firefox 142+ — распакуйте CargoXXL-Firefox.zip, откройте about:debugging#/runtime/this-firefox и временно загрузите manifest.json. Для постоянной установки в обычном Firefox нужна подписанная Mozilla сборка. ZIP из GitHub предназначен для тестирования.

В меню расширения укажите адрес сервера (локально http://127.0.0.1:8777 или собственный HTTPS), проверьте подключение и войдите в Cargo XXL. Подтвердите импорт в приложении.

## Разработка

Нужны Python 3, Node 22+, librsvg2-bin. Исходники обоих вариантов находятся в firefox. Выполните команды из .github/workflows/build.yml. Генератор extension/build.py меняет манифест и значки Chromium, упаковывает только файлы из явного списка. Тесты работают на синтетических заказах. Версия тега vX.Y.Z должна совпасть с manifest.json. Публикация в магазины браузеров отдельно от GitHub Releases.
