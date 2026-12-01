package vn.edu.huit.fragilefreight.controller;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.edu.huit.fragilefreight.model.SensorState;
import vn.edu.huit.fragilefreight.mqtt.MqttSubscriberConfig;
import vn.edu.huit.fragilefreight.service.SensorStateService;

@RestController
@RequestMapping("/api/dashboard")
public class DashboardController {

    private static final String DEFAULT_DEVICE_ID = "esp32-01";
    private static final double WARNING_DEVIATION_G = 0.4;
    private static final double DANGER_DEVIATION_G = 0.9;
    private static final long ALERT_COOLDOWN_MS = 1000L;

    private final SensorStateService sensorStateService;
    private final Optional<MqttSubscriberConfig> mqttSubscriberConfig;

    public DashboardController(SensorStateService sensorStateService,
            ObjectProvider<MqttSubscriberConfig> mqttSubscriberConfigProvider) {
        this.sensorStateService = sensorStateService;
        this.mqttSubscriberConfig = Optional.ofNullable(mqttSubscriberConfigProvider.getIfAvailable());
    }

    @GetMapping("/overview")
    public DashboardOverviewResponse getOverview(
            @RequestParam(name = "deviceId", defaultValue = DEFAULT_DEVICE_ID) String deviceId) {
        String resolvedDeviceId = (deviceId == null || deviceId.isBlank()) ? DEFAULT_DEVICE_ID : deviceId.trim();
        SensorState latestTelemetry = sensorStateService.getLatestState(resolvedDeviceId).orElse(null);
        SensorState latestAlert = sensorStateService.getLatestAlert(resolvedDeviceId).orElse(null);
        List<SensorState> telemetryHistory = sensorStateService.getTelemetryHistory(resolvedDeviceId);
        List<SensorState> alertHistory = sensorStateService.getAlertHistory(resolvedDeviceId);

        MqttStatus mqttStatus = mqttSubscriberConfig
            .map(config -> new MqttStatus(true, config.isConnected(), config.isSubscribed(),
                config.getBrokerUrl(), config.getClientId()))
            .orElseGet(() -> new MqttStatus(false, false, false, "disabled", "none"));

        return new DashboardOverviewResponse(
            resolvedDeviceId,
            mqttStatus,
            latestTelemetry,
            latestAlert,
            telemetryHistory,
            alertHistory,
            new ThresholdPolicy(WARNING_DEVIATION_G, DANGER_DEVIATION_G, ALERT_COOLDOWN_MS),
            Instant.now()
        );
    }

    public record MqttStatus(boolean enabled, boolean connected, boolean subscribed,
                             String brokerUrl, String clientId) { }

    public record ThresholdPolicy(double warningDeviationG, double dangerDeviationG, long cooldownMs) { }

    public record DashboardOverviewResponse(
        String deviceId,
        MqttStatus mqtt,
        SensorState latestTelemetry,
        SensorState latestAlert,
        List<SensorState> history,
        List<SensorState> alertHistory,
        ThresholdPolicy thresholds,
        Instant serverTime
    ) { }
}
