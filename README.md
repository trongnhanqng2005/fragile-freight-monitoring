# FragileGuard — Hệ thống giám sát chấn động & va đập hàng dễ vỡ

**FragileGuard** là hệ thống IoT giám sát gia tốc và phát hiện va đập cho kiện hàng dễ vỡ theo thời gian thực (`esp32-01`). Thiết bị phần cứng sử dụng **ESP32 + MPU6050** để đo gia tốc 3 trục, phân loại trạng thái va đập tại chỗ bằng LED/còi và truyền dữ liệu qua **MQTT** tới **Spring Boot Backend & Dashboard Web** (giao diện **Glassmorphism 2.0**) cùng tầng trung gian **Node-RED** (hỗ trợ Adafruit IO & Telegram).

---

## Tính năng chính

- **Đo & phân loại chấn động thời gian thực (ESP32 + MPU6050):**
  - Lấy mẫu gia tốc 3 trục (`ax`, `ay`, `az`), tính tổng lực $G = \sqrt{ax^2 + ay^2 + az^2}$ và độ lệch trọng lực tĩnh $\Delta = |gForce - 1.00|$.
  - Phân ngưỡng demo trực quan:
    - `SAFE`: $\Delta < 0.40\text{ g}$ (Đèn xanh)
    - `WARNING`: $0.40\text{ g} \le \Delta < 0.90\text{ g}$ (Đèn vàng)
    - `DANGER`: $\Delta \ge 0.90\text{ g}$ (Đèn đỏ + còi báo động ngắn, cơ chế re-arm sau cooldown `1000 ms` khi trở về `SAFE`)
  - Hỗ trợ điều khiển bật/tắt còi cục bộ qua lệnh MQTT (`ALARM_ON` / `ALARM_OFF`).
- **Web Dashboard Glassmorphism 2.0 (Spring Boot Static UI):**
  - Thiết kế **Spatial Frosted Glass (Glassmorphism 2.0)** với nền Deep Midnight Sapphire, các khối cầu phát sáng nền, hiệu ứng kính mờ phản quang và hỗ trợ chuyển đổi **Dark / Light mode**.
  - Bố cục **Bento Grid** responsive: thanh điều hướng bên trái trên Desktop và **Floating Glass Pill Dock** trên Mobile/Tablet.
  - **Tổng quan (`#overview`):** Khối trạng thái Hero theo ngữ nghĩa màu (`SAFE` / `WARNING` / `DANGER`), 4 thẻ KPI thời gian thực, **biểu đồ chấn động Canvas** (zoom 15/30/60/120 mẫu, bật/tắt đường Lực G / Độ lệch / 3 Trục, inspect từng điểm bằng chuột hoặc bàn phím `←`/`→`) và danh sách **Diễn biến gần đây**.
  - **Sự cố va đập (`#incidents`):** Bảng nhật ký có tìm kiếm, lọc theo mức độ và sắp xếp theo thời gian / mức độ / lực G / độ lệch.
  - **Thiết bị & Lô hàng (`#shipments`):** Thanh phân bố gia tốc 3 trục X/Y/Z và trạng thái đèn LED/còi đồng bộ với phần cứng.
  - **Cài đặt & Developer (`#settings`):** Tạm dừng/tiếp tục polling, đổi chu kỳ cập nhật (`1s` / `2s` / `5s`), **chế độ giả lập (Dev Simulation)** tạo mẫu `SAFE` / `WARNING` / `DANGER` hoặc Auto Stream, kiểm tra kết nối MQTT & trạng thái REST endpoints.
- **Tích hợp Node-RED (tùy chọn):**
  - Theo dõi telemetry/alert qua MQTT, hiển thị dashboard phụ, gửi cảnh báo Telegram cho sự kiện `WARNING` / `DANGER` / dữ liệu bất thường, đẩy feed `fragile-gforce` và `fragile-status` lên Adafruit IO (có bộ giới hạn tốc độ ≤ 24 điểm/phút).

---

## Kiến trúc hệ thống & Công nghệ

```text
MPU6050 ──(I2C)──▶ ESP32 (esp32-01) ──(MQTT QoS 0)──▶ Mosquitto Broker
                      │                                  ├──▶ Spring Boot API & Glassmorphism Dashboard (:8080)
                      │                                  └──▶ Node-RED (:1880) ──▶ Telegram / Adafruit IO
                      ◀──(MQTT command: ALARM_ON / ALARM_OFF)───┘
```

