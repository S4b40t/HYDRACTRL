@echo off
cd /d "%~dp0"
"desktop\node_modules\electron\dist\electron.exe" "scripts\biotech-review.cjs" --demo
