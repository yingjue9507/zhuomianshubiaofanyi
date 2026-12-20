@echo off
setlocal
set "FW=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319"
if not exist "%FW%\csc.exe" (
  echo [build-helper] csc.exe not found: %FW%
  exit /b 1
)
if not exist "%~dp0bin" mkdir "%~dp0bin"
"%FW%\csc.exe" /nologo /optimize+ /target:exe /platform:x64 /utf8output /codepage:65001 ^
  /out:"%~dp0bin\zhiyi-helper.exe" ^
  /win32manifest:"%~dp0app.manifest" ^
  /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll ^
  /r:"%FW%\WPF\WindowsBase.dll" /r:"%FW%\WPF\UIAutomationClient.dll" /r:"%FW%\WPF\UIAutomationTypes.dll" ^
  "%~dp0Json.cs" "%~dp0Hooks.cs" "%~dp0UiaReader.cs" "%~dp0ScreenCapture.cs" "%~dp0Program.cs"
if errorlevel 1 (
  echo [build-helper] FAILED
  exit /b 1
)
echo [build-helper] OK: %~dp0bin\zhiyi-helper.exe
