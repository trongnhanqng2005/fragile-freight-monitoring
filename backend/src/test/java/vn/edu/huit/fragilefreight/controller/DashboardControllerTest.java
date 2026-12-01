package vn.edu.huit.fragilefreight.controller;

import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;
import org.springframework.test.web.servlet.result.MockMvcResultMatchers;
import vn.edu.huit.fragilefreight.model.SensorState;
import vn.edu.huit.fragilefreight.service.SensorStateService;

@WebMvcTest(controllers = DashboardController.class, properties = "mqtt.enabled=false")
class DashboardControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private SensorStateService sensorStateService;

    @Test
    void overviewReturnsEmptyStateAndPolicyWhenNoTelemetryArrived() throws Exception {
        when(sensorStateService.getLatestState("esp32-01")).thenReturn(Optional.empty());
        when(sensorStateService.getLatestAlert("esp32-01")).thenReturn(Optional.empty());
        when(sensorStateService.getTelemetryHistory("esp32-01")).thenReturn(List.of());
        when(sensorStateService.getAlertHistory("esp32-01")).thenReturn(List.of());

        mockMvc.perform(MockMvcRequestBuilders.get("/api/dashboard/overview")
                .accept(MediaType.APPLICATION_JSON))
            .andExpect(MockMvcResultMatchers.status().isOk())
            .andExpect(MockMvcResultMatchers.jsonPath("$.deviceId").value("esp32-01"))
            .andExpect(MockMvcResultMatchers.jsonPath("$.mqtt.enabled").value(false))
            .andExpect(MockMvcResultMatchers.jsonPath("$.thresholds.warningDeviationG").value(0.4))
            .andExpect(MockMvcResultMatchers.jsonPath("$.thresholds.dangerDeviationG").value(0.9));
    }

    @Test
    void overviewReturnsTelemetryAlertAndHistories() throws Exception {
        SensorState telemetry = new SensorState("esp32-01", 0.12, -0.04, 1.48, 1.49, "WARNING");
        SensorState alert = new SensorState("esp32-01", 0, 0, 0, 2.18, "DANGER");

        when(sensorStateService.getLatestState("esp32-01")).thenReturn(Optional.of(telemetry));
        when(sensorStateService.getLatestAlert("esp32-01")).thenReturn(Optional.of(alert));
        when(sensorStateService.getTelemetryHistory("esp32-01")).thenReturn(List.of(telemetry));
        when(sensorStateService.getAlertHistory("esp32-01")).thenReturn(List.of(alert));

        mockMvc.perform(MockMvcRequestBuilders.get("/api/dashboard/overview")
                .accept(MediaType.APPLICATION_JSON))
            .andExpect(MockMvcResultMatchers.status().isOk())
            .andExpect(MockMvcResultMatchers.jsonPath("$.latestTelemetry.status").value("WARNING"))
            .andExpect(MockMvcResultMatchers.jsonPath("$.latestAlert.status").value("DANGER"))
            .andExpect(MockMvcResultMatchers.jsonPath("$.history.length()").value(1))
            .andExpect(MockMvcResultMatchers.jsonPath("$.alertHistory.length()").value(1));
    }
}
