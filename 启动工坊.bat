@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
where node >nul 2>&1 || goto missing
where npm >nul 2>&1 || goto missing
node scripts\start.mjs
if errorlevel 1 goto failed
popd
exit /b 0
:missing
echo 请先安装 Node.js 18 或以上版本（含 npm），然后重新打开工坊。
:failed
pause
popd
exit /b 1
