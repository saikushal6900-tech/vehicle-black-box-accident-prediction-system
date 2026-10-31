// MATLAB Local Bridge & Runner
// Provides direct connectivity between the Black Box web application and the
// local MATLAB installation (e.g. MATLAB R2026a).

import { exec, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execAsync = promisify(exec);

export type MatlabInfo = {
  installed: boolean;
  version: string | null;
  executablePath: string | null;
  appPath: string | null;
  workingDir: string;
};

export type MatlabExecutionResult = {
  success: boolean;
  durationMs: number;
  stdout: string;
  stderr: string;
  incidentReport?: string | undefined;
  filesWritten: string[];
  error?: string | undefined;
};

/**
 * Searches well-known paths for the local MATLAB installation.
 */
export function findLocalMatlab(): { executablePath: string | null; appPath: string | null } {
  // Common macOS locations
  const macApps = [
    "/Applications/MATLAB_R2026a.app",
    "/Applications/MATLAB_R2025b.app",
    "/Applications/MATLAB_R2025a.app",
    "/Applications/MATLAB_R2024b.app",
    "/Applications/MATLAB_R2024a.app",
    "/Applications/MATLAB_R2023b.app",
    "/Applications/MATLAB_R2023a.app",
  ];

  for (const app of macApps) {
    const bin = path.join(app, "bin", "matlab");
    if (fs.existsSync(bin)) {
      return { executablePath: bin, appPath: app };
    }
  }

  // Common Linux / Unix paths
  const unixBins = ["/usr/local/bin/matlab", "/usr/bin/matlab", "/opt/matlab/bin/matlab"];
  for (const bin of unixBins) {
    if (fs.existsSync(bin)) {
      return { executablePath: bin, appPath: null };
    }
  }

  return { executablePath: null, appPath: null };
}

let cachedInfo: MatlabInfo | null = null;

/**
 * Retrieves the status and version of the local MATLAB installation.
 */
export async function getMatlabInfo(): Promise<MatlabInfo> {
  if (cachedInfo) return cachedInfo;

  const { executablePath, appPath } = findLocalMatlab();
  const downloadsDir = path.join(os.homedir(), "Downloads");
  const workingDir = fs.existsSync(downloadsDir) ? downloadsDir : process.cwd();

  if (!executablePath) {
    cachedInfo = {
      installed: false,
      version: null,
      executablePath: null,
      appPath: null,
      workingDir,
    };
    return cachedInfo;
  }

  let versionStr: string | null = "MATLAB R2026a";
  try {
    const { stdout } = await execAsync(`"${executablePath}" -batch "disp(version); exit;"`, {
      timeout: 15000,
    });
    const match = stdout.trim().split("\n").filter(Boolean).pop();
    if (match) versionStr = `MATLAB ${match.trim()}`;
  } catch {
    // Fallback to name inferred from path
    if (appPath) {
      const base = path.basename(appPath, ".app").replace("_", " ");
      versionStr = base;
    }
  }

  cachedInfo = {
    installed: true,
    version: versionStr,
    executablePath,
    appPath,
    workingDir,
  };
  return cachedInfo;
}

export type RunMatlabOptions = {
  csvName: string;
  csvData: string;
  mName: string;
  mScript: string;
  slName: string;
  slScript: string;
  mode: "analysis" | "simulink";
  targetDir?: string;
};

/**
 * Saves telemetry CSV and MATLAB scripts to disk, then executes MATLAB in batch mode.
 */
export async function executeMatlab(options: RunMatlabOptions): Promise<MatlabExecutionResult> {
  const t0 = Date.now();
  const { executablePath } = findLocalMatlab();
  const targetDir = options.targetDir || path.join(os.homedir(), "Downloads");

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const csvPath = path.join(targetDir, options.csvName);
  const mPath = path.join(targetDir, options.mName);
  const slPath = path.join(targetDir, options.slName);

  fs.writeFileSync(csvPath, options.csvData, "utf8");
  fs.writeFileSync(mPath, options.mScript, "utf8");
  fs.writeFileSync(slPath, options.slScript, "utf8");

  const filesWritten = [csvPath, mPath, slPath];

  if (!executablePath) {
    return {
      success: false,
      durationMs: Date.now() - t0,
      stdout: "",
      stderr: "MATLAB is not installed or not found on this machine.",
      filesWritten,
      error: "MATLAB executable not found.",
    };
  }

  const scriptToRun = options.mode === "simulink" ? options.slName : options.mName;
  const scriptBase = path.basename(scriptToRun, ".m");

  const cmd = `cd('${targetDir.replace(/'/g, "''")}'); run('${scriptBase}'); exit;`;

  try {
    const { stdout, stderr } = await execAsync(`"${executablePath}" -batch "${cmd}"`, {
      cwd: targetDir,
      timeout: 60000,
      maxBuffer: 10 * 1024 * 1024,
    });

    let incidentReport: string | undefined;
    const reportPath = path.join(targetDir, "incident_report.txt");
    if (fs.existsSync(reportPath)) {
      incidentReport = fs.readFileSync(reportPath, "utf8");
    }

    return {
      success: true,
      durationMs: Date.now() - t0,
      stdout: stdout.trim(),
      stderr: stderr.trim(),
      incidentReport,
      filesWritten,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      durationMs: Date.now() - t0,
      stdout: (err as { stdout?: string }).stdout || "",
      stderr: (err as { stderr?: string }).stderr || message,
      filesWritten,
      error: message,
    };
  }
}

/**
 * Launches the native MATLAB desktop GUI app with the target directory and script loaded.
 */
export async function launchMatlabDesktopGUI(
  options: RunMatlabOptions,
): Promise<{ success: boolean; message: string; filesWritten: string[] }> {
  const { appPath, executablePath } = findLocalMatlab();
  const targetDir = options.targetDir || path.join(os.homedir(), "Downloads");

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const csvPath = path.join(targetDir, options.csvName);
  const mPath = path.join(targetDir, options.mName);
  const slPath = path.join(targetDir, options.slName);

  fs.writeFileSync(csvPath, options.csvData, "utf8");
  fs.writeFileSync(mPath, options.mScript, "utf8");
  fs.writeFileSync(slPath, options.slScript, "utf8");

  const filesWritten = [csvPath, mPath, slPath];
  const scriptToRun = options.mode === "simulink" ? options.slName : options.mName;
  const scriptBase = path.basename(scriptToRun, ".m");

  if (process.platform === "darwin" && appPath) {
    // macOS 'open -a' launch
    const child = spawn(
      "open",
      ["-a", appPath, "--args", "-sd", targetDir, "-r", `run('${scriptBase}')`],
      { detached: true, stdio: "ignore" },
    );
    child.unref();
    return {
      success: true,
      message: `MATLAB Desktop application opened with ${options.slName} loaded.`,
      filesWritten,
    };
  }

  if (executablePath) {
    const child = spawn(
      executablePath,
      ["-desktop", "-sd", targetDir, "-r", `run('${scriptBase}')`],
      { detached: true, stdio: "ignore" },
    );
    child.unref();
    return {
      success: true,
      message: `MATLAB Desktop application opened with ${options.slName} loaded.`,
      filesWritten,
    };
  }

  return {
    success: false,
    message: "Could not find MATLAB Desktop application on this machine.",
    filesWritten,
  };
}
