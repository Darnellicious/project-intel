#requires -Version 5.1
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$ProjectRoot,
  [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
function Get-ProviderHash([string]$File) {
  $stream = [IO.File]::OpenRead($File)
  $algorithm = [Security.Cryptography.SHA256]::Create()
  try {
    return [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-', '').ToLowerInvariant()
  } finally {
    $stream.Dispose()
    $algorithm.Dispose()
  }
}
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
  throw 'This setup helper supports Windows only. Use your feed Connect to feed instructions on other platforms.'
}
if (-not [IO.Path]::IsPathRooted($ProjectRoot)) { throw 'ProjectRoot must be an absolute source checkout path.' }
$ProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).ProviderPath
$manifest = Get-Content -LiteralPath (Join-Path $ProjectRoot 'package.json') -Raw | ConvertFrom-Json
if ($manifest.name -ne 'project-intel' -or $manifest.private -ne $true) {
  throw 'ProjectRoot must identify a Project Intel source checkout.'
}
$configFile = Join-Path $ProjectRoot '.npmrc'
if ((Get-Item -LiteralPath $configFile).Attributes -band [IO.FileAttributes]::ReparsePoint) {
  throw 'The source .npmrc must not be a symbolic link.'
}
$registry = $null
foreach ($line in [IO.File]::ReadAllLines($configFile)) {
  if ($line -match '^\s*registry\s*=\s*(.*?)\s*$') {
    $value = $Matches[1].Trim()
    if ($value.StartsWith('"') -and $value.EndsWith('"')) {
      $registry = $value | ConvertFrom-Json
    } elseif ($value.StartsWith("'") -and $value.EndsWith("'")) {
      $registry = $value.Substring(1, $value.Length - 2)
    } else {
      $registry = [regex]::Replace($value, '(?<!\\)[;#].*$', '').Trim()
    }
  }
}
if ($registry -cnotmatch '^https://pkgs\.dev\.azure\.com/[^/?#@\s\\]+/(?:[^/?#@\s\\]+/)?_packaging/[^/?#@\s\\]+(?:@[^/?#@\s\\]+)?/npm/registry/?$') {
  throw 'Save a credential-free HTTPS pkgs.dev.azure.com npm registry URL in the source .npmrc first.'
}
foreach ($part in $registry.Split('/')) {
  $decoded = [Uri]::UnescapeDataString($part)
  if ($decoded -eq '.' -or $decoded -eq '..') { throw 'Invalid Azure Artifacts registry URL.' }
}

$pluginRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$providerRoot = Join-Path $pluginRoot 'providers\azure-artifacts'
if (-not (Test-Path -LiteralPath (Join-Path $providerRoot 'manifest.json')) -and
    (Test-Path -LiteralPath (Join-Path $pluginRoot 'package.json'))) {
  $providerRoot = Join-Path $pluginRoot '.output\project-intel\providers\azure-artifacts'
}
$providerManifest = Join-Path $providerRoot 'manifest.json'
$installed = Test-Path -LiteralPath $providerManifest -PathType Leaf
if ($installed) {
  $metadata = Get-Content -LiteralPath $providerManifest -Raw | ConvertFrom-Json
  if ($metadata.schemaVersion -ne 1 -or $metadata.platform -notin @('win32-x64', 'linux-x64', 'linux-arm64') -or
      $metadata.npmVersion -ne '1.2.1' -or $metadata.nativeVersion -ne '2.0.5' -or -not $metadata.files) {
    throw 'The bundled npm credential provider manifest is invalid.'
  }
  foreach ($entry in $metadata.files.PSObject.Properties) {
    if ($entry.Name -match '(^/|\\|(^|/)\.\.?(/|$)|:)' -or $entry.Value -cnotmatch '^[0-9a-f]{64}$') {
      throw 'The bundled npm credential provider inventory is invalid.'
    }
    $file = Join-Path $providerRoot $entry.Name
    if (-not (Test-Path -LiteralPath $file -PathType Leaf) -or
        ((Get-Item -LiteralPath $file).Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-ProviderHash $file) -ne $entry.Value) {
      throw 'The bundled npm credential provider is incomplete or modified. Reinstall a verified plugin package.'
    }
  }
  $executable = if ($metadata.platform -eq 'win32-x64') { 'CredentialProvider.Microsoft.exe' } else { 'CredentialProvider.Microsoft' }
  foreach ($file in @('npm/bin/index.js', 'runtime/index.js', "runtime/bin/$executable")) {
    if (-not $metadata.files.PSObject.Properties[$file]) { throw 'The bundled npm credential provider inventory is incomplete.' }
  }
}
$node = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$platform = (& $node -p "process.platform + '-' + process.arch" | Out-String).Trim()
if ($LASTEXITCODE -ne 0) { throw 'Cannot determine the Node.js runtime platform.' }
if ($CheckOnly) {
  [pscustomobject]@{
    provider = '@microsoft/artifacts-npm-credprovider'
    version = '1.2.1'
    installed = $installed
    supported = $platform -eq 'win32-x64' -and (-not $installed -or $metadata.platform -eq $platform)
    authenticated = 'not-checked'
  } | ConvertTo-Json -Compress
  exit 0
}
if ($platform -ne 'win32-x64') { throw 'The bundled credential provider requires Windows x64 Node.js.' }
if (-not $installed) { throw 'The bundled npm credential provider is missing. Build or reinstall a complete plugin package; no provider will be downloaded automatically.' }
if ($metadata.platform -ne $platform) { throw 'Install the Windows x64 plugin bundle; this bundle contains a different provider platform.' }