| Thành phần | Công nghệ & Thư viện |
|---|---|
| **Firmware** | ESP32 (`esp32dev`), Arduino framework, PlatformIO, `MPU6050_light`, `espMqttClient` |
| **Backend API** | Java 21, Spring Boot `4.1.1` (`spring-boot-starter-webmvc`), Eclipse Paho MQTT (`1.2.5`), lưu trạng thái & lịch sử in-memory (`120` mẫu telemetry, `50` cảnh báo) |
| **Frontend Dashboard** | HTML5, Vanilla JS (`store.js`, `charts.js`, `components.js`, `app.js`), **Tailwind CSS v4**, **`tw-animate-css`**, **Lucide Icons (SVG)**, font tự host **Inter** & **Fira Code** |
| **Middleware** | Node-RED `5.x`, `node-red-dashboard` |

---

## Cấu trúc thư mục dự án

```text
.
├── .github/workflows/       # CI pipelines (backend verify & firmware native tests/build)
├── backend/                 # Spring Boot API, MQTT consumer & giao diện Web Dashboard
│   ├── scripts/             # Script đồng bộ font tự host & Lucide bundle vào static/
│   ├── src/main/frontend/   # Nguồn CSS Tailwind v4 (tailwind.input.css)
│   ├── src/main/java/       # Controller, Model, Service, MQTT subscriber
│   ├── src/main/resources/static/  # Dashboard HTML/JS/CSS/Fonts/Icons đã build sẵn
│   └── src/test/java/       # Unit & MockMvc tests (11 test cases)
├── docs/                    # Tài liệu kiến trúc, yêu cầu, phần cứng, MQTT & hướng dẫn cài đặt
├── firmware/                # Mã nguồn ESP32 PlatformIO, thư viện logic & mô phỏng Wokwi
└── node-red/                # Flow Node-RED (flows.json) & unit tests giới hạn tốc độ Adafruit IO
```

---

## Hướng dẫn cài đặt & khởi chạy

### 1. Backend & Giao diện Web (`backend/`)

Yêu cầu: **Java 21**, **Node.js** (chỉ cần khi build lại CSS/asset; file build tĩnh đã có sẵn trong `src/main/resources/static/`).

```powershell
cd backend

# (Tùy chọn khi sửa HTML/CSS) Cài dependency và build lại Tailwind CSS + font/icon tự host
npm install
npm run build:css

# Chạy bộ test backend (11/11 tests)
.\mvnw.cmd test

# Khởi chạy Spring Boot API & Dashboard (mặc định kết nối MQTT tcp://localhost:1883)
.\mvnw.cmd spring-boot:run
```

- Truy cập Dashboard tại: **`http://localhost:8080`**
- Nếu chạy xem giao diện/chế độ giả lập mà chưa bật Mosquitto broker, có thể tắt MQTT subscriber bằng tham số:
  ```powershell
  .\mvnw.cmd spring-boot:run "-Dspring-boot.run.arguments=--mqtt.enabled=false"
  ```
- Cấu hình MQTT hỗ trợ ghi đè qua thuộc tính Spring (`mqtt.broker-url`, `mqtt.client-id`, `mqtt.enabled`).
- **REST Endpoints:**
  - `GET /api/dashboard/overview?deviceId=esp32-01` — Trạng thái MQTT, mẫu mới nhất, cảnh báo mới nhất, lịch sử telemetry/alert và ngưỡng phân loại.
  - `GET /api/sensor/latest` — Mẫu telemetry mới nhất.
  - `GET /api/sensor/{deviceId}` — Mẫu telemetry mới nhất theo mã thiết bị.
  - `GET /api/sensor/{deviceId}/alert` — Cảnh báo `DANGER` gần nhất của thiết bị.

### 2. Firmware ESP32 (`firmware/`)

Từ thư mục gốc dự án (trên Windows sử dụng wrapper `pio.cmd` đã cấu hình sẵn `.venv` & toolchain):

```powershell
# Chạy 45 unit tests native cho ImpactLogic, MqttPayload, NetworkPolicy, TelemetryTiming
.\firmware\scripts\pio.cmd test -e native

# Build firmware cho ESP32
.\firmware\scripts\pio.cmd run -e esp32dev
```

### 3. Node-RED Middleware (`node-red/`)

```powershell
# Chạy test kiểm tra rate-limit Adafruit IO từ thư mục gốc
node --test node-red/test/aio-rate-limit.test.js
```

Xem hướng dẫn thiết lập Mosquitto broker, Wokwi, Telegram Bot (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`) và Adafruit IO chi tiết tại [node-red/README.md](node-red/README.md).

---

## Tài liệu chi tiết

Xem toàn bộ danh mục tài liệu kỹ thuật tại [docs/README.md](docs/README.md):
- [Tổng quan kiến trúc hệ thống](docs/architecture/system-overview.md)
- [Hợp đồng tích hợp MQTT](docs/mqtt/integration-contract.md)
- [Hướng dẫn thiết lập và kiểm chứng cục bộ](docs/development/local-setup.md)
- [Thiết kế Firmware ESP32](docs/firmware/firmware-design.md)
- [Báo cáo kỹ thuật](docs/report-technical.md)
