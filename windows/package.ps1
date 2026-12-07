param([Parameter(Mandatory)] [string] $InnoCompiler)

$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    if ((node.exe -p 'process.arch') -ne 'x64') { throw 'An x64 Node.js runtime is required.' }
    npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'The web build failed.' }

    $stage = Join-Path (Get-Location) 'build\electron-windows'
    robocopy.exe node_modules\electron\dist $stage /MIR /NFL /NDL /NJH /NJS /NP /XF default_app.asar
    if ($LASTEXITCODE -ge 8) { throw 'Copying Electron failed.' }
    Move-Item -Force -LiteralPath (Join-Path $stage 'electron.exe') -Destination (Join-Path $stage 'Panel ADD.exe')
    $app = Join-Path $stage 'resources\app'
    New-Item -ItemType Directory -Force -Path $app | Out-Null
    Copy-Item -LiteralPath 'firebase-applet-config.json' -Destination $app
    Copy-Item -LiteralPath 'windows\main.cjs','windows\preload.cjs','windows\PanelADD.ico' -Destination $app
    Copy-Item -LiteralPath 'windows\electron-package.json' -Destination (Join-Path $app 'package.json')
    robocopy.exe dist (Join-Path $app 'dist') /MIR /NFL /NDL /NJH /NJS /NP
    if ($LASTEXITCODE -ge 8) { throw 'Copying the web build failed.' }

    node.exe windows\bundle-server.mjs
    if ($LASTEXITCODE -ne 0) { throw 'The server build failed.' }

    & $InnoCompiler /Qp windows\PanelADD.iss
    if ($LASTEXITCODE -ne 0) { throw 'The installer build failed.' }
}
finally {
    Pop-Location
}
