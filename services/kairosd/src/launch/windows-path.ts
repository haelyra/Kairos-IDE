import { spawnSync } from "node:child_process";
import { join } from "node:path";

type Environment = Record<string, string | undefined>;
export type WindowsEnvironment = { machine: Environment; user: Environment };

// Read raw registry values, not the daemon's inherited environment, without loading a shell profile.
const READ_ENVIRONMENT = String.raw`
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
function Read-Environment($root, $path) {
  $values = @{}
  $key = $root.OpenSubKey($path)
  if ($null -ne $key) {
    try {
      foreach ($name in $key.GetValueNames()) {
        $value = $key.GetValue($name, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        if ($value -is [string]) { $values[$name] = $value }
      }
    } finally { $key.Dispose() }
  }
  return $values
}
@{ machine = (Read-Environment ([Microsoft.Win32.Registry]::LocalMachine) 'SYSTEM\CurrentControlSet\Control\Session Manager\Environment'); user = (Read-Environment ([Microsoft.Win32.Registry]::CurrentUser) 'Environment') } | ConvertTo-Json -Compress -Depth 3
`;

let cached: { until: number; value: WindowsEnvironment | null } | undefined;

export function readWindowsEnvironment(): WindowsEnvironment | null {
  if (process.platform !== "win32") return null;
  if (cached !== undefined && Date.now() < cached.until) return cached.value;
  const value = queryWindowsEnvironment();
  // shortcut: registry changes may take one second to appear, use native notifications if immediate updates are needed.
  cached = { value, until: Date.now() + 1_000 };
  return value;
}

function queryWindowsEnvironment(): WindowsEnvironment | null {
  const root = process.env["SystemRoot"];
  if (!root) return null;
  const run = spawnSync(join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", READ_ENVIRONMENT], {
    encoding: "utf8", timeout: 5_000, windowsHide: true,
  });
  if (run.status !== 0) return null;
  try {
    const result = JSON.parse(run.stdout.replace(/^\uFEFF/, "")) as WindowsEnvironment;
    return result.machine && result.user ? result : null;
  } catch {
    return null;
  }
}

/** Machine PATH precedes user PATH; inherited entries also preserve process-specific additions. */
export function windowsPath(env: Environment, current: WindowsEnvironment | null): string {
  const variables = new Map<string, string>();
  const add = (values: Environment) => {
    for (const [key, value] of Object.entries(values)) if (typeof value === "string") variables.set(key.toUpperCase(), value);
  };
  add(env);
  if (current === null) return variables.get("PATH") ?? "";
  add(current.machine);
  const expand = (value: string, seen = new Set<string>()): string => value.replace(/%([^%]+)%/g, (original, name: string) => {
    const key = name.toUpperCase();
    const replacement = variables.get(key);
    if (key === "PATH" || replacement === undefined || seen.has(key)) return original;
    return expand(replacement, new Set([...seen, key]));
  });
  const path = (values: Environment) => Object.entries(values).find(([key]) => key.toUpperCase() === "PATH")?.[1] ?? "";
  const machine = expand(path(current.machine));
  add(current.user);
  return [machine, expand(path(current.user)), path(env)].filter(Boolean).join(";");
}