$npm = (Get-Command npm.cmd -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
Push-Location -LiteralPath $ProjectRoot
try {
  $userConfig = (& $npm config get userconfig | Out-String).Trim()
  $npmExitCode = $LASTEXITCODE
} finally {
  Pop-Location
}
if ($npmExitCode -ne 0 -or -not [IO.Path]::IsPathRooted($userConfig) -or $userConfig -match '[\r\n]') {
  throw 'Cannot resolve the user-level npm configuration path.'
}
$userConfig = [IO.Path]::GetFullPath($userConfig)
function Assert-NoReparseAncestor([string]$Path) {
  $current = [IO.Path]::GetFullPath($Path)
  while ($current) {
    try {
      $item = Get-Item -LiteralPath $current -Force -ErrorAction Stop
      if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
        throw 'The npm user configuration and protected roots must not use symbolic links or junction ancestors.'
      }
    } catch [System.Management.Automation.ItemNotFoundException] {
      # A missing destination is allowed, but its existing ancestors must be checked.
    }
    $current = [IO.Path]::GetDirectoryName($current)
  }
}
foreach ($directory in @($userConfig, $ProjectRoot, $pluginRoot, $providerRoot)) {
  Assert-NoReparseAncestor $directory
}
foreach ($directory in @($ProjectRoot, $pluginRoot, $providerRoot)) {
  $prefix = $directory.TrimEnd([char[]]'\/') + [IO.Path]::DirectorySeparatorChar
  if ($userConfig.Equals($directory, [StringComparison]::OrdinalIgnoreCase) -or
      $userConfig.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'The npm user configuration must be outside the source checkout, plugin, and provider installation.'
  }
}
if ((Test-Path -LiteralPath $userConfig) -and
    ((Get-Item -LiteralPath $userConfig).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
  throw 'The npm user configuration must not be a symbolic link.'
}
$previousOverride = $env:ARTIFACTS_NPM_CREDENTIAL_PROVIDER_PACKAGE_OVERRIDE
$previousUserConfig = $env:NPM_CONFIG_USERCONFIG
$temporary = [IO.Path]::GetTempFileName()
try {
  [IO.File]::WriteAllText($temporary, "registry=$registry`n", (New-Object Text.UTF8Encoding($false)))
  $env:ARTIFACTS_NPM_CREDENTIAL_PROVIDER_PACKAGE_OVERRIDE = Join-Path $providerRoot 'runtime'
  $env:NPM_CONFIG_USERCONFIG = $userConfig
  & $node (Join-Path $providerRoot 'npm\bin\index.js') --config-file $temporary --verbosity error
  if ($LASTEXITCODE -ne 0) { throw 'Azure Artifacts npm authentication failed. Check sign-in, feed access, and tenant policy before retrying.' }
  Write-Output 'Authentication helper completed. Credentials were written only to the npm user configuration. Feed access has not been independently verified.'
} finally {
  $env:ARTIFACTS_NPM_CREDENTIAL_PROVIDER_PACKAGE_OVERRIDE = $previousOverride
  $env:NPM_CONFIG_USERCONFIG = $previousUserConfig
  Remove-Item -LiteralPath $temporary -Force
}
