@echo off
rem Builds the current version for Windows: dist\Humanizer_windows_v<version>.exe
rem <version> comes from src-tauri\tauri.conf.json.
setlocal
cd /d "%~dp0"

set "version="
for /f "delims=" %%v in ('node -p "require('./src-tauri/tauri.conf.json').version"') do set "version=%%v"
if not defined version (
  echo Could not read the version. Is Node.js installed?
  exit /b 1
)
set "output=dist\Humanizer_windows_v%version%.exe"
echo Building Humanizer v%version%

if not exist "node_modules\@tauri-apps\cli" call npm ci || exit /b 1
call npx tauri build --no-bundle || exit /b 1

if not exist dist mkdir dist
copy /y "src-tauri\target\release\humanizer.exe" "%output%" >nul || exit /b 1
echo Created %output%
