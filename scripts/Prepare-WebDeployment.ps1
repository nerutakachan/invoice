#requires -Version 7.0
[CmdletBinding()]
param(
    [ValidateSet('Check', 'Apply')][string]$Mode = 'Check',
    [string]$DestinationRoot = (Join-Path $PSScriptRoot '../../テストサーバー情報'),
    [string]$ApprovedPlan,
    [string]$ApprovedConflictPaths = ''
)

$ErrorActionPreference = 'Stop'
$sourceRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$destinationRoot = [IO.Path]::GetFullPath($DestinationRoot)

function Get-TextHash([string]$Value) {
    [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($Value)))
}

function Assert-LocalPath([string]$Path) {
    $drive = [IO.DriveInfo]::new([IO.Path]::GetPathRoot($Path))
    if ($drive.DriveType -ne [IO.DriveType]::Fixed) { throw "ローカル固定ドライブを指定してください: $Path" }
    $current = $Path
    while ($current) {
        $item = Get-Item -LiteralPath $current -Force -ErrorAction SilentlyContinue
        if ($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "リンク・再解析ポイントは使用できません: $current"
        }
        $current = [IO.Path]::GetDirectoryName($current)
    }
}

function Get-SafePath([string]$Root, [string]$Relative) {
    if ($Relative -notmatch '^[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)*$' -or $Relative -match '(^|/)\.{1,2}(/|$)') {
        throw "不正な相対パス: $Relative"
    }
    $path = [IO.Path]::GetFullPath((Join-Path $Root $Relative))
    Assert-LocalPath $path
    $current = $Root
    $parts = $Relative.Split('/')
    for ($i = 0; $i -lt $parts.Count; $i++) {
        $current = Join-Path $current $parts[$i]
        $item = Get-Item -LiteralPath $current -Force -ErrorAction SilentlyContinue
        if ($item -and ($item.Name -cne $parts[$i] -or ($i -lt $parts.Count - 1 -and !$item.PSIsContainer))) {
            throw "配置階層またはファイル名の大文字・小文字が異なります: $current"
        }
    }
    $path
}

function Get-Hash([string]$Path) {
    if (Test-Path -LiteralPath $Path -PathType Leaf) { return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash }
    if (Test-Path -LiteralPath $Path) { throw "ファイルの位置にフォルダーがあります: $Path" }
    return $null
}

Assert-LocalPath $sourceRoot
Assert-LocalPath $destinationRoot
if ($destinationRoot.Equals($sourceRoot, 'OrdinalIgnoreCase') -or
    $destinationRoot.StartsWith($sourceRoot + [IO.Path]::DirectorySeparatorChar, 'OrdinalIgnoreCase') -or
    $sourceRoot.StartsWith($destinationRoot + [IO.Path]::DirectorySeparatorChar, 'OrdinalIgnoreCase')) {
    throw '開発用フォルダーと配置先を分離してください。'
}
if (!(Test-Path -LiteralPath (Join-Path $destinationRoot 'public_html') -PathType Container)) {
    throw '配置先には既存の public_html が必要です。'
}

$manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'web-deploy-manifest.json') -Raw | ConvertFrom-Json
if ($manifest.schemaVersion -ne 1 -or $manifest.commonFiles.Count -ne 69 -or
    $manifest.qa.root -cne 'public_html/invoice-cloud-auth-qa' -or $manifest.qa.appDirectory -cne 'app' -or
    $manifest.qa.expectedFileCount -ne 74 -or $manifest.simple.enabled -ne $false) {
    throw '配布対象一覧の構成が承認済みの仕様と異なります。'
}
$entries = [ordered]@{}
foreach ($file in $manifest.commonFiles) {
    if ($file -cne 'index.html' -and $file -cnotmatch '^(css/.+\.css|js/.+\.js)$') { throw "共通配布対象が不正です: $file" }
    if ($file -eq 'js/storage/legacy-account-diagnostic.js') { throw "診断用ファイルは配布対象外です: $file" }
    $entries.Add("app/$file", $file)
}
foreach ($file in $manifest.qa.serverFiles) {
    if ($file -cnotmatch '^cloud-auth-qa/public/(index\.php|invoices\.php|images\.php|masters\.php|style\.css)$') { throw "PHP配置対象が不正です: $file" }
    $entries.Add((Split-Path $file -Leaf), $file)
}
if ($entries.Count -ne 74) { throw '検証用配布対象は74ファイルです。' }
$qaRoot = Get-SafePath $destinationRoot $manifest.qa.root
$statePath = Get-SafePath $destinationRoot '.web-deployment-state.json'
if ((Test-Path -LiteralPath $qaRoot) -and !(Test-Path -LiteralPath $qaRoot -PathType Container)) {
    throw '検証用クラウド版の配置先がフォルダーではありません。'
}

