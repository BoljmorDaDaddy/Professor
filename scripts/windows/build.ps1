# Build on Windows x64 with PowerShell 7.4+, uv and Node.js.
$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true
Set-Location (Resolve-Path "$PSScriptRoot\..\..")
$work = (New-Item -ItemType Directory -Force var/windows).FullName
$tools = (New-Item -ItemType Directory -Force "$work/tools").FullName
$stage = (New-Item -ItemType Directory "$work/stage-$([guid]::NewGuid().ToString('N'))").FullName

function Expand-BuildTool($name, $uri, $expected) {
    $zip = "$tools/$name.zip"
    if (!(Test-Path $zip)) { Invoke-WebRequest $uri -OutFile $zip }
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $expected) { throw "Unexpected hash for $name" }
    Expand-Archive -LiteralPath $zip -DestinationPath "$stage/$name"
}
Expand-BuildTool python 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip' '4ACBED6DD1C744B0376E3B1CF57CE906F9DC9E95E68824584C8099A63025A3C3'
Expand-BuildTool webview 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3405.78/microsoft.web.webview2.1.0.3405.78.nupkg' 'D035807B2AABA871E8C014759626F566E96934E6CE6F0587056EE81D5228C373'
Expand-BuildTool inno 'https://api.nuget.org/v3-flatcontainer/tools.innosetup/6.7.3/tools.innosetup.6.7.3.nupkg' 'F780898E402FF80612CC8D9FCB8C6E02932BD1CB4C900FFDAA31F9341CFB49F4'
$bootstrap = "$tools/MicrosoftEdgeWebview2Setup.exe"
if (!(Test-Path $bootstrap)) { Invoke-WebRequest 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $bootstrap }
$signature = Get-AuthenticodeSignature $bootstrap
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notlike 'CN=Microsoft Corporation,*') {
    throw "WebView2 bootstrapper signature check failed"
}
$app = (New-Item -ItemType Directory "$stage/app").FullName
$sdk = "$stage\webview\lib\net462"
Copy-Item "$sdk/Microsoft.Web.WebView2.Core.dll","$sdk/Microsoft.Web.WebView2.WinForms.dll","$stage/webview/runtimes/win-x64/native/WebView2Loader.dll" $app
Copy-Item "$stage/webview/LICENSE.txt" "$app/WebView2-LICENSE.txt"
Copy-Item "$stage/webview/NOTICE.txt" "$app/WebView2-NOTICE.txt"

Add-Type -AssemblyName System.Drawing
$bitmap = [Drawing.Bitmap]::new(64,64)
$g = [Drawing.Graphics]::FromImage($bitmap)
$g.SmoothingMode = 'AntiAlias'
$g.FillEllipse([Drawing.Brushes]::MediumSlateBlue,0,0,64,64)
$pen = [Drawing.Pen]::new([Drawing.Color]::White,3.3)
$g.DrawPolygon($pen,[Drawing.Point[]]@([Drawing.Point]::new(9,26),[Drawing.Point]::new(32,15),[Drawing.Point]::new(55,26),[Drawing.Point]::new(32,37)))
$g.DrawLines($pen,[Drawing.Point[]]@([Drawing.Point]::new(18,31),[Drawing.Point]::new(18,42),[Drawing.Point]::new(32,48),[Drawing.Point]::new(46,42),[Drawing.Point]::new(46,31)))
$g.DrawLine($pen,54,26,54,40)
$file = [IO.File]::Create("$stage/ProfessorAI.ico")
try { [Drawing.Icon]::FromHandle($bitmap.GetHicon()).Save($file) } finally { $file.Dispose(); $g.Dispose(); $bitmap.Dispose() }
& "$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /target:winexe /platform:x64 /utf8output "/out:$app\ProfessorAI.exe" "/win32icon:$stage\ProfessorAI.ico" /reference:System.Security.dll "/reference:$sdk\Microsoft.Web.WebView2.Core.dll" "/reference:$sdk\Microsoft.Web.WebView2.WinForms.dll" "$PSScriptRoot\ProfessorAI.cs"

Copy-Item "$stage/python" "$app/runtime" -Recurse
Set-Content -Encoding ascii "$app/runtime/python312._pth" @("python312.zip",".","..","Lib\site-packages","import site")
uv export --frozen --no-dev --no-emit-project --no-header --quiet --output-file "$stage/requirements.txt"
uv pip install --python .venv/Scripts/python.exe --only-binary :all: --require-hashes --no-deps --link-mode copy --target "$app/runtime/Lib/site-packages" -r "$stage/requirements.txt"
New-Item -ItemType Directory "$app/backend/app","$app/frontend" | Out-Null
Copy-Item backend/app/*.py "$app/backend/app"
Copy-Item content "$app/content" -Recurse -Exclude ".env*","*.db","*.key","*.pem"
npm.cmd --prefix frontend run build
Copy-Item frontend/dist "$app/frontend/dist" -Recurse
Push-Location $stage
try {
    & "$app/runtime/python.exe" -X utf8 -B -c "from backend.app.main import app,dist,subject_ids; import fastembed,qdrant_client; assert len(subject_ids()) >= 4 and (dist/'index.html').is_file()"
} finally { Pop-Location }
& .venv/Scripts/python.exe -X utf8 "$PSScriptRoot/smoke.py" $app

& "$stage\inno\tools\ISCC.exe" /Qp "/DStage=$stage" "/DBootstrap=$bootstrap" "/O$work" "$PSScriptRoot\installer.iss"
$setup = Get-Item "$work/ProfessorAI-Setup-x64.exe"
$hash = (Get-FileHash $setup.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $($setup.Name)" | Set-Content -Encoding ascii "$($setup.FullName).sha256"
"Built $($setup.FullName) SHA256 $hash"
