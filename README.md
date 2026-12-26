# Свитчер раскладки — аддон для Zapret Tools

Аддон «Свитчер раскладки» для Zapret Tools: автоправка слов, набранных не в той раскладке.

Репозиторий открытый. Пакет ставится в хаб Zapret Tools через менеджер аддонов
(кнопка «Установить аддон») или командой `zapret-tools.exe addon-install <zip>`.

## Скачать

Готовый пакет лежит в разделе [Releases](../../releases/latest) (`switcher-addon-1.0.1.zip`). Скачайте zip и в хабе Zapret Tools нажмите
«Установить аддон».

## Сборка пакета

```bash
cargo test --workspace --lib
python scripts/package-addons.py
```

Готовый zip появится в `dist/addons/switcher-addon-<версия>.zip`.
Выпуск релиза: поставьте тег версии и запушьте его (`git tag v1.0.1 && git push origin v1.0.1`).
Workflow `.github/workflows/release.yml` прогонит тесты, соберёт zip и опубликует релиз.