function Assert-Reference([string]$From, [string]$Reference) {
    if ($Reference -match '^(https?://|//|data:|blob:|mailto:|#)' -or !$Reference) { return }
    $relative = ($Reference -split '[?#]', 2)[0]
    if (!$relative) { return }
    $base = [Uri]::new("https://deployment.invalid/$From")
    $resolved = [Uri]::new($base, $relative)
    if ($resolved.Host -ne 'deployment.invalid' -or $resolved.AbsolutePath.TrimStart('/') -cnotin $entries.Keys) {
        throw "配布対象に参照先がありません: $From -> $Reference"
    }
}

function Assert-References {
    foreach ($relative in $entries.Keys) {
        $file = Get-SafePath $sourceRoot $entries[$relative]
        if (!(Test-Path -LiteralPath $file -PathType Leaf)) { throw "配布元がありません: $($entries[$relative])" }
        $content = Get-Content -LiteralPath $file -Raw
        if ($relative -match '\.(html|php)$') {
            foreach ($match in [regex]::Matches($content, '(?i)\b(?:src|href)\s*=\s*["'']([^"'']+)["'']')) {
                Assert-Reference $relative $match.Groups[1].Value
            }
        }
        if ($relative -match '\.css$') {
            foreach ($match in [regex]::Matches($content, '(?i)url\(\s*["'']?([^"''\s)]+)["'']?\s*\)|@import\s+["'']([^"'']+)["'']')) {
                $reference = if ($match.Groups[1].Success) { $match.Groups[1].Value } else { $match.Groups[2].Value }
                Assert-Reference $relative $reference
            }
        }
        if ($relative -match '\.php$') {
            foreach ($match in [regex]::Matches($content, '(?i)\b(?:require|include)(?:_once)?\s+__DIR__\s*\.\s*["'']/([^"'']+)["'']')) {
                Assert-Reference $relative $match.Groups[1].Value
            }
        }
        if ($relative -match '\.js$') {
            foreach ($match in [regex]::Matches($content, '(?i)\b(?:require|import)\s*\(\s*["''`]([.]{1,2}/[^"''`]+)["''`]|\b(?:from|import)\s*["''`]([.]{1,2}/[^"''`]+)["''`]')) {
                $reference = if ($match.Groups[1].Success) { $match.Groups[1].Value } else { $match.Groups[2].Value }
                if (![IO.Path]::GetExtension($reference)) { $reference += '.js' }
                Assert-Reference $relative $reference
            }
        }
    }
    # The client builds its endpoint dynamically from the QA page path.
    Assert-Reference 'app/index.html' '../index.php'
}

function Get-DestinationFiles([string]$Root) {
    if (!(Test-Path -LiteralPath $Root)) { return }
    foreach ($item in Get-ChildItem -LiteralPath $Root -Force) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "配置先にリンクがあります: $($item.FullName)" }
        if ($item.PSIsContainer) { Get-DestinationFiles $item.FullName }
        else { [IO.Path]::GetRelativePath($qaRoot, $item.FullName).Replace('\', '/') }
    }
}

