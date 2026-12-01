# Node-RED middleware and dashboard

Import `flows.json` into Node-RED. The flow subscribes to the ESP32 telemetry and alert topics, validates incoming JSON, displays current values and a G-force chart, reports WARNING and DANGER events to Telegram, sends G-force and status to Adafruit IO, and publishes dashboard alarm controls to the ESP32 command topic.

## Install

Install Node-RED 5 and the classic dashboard nodes into a local runtime, then start Node-RED with a local Mosquitto broker available at `localhost:1883`:

```powershell
$runtime = Join-Path $env:LOCALAPPDATA 'FragileFreightMonitoring\node-red'
npm.cmd install --prefix $runtime --no-audit --no-fund --save-exact node-red@5.0.10 node-red-dashboard@3.6.5
$env:TELEGRAM_BOT_TOKEN = "your-bot-token"
$env:TELEGRAM_CHAT_ID = "your-chat-id"
Copy-Item .\flows.json "$runtime\flows-fragile.json" -Force
node "$runtime\node_modules\node-red\red.js" --userDir "$runtime" "$runtime\flows-fragile.json"
```

Open `http://127.0.0.1:1880`, deploy, and open `http://127.0.0.1:1880/ui`. The dashboard needs `node-red-dashboard` installed in the Node-RED user directory; installing it only inside this repository does not make it visible to the runtime.

## Optional external services

The local dashboard and MQTT downlink work without external accounts. To use Telegram, set these environment variables before starting Node-RED:

```powershell
$env:TELEGRAM_BOT_TOKEN = "your-bot-token"
$env:TELEGRAM_CHAT_ID = "your-chat-id"
node-red
```

The flow sends a Telegram message for WARNING, DANGER, and malformed or implausible telemetry events. The bot token is read at runtime and is not stored in the flow. The flow logs a warning and skips the HTTP request if the variables are missing.

For Adafruit IO, create the `fragile-gforce` and `fragile-status` feeds, then edit the `Adafruit IO MQTT` broker configuration in Node-RED. It uses TLS on port 8883. Set the broker username to your Adafruit IO username and password to your AIO key. In the `Adafruit IO feed values` function node, replace `YOUR_AIO_USERNAME` in both topic strings with that username. The flow publishes G-force to `fragile-gforce` and status to `fragile-status`. While this Node-RED instance runs continuously, G-force is limited to one publish every 4.5 seconds (at most 14 points per rolling minute) and changed status to one publish every 6.5 seconds (at most 10 points). Together, this flow therefore publishes at most 24 points per rolling 60-second window, leaving six points of headroom under the [documented 30-points-per-minute free-tier limit](https://io.adafruit.com/api/docs/mqtt.html#mqtt-api-rate-limiting). A changed status remains eligible until sent. Limits use in-memory Node-RED context and reset after a Node-RED restart; other publishers on the same Adafruit IO account also consume its quota.

Run the focused flow-function tests from the repository root with `node --test node-red/test/aio-rate-limit.test.js`.

## Rules and commands

- `WARNING` telemetry sends a Telegram warning.
- A DANGER alert topic message sends a Telegram urgent alert.
- Telemetry whose reported state disagrees with the configured deviation thresholds is flagged as abnormal and sent to Telegram.
- Dashboard buttons publish `ALARM_ON` or `ALARM_OFF` to `fragile-freight/esp32-01/command`. This only enables/disables the local buzzer on future DANGER events; LEDs and remote alerts continue to work.

The broker and service credentials are intentionally not included. Never commit real bot tokens or Adafruit IO keys.
