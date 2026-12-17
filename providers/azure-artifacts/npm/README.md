# Artifacts npm Credential Provider

The `@microsoft/artifacts-npm-credprovider` package provides authentication for publishing or consuming npm packages to or from Azure Artifacts feeds within [Azure DevOps](https://azure.com/devops).

`@microsoft/artifacts-npm-credprovider` is a thin wrapper around [artifacts-credprovider](https://github.com/microsoft/artifacts-credprovider). See that repository for more information about advanced scenarios, such as:

- [Overriding tokens with environment variables](https://github.com/microsoft/artifacts-credprovider)
- [Safely using credentials in Docker](https://github.com/dotnet/dotnet-docker/blob/master/documentation/scenarios/nuget-credentials.md#using-the-azure-artifact-credential-provider)

## Pre-Requisites

- [Node.js](https://nodejs.org/)
- One of the following package managers:
  - **Recommended:** [pnpm](https://pnpm.io/installation)
  - npm
  - yarn (v2.x or higher)
- [dotnet runtime](https://dotnet.microsoft.com/download) when using the portable
  `@microsoft/artifacts-credprovider` package

## Linux and WSL Dependencies

**_Warning:_** Tokens may be stored unencrypted on many Linux distros (including WSL) by default. Interactive authentication and secure token storage rely on additional system libraries. Without them, cache encryption, the MSAL broker, and browser sign-in flows can fail, and tokens may fall back to being stored unencrypted.

### Linux

Install the following dependencies on your Linux platform:

- `libsecret-tools` is required to interface with the Linux keychain.
- `libx11-6` package, where the `libx11` library is used to get the console window handle on Linux.
- `libwebkit2gtk-4.1-37` is required (the current release bundles `Microsoft.Identity.Client.NativeInterop` 0.20.6).

See the platform-specific package lists for details:

- [Ubuntu](https://learn.microsoft.com/entra/msal/dotnet/acquiring-tokens/desktop-mobile/linux-dotnet-sdk?tabs=ubuntudep#tabpanel_1_ubuntudep)
- [Red Hat Enterprise Linux](https://learn.microsoft.com/entra/msal/dotnet/acquiring-tokens/desktop-mobile/linux-dotnet-sdk?tabs=ubuntudep#tabpanel_1_rheldep)

To install on a Debian/Ubuntu-based Linux distribution:

```bash
sudo apt install libx11-6 libc++1 libc++abi1 libsecret-1-0 libwebkit2gtk-4.1-37 -y
```

> [!NOTE]
> For more setup information, see [Using MSAL.NET on Linux](https://learn.microsoft.com/entra/msal/dotnet/acquiring-tokens/desktop-mobile/linux-dotnet-sdk).

### WSL

WSL uses the same libraries as Linux (above), with a few WSL-specific setup steps —
updating WSL, restarting the distribution, and configuring the keyring so tokens can
be stored securely.

Follow the official steps in [Using MSAL.NET with Windows Subsystem for Linux (WSL)](https://learn.microsoft.com/entra/msal/dotnet/acquiring-tokens/desktop-mobile/linux-dotnet-sdk-wsl).

If you do not want to use brokered authentication, disable it before running the
credential provider. On Linux and WSL, this uses browser authentication instead;
see [Using web browsers](https://learn.microsoft.com/entra/msal/dotnet/acquiring-tokens/using-web-browsers).

```bash
export ARTIFACTS_CREDENTIALPROVIDER_MSAL_ALLOW_BROKER=false
```

On Windows PowerShell, use:

```powershell
$env:ARTIFACTS_CREDENTIALPROVIDER_MSAL_ALLOW_BROKER = "false"
```

## Installation

Install from a repository that does not require authentication:

```bash
# pnpm
pnpm add --global @microsoft/artifacts-npm-credprovider

# npm
npm install --global @microsoft/artifacts-npm-credprovider

# yarn (v2+)
yarn global add @microsoft/artifacts-npm-credprovider
```

On musl Linux (including Alpine) and other platforms without a supported native
package, install the portable `.NET` credential provider alongside the npm
credential provider:

```bash
# pnpm
pnpm add --global @microsoft/artifacts-npm-credprovider @microsoft/artifacts-credprovider

# npm
npm install --global @microsoft/artifacts-npm-credprovider @microsoft/artifacts-credprovider
```

The portable package requires the .NET 8 runtime. Installing it opts into the
portable provider automatically, even when a native package is available. Set
`ARTIFACTS_CREDENTIAL_PROVIDER_NON_SC=false` to keep using the native package.

### Install Experience (Optional Dependencies First)

`@microsoft/artifacts-npm-credprovider` can use one of these native platform optional dependency packages:

- `@microsoft/artifacts-credprovider-win-x64`
- `@microsoft/artifacts-credprovider-win-x86`
- `@microsoft/artifacts-credprovider-win-arm64`
- `@microsoft/artifacts-credprovider-osx-x64`
- `@microsoft/artifacts-credprovider-osx-arm64`
- `@microsoft/artifacts-credprovider-linux-x64` (glibc)
- `@microsoft/artifacts-credprovider-linux-arm64` (glibc)

The native Linux packages require glibc. Musl-based distributions, including
Alpine Linux, must use the portable `.NET` package described above.

The portable `@microsoft/artifacts-credprovider` package is not installed
automatically. Install it explicitly for musl Linux, unsupported platforms, or
when opting into the portable `.NET` path. Portable selection is enabled by
default: when the package is installed, it is preferred and the native package
is the fallback. Set `ARTIFACTS_CREDENTIAL_PROVIDER_NON_SC=false` to skip the
portable package. If the selected packages are unavailable, the npm credential
provider can temporarily fall back to the legacy wrapper package when present.

#### npm and pnpm install script notes

If install scripts are disabled (for example, via `--ignore-scripts`), the legacy wrapper bootstrap cannot run.

When relying on wrapper fallback:

- For pnpm, keep `@microsoft/artifacts-credprovider-wrapper` in `pnpm.onlyBuiltDependencies`
- For npm (including npm 12+), ensure install scripts are enabled

If optional dependency packages are already installed, wrapper postinstall download is skipped automatically.

## Supported Environment Variables

The npm credprovider supports the following environment variables directly:

- `ARTIFACTS_CREDENTIAL_PROVIDER_NON_SC`
  - Portable selection is enabled by default. When installed, `@microsoft/artifacts-credprovider` is preferred with the native package as fallback.
  - Set to `true` to explicitly enable the default behavior.
  - Set to `false` to skip the portable package and use the native package.
- `ARTIFACTS_NPM_CREDENTIAL_PROVIDER_PACKAGE_OVERRIDE`
  - Selects a specific credential-provider package name or local package path before all other package options. The override does not install the package; it must already be installed or available at the specified path and must export `credProviderPath`.

For example, to use a custom installed package or a locally generated package:

```bash
# Installed package
export ARTIFACTS_NPM_CREDENTIAL_PROVIDER_PACKAGE_OVERRIDE=@scope/custom-credprovider

# Local package path
export ARTIFACTS_NPM_CREDENTIAL_PROVIDER_PACKAGE_OVERRIDE=/path/to/generated/package
```

```powershell
# Installed package
$env:ARTIFACTS_NPM_CREDENTIAL_PROVIDER_PACKAGE_OVERRIDE = "@scope/custom-credprovider"

# Local package path
$env:ARTIFACTS_NPM_CREDENTIAL_PROVIDER_PACKAGE_OVERRIDE = "C:\path\to\generated\package"
```

## Project Setup

### pnpm and npm

Follow the Azure DevOps [Connect To Feed](https://learn.microsoft.com/azure/devops/artifacts/npm/npmrc?view=azure-devops&tabs=windows%2Cclassic#connect-to-feed) guide to set up your project or workspace with an Azure Artifacts registry.

Example `.npmrc`:

```text
registry=https://pkgs.dev.azure.com/<OrgName>/<ProjectName>/_packaging/<FeedName>/npm/registry/
```

To ensure the credential provider is invoked regularly to refresh tokens, add the following to your root `package.json` (for pnpm):

```json
"scripts": {
  "pnpm:devPreinstall": "artifacts-npm-credprovider"
}
```

## Usage

Run this command from the directory where your project `.npmrc` file is located.  
If you're working within a workspace, you can run this command from any directory inside it.
The npm credential provider will automatically locate and read the configuration file located at the workspace root.
The workspace root is identified by the presence of a recognized package manager configuration file (e.g., package.json, pnpm-workspace.yaml, or yarn.lock).

```
artifacts-npm-credprovider
```

Or specify the `.npmrc` or `.yarnrc.yml` location with the `--config-file` (`-c`) argument:

```
artifacts-npm-credprovider -c ./path/to/config/file
```

### Options

```
artifacts-npm-credprovider -h

Options:
  -c, --config-file    Specify the .npmrc or .yarnrc.yml file to use.  [string]
  -f, --force          Force credential refresh even if current authentication is valid.  [boolean]
      --validate-only  Check if credentials are valid without authenticating.  [boolean]
  -v, --verbosity      Specify the output level.  [choices: "error", "warning", "minimal", "information", "verbose", "debug"]
  -h, --help           Show help  [boolean]
```