function Get-DeploymentPlan {
    Assert-References
    $baseline = @{}
    $stateHash = Get-Hash $statePath
    if ($stateHash) {
        $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json -AsHashtable
        if ($state.schemaVersion -ne 1 -or $state.root -cne $manifest.qa.root -or $state.files -isnot [System.Collections.IDictionary]) {
            throw '前回配布記録の形式が不正です。'
        }
        foreach ($key in $state.files.Keys) {
            if ($state.files[$key] -notmatch '^[0-9A-F]{64}$') { throw '前回配布記録のSHA-256が不正です。' }
            $baseline[$key] = $state.files[$key]
        }
    }
    $rows = foreach ($relative in $entries.Keys) {
        $source = Get-SafePath $sourceRoot $entries[$relative]
        $destination = Get-SafePath $qaRoot $relative
        $sourceHash = Get-Hash $source
        if (!$sourceHash) { throw "配布元がありません: $($entries[$relative])" }
        $destinationHash = Get-Hash $destination
        $previousHash = $baseline[$relative]
        $status = if ($sourceHash -eq $destinationHash) { 'Same' } elseif (!$destinationHash) { 'Add' } else { 'Update' }
        $conflict = $status -ne 'Same' -and (($previousHash -and $destinationHash -ne $previousHash) -or (!$previousHash -and $destinationHash))
        [pscustomobject][ordered]@{Path=$relative; Source=$entries[$relative]; Status=$status; Conflict=[bool]$conflict; SourceSHA256=$sourceHash; DestinationSHA256=$destinationHash; PreviousSHA256=$previousHash}
    }
    $extras = @(Get-DestinationFiles $qaRoot | Where-Object { !$entries.Contains($_) } | Sort-Object)
    $identity = [ordered]@{Destination=$destinationRoot; StateSHA256=$stateHash; Files=@($rows); Extras=$extras}
    $token = Get-TextHash ($identity | ConvertTo-Json -Depth 8 -Compress)
    [pscustomobject]@{Rows=@($rows); Extras=$extras; Token=$token; StateSHA256=$stateHash}
}

function Show-DeploymentPlan($Plan) {
    Write-Host "配置先: $destinationRoot"
    Write-Host '共通69件・検証用74件。Web簡易版は配置対象外（公開用認証の確定待ち）。'
    $Plan.Rows | Format-Table Path, Status, Conflict -AutoSize | Out-Host
    foreach ($status in @('Add', 'Update', 'Same')) { Write-Host "$status : $(@($Plan.Rows | Where-Object Status -eq $status).Count)" }
    Write-Host "余剰・保全対象: $($Plan.Extras.Count)"
    $Plan.Extras | ForEach-Object { Write-Host "  $_" }
    Write-Host "競合: $(@($Plan.Rows | Where-Object Conflict).Count)"
    $Plan.Rows | Where-Object Conflict | ForEach-Object {
        Write-Host "  $($_.Path)"
        Write-Host "    前回: $($_.PreviousSHA256) 配置先: $($_.DestinationSHA256) 配布元: $($_.SourceSHA256)"
    }
    foreach ($row in $Plan.Rows) {
        Write-Verbose "$($row.Path) source=$($row.SourceSHA256) destination=$($row.DestinationSHA256) previous=$($row.PreviousSHA256)"
    }
    Write-Host "承認用計画ハッシュ: $($Plan.Token)"
}

function Write-FileAtomically([string]$Source, [string]$Destination, [string]$ExpectedSourceHash, $ExpectedDestinationHash) {
    Assert-LocalPath $Destination
    if ((Get-Hash $Destination) -ne $ExpectedDestinationHash) { throw "配置先が確認後に変化しました: $Destination" }
    $parent = Split-Path $Destination -Parent
    [IO.Directory]::CreateDirectory($parent) | Out-Null
    $temporary = Join-Path $parent ('.web-deploy-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::Copy($Source, $temporary, $false)
        if ((Get-Hash $temporary) -ne $ExpectedSourceHash -or (Get-Hash $Destination) -ne $ExpectedDestinationHash) {
            throw "コピー中に内容が変化しました: $Destination"
        }
        [IO.File]::Move($temporary, $Destination, [bool]$ExpectedDestinationHash)
    } finally {
        if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force }
    }
}

if ($Mode -eq 'Check') {
    Show-DeploymentPlan (Get-DeploymentPlan)
    return
}

