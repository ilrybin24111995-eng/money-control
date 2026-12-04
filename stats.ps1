# Money Control - daily stats collector (restored 2026-12-04 after Windows reinstall)
# Reads hits.sh counters EXACTLY ONCE per run (each badge request adds +1, subtracted as own read).
# Also collects GitHub stars/forks/issues and release download_count. Appends stats-history.csv.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$statePath = Join-Path $root 'stats-state.json'
$historyPath = Join-Path $root 'stats-history.csv'
$base = 'https://hits.sh/ilrybin24111995-eng.github.io/'
$repoApi = 'https://api.github.com/repos/ilrybin24111995-eng/money-control'

function Get-HitCounter([string]$name) {
    $url = $base + $name + '.svg'
    $svg = & curl.exe -sS --max-time 25 $url
    if ([string]::IsNullOrWhiteSpace($svg)) { throw "Empty response from hits.sh for $name" }
    $m = [regex]::Match($svg, 'hits:\s*(\d+)')
    if (-not $m.Success) { throw "Cannot parse hits.sh counter for $name" }
    return [int]$m.Groups[1].Value
}

$rawSite = Get-HitCounter 'mc-site'
Start-Sleep -Milliseconds 300
$rawWeb = Get-HitCounter 'mc-web'
Start-Sleep -Milliseconds 300
$rawDl = Get-HitCounter 'mc-download'

$headers = @{ 'User-Agent' = 'money-control-stats'; 'Accept' = 'application/vnd.github+json' }
$repo = Invoke-RestMethod -Uri $repoApi -Headers $headers -TimeoutSec 25
$rels = @(Invoke-RestMethod -Uri ($repoApi + '/releases') -Headers $headers -TimeoutSec 25)
$ghDownloads = 0
foreach ($rel in $rels) {
    foreach ($a in @($rel.assets)) { $ghDownloads += [int]$a.download_count }
}

$ghExe = 'C:\Users\Ilyxa\agenthere-tools\gh\gh.exe'
$viewsCount = ''; $viewsUniq = ''; $clonesCount = ''; $clonesUniq = ''
try {
    $tv = (& $ghExe api repos/ilrybin24111995-eng/money-control/traffic/views 2>$null | Out-String | ConvertFrom-Json)
    $tc = (& $ghExe api repos/ilrybin24111995-eng/money-control/traffic/clones 2>$null | Out-String | ConvertFrom-Json)
    if ($null -ne $tv) { $viewsCount = [int]$tv.count; $viewsUniq = [int]$tv.uniques }
    if ($null -ne $tc) { $clonesCount = [int]$tc.count; $clonesUniq = [int]$tc.uniques }
} catch { }

$state = $null
if (Test-Path -LiteralPath $statePath) {
    try { $state = Get-Content -LiteralPath $statePath -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $state = $null }
}

function Get-PrevRaw($stateObj, [string]$key) {
    if ($null -eq $stateObj -or $null -eq $stateObj.counters) { return $null }
    $p = $stateObj.counters.$key
    if ($null -eq $p -or $null -eq $p.last_raw) { return $null }
    return [int]$p.last_raw
}

function Get-Organic($prev, [int]$now) {
    if ($null -eq $prev) { return $null }
    $v = $now - $prev - 1
    if ($v -lt 0) { $v = 0 }
    return $v
}

$prevSite = Get-PrevRaw $state 'mc-site'
$prevWeb = Get-PrevRaw $state 'mc-web'
$prevDl = Get-PrevRaw $state 'mc-download'
$orgSite = Get-Organic $prevSite $rawSite
$orgWeb = Get-Organic $prevWeb $rawWeb
$orgDl = Get-Organic $prevDl $rawDl

$now = Get-Date
$firstRun = ($null -eq $state)
$stars = [int]$repo.stargazers_count
$forks = [int]$repo.forks_count
$issues = [int]$repo.open_issues_count

$newState = [ordered]@{
    last_run = $now.ToString('yyyy-MM-dd HH:mm:ss')
    counters = [ordered]@{
        'mc-site'     = @{ last_raw = $rawSite }
        'mc-web'      = @{ last_raw = $rawWeb }
        'mc-download' = @{ last_raw = $rawDl }
    }
    github = @{ downloads = $ghDownloads; stars = $stars; forks = $forks; open_issues = $issues; views_14d = $viewsCount; views_uniq_14d = $viewsUniq; clones_14d = $clonesCount; clones_uniq_14d = $clonesUniq }
}
$newState | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $statePath -Encoding UTF8

$header = 'date,mc_site_raw,mc_site_organic,mc_web_raw,mc_web_organic,mc_download_raw,mc_download_organic,gh_downloads,stars,forks,issues,gh_views_14d,gh_views_uniques_14d,gh_clones_14d,gh_clones_uniques_14d'
if (-not (Test-Path -LiteralPath $historyPath)) {
    Set-Content -LiteralPath $historyPath -Value $header -Encoding UTF8
}
function Fmt($v) { if ($null -eq $v) { '' } else { [string]$v } }
$line = @(
    $now.ToString('yyyy-MM-dd HH:mm'),
    $rawSite, (Fmt $orgSite),
    $rawWeb, (Fmt $orgWeb),
    $rawDl, (Fmt $orgDl),
    $ghDownloads, $stars, $forks, $issues,
    $viewsCount, $viewsUniq, $clonesCount, $clonesUniq
) -join ','
Add-Content -LiteralPath $historyPath -Value $line -Encoding UTF8

Write-Output ("first_run=" + $firstRun.ToString().ToLower())
Write-Output ("mc_site_raw=" + $rawSite)
Write-Output ("mc_site_organic=" + (Fmt $orgSite))
Write-Output ("mc_web_raw=" + $rawWeb)
Write-Output ("mc_web_organic=" + (Fmt $orgWeb))
Write-Output ("mc_download_raw=" + $rawDl)
Write-Output ("mc_download_organic=" + (Fmt $orgDl))
Write-Output ("gh_downloads=" + $ghDownloads)
Write-Output ("stars=" + $stars)
Write-Output ("forks=" + $forks)
Write-Output ("issues=" + $issues)
Write-Output ("gh_views_14d=" + $viewsCount)
Write-Output ("gh_views_uniques_14d=" + $viewsUniq)
Write-Output ("gh_clones_14d=" + $clonesCount)
Write-Output ("gh_clones_uniques_14d=" + $clonesUniq)
