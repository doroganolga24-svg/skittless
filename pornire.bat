@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   Tamagotchi - pornire
echo   (prima data dureaza cateva minute)
echo ============================================
call npm run build
if errorlevel 1 (
  echo.
  echo EROARE la pregatire. Verifica ca Node.js e instalat si ca ai internet la prima rulare.
  pause
  exit /b 1
)
start "" cmd /c "timeout /t 6 >nul & start http://localhost:4000"
echo.
echo Aplicatia ruleaza la http://localhost:4000
echo NU inchide aceasta fereastra cat folosesti aplicatia. Opreste-o cu Ctrl + C.
echo.
call npm start
pause
