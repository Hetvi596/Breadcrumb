@echo off
setlocal
cd /d "%~dp0"

echo Breadcrumb Windows launcher
echo.
where python >nul 2>nul
if errorlevel 1 goto missing_python
where node >nul 2>nul
if errorlevel 1 goto missing_node
where npm.cmd >nul 2>nul
if errorlevel 1 goto missing_npm
where git >nul 2>nul
if errorlevel 1 goto missing_git

python -c "import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)"
if errorlevel 1 goto old_python
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 goto old_node

if /I "%~1"=="--check" (
  echo Python, Node.js, npm and Git are available.
  exit /b 0
)

if not exist "backend\.env" copy /Y "backend\.env.example" "backend\.env" >nul
if not exist "frontend\.env.local" copy /Y "frontend\.env.example" "frontend\.env.local" >nul

if not exist "backend\.venv\Scripts\python.exe" (
  echo Creating Python environment...
  python -m venv "backend\.venv"
  if errorlevel 1 goto failed
)

echo Installing backend dependencies...
"backend\.venv\Scripts\python.exe" -m pip install -r "backend\requirements.txt"
if errorlevel 1 goto failed

if not exist "backend\data\breadcrumb.db" (
  echo Restoring the bundled demo workspace...
  "backend\.venv\Scripts\python.exe" "handoff\restore_data.py"
  if errorlevel 1 goto failed
)

echo Applying database migrations...
pushd "backend"
".venv\Scripts\python.exe" -m alembic upgrade head
if errorlevel 1 (
  popd
  goto failed
)
popd

echo Installing frontend dependencies...
pushd "frontend"
call npm.cmd ci --legacy-peer-deps
if errorlevel 1 (
  popd
  goto failed
)
echo Building the web app...
if not exist ".next\server\app\login" mkdir ".next\server\app\login" >nul 2>nul
if not exist ".next\types\app\login" mkdir ".next\types\app\login" >nul 2>nul
if not exist ".next\static\chunks\app\login" mkdir ".next\static\chunks\app\login" >nul 2>nul
if not exist ".next\server\app\(app)\task-lab\manual" mkdir ".next\server\app\(app)\task-lab\manual" >nul 2>nul
if not exist ".next\types\app\(app)\task-lab\manual" mkdir ".next\types\app\(app)\task-lab\manual" >nul 2>nul
if not exist ".next\static\chunks\app\(app)\task-lab\manual" mkdir ".next\static\chunks\app\(app)\task-lab\manual" >nul 2>nul
call npm.cmd run build
if errorlevel 1 (
  popd
  goto failed
)
popd

echo Starting the API and web app in separate windows...
start "Breadcrumb API" /D "%CD%\backend" cmd /k ".venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000"
start "Breadcrumb Web" /D "%CD%\frontend" cmd /k "npm.cmd start"
echo.
echo Open http://localhost:3000/command after both windows say they are ready.
echo Close the API and Web windows to stop Breadcrumb.
exit /b 0

:missing_python
echo Python 3.12 or newer is required. Install it and rerun this file.
exit /b 1
:missing_node
echo Node.js 22 or newer is required. Install it and rerun this file.
exit /b 1
:missing_npm
echo npm.cmd is missing. Reinstall Node.js and rerun this file.
exit /b 1
:missing_git
echo Git is required. Install it and rerun this file.
exit /b 1
:old_python
echo Python 3.12 or newer is required.
exit /b 1
:old_node
echo Node.js 22 or newer is required.
exit /b 1
:failed
echo Setup failed. Read the error above, fix it, then rerun this file.
exit /b 1
