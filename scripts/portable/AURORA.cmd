@echo off
rem AURORA BLACK portable launcher (Windows). Double-click to start; "AURORA.cmd help" for commands.
rem Runs the stick's own Node + Ollama; no install, no admin, 127.0.0.1 only. Close this window to stop.
setlocal
set "AURORA_HOME=%~dp0"
set "AURORA_NODE=%~dp0runtime\node-win-x64\node.exe"
if not exist "%AURORA_NODE%" (
  echo [AURORA] portable Node runtime missing: %AURORA_NODE%
  pause
  exit /b 1
)
set "NODE_OPTIONS="
set "NODE_PATH="
title AURORA BLACK
"%AURORA_NODE%" "%~dp0launcher\aurora-boot.mjs" %*
set "rc=%ERRORLEVEL%"
if not "%rc%"=="0" if "%~1"=="" pause
exit /b %rc%
