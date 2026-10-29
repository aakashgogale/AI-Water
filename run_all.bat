@echo off
title FoodGo Realtime Server Suite
echo =======================================================
echo   Launching FoodGo Production Suite
echo   Backend  : http://localhost:8000
echo   Frontend : http://localhost:3000
echo   API Docs : http://localhost:8000/docs
echo =======================================================
start "FoodGo Realtime Backend (Port 8000)" cmd /k "%~dp0run_backend.bat"
timeout /t 3 /nobreak >nul
start "FoodGo Frontend (Port 3000)" cmd /k "%~dp0run_frontend.bat"
echo Both services are now running!

