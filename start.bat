@echo off
cd /d %~dp0

echo [1/4] Sprawdzanie Dockera...
docker info >nul 2>&1
if errorlevel 1 (
    echo   Docker nie dziala - uruchamiam Docker Desktop...
    start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    echo   Czekam az Docker wstanie...
    :wait_docker
    timeout /t 3 /nobreak >nul
    docker info >nul 2>&1
    if errorlevel 1 goto wait_docker
)
echo   Docker dziala.

echo [2/4] Uruchamianie Qdrant i Neo4j...
docker compose up -d qdrant neo4j

echo [3/4] Uruchamianie backendu (FastAPI, port 8000)...
start "Backend - FastAPI" cmd /k "cd /d %~dp0backend && venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000"

echo [4/4] Uruchamianie frontendu (Next.js, port 3000)...
start "Frontend - Next.js" cmd /k "cd /d %~dp0frontend && npm run dev"

echo.
echo Backend:  http://localhost:8000
echo Frontend: http://localhost:3000
echo Neo4j:    http://localhost:7474
echo Qdrant:   http://localhost:6333/dashboard
