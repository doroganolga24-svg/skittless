@echo off
cd /d "%~dp0"
if not exist "backend\tamagotchi.db" (
  echo Nu exista backend\tamagotchi.db - porneste mai intai aplicatia.
  pause
  exit /b 1
)
if not exist "backup" mkdir "backup"
copy /y "backend\tamagotchi.db" "backup\tamagotchi-backup.db" >nul
echo Copie salvata in folderul backup\tamagotchi-backup.db
echo (Pentru siguranta, ruleaza asta cu aplicatia oprita sau imediat dupa ce o opresti cu Ctrl + C.)
pause
