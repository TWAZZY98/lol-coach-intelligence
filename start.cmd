@echo off
rem Windows: double-click, or run .\start.cmd. Installs on first use, then serves everything on port 8000.
setlocal
cd /d "%~dp0"
where py >nul 2>nul && (set "PY=py -3") || (set "PY=python")
%PY% -c "import sys; sys.exit(sys.version_info < (3, 12))" || (echo Python 3.12 or newer is needed: https://www.python.org/downloads/ & goto :failed)
where npm.cmd >nul 2>nul || (echo Node.js 22 or newer is needed: https://nodejs.org/ & goto :failed)

if not exist backend\.venv\Scripts\python.exe %PY% -m venv backend\.venv || goto :failed
backend\.venv\Scripts\python.exe -m pip install --quiet --disable-pip-version-check -e "backend[dev,llm]" || goto :failed

pushd frontend
call npm.cmd install --no-audit --no-fund || (popd & goto :failed)
call npm.cmd run build || (popd & goto :failed)
popd

if "%~1"=="--install-only" exit /b 0
set "LCI_STATIC_DIR=%~dp0frontend\dist"
echo.
echo Open http://localhost:8000   (Ctrl+C stops the app)
cd backend
.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
exit /b %errorlevel%

:failed
echo.
echo Setup stopped. The message above says why.
if "%~1"=="" pause
exit /b 1
