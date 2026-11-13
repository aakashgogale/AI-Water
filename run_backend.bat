@echo off
title HelloTable - FastAPI Realtime Backend Server (:8000)
cd /d "%~dp0backend"
set DEBUG=False
echo =======================================================
echo   HelloTable Realtime Backend Server (Port 8000)
echo   Connecting to MongoDB Atlas (Waiter DB)...
echo =======================================================
if exist "venv\Scripts\python.exe" (
    "venv\Scripts\python.exe" -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
) else (
    "C:\Users\XIAOMI\AppData\Local\Programs\Python\Python3127\python.exe" -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
)
pause

