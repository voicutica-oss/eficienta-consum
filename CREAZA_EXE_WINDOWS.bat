@echo off
title ConsumFlota - Creare Executabil Windows (.exe)
echo ============================================================
echo   ConsumFlota — Generare fisiere .EXE pentru Windows
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [EROARE] Node.js nu este instalat pe acest PC.
  echo Descarca Node.js LTS gratuit de pe https://nodejs.org si incearca din nou.
  pause
  exit /b 1
)

echo [1/4] Instalare pachete aplicatie...
call npm install
if errorlevel 1 goto :err

echo.
echo [2/4] Construire aplicatie web (dist)...
call npm run build
if errorlevel 1 goto :err

echo.
echo [3/4] Instalare Electron & Electron Builder pentru Windows .exe...
call npm install --no-save electron@^35.0.0 electron-builder@^25.1.8
if errorlevel 1 goto :err

echo.
echo [4/4] Impachetare ConsumFlota-Setup.exe si ConsumFlota-Portable.exe...
call npx electron-builder --config electron-builder.json --win --publish never
if errorlevel 1 goto :err

echo.
echo ============================================================
echo   GATA! Fisierele .exe au fost create in folderul "release":
echo   - release\ConsumFlota-Setup.exe (cu instalare + scurtatura Desktop)
echo   - release\ConsumFlota-Portable.exe (pornire directa, fara instalare)
echo ============================================================
start "" "%cd%\release"
pause
exit /b 0

:err
echo.
echo [EROARE] A aparut o problema la generarea .exe. Verifica mesajele de mai sus.
pause
exit /b 1
