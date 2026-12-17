@echo off
chcp 65001 >nul
set PYTHONUTF8=1
cd /d "%~dp0"
where py >nul 2>nul && (py -3 sincronizar.py & exit /b)
python sincronizar.py
if errorlevel 1 (echo. & echo Falta Python: instalalo gratis desde python.org y vuelve a abrir este archivo. & pause)
