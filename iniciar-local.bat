@echo off
setlocal
cd /d "%~dp0"

if not exist node_modules (
  echo Instalando dependencias...
  call npm install
  if errorlevel 1 goto erro
)

echo.
echo Iniciando Consulta CNPJ em http://localhost:3000
echo Feche a janela do servidor para encerrar.
echo.

start "Consulta CNPJ - servidor" cmd /c "npm start"
timeout /t 2 /nobreak >nul
start "" "http://localhost:3000"
exit /b 0

:erro
echo.
echo Falha ao instalar as dependencias.
pause
exit /b 1
