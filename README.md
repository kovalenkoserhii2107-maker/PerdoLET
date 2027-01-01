# PerdoLET

Android-приложение для Mitsubishi Outlander PHEV 2018: диагностика через адаптер ELM327 Wi-Fi, учёт обслуживания, неисправностей и расходов. Данные хранятся в телефоне и в облаке, к ним можно подключить ассистента по MCP. Для iPhone и компьютера есть веб-версия с теми же экранами; читать машину она не может.

An Android app for the 2018 Mitsubishi Outlander PHEV: diagnostics through an ELM327 Wi-Fi adapter, service, faults and expenses. Works offline, syncs through Cloudflare and gives an assistant access over MCP. The web version has the same screens for iPhone and computers, but a browser cannot reach the adapter.

| Folder | What is inside |
| --- | --- |
| `core/` | Kotlin without Android: adapter protocol, car profile, checks, assessment, maintenance plan, car simulator |
| `shared/` | Screens, texts, sync and storage logic used by both apps, in Russian, Ukrainian and English |
| `app/` | The Android app: adapter, recording service, database, updates |
| `web/` | The web app (Compose for the browser): a separate Gradle build that compiles `core/` and `shared/` again |
| `server/` | Cloudflare Worker: sync, photos, updates, OAuth and MCP |
| `tools/` | Release and test scripts |

## Build and test

```bash
export ANDROID_HOME=/path/to/android-sdk
./gradlew :core:test :app:testDebugUnitTest   # SHOTS=<folder> also saves a picture of every screen
(cd server && npm ci && npx tsc --noEmit && npm test)
tools/test-with-server.sh                     # the app against a local copy of the server
tools/build-web.sh                            # the web version, into build/web
tools/test-web.sh                             # presses its buttons in Chromium (needs Playwright)
```

## Release

1. Raise `versionName` and `versionCode` (major × 10000 + minor × 100 + patch) in `app/build.gradle.kts`.
2. Write what changed in `release-notes.json`.
3. Run `tools/release.sh` with the signing key. Phones and the web version offer it at the next start.

To publish only the web version, run `tools/build-web.sh` and `tools/publish-web.sh --remote`. The server alone: `npm run deploy` in `server/`.

The signing key is not in this repository. A version signed with another key cannot be installed over the old one.

## Assistants

Settings, Assistants makes one secret link per garage, `/a/<token>`. Opened as a page (pasted into a chat with Claude, ChatGPT or Gemini) it explains how to read the data and shows it, without the VIN. Added to an assistant's settings, the same address is an MCP server without sign-in: it reads everything and can add records, but not change or delete them. Anyone who has the link can do this; the app can switch it off. `/mcp` is the same server with OAuth. What assistants are told is in `server/src/guide.ts`; keep its limits equal to `core/.../Assessment.kt`.

## What the app does to the car

Checks only send read requests (services 01, 03, 07, 0A, 09, 19, 21, 22). Some control units answer only after a diagnostic session is opened (10), and the full check finds units with a harmless "are you there" request (3E). The one exception is clearing fault codes, which happens only after the button is pressed and confirmed, and only while the car is standing still.

## Sources

- Requests and formulas for the Outlander PHEV: [OBDb](https://github.com/OBDb/Mitsubishi-Outlander-PHEV), CC BY-SA 4.0, changed. `core/src/main/resources/outlander-phev.json` is shared under the same licence.
- [nisitmatrixsoft/esp32-obd2-phev](https://github.com/nisitmatrixsoft/esp32-obd2-phev): battery management unit replies.
- [fabiovila/OBDIICodes](https://github.com/fabiovila/OBDIICodes), MIT: descriptions of standard fault codes.
- [Inter](https://rsms.me/inter/), SIL Open Font License.

Not affiliated with Mitsubishi Motors.
