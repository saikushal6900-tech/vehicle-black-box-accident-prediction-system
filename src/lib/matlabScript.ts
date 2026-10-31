// Generates a full MATLAB incident-analysis script for an exported black-box CSV.
// The script mirrors src/lib/incident.ts: it computes metrics, ranks contributing
// factors by weight, prints a verdict and writes incident_report.txt next to the CSV.

export function matlabIncidentScript(csvName: string): string {
  return `%% Vehicle Black Box - ECU log incident reconstruction
% 1. Keep this file in the same folder as ${csvName}
% 2. Run it in MATLAB (R2019b+). It produces:
%      - telemetry / GPS plots
%      - incident_report.txt (full root-cause report)

csvFile = "${csvName}";
T = readtable(csvFile);
fprintf("Loaded %d samples from %s\\n", height(T), csvFile);

%% ---------------------------------------------------------- channel access
getch = @(name, fallback) getChannel(T, name, fallback);
t        = getch("time_s",          (0:height(T)-1)'*0.2);
speed    = getch("speed_kmh",       zeros(height(T),1));
rpm      = getch("rpm",             zeros(height(T),1));
throttle = getch("throttle_pct",    zeros(height(T),1));
brake    = getch("brake_pct",       zeros(height(T),1));
ax       = getch("accel_x_g",       zeros(height(T),1));
ay       = getch("accel_y_g",       zeros(height(T),1));
yaw      = getch("yaw_rate_dps",    zeros(height(T),1));
coolant  = getch("engine_temp_c",   getch("coolant_c", getch("coolant", zeros(height(T),1))));
oil      = getch("oil_bar",         getch("oil_pressure", zeros(height(T),1)));
fuel     = getch("fuel_pct",        getch("fuel", zeros(height(T),1)));
battery  = getch("battery_v",       getch("battery", zeros(height(T),1)));

tyre = [getch("tyre_fl", getch("tyre_fl_psi", nan(height(T),1))) ...
        getch("tyre_fr", getch("tyre_fr_psi", nan(height(T),1))) ...
        getch("tyre_rl", getch("tyre_rl_psi", nan(height(T),1))) ...
        getch("tyre_rr", getch("tyre_rr_psi", nan(height(T),1)))];

gForce = hypot(ax, ay);

%% -------------------------------------------------------------- plots
if usejava('desktop') || usejava('jvm')
    try
        figure("Name","Black Box Telemetry");
        subplot(3,1,1); plot(t, speed, "LineWidth",1.2); ylabel("Speed (km/h)"); grid on; title("Vehicle Speed");
        subplot(3,1,2); plot(t, rpm, "LineWidth",1.2); ylabel("Engine RPM"); grid on;
        subplot(3,1,3); plot(t, ax, t, ay, "LineWidth",1.2); ylabel("Accel (g)"); xlabel("Time (s)");
        legend("Longitudinal","Lateral"); grid on;

        if all(ismember({'lat','lon'}, T.Properties.VariableNames))
            figure("Name","GPS Track");
            geoplot(T.lat, T.lon, "-", "LineWidth",1.5); geobasemap streets;
        end
    catch
        % Headless environment fallback
    end
end

%% -------------------------------------------------- peak / pre-event window (SAE J1698)
[peakG, idx] = max(gForce);
tPeak   = t(idx);
win     = max(1, idx-25):idx;            % ~5 s before the event at 5 Hz
postWin = idx:min(height(T), idx+15);
preIdx  = win(1);

preSpeed  = speed(preIdx);
maxSpeed  = max(speed(win));
maxDecel  = min(ax(win));
maxLat    = max(abs(ay(win)));
maxYaw    = max(abs(yaw(win)));
maxTemp   = max(coolant(win));
minTyre   = min(tyre(win,:), [], "all", "omitnan");
tyreSpread = max(max(tyre(win,:),[],2) - min(tyre(win,:),[],2));
brakeUse  = mean(brake(win));
throtUse  = mean(throttle(win));
speedDrop = maxSpeed - min(speed(postWin));
deltaV    = max(0, speedDrop);
impactEnergyKj = round(0.5 * 1500 * ((preSpeed/3.6)^2 - (min(speed(postWin))/3.6)^2) / 1000);

%% --------------------------------------------------------- factor ranking
labels = strings(0,1); details = strings(0,1); weights = [];

if minTyre < 20 || tyreSpread > 8
    labels(end+1)="Asymmetrical Tire Pressure Collapse"; details(end+1)=sprintf("Pneumatic collapse detected: min %.1f psi, delta %.1f psi.",minTyre, tyreSpread); weights(end+1)=0.95;
end
if maxYaw > 30 || (maxLat > 0.65 && maxYaw > 20)
    labels(end+1)="Rear Axle Lateral Adhesion Loss (Oversteer Spin)"; details(end+1)=sprintf("Yaw rate peaked at %.1f deg/s with %.2f g lateral load.",maxYaw, maxLat); weights(end+1)=0.92;
end
if peakG > 1.6 && brakeUse < 10 && deltaV > 25
    labels(end+1)="Zero Braking Prior to Impact"; details(end+1)="Speed collapsed with near-zero brake input - driver inattention or sudden obstacle."; weights(end+1)=0.94;
end
if maxSpeed > 105
    labels(end+1)="Excess Approach Velocity"; details(end+1)=sprintf("Pre-incident velocity reached %.0f km/h.",maxSpeed); weights(end+1)=0.86;
end
if maxDecel < -0.65
    labels(end+1)="Maximum Emergency Deceleration"; details(end+1)=sprintf("Longitudinal deceleration reached %.2f g.",maxDecel); weights(end+1)=0.75;
end
if maxLat > 0.55
    labels(end+1)="Tire Friction Circle Saturation"; details(end+1)=sprintf("Lateral acceleration peaked at %.2f g.",maxLat); weights(end+1)=0.78;
end
if maxTemp > 108
    labels(end+1)="Coolant Over-Temperature"; details(end+1)=sprintf("Coolant peaked at %.0f degC.",maxTemp); weights(end+1)=0.55;
end

[weights, order] = sort(weights, "descend");
labels = labels(order); details = details(order);

%% ------------------------------------------------------------- verdict
crash    = peakG > 1.6 || deltaV > 25;
nearMiss = ~crash && (peakG > 0.65 || maxYaw > 22 || maxLat > 0.60);
if crash
    if peakG > 3.0 || deltaV > 45, severity = "SEVERE COLLISION"; else, severity = "MODERATE COLLISION"; end
    if ~isempty(labels) && contains(labels(1), "Oversteer")
        headline = "Loss-of-Control Spin & Barrier Collision";
    elseif ~isempty(labels) && contains(labels(1), "Zero Braking")
        headline = "Inattention / Zero-Braking Frontal Impact";
    elseif ~isempty(labels) && contains(labels(1), "Tire Pressure")
        headline = "Tire Blowout & Directional Deviation Crash";
    else
        headline = "High-Velocity Forward Collision";
    end
elseif nearMiss
    severity = "NEAR-MISS / ELEVATED DYNAMICS";
    headline = "Dynamic Collision Evasion Maneuver";
else
    severity = "NOMINAL"; headline = "Normal Driving Envelope (No Incident)";
end

if ~isempty(labels)
    cause = sprintf("%s: %s", labels(1), details(1));
    confidence = min(98, max(75, round(65 + weights(1)*25 + min(10, numel(weights)*2.5))));
else
    cause = "Normal driving operation with all dynamics within nominal friction margins.";
    confidence = 98;
end

if crash
    action = "MANDATORY: Freeze EDR non-volatile flash snapshot. Route telemetry to forensic engineering and insurance review. Perform ultrasonic chassis inspection.";
elseif nearMiss
    action = "RECOMMENDED: Review driver ADAS coaching logs; inspect wheel alignment, suspension bushings, and TPMS calibrations.";
else
    action = "RECOMMENDED: Routine service check; log archived for fleet safety compliance.";
end

%% -------------------------------------------------- incident_report.txt
fid = fopen("incident_report.txt","w");
w = @(varargin) fprintf(fid, varargin{:});
w("==========================================================\\n");
w(" VEHICLE BLACK BOX - INCIDENT ROOT CAUSE REPORT\\n");
w("==========================================================\\n");
w("Source file      : %s\\n", csvFile);
w("Generated        : %s\\n", datestr(now, "yyyy-mm-dd HH:MM:SS"));
w("Samples          : %d  (%.1f s recording)\\n", height(T), t(end)-t(1));
w("\\nVERDICT          : %s\\n", headline);
w("Severity         : %s\\n", severity);
w("Event time       : T+%.1f s\\n", tPeak);
w("Confidence       : %d %%\\n", confidence);
w("Probable cause   : %s\\n", cause);
w("\\n---------------------- KEY METRICS -----------------------\\n");
w("Peak g-force                 : %.2f g\\n", peakG);
w("Speed at peak                : %.0f km/h\\n", speed(idx));
w("Max deceleration             : %.2f g\\n", maxDecel);
w("Max lateral g                : %.2f g\\n", maxLat);
w("Max yaw rate                 : %.0f deg/s\\n", maxYaw);
w("Delta speed (5 s pre-event)  : %.0f km/h\\n", speedDrop);
w("Mean brake / throttle pre    : %.0f%% / %.0f%%\\n", brakeUse, throtUse);
w("Max coolant temperature      : %.0f degC\\n", maxTemp);
w("Min tyre pressure            : %.1f psi\\n", minTyre);
w("\\n------------------ CONTRIBUTING FACTORS ------------------\\n");
if isempty(labels)
    w("None - all channels inside nominal limits.\\n");
else
    for k = 1:numel(labels)
        w("%d. %-26s  weight %3.0f%%\\n", k, labels(k), weights(k)*100);
        w("   %s\\n", details(k));
    end
end
w("\\n------------------ RECOMMENDED ACTION --------------------\\n");
w("%s\\n", action);
w("==========================================================\\n");
fclose(fid);

type("incident_report.txt");
fprintf("\\nSaved incident_report.txt to %s\\n", pwd);

%% ------------------------------------------- Simulink timeseries export
speedTS = timeseries(speed, t, "Name", "Speed");
accelTS = timeseries([ax ay], t, "Name", "Accel");
assignin("base","speedTS",speedTS);
assignin("base","accelTS",accelTS);

%% ------------------------------------------------------------ helpers
function v = getChannel(T, name, fallback)
    if ismember(name, string(T.Properties.VariableNames))
        v = T.(char(name));
        if iscell(v), v = string(v); end
        if isstring(v) || ischar(v), v = str2double(string(v)); end
        if isnumeric(v) || islogical(v), v = double(v); else, v = fallback; end
        v = v(:);
    else
        v = fallback;
    end
end
`;
}
