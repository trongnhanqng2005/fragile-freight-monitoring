package vn.edu.huit.fragilefreight.service;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Service;
import vn.edu.huit.fragilefreight.model.SensorState;

@Service
public class SensorStateService {

    private static final int MAX_TELEMETRY_HISTORY = 120;
    private static final int MAX_ALERT_HISTORY = 50;

    private final Map<String, SensorState> latestStates = new ConcurrentHashMap<>();
    private final Map<String, SensorState> latestAlerts = new ConcurrentHashMap<>();
    private final Map<String, Deque<SensorState>> telemetryHistories = new ConcurrentHashMap<>();
    private final Map<String, Deque<SensorState>> alertHistories = new ConcurrentHashMap<>();

    public void updateTelemetry(SensorState sensorState) {
        if (sensorState == null || sensorState.getDeviceId() == null || sensorState.getDeviceId().isBlank()) {
            throw new IllegalArgumentException("Device ID is required");
        }
        SensorState snapshot = new SensorState(sensorState.getDeviceId(), sensorState.getAx(),
            sensorState.getAy(), sensorState.getAz(), sensorState.getGForce(), sensorState.getStatus());
        snapshot.setUpdatedAt(Instant.now());
        latestStates.put(snapshot.getDeviceId(), snapshot);
        appendBounded(telemetryHistories, snapshot.getDeviceId(), snapshot, MAX_TELEMETRY_HISTORY);
    }

    public void updateAlert(String deviceId, double gForce) {
        if (deviceId == null || deviceId.isBlank()) {
            throw new IllegalArgumentException("Device ID is required");
        }

        if (!Double.isFinite(gForce)) {
            throw new IllegalArgumentException("G-force must be finite");
        }
        SensorState alert = new SensorState();
        alert.setDeviceId(deviceId);
        alert.setStatus("DANGER");
        alert.setGForce(gForce);
        alert.setUpdatedAt(Instant.now());
        latestAlerts.put(deviceId, alert);
        appendBounded(alertHistories, deviceId, alert, MAX_ALERT_HISTORY);
    }

    public Optional<SensorState> getLatestState(String deviceId) {
        return Optional.ofNullable(latestStates.get(deviceId)).map(SensorStateService::copy);
    }

    public Optional<SensorState> getLatestState() {
        return latestStates.values().stream().findFirst().map(SensorStateService::copy);
    }

    public Optional<SensorState> getLatestAlert(String deviceId) {
        return Optional.ofNullable(latestAlerts.get(deviceId)).map(SensorStateService::copy);
    }

    public List<SensorState> getTelemetryHistory(String deviceId) {
        return snapshotDeque(telemetryHistories.get(deviceId));
    }

    public List<SensorState> getAlertHistory(String deviceId) {
        return snapshotDeque(alertHistories.get(deviceId));
    }

    private static void appendBounded(Map<String, Deque<SensorState>> store, String deviceId,
            SensorState entry, int maxSize) {
        Deque<SensorState> deque = store.computeIfAbsent(deviceId, key -> new ArrayDeque<>());
        synchronized (deque) {
            if (deque.size() >= maxSize) {
                deque.removeFirst();
            }
            deque.addLast(copy(entry));
        }
    }

    private static List<SensorState> snapshotDeque(Deque<SensorState> deque) {
        if (deque == null) {
            return List.of();
        }
        synchronized (deque) {
            List<SensorState> result = new ArrayList<>(deque.size());
            for (SensorState item : deque) {
                result.add(copy(item));
            }
            return List.copyOf(result);
        }
    }

    private static SensorState copy(SensorState source) {
        SensorState copy = new SensorState(source.getDeviceId(), source.getAx(), source.getAy(),
            source.getAz(), source.getGForce(), source.getStatus());
        copy.setUpdatedAt(source.getUpdatedAt());
        return copy;
    }

    public void clear() {
        latestStates.clear();
        latestAlerts.clear();
        telemetryHistories.clear();
        alertHistories.clear();
    }
}
