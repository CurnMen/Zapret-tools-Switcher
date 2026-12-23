# Свитчер раскладки — аддон для Zapret Tools

Аддон «Свитчер раскладки» для Zapret Tools: автоправка слов, набранных не в той раскладке.

Репозиторий открытый. Пакет ставится в хаб Zapret Tools через менеджер аддонов
(кнопка «Установить аддон») или командой `zapret-tools.exe addon-install <zip>`.

## Сборка пакета

```bash
cargo test --workspace --lib
python scripts/package-addons.py
```

Готовый zip появится в `dist/addons/switcher-addon-<версия>.zip`.
При установке платного аддона без активной лицензии хаб ставит его выключенным.
