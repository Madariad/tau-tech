@echo off
chcp 65001 >nul
node --max-old-space-size=256 --max-semi-space-size=4 scripts/seed.js --if-empty
node --max-old-space-size=256 --max-semi-space-size=4 server/index.js
