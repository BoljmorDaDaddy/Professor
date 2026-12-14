$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $root
$runtime = Join-Path $root 'var/desktop'
New-Item -ItemType Directory -Force $runtime | Out-Null
$windowFile = Join-Path $runtime 'window.pid'
$launchLog = Join-Path $runtime 'launcher.log'
$mutex = [Threading.Mutex]::new($false, 'Local\ProfessorAI.StudyDesk')
$owned = $false
$server = $null
try {
    try { $owned = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $owned = $true }
    if (!$owned) {
        $shell = New-Object -ComObject WScript.Shell
        for ($i = 0; $i -lt 100; $i++) {
            if (Test-Path $windowFile) {
                $windowId = [int](Get-Content -LiteralPath $windowFile -Raw)
                if ($shell.AppActivate($windowId)) { return }
            }
            Start-Sleep -Milliseconds 150
        }
        throw 'ProfessorAI is already starting. Check its window on the taskbar.'
    }
    "Starting ProfessorAI $(Get-Date -Format s)" | Set-Content -LiteralPath $launchLog
    if (Test-Path $windowFile) { Remove-Item -LiteralPath $windowFile }
    $python = Join-Path $root '.venv/Scripts/python.exe'
    if (!(Test-Path $python)) { throw 'Run uv sync in the project folder to prepare Python.' }
    if (!(Test-Path 'frontend/dist/index.html')) { throw 'Build the interface with npm run build in frontend.' }
    $browser = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
        "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
        "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (!$browser) { throw 'Install Microsoft Edge or Google Chrome to open the desktop window.' }
    $url = 'http://127.0.0.1:8743'
    $ready = $false
    $env:PROFESSORAI_INSTANCE = [Guid]::NewGuid().ToString()
    $server = Start-Process -FilePath $python -ArgumentList '-m uvicorn backend.app.main:app --host 127.0.0.1 --port 8743' -WindowStyle Hidden -PassThru -RedirectStandardError "$runtime/server.log"
    for ($i = 0; $i -lt 100; $i++) {
        if ($server.HasExited) { throw "The backend exited. Check $runtime/server.log and whether port 8743 is in use." }
        try {
            $health = Invoke-RestMethod "$url/api/v1/health" -TimeoutSec 1
            if ($health.instance -eq $env:PROFESSORAI_INSTANCE) { $ready = $true; break }
        } catch { }
        Start-Sleep -Milliseconds 200
    }
    if (!$ready) { throw "The backend did not become ready. Check $runtime/server.log." }
    $profile = Join-Path $runtime 'profile'
    # Give each rebuilt entry page a fresh URL even on older Windows PowerShell.
    $build = (Get-Item -LiteralPath 'frontend/dist/index.html').LastWriteTimeUtc.Ticks
    "Serving desktop build $build" | Add-Content -LiteralPath $launchLog
    $window = Start-Process -FilePath $browser -ArgumentList "--app=$($url)/?desktop=$build --start-maximized --user-data-dir=`"$profile`" --no-first-run --disable-background-mode --disable-features=msEdgeStartupBoost" -PassThru
    $window.Id | Set-Content -LiteralPath $windowFile
    "Opened window $($window.Id)" | Add-Content -LiteralPath $launchLog
    $shown = $false
    $missing = 0
    while (!$window.HasExited) {
        $window.Refresh()
        if ($window.MainWindowHandle) { $shown = $true; $missing = 0 }
        elseif ($shown -and (++$missing -ge 6)) { break }
        Start-Sleep -Milliseconds 500
    }
    "Window closed. Shown: $shown. Exited: $($window.HasExited)" | Add-Content -LiteralPath $launchLog
} catch {
    $_.Exception.Message | Add-Content -LiteralPath $launchLog
    Add-Type -AssemblyName PresentationFramework
    [void][System.Windows.MessageBox]::Show($_.Exception.Message, 'ProfessorAI startup')
    exit 1
} finally {
    if ($server -and !$server.HasExited) {
        # The Windows venv launcher may have a child Python process.
        & "$env:SystemRoot/System32/taskkill.exe" /PID $server.Id /T /F | Out-Null
        $server.WaitForExit()
    }
    if ($owned) { if (Test-Path $windowFile) { Remove-Item -LiteralPath $windowFile }; $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