# Serialize Apply operations for the same local destination.
$mutex = [Threading.Mutex]::new($false, ('InvoiceWebDeploy-' + (Get-TextHash $destinationRoot.ToUpperInvariant())))
$locked = $false
$staging = $null
$written = [Collections.Generic.List[object]]::new()
try {
    $locked = $mutex.WaitOne(0)
    if (!$locked) { throw '同じ配置先で別の配布準備が実行中です。' }
    $plan = Get-DeploymentPlan
    Show-DeploymentPlan $plan
    if ($ApprovedPlan -cne $plan.Token) { throw '確認時の計画ハッシュによる承認が必要です。' }
    $conflicts = @($plan.Rows | Where-Object Conflict | ForEach-Object Path)
    $accepted = @($ApprovedConflictPaths -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    if (@($conflicts | Where-Object { $_ -cnotin $accepted }).Count -or @($accepted | Where-Object { $_ -cnotin $conflicts }).Count) {
        throw '競合の個別承認が不足または不一致です。表示された競合の内容を確認してから再実行してください。'
    }
    $staging = [IO.Directory]::CreateTempSubdirectory('invoice-web-deploy-').FullName
    $changes = @($plan.Rows | Where-Object Status -ne 'Same')
    foreach ($row in $plan.Rows) {
        $copy = Get-SafePath $staging "new/$($row.Path)"
        [IO.Directory]::CreateDirectory((Split-Path $copy -Parent)) | Out-Null
        [IO.File]::Copy((Get-SafePath $sourceRoot $row.Source), $copy)
        if ((Get-Hash $copy) -ne $row.SourceSHA256) { throw "配布元が確認後に変化しました: $($row.Source)" }
        if ($row.Status -eq 'Update') {
            $backup = Get-SafePath $staging "old/$($row.Path)"
            [IO.Directory]::CreateDirectory((Split-Path $backup -Parent)) | Out-Null
            [IO.File]::Copy((Get-SafePath $qaRoot $row.Path), $backup)
            if ((Get-Hash $backup) -ne $row.DestinationSHA256) { throw "配置先が確認後に変化しました: $($row.Path)" }
        }
    }
    if ((Get-DeploymentPlan).Token -cne $plan.Token) { throw '確認後に配布計画が変化しました。再確認してください。' }
    foreach ($row in $changes) {
        $destination = Get-SafePath $qaRoot $row.Path
        Write-FileAtomically (Get-SafePath $staging "new/$($row.Path)") $destination $row.SourceSHA256 $row.DestinationSHA256
        $written.Add($row)
    }
    $hashes = [ordered]@{}
    foreach ($row in $plan.Rows) {
        if ((Get-Hash (Get-SafePath $qaRoot $row.Path)) -ne $row.SourceSHA256 -or (Get-Hash (Get-SafePath $sourceRoot $row.Source)) -ne $row.SourceSHA256) {
            throw "配置後のSHA-256照合に失敗しました: $($row.Path)"
        }
        $hashes[$row.Path] = $row.SourceSHA256
    }
    $newState = Join-Path $staging 'state.json'
    [ordered]@{schemaVersion=1; root=$manifest.qa.root; files=$hashes} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $newState -Encoding utf8
    Write-FileAtomically $newState $statePath (Get-Hash $newState) $plan.StateSHA256
    Write-Host '配置完了: 74件の SHA-256 が一致しました。'
} catch {
    $failure = $_
    # Restore only files written by this invocation, and only if their bytes have not changed again.
    for ($i = $written.Count - 1; $i -ge 0; $i--) {
        $row = $written[$i]
        try {
            $destination = Get-SafePath $qaRoot $row.Path
            if ((Get-Hash $destination) -ne $row.SourceSHA256) { throw '配置後に別の変更がありました。' }
            if ($row.DestinationSHA256) {
                Write-FileAtomically (Get-SafePath $staging "old/$($row.Path)") $destination $row.DestinationSHA256 $row.SourceSHA256
            } else { Remove-Item -LiteralPath $destination -Force }
        } catch { Write-Warning "復元できませんでした: $($row.Path)。バックアップ: $staging"; $stagingCleanupFailed = $true }
    }
    throw $failure
} finally {
    if ($staging -and !$stagingCleanupFailed) {
        $verified = [IO.Path]::GetFullPath($staging)
        $tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd([IO.Path]::DirectorySeparatorChar)
        if ([IO.Path]::GetDirectoryName($verified) -eq $tempRoot -and (Split-Path $verified -Leaf) -like 'invoice-web-deploy-*') {
            Remove-Item -LiteralPath $verified -Recurse -Force
        }
    }
    if ($locked) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
