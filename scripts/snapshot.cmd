@echo off
node "%~dp0snapshot.mjs" %*
exit /b %errorlevel%
