@echo off
setlocal
node -e "if (process.platform !== 'win32' || process.arch !== 'x64') { console.error('This bundled credential provider requires Windows x64 Node.js.'); process.exit(1); }"
if errorlevel 1 exit /b 1
node "%~dp0artifacts-npm-credprovider.mjs" %*
exit /b %errorlevel%
