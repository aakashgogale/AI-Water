@echo off
title HelloTable Realtime Server Suite
echo =======================================================
echo   Launching HelloTable Production Suite
echo   Backend  : http://localhost:8000
echo   Frontend : http://localhost:3000
echo   API Docs : http://localhost:8000/docs
echo =======================================================
start "HelloTable Realtime Backend (Port 8000)" cmd /k "%~dp0run_backend.bat"
timeout /t 3 /nobreak >nul
start "HelloTable Frontend (Port 3000)" cmd /k "%~dp0run_frontend.bat"
echo Both services are now running!

