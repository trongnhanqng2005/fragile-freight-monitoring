# Local Setup and Verification

The repository has separate backend and firmware modules. Run each tool from its module directory.

## Backend and Web Dashboard

The backend uses Java 21, Spring Boot 4.1.1, and the checked-in Maven Wrapper. From `backend/` in PowerShell:

```powershell
.\mvnw.cmd test
.\mvnw.cmd spring-boot:run
```

The backend consumes the shared telemetry/alert topics, keeps bounded in-memory history (`120` telemetry samples, `50` alerts), exposes REST endpoints (`/api/dashboard/overview`, `/api/sensor/latest`, `/api/sensor/{deviceId}`, `/api/sensor/{deviceId}/alert`), and serves the Glassmorphism 2.0 web dashboard at `http://localhost:8080`.

To rebuild frontend styles (Tailwind CSS v4 + `tw-animate-css`) and re-sync self-hosted fonts (`Inter`, `Fira Code`) and Lucide SVG icons from `backend/`:

```powershell
npm install
npm run build:css
```

To run the backend UI without a local MQTT broker (e.g., to preview with the dashboard's Developer Simulation mode):

```powershell
.\mvnw.cmd spring-boot:run "-Dspring-boot.run.arguments=--mqtt.enabled=false"
```

## Local MQTT development

The local Mosquitto broker and host-only CLI publisher-to-subscriber verification are documented in the [Local MQTT Broker guide](../mqtt/local-broker.md). Use the [MQTT Integration Contract](../mqtt/integration-contract.md) for shared topics, payloads, and delivery behavior. Broker hostnames depend on where each client runs; the guide distinguishes host-only clients from Wokwi and physical devices.

## Node-RED middleware and dashboard

From `node-red/`, run `npm install` and `node-red --userDir .`. Open `http://localhost:1880`; if the flow is empty, import the checked-in `flows.json`, then deploy. The local dashboard is at `http://localhost:1880/ui`. It displays live state/G-force, charts G-force history, routes WARNING/DANGER/abnormal telemetry to Telegram when configured, publishes G-force/status to Adafruit IO when configured, and sends alarm commands to the ESP32. Node-RED runtime files and credentials are ignored by Git.

Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in the Node-RED process environment for Telegram. Configure the Adafruit IO MQTT node with the account username and AIO key, then replace `YOUR_AIO_USERNAME` in the flow's two feed topics. Do not commit credentials. The external service branches remain unverified until tested with real credentials.

## Firmware tooling

The ESP32 project uses PlatformIO and Arduino. Local tooling belongs in the repository-root `.venv/` (ignored by Git), including PlatformIO Core and PySerial. If the local environment is not already present, create it from the repository root in PowerShell:

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install platformio pyserial
```

From `firmware/`, build the ESP32 environment explicitly and run the native test suite:

```powershell
..\.venv\Scripts\python.exe -m platformio run -e esp32dev
..\.venv\Scripts\python.exe -m platformio test -e native
```

On Windows, `firmware\scripts\pio.cmd` wraps the same project `.venv` and scopes PlatformIO's core and cache to ignored `.tools/`. From the repository root:

```powershell
.\firmware\scripts\pio.cmd run -e esp32dev
.\firmware\scripts\pio.cmd test -e native
```

`firmware/scripts/use_native_toolchain.py` selects the project-local MSYS2 UCRT64 GCC/G++ on Windows only; other hosts, including Ubuntu CI, use the system GCC. The workflow `.github/workflows/firmware.yml` runs `pio test -e native` and `pio run -e esp32dev` on `ubuntu-latest` for pull requests to `main`. CI does not start Wokwi, a broker, or a subscriber, so it does not verify runtime MQTT delivery.

The headless Wokwi CLI suite asserts local GPIO and Serial behavior, including when MQTT is unavailable. From the repository root:

```powershell
pwsh.exe -NoProfile -File .\firmware\scripts\run-wokwi-suite.ps1
```

That suite is a different layer from broker delivery: it does not require a host subscriber to receive anything.

The Wokwi PlatformIO extension is recommended in `firmware/.vscode/extensions.json`. The local `firmware/wokwi.toml` selects `.pio/build/esp32dev/firmware.bin` and `.pio/build/esp32dev/firmware.elf`; build first, then open the `firmware/` directory in VS Code and start the Wokwi simulation.

The diagram retains explicit ESP32 UART-to-Serial-Monitor wiring. Preserve the TX/RX connections for Serial output in Wokwi.

## Wokwi MQTT delivery check

Firmware-to-broker delivery needs the VS Code Wokwi simulator with an activated Wokwi license and a running local Mosquitto broker; the CLI suite and CI do not cover it. Start the broker as described in the [Local MQTT Broker guide](../mqtt/local-broker.md), then subscribe on the host to both contract topics:

```powershell
& "D:\Program Files\Mosquitto\mosquitto_sub.exe" `
  -h localhost `
  -p 1883 `
  -t "fragile-freight/esp32-01/telemetry" `
  -t "fragile-freight/esp32-01/alert" `
  -v
```

Build `esp32dev`, open `firmware/` in VS Code, start the Wokwi simulation, and drive the states from the impact table below. Serial output shows the broker accepting the MQTT connection; the subscriber must print telemetry for SAFE and DANGER and an alert message for each armed DANGER event. Treat delivery as verified only when the subscriber actually receives those messages, not from an accepted connection alone.

The broker must accept the Wokwi client at `host.wokwi.internal:1883` as described in the host table of the broker guide; any listener configuration needed for that stays local and untracked.

## MQTT command/downlink check

With the ESP32 connected to the broker in Wokwi, publish a command from the host:

```powershell
mosquitto_pub -h localhost -p 1883 -t "fragile-freight/esp32-01/command" -m "ALARM_OFF"
```

Drive the sensor into DANGER. The red LED and MQTT alert should still occur while the local buzzer stays off. Publish `ALARM_ON`, return to SAFE, wait for the re-arm cooldown, and drive DANGER again; the buzzer should sound for its configured short tone. The Node-RED dashboard buttons publish the same commands. Save Serial Monitor and MQTT subscriber evidence for the report; this new downlink path has not yet been runtime-verified.

## Manual Wokwi impact checks

Use the MPU6050 acceleration controls (values in g) and observe Serial output, LEDs, and buzzer:

| Case | Set `(accelX, accelY, accelZ)` | Expected |
|---|---|---|
| SAFE | `(0, 0, 1)` | ~1.00g, SAFE, green LED, buzzer off |
| WARNING | `(1.0, 0.6, 1.0)` | ~1.54g, ~0.54g deviation, WARNING, yellow LED, buzzer off |
| DANGER | `(1.7, 0, 1.0)` | ~1.97g, ~0.97g deviation, DANGER, red LED, one short buzzer tone |
| Return to SAFE | `(0, 0, 1)` | SAFE, green LED; buzzer re-arms after SAFE and cooldown |

The values are deterministic simulation checks, not calibrated physical safety limits. Record observed Wokwi results accurately; do not claim audible output unless it was actually heard. These checks assert device outputs only. Node-RED, Adafruit IO, Telegram, Spring Boot, and downlink runtime behavior each need their own end-to-end evidence.
