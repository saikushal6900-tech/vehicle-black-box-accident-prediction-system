// Generates a MATLAB script that programmatically builds AND runs a Simulink
// model. The model replays the exported black-box CSV through From Workspace
// sources, evaluates crash logic in Simulink, and annotates itself with the
// verdict read back from incident_report.txt.

export function simulinkModelScript(csvName: string, analysisName: string): string {
  return `%% Vehicle Black Box - Simulink incident model builder
% Requires: ${csvName} and ${analysisName} in the current folder.
% Run this file. It will:
%   1. run the incident analysis (produces incident_report.txt)
%   2. build the Simulink model 'blackbox_incident'
%   3. simulate it and display the full analysis

%% 1 - analysis pass (writes incident_report.txt into pwd)
run("${analysisName}");

T = readtable("${csvName}");
getch = @(name, fallback) getChannel(T, name, fallback);
tv = getch("time_s", (0:height(T)-1)'*0.2);
z = zeros(height(T),1);
speed = getch("speed_kmh", z);
ax    = getch("accel_x_g", z);
ay    = getch("accel_y_g", z);
brake = getch("brake_pct", z);
thr   = getch("throttle_pct", z);
yaw   = getch("yaw_rate_dps", z);
cool  = getch("engine_temp_c", getch("coolant_c", getch("coolant", z)));

assignin("base","speedIn", timeseries(speed, tv, "Name","speed"));
assignin("base","axIn",    timeseries(ax,    tv, "Name","ax"));
assignin("base","ayIn",    timeseries(ay,    tv, "Name","ay"));
assignin("base","brakeIn", timeseries(brake, tv, "Name","brake"));
assignin("base","thrIn",   timeseries(thr,   tv, "Name","throttle"));
assignin("base","yawIn",   timeseries(yaw,   tv, "Name","yawRate"));
assignin("base","coolIn",  timeseries(cool,  tv, "Name","coolant"));

%% 2 - build the model
mdl = "blackbox_incident";
if bdIsLoaded(mdl), close_system(mdl, 0); end
new_system(mdl);
if usejava('desktop')
    try open_system(mdl); catch, end
end

add_block("simulink/Sources/From Workspace", mdl+"/Speed",    "VariableName","speedIn", "Position",[30 30 130 60]);
add_block("simulink/Sources/From Workspace", mdl+"/AccelX",   "VariableName","axIn",    "Position",[30 100 130 130]);
add_block("simulink/Sources/From Workspace", mdl+"/AccelY",   "VariableName","ayIn",    "Position",[30 170 130 200]);
add_block("simulink/Sources/From Workspace", mdl+"/Brake",    "VariableName","brakeIn", "Position",[30 320 130 350]);
add_block("simulink/Sources/From Workspace", mdl+"/Throttle", "VariableName","thrIn",   "Position",[30 380 130 410]);
add_block("simulink/Sources/From Workspace", mdl+"/YawRate",  "VariableName","yawIn",   "Position",[30 440 130 470]);
add_block("simulink/Sources/From Workspace", mdl+"/Coolant",  "VariableName","coolIn",  "Position",[30 500 130 530]);

% resultant g = sqrt(ax^2 + ay^2)
add_block("simulink/Math Operations/Math Function", mdl+"/HypotX", "Function","square", "Position",[190 100 230 130]);
add_block("simulink/Math Operations/Math Function", mdl+"/HypotY", "Function","square", "Position",[190 170 230 200]);
add_block("simulink/Math Operations/Sum", mdl+"/SumSq", "Inputs","++", "Position",[280 130 300 170]);
add_block("simulink/Math Operations/Sqrt", mdl+"/gForce", "Position",[340 135 380 165]);

% crash detector: |g| > 1.6
add_block("simulink/Sources/Constant", mdl+"/CrashThreshold", "Value","1.6", "Position",[340 220 380 250]);
add_block("simulink/Logic and Bit Operations/Relational Operator", mdl+"/CrashFlag", "Operator",">", "Position",[430 165 470 205]);

% peak hold on g-force
add_block("simulink/Math Operations/MinMax Running Resettable", mdl+"/PeakG", "Function","max", "Position",[430 100 480 140]);
add_block("simulink/Sources/Constant", mdl+"/NoReset", "Value","0", "Position",[340 60 380 90]);

% panic brake : brake > 80 % AND throttle < 5 %
add_block("simulink/Sources/Constant", mdl+"/BrakeThresh", "Value","80", "Position",[190 320 230 350]);
add_block("simulink/Logic and Bit Operations/Relational Operator", mdl+"/BrakeHard", "Operator",">", "Position",[280 330 320 370]);
add_block("simulink/Sources/Constant", mdl+"/ThrThresh", "Value","5", "Position",[190 380 230 410]);
add_block("simulink/Logic and Bit Operations/Relational Operator", mdl+"/ThrOff", "Operator","<", "Position",[280 390 320 430]);
add_block("simulink/Logic and Bit Operations/Logical Operator", mdl+"/PanicBrake", "Operator","AND", "Inputs","2", "Position",[360 355 400 395]);

% yaw instability : |yaw rate| > 25 deg/s
add_block("simulink/Math Operations/Abs", mdl+"/YawAbs", "Position",[190 440 230 470]);
add_block("simulink/Sources/Constant", mdl+"/YawThresh", "Value","25", "Position",[190 490 230 520]);
add_block("simulink/Logic and Bit Operations/Relational Operator", mdl+"/YawFlag", "Operator",">", "Position",[280 450 320 490]);

% overheat : coolant > 110 C
add_block("simulink/Sources/Constant", mdl+"/CoolThresh", "Value","110", "Position",[190 560 230 590]);
add_block("simulink/Logic and Bit Operations/Relational Operator", mdl+"/OverheatFlag", "Operator",">", "Position",[280 520 320 560]);

% combined incident flag
add_block("simulink/Logic and Bit Operations/Logical Operator", mdl+"/IncidentFlag", "Operator","OR", "Inputs","4", "Position",[470 380 510 460]);
add_block("simulink/Signal Routing/Mux", mdl+"/FlagMux", "Inputs","4", "Position",[430 490 435 600]);
add_block("simulink/Sinks/To Workspace", mdl+"/flagOut", "VariableName","flagOut", "SaveFormat","Structure With Time", "Position",[560 500 620 530]);
add_block("simulink/Sinks/To Workspace", mdl+"/incidentOut", "VariableName","incidentOut", "SaveFormat","Structure With Time", "Position",[560 550 620 580]);

add_block("simulink/Sinks/Scope", mdl+"/Telemetry", "NumInputPorts","8", "Position",[560 40 600 280]);

add_block("simulink/Sinks/To Workspace", mdl+"/gOut",     "VariableName","gForceOut", "SaveFormat","Structure With Time", "Position",[560 300 620 330]);
add_block("simulink/Sinks/To Workspace", mdl+"/crashOut", "VariableName","crashOut",  "SaveFormat","Structure With Time", "Position",[560 350 620 380]);
add_block("simulink/Sinks/To Workspace", mdl+"/peakOut",  "VariableName","peakOut",   "SaveFormat","Structure With Time", "Position",[560 400 620 430]);
add_block("simulink/Sinks/To Workspace", mdl+"/chanOut",  "VariableName","chanOut",   "SaveFormat","Structure With Time", "Position",[560 450 620 480]);
add_block("simulink/Signal Routing/Mux", mdl+"/ChanMux", "Inputs","4", "Position",[430 320 435 470]);

add_line(mdl, "AccelX/1", "HypotX/1");
add_line(mdl, "AccelY/1", "HypotY/1");
add_line(mdl, "HypotX/1", "SumSq/1");
add_line(mdl, "HypotY/1", "SumSq/2");
add_line(mdl, "SumSq/1",  "gForce/1");
add_line(mdl, "gForce/1", "CrashFlag/1");
add_line(mdl, "CrashThreshold/1", "CrashFlag/2");
add_line(mdl, "gForce/1", "PeakG/1");
add_line(mdl, "NoReset/1", "PeakG/2");
add_line(mdl, "Speed/1",  "Telemetry/1");
add_line(mdl, "gForce/1", "Telemetry/2", "autorouting","on");
add_line(mdl, "CrashFlag/1", "Telemetry/3", "autorouting","on");
add_line(mdl, "gForce/1", "gOut/1", "autorouting","on");
add_line(mdl, "CrashFlag/1", "crashOut/1", "autorouting","on");
add_line(mdl, "PeakG/1", "peakOut/1", "autorouting","on");
add_line(mdl, "Brake/1",    "Telemetry/4", "autorouting","on");
add_line(mdl, "Throttle/1", "Telemetry/5", "autorouting","on");
add_line(mdl, "YawRate/1",  "Telemetry/6", "autorouting","on");
add_line(mdl, "Coolant/1",  "Telemetry/7", "autorouting","on");
add_line(mdl, "Brake/1",    "ChanMux/1", "autorouting","on");
add_line(mdl, "Throttle/1", "ChanMux/2", "autorouting","on");
add_line(mdl, "YawRate/1",  "ChanMux/3", "autorouting","on");
add_line(mdl, "Coolant/1",  "ChanMux/4", "autorouting","on");
add_line(mdl, "ChanMux/1",  "chanOut/1", "autorouting","on");

add_line(mdl, "Brake/1",      "BrakeHard/1",    "autorouting","on");
add_line(mdl, "BrakeThresh/1","BrakeHard/2",    "autorouting","on");
add_line(mdl, "Throttle/1",   "ThrOff/1",       "autorouting","on");
add_line(mdl, "ThrThresh/1",  "ThrOff/2",       "autorouting","on");
add_line(mdl, "BrakeHard/1",  "PanicBrake/1",   "autorouting","on");
add_line(mdl, "ThrOff/1",     "PanicBrake/2",   "autorouting","on");
add_line(mdl, "YawRate/1",    "YawAbs/1",       "autorouting","on");
add_line(mdl, "YawAbs/1",     "YawFlag/1",      "autorouting","on");
add_line(mdl, "YawThresh/1",  "YawFlag/2",      "autorouting","on");
add_line(mdl, "Coolant/1",    "OverheatFlag/1", "autorouting","on");
add_line(mdl, "CoolThresh/1", "OverheatFlag/2", "autorouting","on");
add_line(mdl, "CrashFlag/1",    "IncidentFlag/1", "autorouting","on");
add_line(mdl, "PanicBrake/1",   "IncidentFlag/2", "autorouting","on");
add_line(mdl, "YawFlag/1",      "IncidentFlag/3", "autorouting","on");
add_line(mdl, "OverheatFlag/1", "IncidentFlag/4", "autorouting","on");
add_line(mdl, "IncidentFlag/1", "Telemetry/8",    "autorouting","on");
add_line(mdl, "IncidentFlag/1", "incidentOut/1",  "autorouting","on");
add_line(mdl, "CrashFlag/1",    "FlagMux/1", "autorouting","on");
add_line(mdl, "PanicBrake/1",   "FlagMux/2", "autorouting","on");
add_line(mdl, "YawFlag/1",      "FlagMux/3", "autorouting","on");
add_line(mdl, "OverheatFlag/1", "FlagMux/4", "autorouting","on");
add_line(mdl, "FlagMux/1",      "flagOut/1", "autorouting","on");

set_param(mdl, "StopTime", num2str(tv(end)), "SolverType","Fixed-step", "FixedStep", num2str(median(diff(tv))));

%% 3 - simulate
out = sim(mdl);

gForceOutVal = getSignalData(out, "gForceOut");
crashOutVal  = getSignalData(out, "crashOut");
chanOutVal   = getSignalData(out, "chanOut");
flagOutVal   = getSignalData(out, "flagOut");
incOutVal    = getSignalData(out, "incidentOut");

peakG = 0;
if ~isempty(gForceOutVal.values)
    peakG = max(gForceOutVal.values);
end

crashSamples = 0;
tCrash = NaN;
if ~isempty(crashOutVal.values)
    crashSamples = sum(crashOutVal.values > 0);
    if crashSamples > 0 && ~isempty(crashOutVal.time)
        tCrash = crashOutVal.time(find(crashOutVal.values > 0, 1));
    end
end

%% 4 - read the incident report back in and display
reportTxt = "";
if isfile("incident_report.txt")
    reportTxt = string(fileread("incident_report.txt"));
end

fprintf("\\n===== SIMULINK RUN SUMMARY =====\\n");
fprintf("Model            : %s\\n", mdl);
fprintf("Simulated span   : %.1f s (%d samples)\\n", tv(end)-tv(1), numel(tv));
fprintf("Peak g (Simulink): %.2f g\\n", peakG);
ch = chanOutVal.values;
if ~isempty(ch)
    fprintf("Max brake        : %.1f %%\\n", max(ch(:,1)));
    fprintf("Max throttle     : %.1f %%\\n", max(ch(:,2)));
    fprintf("Peak |yaw rate|  : %.1f deg/s\\n", max(abs(ch(:,3))));
    fprintf("Max coolant      : %.1f C\\n", max(ch(:,4)));
end
if isnan(tCrash)
    fprintf("Crash threshold  : never exceeded\\n");
else
    fprintf("Crash threshold  : first exceeded at T+%.1f s\\n", tCrash);
end
fl = flagOutVal.values > 0;
ft = flagOutVal.time;
names = ["Crash (>1.6 g)", "Panic brake (brake>80%% & throttle<5%%)", "Yaw instability (>25 deg/s)", "Overheat (>110 C)"];
fprintf("--- multi-signal detectors ---\\n");
for k = 1:min(4, size(fl,2))
    if any(fl(:,k))
        fprintf("%-42s TRIGGERED at T+%.1f s (%d samples)\\n", names(k), ft(find(fl(:,k),1)), sum(fl(:,k)));
    else
        fprintf("%-42s clear\\n", names(k));
    end
end
inc = incOutVal.values > 0;
if any(inc)
    fprintf("Combined incident: ACTIVE from T+%.1f s\\n", incOutVal.time(find(inc,1)));
else
    fprintf("Combined incident: none\\n");
end
fprintf("================================\\n\\n");
disp(reportTxt);

try
    save_system(mdl);
    if usejava('desktop')
        open_system(mdl);
    end
catch
end
fprintf("Simulink model build and simulation completed successfully.\\n");

%% ------------------------------------------------------------ helpers
function s = getSignalData(simOut, name)
    val = [];
    if isobject(simOut)
        try val = simOut.get(name); catch, end
        if isempty(val)
            try val = simOut.(name); catch, end
        end
    end
    if isempty(val)
        try val = evalin("base", name); catch, end
    end
    s.values = [];
    s.time = [];
    if isempty(val), return; end
    if isstruct(val) && isfield(val, "signals")
        s.values = val.signals.values;
        s.time = val.time;
    elseif isa(val, "timeseries")
        s.values = val.Data;
        s.time = val.Time;
    elseif isobject(val) && isprop(val, "signals")
        s.values = val.signals.values;
        s.time = val.time;
    elseif isobject(val) && isprop(val, "Data")
        s.values = val.Data;
        s.time = val.Time;
    else
        s.values = val;
    end
end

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
