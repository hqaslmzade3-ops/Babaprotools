@echo off
cd /d "%~dp0"
echo ========================================
echo BabaProConverter - Build DIST
 echo ========================================
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org/ and run this file again.
  pause
  exit /b 1
)
echo Installing project packages...
call npm install
if errorlevel 1 goto failed
echo Building website...
call npm run build
if errorlevel 1 goto failed
echo.
echo SUCCESS! Your ready website files are in the dist folder.
echo Upload the CONTENTS of dist to your static preview host.
pause
exit /b 0
:failed
echo.
echo Build failed. Copy the error shown above and send it for help.
pause
exit /b 1
